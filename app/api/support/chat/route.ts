import { NextRequest, NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getSupabaseAdminClient } from "@/lib/auth/admin";
import { getReferralSettings } from "@/lib/referral/config";
import {
  answerFromKnowledgeFallback,
  buildSupportSystemPrompt,
  loadSupportKnowledge,
  maskBankForSupport,
  ThinkTagStripper,
  type SupportUserContext,
  type SupportUserOrder,
  type SupportUserWithdrawal,
} from "@/lib/support/knowledge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const RATE_LIMIT_WINDOW_MS = 5 * 60 * 1000;
const RATE_LIMIT_MAX_REQUESTS = 20;
const MAX_MESSAGES = 10;
const MAX_MESSAGE_CHARS = 1000;
const UPSTREAM_TIMEOUT_MS = 25_000;
const CONTEXT_TIMEOUT_MS = 3_500;

interface IncomingChatMessage {
  role: "user" | "assistant";
  content: string;
}

const ipRateBuckets = new Map<string, number[]>();

function getClientIp(request: NextRequest): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "unknown";
}

function checkRateLimit(ip: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const cutoff = now - RATE_LIMIT_WINDOW_MS;

  // Periodic lightweight cleanup to keep map bounded
  if (ipRateBuckets.size > 500) {
    for (const [key, timestamps] of ipRateBuckets.entries()) {
      const fresh = timestamps.filter((t) => t > cutoff);
      if (fresh.length === 0) {
        ipRateBuckets.delete(key);
      } else {
        ipRateBuckets.set(key, fresh);
      }
    }
  }

  const recent = (ipRateBuckets.get(ip) || []).filter((t) => t > cutoff);
  if (recent.length >= RATE_LIMIT_MAX_REQUESTS) {
    const oldest = recent[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + RATE_LIMIT_WINDOW_MS - now) / 1000));
    ipRateBuckets.set(ip, recent);
    return { allowed: false, retryAfterSec };
  }

  recent.push(now);
  ipRateBuckets.set(ip, recent);
  return { allowed: true, retryAfterSec: 0 };
}

function sanitizeMessages(raw: unknown): IncomingChatMessage[] {
  if (!Array.isArray(raw)) return [];
  const cleaned: IncomingChatMessage[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const role = (item as { role?: unknown }).role;
    const content = (item as { content?: unknown }).content;
    if (role !== "user" && role !== "assistant") continue;
    if (typeof content !== "string") continue;
    const trimmed = content.trim();
    if (!trimmed) continue;
    cleaned.push({
      role,
      content: trimmed.slice(0, MAX_MESSAGE_CHARS),
    });
  }
  return cleaned.slice(-MAX_MESSAGES);
}

const GEMINI_OPENAI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/openai";
const DEFAULT_AI_CHAT_MODEL = "gemini-3.5-flash-lite";

interface LlmTarget {
  label: string;
  endpoint: string;
  apiKey: string;
  model: string;
}

function toCompletionsEndpoint(rawBaseUrl: string): string {
  const clean = rawBaseUrl.trim().replace(/\/+$/, "");
  return /\/chat\/completions$/i.test(clean) ? clean : `${clean}/chat/completions`;
}

function resolveLlmTargets(): LlmTarget[] {
  const targets: LlmTarget[] = [];

  const primaryKey = (
    process.env.AI_CHAT_API_KEY ||
    process.env.GEMINI_API_KEY ||
    process.env.GOOGLE_AI_API_KEY ||
    process.env.OPENAI_API_KEY ||
    process.env.OPENROUTER_API_KEY ||
    process.env.LLM_API_KEY ||
    ""
  ).trim();

  const primaryBaseUrl = (
    process.env.AI_CHAT_BASE_URL ||
    process.env.OPENAI_BASE_URL ||
    process.env.LLM_BASE_URL ||
    GEMINI_OPENAI_BASE_URL
  ).trim();

  const primaryModel = (
    process.env.AI_CHAT_MODEL ||
    process.env.OPENAI_MODEL ||
    process.env.LLM_MODEL ||
    DEFAULT_AI_CHAT_MODEL
  ).trim();

  const allowNoKey =
    process.env.AI_CHAT_ALLOW_NO_KEY === "true" &&
    Boolean(process.env.AI_CHAT_BASE_URL?.trim());

  if (primaryKey || allowNoKey) {
    targets.push({
      label: "primary",
      endpoint: toCompletionsEndpoint(primaryBaseUrl),
      apiKey: primaryKey,
      model: primaryModel,
    });
  }

  const fallbackModel = (process.env.AI_CHAT_FALLBACK_MODEL || "").trim();
  const fallbackBaseUrl = (process.env.AI_CHAT_FALLBACK_BASE_URL || "").trim();
  const fallbackKey = (process.env.AI_CHAT_FALLBACK_API_KEY || "").trim();

  if (fallbackModel || fallbackBaseUrl || fallbackKey) {
    const resolvedKey = fallbackKey || primaryKey;
    const resolvedBase = fallbackBaseUrl || primaryBaseUrl;
    const resolvedModel = fallbackModel || DEFAULT_AI_CHAT_MODEL;
    if (resolvedKey && resolvedBase) {
      targets.push({
        label: "fallback",
        endpoint: toCompletionsEndpoint(resolvedBase),
        apiKey: resolvedKey,
        model: resolvedModel,
      });
    }
  }

  return targets;
}

async function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function loadUserSupportContext(): Promise<SupportUserContext> {
  const referralSettingsPromise = getReferralSettings()
    .then((s) => ({
      enabled: s.enabled,
      referrerCommissionSharePercent: s.referrerCommissionSharePercent,
      refereeReward: s.refereeReward,
      refereeMinQualifyingCashback: s.refereeMinQualifyingCashback,
      expiryDays: s.expiryDays,
    }))
    .catch(() => null);

  const authWork = async (): Promise<SupportUserContext> => {
    const referralSettings = await referralSettingsPromise;
    const supabase = await createSupabaseServerClient();
    if (!supabase) {
      return { authenticated: false, referralSettings };
    }

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return { authenticated: false, referralSettings };
    }

    const adminClient = getSupabaseAdminClient();
    const readClient = adminClient || supabase;
    const cleanHex = user.id.replace(/-/g, "").toLowerCase();
    const isSafeHex = /^[0-9a-f]{32}$/.test(cleanHex);

    const ordersQuery = isSafeHex
      ? readClient
          .from("cashback_orders")
          .select("order_id, platform, product_name, order_value, cashback_amount, status, ordered_at, note")
          .or(`user_id.eq.${user.id},sub_id.ilike.%${cleanHex}%`)
          .order("ordered_at", { ascending: false })
          .limit(8)
      : readClient
          .from("cashback_orders")
          .select("order_id, platform, product_name, order_value, cashback_amount, status, ordered_at, note")
          .eq("user_id", user.id)
          .order("ordered_at", { ascending: false })
          .limit(8);

    const [walletSettled, ordersSettled, withdrawalsSettled] = await Promise.allSettled([
      readClient
        .from("user_wallets")
        .select(
          "balance, pending_balance, locked_balance, total_withdrawn, bank_name, bank_account_no"
        )
        .eq("user_id", user.id)
        .maybeSingle(),
      ordersQuery,
      readClient
        .from("withdrawal_requests")
        .select("amount, bank_name, status, created_at, note")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(5),
    ]);

    const walletRow =
      walletSettled.status === "fulfilled" && !walletSettled.value.error
        ? walletSettled.value.data
        : null;

    const orders: SupportUserOrder[] =
      ordersSettled.status === "fulfilled" &&
      !ordersSettled.value.error &&
      Array.isArray(ordersSettled.value.data)
        ? ordersSettled.value.data.map((row) => ({
            order_id: String(row.order_id || ""),
            platform: String(row.platform || ""),
            product_name: row.product_name ? String(row.product_name) : null,
            order_value: Number(row.order_value ?? 0),
            cashback_amount: Number(row.cashback_amount ?? 0),
            status: String(row.status || "pending"),
            ordered_at: String(row.ordered_at || ""),
            note: row.note ? String(row.note) : null,
          }))
        : [];

    const withdrawals: SupportUserWithdrawal[] =
      withdrawalsSettled.status === "fulfilled" &&
      !withdrawalsSettled.value.error &&
      Array.isArray(withdrawalsSettled.value.data)
        ? withdrawalsSettled.value.data.map((row) => ({
            amount: Number(row.amount ?? 0),
            bank_name: String(row.bank_name || ""),
            status: String(row.status || "pending"),
            created_at: String(row.created_at || ""),
            note: row.note ? String(row.note) : null,
          }))
        : [];

    const bankName = walletRow?.bank_name || String(user.user_metadata?.bank_name || "");
    const bankAccountNo =
      walletRow?.bank_account_no || String(user.user_metadata?.bank_account_no || "");

    const displayName = String(
      user.user_metadata?.full_name || user.user_metadata?.name || ""
    ).trim();

    return {
      authenticated: true,
      displayName: displayName || undefined,
      balance: Number(walletRow?.balance ?? 0),
      pendingBalance: Number(walletRow?.pending_balance ?? 0),
      lockedBalance: Number(walletRow?.locked_balance ?? 0),
      totalWithdrawn: Number(walletRow?.total_withdrawn ?? 0),
      bankSummary: maskBankForSupport(bankName, bankAccountNo),
      orders,
      withdrawals,
      referralSettings,
    };
  };

  return withTimeout(
    authWork().catch(async () => ({
      authenticated: false,
      referralSettings: await referralSettingsPromise,
    })),
    CONTEXT_TIMEOUT_MS,
    { authenticated: false, referralSettings: null }
  );
}

function encodeSse(encoder: TextEncoder, payload: Record<string, unknown>): Uint8Array {
  return encoder.encode(`data: ${JSON.stringify(payload)}\n\n`);
}

function chunkTextForStream(text: string): string[] {
  // Split into ~4-6 smooth chunks so fallback replies stream cleanly without noticeable delay
  const words = text.split(/(\s+)/);
  if (words.length <= 24) return [text];
  const chunkSize = Math.max(12, Math.ceil(words.length / 5));
  const chunks: string[] = [];
  for (let i = 0; i < words.length; i += chunkSize) {
    chunks.push(words.slice(i, i + chunkSize).join(""));
  }
  return chunks;
}

export async function POST(request: NextRequest) {
  const ip = getClientIp(request);
  const limit = checkRateLimit(ip);
  if (!limit.allowed) {
    return NextResponse.json(
      {
        error:
          "Bạn đang gửi tin nhắn hơi nhanh. Vui lòng chờ một chút rồi hỏi tiếp nhé.",
      },
      {
        status: 429,
        headers: {
          "Retry-After": String(limit.retryAfterSec),
        },
      }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Dữ liệu yêu cầu không hợp lệ." },
      { status: 400 }
    );
  }

  const messages = sanitizeMessages((body as { messages?: unknown })?.messages);
  const lastUserMessage = [...messages].reverse().find((m) => m.role === "user");
  if (!lastUserMessage) {
    return NextResponse.json(
      { error: "Vui lòng nhập câu hỏi cần hỗ trợ." },
      { status: 400 }
    );
  }

  const [knowledge, userCtx] = await Promise.all([
    Promise.resolve(loadSupportKnowledge()),
    loadUserSupportContext(),
  ]);

  const targets = resolveLlmTargets();
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const enqueue = (payload: Record<string, unknown>) => {
        try {
          controller.enqueue(encodeSse(encoder, payload));
        } catch {
          // Stream closed by client
        }
      };

      const sendFallback = async () => {
        const answer = answerFromKnowledgeFallback(lastUserMessage.content, userCtx);
        const chunks = chunkTextForStream(answer);
        for (let i = 0; i < chunks.length; i++) {
          if (request.signal.aborted) break;
          enqueue({ delta: chunks[i] });
          if (i < chunks.length - 1) {
            await new Promise((r) => setTimeout(r, 18));
          }
        }
        enqueue({ done: true, mode: "fallback" });
      };

      const tryStreamTarget = async (
        target: LlmTarget,
        systemPrompt: string
      ): Promise<boolean> => {
        const upstreamController = new AbortController();
        const timeoutId = setTimeout(() => upstreamController.abort(), UPSTREAM_TIMEOUT_MS);
        const onClientAbort = () => upstreamController.abort();
        request.signal.addEventListener("abort", onClientAbort, { once: true });

        let emittedText = false;

        try {
          const headers: Record<string, string> = {
            "Content-Type": "application/json",
            Accept: "text/event-stream, application/json",
          };
          if (target.apiKey) {
            headers.Authorization = `Bearer ${target.apiKey}`;
          }

          const requestBody: Record<string, unknown> = {
            model: target.model,
            stream: true,
            temperature: 0.25,
            max_tokens: 450,
            messages: [
              { role: "system", content: systemPrompt },
              ...messages,
            ],
          };

          // Qwen3/Qwen4 reasoning models respond ~2x faster when thinking is disabled for short CS Q&A
          if (/qwen/i.test(target.model) && process.env.AI_CHAT_ENABLE_THINKING !== "true") {
            requestBody.chat_template_kwargs = { enable_thinking: false };
          }

          const upstreamRes = await fetch(target.endpoint, {
            method: "POST",
            headers,
            signal: upstreamController.signal,
            body: JSON.stringify(requestBody),
          });

          if (!upstreamRes.ok || !upstreamRes.body) {
            console.warn(
              `[support-chat] Upstream LLM (${target.label}:${target.model}) returned ${upstreamRes.status}.`
            );
            return false;
          }

          const contentType = upstreamRes.headers.get("content-type") || "";
          const stripper = new ThinkTagStripper();

          // Handle non-streaming JSON fallback if upstream ignored stream: true
          if (contentType.includes("application/json")) {
            const json = (await upstreamRes.json().catch(() => null)) as {
              choices?: Array<{ message?: { content?: string } }>;
            } | null;
            const rawText = json?.choices?.[0]?.message?.content;
            if (typeof rawText === "string" && rawText.trim()) {
              const cleaned = (stripper.push(rawText) + stripper.flush()).trim();
              if (cleaned) {
                emittedText = true;
                enqueue({ delta: cleaned });
              }
            }
          } else {
            const reader = upstreamRes.body.getReader();
            const decoder = new TextDecoder("utf-8");
            let lineBuffer = "";

            const processSseLine = (rawLine: string) => {
              const line = rawLine.trim();
              if (!line || !line.startsWith("data:")) return;
              const payload = line.slice(5).trim();
              if (!payload || payload === "[DONE]") return;

              try {
                const parsed = JSON.parse(payload) as {
                  choices?: Array<{
                    delta?: { content?: string | null };
                    message?: { content?: string | null };
                  }>;
                };
                const piece =
                  parsed.choices?.[0]?.delta?.content ??
                  parsed.choices?.[0]?.message?.content ??
                  "";
                if (typeof piece === "string" && piece.length > 0) {
                  const clean = stripper.push(piece);
                  if (clean.length > 0) {
                    emittedText = true;
                    enqueue({ delta: clean });
                  }
                }
              } catch {
                // Ignore malformed SSE comment/chunk lines
              }
            };

            while (true) {
              const { value, done } = await reader.read();
              if (done) break;
              lineBuffer += decoder.decode(value, { stream: true });

              const lines = lineBuffer.split(/\r?\n/);
              lineBuffer = lines.pop() ?? "";

              for (const rawLine of lines) {
                processSseLine(rawLine);
              }
            }

            lineBuffer += decoder.decode();
            if (lineBuffer.trim()) {
              processSseLine(lineBuffer);
            }

            const tail = stripper.flush();
            if (tail.length > 0) {
              emittedText = true;
              enqueue({ delta: tail });
            }
          }

          return emittedText;
        } catch (err) {
          if (!request.signal.aborted) {
            console.warn(
              `[support-chat] Upstream LLM (${target.label}:${target.model}) error:`,
              err instanceof Error ? err.message : String(err)
            );
          }
          return emittedText;
        } finally {
          clearTimeout(timeoutId);
          request.signal.removeEventListener("abort", onClientAbort);
        }
      };

      try {
        if (targets.length === 0) {
          await sendFallback();
          controller.close();
          return;
        }

        const systemPrompt = buildSupportSystemPrompt(knowledge, userCtx);
        let succeeded = false;

        for (const target of targets) {
          if (request.signal.aborted) break;
          succeeded = await tryStreamTarget(target, systemPrompt);
          if (succeeded) break;
        }

        if (request.signal.aborted) {
          controller.close();
          return;
        }

        if (succeeded) {
          enqueue({ done: true, mode: "llm" });
        } else {
          await sendFallback();
        }

        controller.close();
      } catch {
        try {
          controller.close();
        } catch {
          // Already closed
        }
      }
    },
  });

  return new NextResponse(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
