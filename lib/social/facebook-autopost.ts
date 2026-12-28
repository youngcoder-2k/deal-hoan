import { getSupabaseServiceClient } from "@/lib/supabase/service";
import { getVietnamNowParts } from "@/lib/deals/flash-deals-shared";
import { queryLiveVouchers } from "@/lib/deals/live-vouchers-store";
import { logAuditEvent } from "@/lib/audit/logger";

export interface FacebookVoucherLink {
  id: string;
  label: string;
  url: string;
  enabled: boolean;
}

export interface FacebookPostHistoryItem {
  id: string;
  slotKey: string;
  postId: string;
  commentId?: string | null;
  permalinkUrl: string;
  captionPreview: string;
  imageUrl?: string | null;
  generatedBy?: "ai" | "template";
  postedAt: string;
  status: "success" | "failed";
  error?: string | null;
}

export type FacebookLinkPlacement = "first_comment" | "caption";
export type FacebookPublishMode = "graph_api" | "make_webhook";

export interface FacebookAutoPostSettings {
  enabled: boolean;
  publishMode: FacebookPublishMode;
  webhookUrl: string;
  pageId: string;
  pageName: string;
  accessToken: string;
  scheduleHours: number[];
  linkPlacement: FacebookLinkPlacement;
  links: FacebookVoucherLink[];
  imageUrls: string[];
  includeLiveVouchers: boolean;
  useLiveVoucherImage: boolean;
  useAiCopy: boolean;
  dealhoanUrl: string;
  lastPostedSlotKey: string | null;
  lastPostedAt: string | null;
  history: FacebookPostHistoryItem[];
  updatedAt?: string;
  updatedBy?: string;
}

export interface PublicFacebookAutoPostSettings
  extends Omit<FacebookAutoPostSettings, "accessToken" | "webhookUrl"> {
  hasAccessToken: boolean;
  tokenMasked: string;
  hasWebhookUrl: boolean;
  webhookUrlMasked: string;
}

const SETTINGS_ROW_ID = "facebook_autopost";
const FB_GRAPH_BASE = "https://graph.facebook.com/v21.0";

export const DEFAULT_FACEBOOK_LINKS: readonly FacebookVoucherLink[] = [
  {
    id: "fb-kol",
    label: "Mã FB / IG 30%–50% (max 50K)",
    url: "https://s.shopee.vn/4B2QAeLlwW",
    enabled: true,
  },
  {
    id: "fb-svip",
    label: "Mã ShopeeVIP (tới 50%)",
    url: "https://s.shopee.vn/40izyLMPHV",
    enabled: true,
  },
  {
    id: "fb-rewards",
    label: "Hoàn xu & Mã sẵn ví",
    url: "https://s.shopee.vn/4LLqMxL8bb",
    enabled: true,
  },
  {
    id: "fb-hangviet",
    label: "Mã Hàng Việt",
    url: "https://s.shopee.vn/4VfGZGKVGc",
    enabled: true,
  },
  {
    id: "fb-wallet",
    label: "Kho Voucher (Nhập mã)",
    url: "https://s.shopee.vn/4qI6xsJEai",
    enabled: true,
  },
] as const;

export const DEFAULT_FACEBOOK_AUTOPOST_SETTINGS: FacebookAutoPostSettings = {
  enabled: false,
  publishMode: "graph_api",
  webhookUrl: "",
  pageId: "",
  pageName: "",
  accessToken: "",
  scheduleHours: [8, 22],
  linkPlacement: "first_comment",
  links: DEFAULT_FACEBOOK_LINKS.map((l) => ({ ...l })),
  imageUrls: [],
  includeLiveVouchers: true,
  useLiveVoucherImage: true,
  useAiCopy: true,
  dealhoanUrl: "https://dealhoan.com/ma-giam-gia",
  lastPostedSlotKey: null,
  lastPostedAt: null,
  history: [],
};

export function isSafeHttpUrl(raw: unknown): boolean {
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 1000 || /[\s\u0000-\u001f]/.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    if (
      !host ||
      host === "localhost" ||
      host.endsWith(".local") ||
      /^127\.|^10\.|^192\.168\.|^169\.254\.|^0\.|^\[::1\]/.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function maskSecretToken(token?: string | null): string {
  const clean = String(token || "").trim();
  if (!clean) return "";
  if (clean.length <= 10) return "••••••";
  return `${clean.slice(0, 6)}••••${clean.slice(-4)}`;
}

export function maskWebhookUrl(rawUrl?: string | null): string {
  const clean = String(rawUrl || "").trim();
  if (!clean) return "";
  try {
    const parsed = new URL(clean);
    const tail = parsed.pathname.replace(/^\/+/, "");
    const maskedTail = tail.length > 6 ? `••••${tail.slice(-4)}` : "••••";
    return `${parsed.origin}/${maskedTail}`;
  } catch {
    return maskSecretToken(clean);
  }
}

export function hasFacebookPublishCredentials(
  settings: Pick<FacebookAutoPostSettings, "publishMode" | "webhookUrl" | "pageId" | "accessToken">
): boolean {
  if (settings.publishMode === "make_webhook") {
    return isSafeHttpUrl(settings.webhookUrl);
  }
  return Boolean(settings.pageId && settings.accessToken);
}

export function toPublicFacebookSettings(
  settings: FacebookAutoPostSettings
): PublicFacebookAutoPostSettings {
  const { accessToken, webhookUrl, ...rest } = settings;
  return {
    ...rest,
    hasAccessToken: Boolean(accessToken && accessToken.trim()),
    tokenMasked: maskSecretToken(accessToken),
    hasWebhookUrl: isSafeHttpUrl(webhookUrl),
    webhookUrlMasked: maskWebhookUrl(webhookUrl),
  };
}

export function normalizeFacebookSettings(
  raw?: Partial<FacebookAutoPostSettings> | null,
  existing?: FacebookAutoPostSettings | null
): FacebookAutoPostSettings {
  const base = existing || DEFAULT_FACEBOOK_AUTOPOST_SETTINGS;
  if (!raw || typeof raw !== "object") {
    return {
      ...base,
      scheduleHours: [...base.scheduleHours],
      links: base.links.map((l) => ({ ...l })),
      imageUrls: [...base.imageUrls],
      history: [...base.history],
    };
  }

  const publishMode: FacebookPublishMode =
    raw.publishMode === "make_webhook"
      ? "make_webhook"
      : raw.publishMode === "graph_api"
        ? "graph_api"
        : base.publishMode || "graph_api";

  const incomingWebhook = typeof raw.webhookUrl === "string" ? raw.webhookUrl.trim() : "";
  const webhookUrl =
    incomingWebhook && isSafeHttpUrl(incomingWebhook)
      ? incomingWebhook.slice(0, 1000)
      : base.webhookUrl || "";

  const pageId =
    typeof raw.pageId === "string"
      ? raw.pageId.trim().replace(/[^a-zA-Z0-9._-]/g, "").slice(0, 80)
      : base.pageId;

  const pageName =
    typeof raw.pageName === "string" ? raw.pageName.trim().slice(0, 120) : base.pageName;

  const incomingToken = typeof raw.accessToken === "string" ? raw.accessToken.trim() : "";
  const accessToken = incomingToken ? incomingToken.slice(0, 1000) : base.accessToken;

  const scheduleHours = Array.isArray(raw.scheduleHours)
    ? Array.from(
        new Set(
          raw.scheduleHours
            .map((h) => Math.floor(Number(h)))
            .filter((h) => Number.isFinite(h) && h >= 0 && h <= 23)
        )
      )
        .sort((a, b) => a - b)
        .slice(0, 8)
    : [...base.scheduleHours];

  const linkPlacement: FacebookLinkPlacement =
    raw.linkPlacement === "caption"
      ? "caption"
      : raw.linkPlacement === "first_comment"
        ? "first_comment"
        : base.linkPlacement;

  const links: FacebookVoucherLink[] = Array.isArray(raw.links)
    ? raw.links
        .filter((item): item is FacebookVoucherLink => Boolean(item && typeof item === "object"))
        .map((item, idx) => ({
          id:
            typeof item.id === "string" && item.id.trim()
              ? item.id.trim().slice(0, 60)
              : `link-${idx + 1}`,
          label: String(item.label || "").trim().slice(0, 80) || `Link ${idx + 1}`,
          url: String(item.url || "").trim(),
          enabled: item.enabled !== false,
        }))
        .filter((item) => isSafeHttpUrl(item.url))
        .slice(0, 12)
    : base.links.map((l) => ({ ...l }));

  const imageUrls: string[] = Array.isArray(raw.imageUrls)
    ? Array.from(
        new Set(
          raw.imageUrls
            .map((u) => (typeof u === "string" ? u.trim() : ""))
            .filter((u) => isSafeHttpUrl(u))
        )
      ).slice(0, 6)
    : [...base.imageUrls];

  const dealhoanUrl =
    typeof raw.dealhoanUrl === "string" && isSafeHttpUrl(raw.dealhoanUrl.trim())
      ? raw.dealhoanUrl.trim()
      : base.dealhoanUrl;

  const history: FacebookPostHistoryItem[] = Array.isArray(raw.history)
    ? raw.history.slice(0, 15)
    : [...base.history];

  return {
    enabled: typeof raw.enabled === "boolean" ? raw.enabled : base.enabled,
    publishMode,
    webhookUrl,
    pageId,
    pageName,
    accessToken,
    scheduleHours: scheduleHours.length > 0 ? scheduleHours : [8, 22],
    linkPlacement,
    links,
    imageUrls,
    includeLiveVouchers:
      typeof raw.includeLiveVouchers === "boolean"
        ? raw.includeLiveVouchers
        : base.includeLiveVouchers,
    useLiveVoucherImage:
      typeof raw.useLiveVoucherImage === "boolean"
        ? raw.useLiveVoucherImage
        : base.useLiveVoucherImage,
    useAiCopy:
      typeof raw.useAiCopy === "boolean" ? raw.useAiCopy : base.useAiCopy,
    dealhoanUrl,
    lastPostedSlotKey:
      raw.lastPostedSlotKey !== undefined ? raw.lastPostedSlotKey : base.lastPostedSlotKey,
    lastPostedAt: raw.lastPostedAt !== undefined ? raw.lastPostedAt : base.lastPostedAt,
    history,
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : base.updatedAt,
    updatedBy: typeof raw.updatedBy === "string" ? raw.updatedBy : base.updatedBy,
  };
}

export async function getFacebookAutoPostSettings(): Promise<FacebookAutoPostSettings> {
  const db = getSupabaseServiceClient();
  if (!db) return normalizeFacebookSettings(null);
  try {
    const { data, error } = await db
      .from("app_settings")
      .select("settings, updated_at, updated_by")
      .eq("id", SETTINGS_ROW_ID)
      .maybeSingle();
    if (!error && data?.settings) {
      const raw = data.settings as Partial<FacebookAutoPostSettings>;
      return normalizeFacebookSettings({
        ...raw,
        updatedAt: data.updated_at || raw.updatedAt,
        updatedBy: data.updated_by || raw.updatedBy,
      });
    }
  } catch (err) {
    console.warn("[facebook-autopost] read settings failed:", err);
  }
  return normalizeFacebookSettings(null);
}

export async function saveFacebookAutoPostSettings(
  patch: Partial<FacebookAutoPostSettings>,
  updatedBy = "admin"
): Promise<FacebookAutoPostSettings> {
  const current = await getFacebookAutoPostSettings();
  const next = normalizeFacebookSettings(
    {
      ...patch,
      updatedAt: new Date().toISOString(),
      updatedBy,
    },
    current
  );

  const db = getSupabaseServiceClient();
  if (db) {
    const { error } = await db.from("app_settings").upsert(
      {
        id: SETTINGS_ROW_ID,
        settings: next,
        updated_by: updatedBy,
        updated_at: next.updatedAt,
      },
      { onConflict: "id" }
    );
    if (error) {
      throw new Error(`Không lưu được cấu hình Facebook: ${error.message}`);
    }
  }

  return next;
}

export function getVietnamSlotKey(nowMs = Date.now()): {
  slotKey: string;
  vnHour: number;
  dateLabel: string;
  isoDate: string;
} {
  const vn = getVietnamNowParts(nowMs);
  const dd = String(vn.day).padStart(2, "0");
  const mm = String(vn.month).padStart(2, "0");
  const hh = String(vn.hour).padStart(2, "0");
  const isoDate = `${vn.year}-${mm}-${dd}`;
  return {
    slotKey: `${isoDate}_${hh}`,
    vnHour: vn.hour,
    dateLabel: `${dd}/${mm}`,
    isoDate,
  };
}

export function shouldTriggerScheduledPost(
  settings: FacebookAutoPostSettings,
  nowMs = Date.now()
): { shouldPost: boolean; reason: string; slotKey: string; vnHour: number } {
  const { slotKey, vnHour } = getVietnamSlotKey(nowMs);
  if (!settings.enabled) {
    return { shouldPost: false, reason: "autopost_disabled", slotKey, vnHour };
  }
  if (!hasFacebookPublishCredentials(settings)) {
    return { shouldPost: false, reason: "missing_credentials", slotKey, vnHour };
  }
  if (!settings.scheduleHours.includes(vnHour)) {
    return { shouldPost: false, reason: "outside_schedule_hour", slotKey, vnHour };
  }
  if (settings.lastPostedSlotKey === slotKey) {
    return { shouldPost: false, reason: "already_posted_this_slot", slotKey, vnHour };
  }
  return { shouldPost: true, reason: "scheduled_slot_match", slotKey, vnHour };
}

export interface LiveVoucherHighlight {
  title: string;
  codes: string[];
}

const GEMINI_OPENAI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/openai";
const PREFERRED_GEMINI_FACEBOOK_MODEL = "gemini-4-helium";
const DEFAULT_AI_MODEL = "gemini-3.5-flash-lite";

const AI_STYLE_ANGLES = [
  "thân thiện, gần gũi kiểu admin tâm sự nhẹ nhàng với cộng đồng săn sale",
  "ngắn gọn, súc tích, tạo cảm giác gấp rút nhẹ nhàng kẻo hết lượt mã",
  "dạng gợi ý mẹo tiết kiệm 2 ý rõ ràng cho người chuẩn bị chốt đơn",
  "mở đầu bằng một câu hỏi tự nhiên gợi tương tác (ví dụ hỏi mọi người đang chờ món gì)",
  "tông hào hứng vừa phải, nhấn mạnh lợi ích vừa áp mã vừa được hoàn tiền thêm",
  "trình bày thoáng mắt với các gạch đầu dòng ngắn, không dùng quá nhiều emoji",
] as const;

interface AiTarget {
  endpoint: string;
  apiKey: string;
  model: string;
}

function toChatCompletionsEndpoint(rawBaseUrl: string): string {
  const clean = rawBaseUrl.trim().replace(/\/+$/, "");
  return /\/chat\/completions$/i.test(clean) ? clean : `${clean}/chat/completions`;
}

function resolveFacebookAiTargets(): AiTarget[] {
  const targets: AiTarget[] = [];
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
    DEFAULT_AI_MODEL
  ).trim();

  if (primaryKey) {
    const endpoint = toChatCompletionsEndpoint(primaryBaseUrl);
    const isGeminiEndpoint = /generativelanguage\.googleapis\.com/i.test(primaryBaseUrl);
    const preferredModel = (
      process.env.FACEBOOK_AI_MODEL ||
      (isGeminiEndpoint ? PREFERRED_GEMINI_FACEBOOK_MODEL : primaryModel)
    ).trim();

    if (preferredModel) {
      targets.push({ endpoint, apiKey: primaryKey, model: preferredModel });
    }
    if (primaryModel && primaryModel !== preferredModel) {
      targets.push({ endpoint, apiKey: primaryKey, model: primaryModel });
    }
    if (isGeminiEndpoint && DEFAULT_AI_MODEL !== preferredModel && DEFAULT_AI_MODEL !== primaryModel) {
      targets.push({ endpoint, apiKey: primaryKey, model: DEFAULT_AI_MODEL });
    }
  }

  const fallbackModel = (process.env.AI_CHAT_FALLBACK_MODEL || "").trim();
  const fallbackBaseUrl = (process.env.AI_CHAT_FALLBACK_BASE_URL || "").trim();
  const fallbackKey = (process.env.AI_CHAT_FALLBACK_API_KEY || "").trim();

  if (fallbackModel || fallbackBaseUrl || fallbackKey) {
    const resolvedKey = fallbackKey || primaryKey;
    const resolvedBase = fallbackBaseUrl || primaryBaseUrl;
    const resolvedModel = fallbackModel || DEFAULT_AI_MODEL;
    if (resolvedKey && resolvedBase) {
      targets.push({
        endpoint: toChatCompletionsEndpoint(resolvedBase),
        apiKey: resolvedKey,
        model: resolvedModel,
      });
    }
  }

  return targets;
}

function stripUrlsFromText(input: string): string {
  return input
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/\b(?:www\.|s\.shopee\.vn\/|dealhoan\.com\/?)\S*/gi, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function buildLinksBlock(settings: FacebookAutoPostSettings): string {
  const enabledLinks = settings.links.filter((l) => l.enabled && isSafeHttpUrl(l.url));
  const linkLines = enabledLinks.map((l, i) => `${i + 1}. ${l.label}:\n👉 ${l.url}`);
  if (isSafeHttpUrl(settings.dealhoanUrl)) {
    linkLines.push(
      `🎁 Lấy mã + nhận thêm tiền hoàn về ví ngân hàng:\n👉 ${settings.dealhoanUrl}`
    );
  }
  return linkLines.join("\n\n");
}

function computeSlotTimingContext(vnHour: number, dateLabel: string, nowMs: number) {
  const isNightPreview = vnHour >= 21;
  const targetDateLabel = isNightPreview
    ? getVietnamSlotKey(nowMs + 4 * 60 * 60 * 1000).dateLabel
    : dateLabel;

  const upcomingSlot = isNightPreview
    ? "0H đêm nay"
    : vnHour < 9
      ? "9H sáng"
      : vnHour < 12
        ? "12H trưa"
        : vnHour < 15
          ? "15H chiều"
          : vnHour < 18
            ? "18H"
            : "20H tối";

  const slotLine = isNightPreview
    ? "⏰ Sắp mở khung 0H đêm nay (back tiếp 9H · 12H · 15H · 18H · 20H)"
    : vnHour < 9
      ? "⏰ Khung giờ mở / back mã hôm nay: 9H · 12H · 15H · 18H · 20H"
      : vnHour < 12
        ? "⏰ Sắp mở khung 12H trưa (back tiếp 15H · 18H · 20H)"
        : vnHour < 15
          ? "⏰ Sắp mở khung 15H chiều (back tiếp 18H · 20H)"
          : vnHour < 18
            ? "⏰ Sắp mở khung 18H (back tiếp 20H)"
            : "⏰ Khung giờ săn mã tối nay: 20H · 0H";

  return { isNightPreview, targetDateLabel, upcomingSlot, slotLine };
}

function extractJsonObject(raw: string): { caption?: string; commentIntro?: string } | null {
  if (!raw || typeof raw !== "string") return null;
  const stripped = raw
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  const tryParse = (candidate: string) => {
    try {
      const parsed = JSON.parse(candidate) as unknown;
      if (parsed && typeof parsed === "object") {
        const rec = parsed as { caption?: unknown; commentIntro?: unknown };
        return {
          caption: typeof rec.caption === "string" ? rec.caption.trim() : undefined,
          commentIntro:
            typeof rec.commentIntro === "string" ? rec.commentIntro.trim() : undefined,
        };
      }
    } catch {}
    return null;
  };

  const direct = tryParse(stripped);
  if (direct) return direct;

  const start = stripped.indexOf("{");
  const end = stripped.lastIndexOf("}");
  if (start >= 0 && end > start) {
    return tryParse(stripped.slice(start, end + 1));
  }
  return null;
}

function formatFbVoucherLine(title: string, codes: string[]): string {
  const stripped = title
    .replace(/^[^\p{L}\p{N}]+/u, "")
    .replace(/\s*[.,\-–—|]*\s*đã\s+dùng\s+\d+%?.*$/i, "")
    .replace(/\s*\(?\s*đã\s+dùng.*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
  const maxLen = 78;
  let cleanTitle = stripped;
  if (cleanTitle.length > maxLen) {
    const sliced = cleanTitle.slice(0, maxLen);
    const lastSpace = sliced.lastIndexOf(" ");
    cleanTitle = (lastSpace >= 45 ? sliced.slice(0, lastSpace) : sliced)
      .replace(/[,.;:(\-–—]+$/, "")
      .trim();
  }
  const primaryCode = (codes || []).find((c) => c && c.trim())?.trim() || "";
  const alreadyHasCode =
    primaryCode.length > 0 &&
    cleanTitle.toUpperCase().includes(primaryCode.toUpperCase());
  return primaryCode && !alreadyHasCode
    ? `• ${cleanTitle} (Mã: ${primaryCode})`
    : `• ${cleanTitle}`;
}

export function buildFacebookPostContent(
  settings: FacebookAutoPostSettings,
  options?: {
    nowMs?: number;
    liveHighlights?: LiveVoucherHighlight[];
    variantSeed?: number;
  }
): { caption: string; firstComment: string } {
  const nowMs = options?.nowMs ?? Date.now();
  const { vnHour, dateLabel } = getVietnamSlotKey(nowMs);
  const { isNightPreview, targetDateLabel, upcomingSlot, slotLine } = computeSlotTimingContext(
    vnHour,
    dateLabel,
    nowMs
  );

  const captionHeadings = isNightPreview
    ? [
        `🔥 LỊCH SĂN MÃ SHOPEE 0H ĐÊM NAY (${targetDateLabel}) — GIẢM TỚI 50%!`,
        `🌙 AI THỨC CANH 0H ${targetDateLabel} KHÔNG? MÃ SHOPEE VỀ RỒI!`,
        `⏰ CHUẨN BỊ GIỎ HÀNG CHO KHUNG 0H (${targetDateLabel}) — SĂN MÃ 30%–50%`,
        `🎁 ĐÊM NAY ${targetDateLabel} CÓ MÃ SHOPEE NGON — LƯU TRƯỚC KẺO LỠ`,
        `✨ HẸN GIỜ 0H ${targetDateLabel}: LỊCH BACK MÃ SHOPEE & HOÀN XU`,
      ]
    : [
        `🔥 LỊCH SĂN MÃ SHOPEE HÔM NAY ${targetDateLabel} — GIẢM 30% – 50%!`,
        `⏰ SẮP TỚI KHUNG ${upcomingSlot.toUpperCase()} (${targetDateLabel}) — ĐÃ LƯU MÃ CHƯA CẢ NHÀ?`,
        `🛍️ MẸO CHỐT ĐƠN TIẾT KIỆM NGÀY ${targetDateLabel}: MÃ GIẢM + HOÀN TIỀN`,
        `🎯 KHUNG ${upcomingSlot.toUpperCase()} HÔM NAY ${targetDateLabel} — SĂN NHANH KẺO HẾT LƯỢT!`,
        `✨ CẬP NHẬT MÃ SHOPEE ${targetDateLabel} — GIỎ HÀNG SẴN SÀNG CHƯA?`,
      ];

  const commentCtas = [
    "👇 Link lưu mã ở bình luận đầu tiên nha!",
    "⬇️ Lưu mã nhanh ở bình luận đầu tiên nhé!",
    "💬 Link săn mã mình để ở bình luận đầu!",
    "📌 Bấm lưu mã ngay dưới bình luận đầu tiên!",
  ];

  const commentIntros = [
    `📌 TỔNG HỢP LINK LƯU MÃ SHOPEE ${targetDateLabel}:`,
    `👇 Link lưu mã nhanh khung ${upcomingSlot} (${targetDateLabel}):`,
    `🎁 Trọn bộ link săn mã Shopee ngày ${targetDateLabel} đây nha:`,
    `⚡ Bấm lưu mã trước giờ mở lượt (${targetDateLabel}):`,
  ];

  const recentPreviews = new Set(
    (settings.history || [])
      .slice(0, 6)
      .map((h) => String(h.captionPreview || "").trim().toLowerCase())
      .filter(Boolean)
  );

  // Pick a heading not used recently
  const startIdx =
    typeof options?.variantSeed === "number"
      ? Math.abs(Math.floor(options.variantSeed)) % captionHeadings.length
      : Math.floor(Math.random() * captionHeadings.length);

  let heading = captionHeadings[startIdx];
  for (let i = 0; i < captionHeadings.length; i++) {
    const candidate = captionHeadings[(startIdx + i) % captionHeadings.length];
    if (!recentPreviews.has(candidate.slice(0, 90).toLowerCase())) {
      heading = candidate;
      break;
    }
  }

  const cta = commentCtas[startIdx % commentCtas.length];
  const commentIntro = commentIntros[startIdx % commentIntros.length];

  const highlights = (options?.liveHighlights || [])
    .filter((h) => h.title && h.title.trim())
    .slice(0, 3);

  const highlightLines: string[] = [];
  if (highlights.length > 0) {
    highlightLines.push("🎟️ Mã nổi bật vừa cập nhật:");
    for (const h of highlights) {
      highlightLines.push(formatFbVoucherLine(h.title, h.codes));
    }
  }

  const linksBlock = buildLinksBlock(settings);

  if (settings.linkPlacement === "caption") {
    const parts = [
      heading,
      slotLine,
      ...(highlightLines.length > 0 ? ["", highlightLines.join("\n")] : []),
      ...(linksBlock ? ["", linksBlock] : []),
    ];
    return {
      caption: parts.join("\n").trim(),
      firstComment: "",
    };
  }

  const captionParts = [
    heading,
    slotLine,
    ...(highlightLines.length > 0 ? ["", highlightLines.join("\n")] : []),
    "",
    cta,
  ];

  const firstComment = linksBlock ? `${commentIntro}\n\n${linksBlock}` : "";

  return {
    caption: captionParts.join("\n").trim(),
    firstComment,
  };
}

/**
 * Gọi Google AI Studio (Gemini OpenAI-compatible endpoint sẵn có trên hệ thống)
 * để tự viết lại bài đăng & lời dẫn bình luận 1 sao cho tự nhiên và KHÔNG lặp nội dung gần đây.
 * Các đường link affiliate `s.shopee.vn` & `dealhoan.com` luôn do code chèn cứng để không bao giờ sai/mất link.
 */
export async function generateFacebookPostWithAi(
  settings: FacebookAutoPostSettings,
  options?: {
    nowMs?: number;
    liveHighlights?: LiveVoucherHighlight[];
    fetcher?: typeof fetch;
    rng?: () => number;
  }
): Promise<{ caption: string; firstComment: string; generatedBy: "ai" | "template"; modelUsed?: string }> {
  const nowMs = options?.nowMs ?? Date.now();
  const rng = options?.rng ?? Math.random;
  const fallback = buildFacebookPostContent(settings, {
    nowMs,
    liveHighlights: options?.liveHighlights,
  });

  if (settings.useAiCopy === false) {
    return { ...fallback, generatedBy: "template" };
  }

  const targets = resolveFacebookAiTargets();
  if (targets.length === 0) {
    return { ...fallback, generatedBy: "template" };
  }

  const fetcher = options?.fetcher ?? fetch;
  const { vnHour, dateLabel } = getVietnamSlotKey(nowMs);
  const { isNightPreview, targetDateLabel, upcomingSlot, slotLine } = computeSlotTimingContext(
    vnHour,
    dateLabel,
    nowMs
  );

  const styleAngle = AI_STYLE_ANGLES[Math.floor(rng() * AI_STYLE_ANGLES.length)];
  const recentOpenings = (settings.history || [])
    .slice(0, 6)
    .map((h) => String(h.captionPreview || "").trim())
    .filter(Boolean);

  const highlights = (options?.liveHighlights || [])
    .filter((h) => h.title && h.title.trim())
    .slice(0, 4);
  const highlightContext =
    highlights.length > 0
      ? highlights
          .map(
            (h) =>
              `- ${h.title.slice(0, 90)}${h.codes.length > 0 ? ` (Mã: ${h.codes[0]})` : ""}`
          )
          .join("\n")
      : "- Đang có mã giảm 30%-50%, ShopeeVIP, Hàng Việt, Hoàn xu & Kho Voucher.";

  const linkPlacementRule =
    settings.linkPlacement === "first_comment"
      ? "TUYỆT ĐỐI KHÔNG chèn bất kỳ URL/đường link/tên miền nào (không https, không .vn, không .com) trong `caption`. Dòng cuối của `caption` mời người đọc xem link lưu mã ở bình luận đầu tiên."
      : "KHÔNG cần tự viết URL trong `caption` (hệ thống sẽ tự gắn danh sách link ở cuối bài). Chỉ viết đoạn mở đầu + lịch mã thật cuốn hút.";

  const avoidBlock =
    recentOpenings.length > 0
      ? `\nCác mở bài đã đăng gần đây (TUYỆT ĐỐI tránh lặp lại câu chữ, cấu trúc hoặc emoji mở đầu giống những câu này):\n${recentOpenings.map((line) => `- ${line}`).join("\n")}`
      : "";

  const systemPrompt = [
    "Bạn là admin Fanpage săn mã Shopee & hoàn tiền 'Deal Hoàn' tại Việt Nam.",
    "Nhiệm vụ: viết nội dung Facebook trình bày RÕ TỪNG DÒNG, MỖI DÒNG CÓ EMOJI NỔI BẬT Ở ĐẦU, ngắn gọn, dễ lướt trên điện thoại, xưng hô trung tính ('cả nhà' / 'mọi người', KHÔNG dùng 'mấy bà', 'tui').",
    "Sự thật thương hiệu BẮT BUỘC đúng: DealHoàn là WEBSITE (tuyệt đối không gọi là 'app'), hoàn TIỀN MẶT về ví ngân hàng (không gọi là 'hoàn xu').",
    "Giữ CHÍNH XÁC con số giảm giá & trần giảm (ví dụ '50% tối đa 500K' KHÔNG được viết nhầm thành '50k').",
    "Bắt buộc trả về DUY NHẤT JSON hợp lệ có đúng 2 key: `caption` (string) và `commentIntro` (string).",
    linkPlacementRule,
    "Không bịa ra mức giảm giá, phần trăm hoàn tiền, hay mã nhập tay ngoài dữ liệu được cung cấp.",
  ].join(" ");

  const timingNote = isNightPreview
    ? `Hiện đang là buổi tối ngày ${dateLabel}, nhắc trước khung 0H đêm nay (rạng sáng ${targetDateLabel}). KHÔNG viết 'Tối ${targetDateLabel}'.`
    : `Hiện đang là ngày ${dateLabel}, nhắc trước khung ${upcomingSlot} hôm nay. KHÔNG viết 'sắp đến ngày ${targetDateLabel}'.`;

  const userPrompt = [
    timingNote,
    `Lịch khung giờ: ${slotLine}`,
    `Biến tấu giọng điệu lần này: ${styleAngle}.`,
    `Mã nổi bật:\n${highlightContext}`,
    avoidBlock,
    "\nMẪU BỐ CỤC CHUẨN BẮT BUỘC (giữ form từng dòng có icon nổi bật, CHỈ thay đổi câu chữ & emoji cho mới mẻ, KHÔNG copy y nguyên):",
    "```",
    "🔥 LỊCH SĂN MÃ SHOPEE HÔM NAY 20/12 — GIẢM 30% – 50%!",
    "⏰ Khung giờ mở / back mã hôm nay: 9H · 12H · 15H · 18H · 20H",
    "✨ [tùy chọn 1 dòng ngắn nếu có mã nổi bật chính xác]",
    "",
    "👇 Link lưu mã ở bình luận đầu tiên nha!",
    "```",
    "\nYêu cầu JSON:",
    "- `caption`: Đúng bố cục trên — dòng 1 IN HOA ngắn gọn kèm icon đầu dòng (đổi icon linh hoạt như 🔥/⚡/🎯/🌙/🎁/🛍️); dòng 2 bắt đầu bằng ⏰ + khung giờ; liệt kê ngắn gọn 2-4 dòng mã nổi bật từ dữ liệu (bắt đầu bằng 🎟️ hoặc •, giữ nguyên mã nhập tay nếu có); để trống 1 dòng rồi dòng cuối là MỘT CÂU CỰC NGẮN (5–9 chữ) bắt đầu bằng 👇/⬇️/💬/📌 mời xem link ở bình luận đầu tiên (ví dụ: `👇 Link lưu mã ở bình luận đầu tiên nha!`, `⬇️ Lưu mã nhanh ở bình luận đầu nhé!`). KHÔNG nhắc web DealHoàn hay hoàn tiền mặt dài dòng ở dòng cuối.",
    "- `commentIntro`: 1 dòng tiêu đề ngắn IN HOA có icon đầu dòng (đổi linh hoạt 📌/⚡/🎁/🔖), ví dụ `📌 TỔNG HỢP LINK LƯU MÃ SHOPEE 20/12:` — KHÔNG kèm URL.",
  ].join("\n");

  const linksBlock = buildLinksBlock(settings);

  for (const target of targets) {
    try {
      const res = await fetcher(target.endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(target.apiKey ? { Authorization: `Bearer ${target.apiKey}` } : {}),
        },
        body: JSON.stringify({
          model: target.model,
          temperature: 0.95,
          max_tokens: 550,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userPrompt },
          ],
        }),
        signal: AbortSignal.timeout(12000),
      });

      if (!res.ok) continue;

      const payload = (await res.json().catch(() => null)) as {
        choices?: Array<{ message?: { content?: string } }>;
      } | null;
      const rawText = payload?.choices?.[0]?.message?.content || "";
      const parsed = extractJsonObject(rawText);
      if (!parsed?.caption) continue;

      const cleanCaption = stripUrlsFromText(parsed.caption).slice(0, 1200);
      if (cleanCaption.length < 40) continue;

      const cleanIntro = stripUrlsFromText(
        parsed.commentIntro || `📌 Link lưu mã Shopee ${targetDateLabel}:`
      ).slice(0, 220);

      if (settings.linkPlacement === "caption") {
        return {
          caption: linksBlock ? `${cleanCaption}\n\n${linksBlock}` : cleanCaption,
          firstComment: "",
          generatedBy: "ai",
          modelUsed: target.model,
        };
      }

      return {
        caption: cleanCaption,
        firstComment: linksBlock ? `${cleanIntro}\n\n${linksBlock}` : "",
        generatedBy: "ai",
        modelUsed: target.model,
      };
    } catch {
      // Thử target tiếp theo hoặc fallback template
    }
  }

  return { ...fallback, generatedBy: "template" };
}

export async function verifyFacebookPageCredentials(params: {
  pageId: string;
  accessToken: string;
  fetcher?: typeof fetch;
}): Promise<{ ok: boolean; pageName?: string; error?: string }> {
  const fetcher = params.fetcher ?? fetch;
  const pageId = params.pageId.trim();
  const token = params.accessToken.trim();
  if (!pageId || !token) {
    return { ok: false, error: "Thiếu Page ID hoặc Page Access Token." };
  }

  try {
    const url = new URL(`${FB_GRAPH_BASE}/${encodeURIComponent(pageId)}`);
    url.searchParams.set("fields", "id,name");
    url.searchParams.set("access_token", token);

    const res = await fetcher(url.toString(), {
      method: "GET",
      signal: AbortSignal.timeout(10000),
    });
    const data = (await res.json().catch(() => ({}))) as {
      id?: string;
      name?: string;
      error?: { message?: string; code?: number };
    };

    if (!res.ok || data.error) {
      return {
        ok: false,
        error: data.error?.message || `Facebook trả lỗi HTTP ${res.status}`,
      };
    }

    return {
      ok: true,
      pageName: String(data.name || pageId),
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Không kết nối được Facebook Graph API.",
    };
  }
}

function isTelegramCdnImage(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return (
      host.endsWith("telesco.pe") ||
      host.endsWith("cdn-telegram.org") ||
      host.endsWith("telegram.org")
    );
  } catch {
    return false;
  }
}

function inferFbImageMimeAndExt(
  contentTypeHeader: string | null,
  url: string
): { mime: string; ext: string } | null {
  const ct = (contentTypeHeader || "").split(";")[0]?.trim().toLowerCase() || "";
  if (ct === "image/jpeg" || ct === "image/jpg") return { mime: "image/jpeg", ext: "jpg" };
  if (ct === "image/png") return { mime: "image/png", ext: "png" };
  if (ct === "image/webp") return { mime: "image/webp", ext: "webp" };
  const cleanPath = url.split("?")[0]?.toLowerCase() || "";
  if (cleanPath.endsWith(".png")) return { mime: "image/png", ext: "png" };
  if (cleanPath.endsWith(".webp")) return { mime: "image/webp", ext: "webp" };
  if (cleanPath.endsWith(".jpg") || cleanPath.endsWith(".jpeg")) {
    return { mime: "image/jpeg", ext: "jpg" };
  }
  return null;
}

export async function fetchLiveVoucherBundleForFacebook(
  recentImageUrls: string[] = []
): Promise<{ highlights: LiveVoucherHighlight[]; imageUrl: string | null }> {
  try {
    const feed = await queryLiveVouchers({
      category: "all",
      limit: 20,
      skipBackgroundSync: true,
    });
    const picks: LiveVoucherHighlight[] = [];
    const voucherImages: string[] = [];
    const fallbackDealImages: string[] = [];

    for (const item of feed.items || []) {
      const hasImg = Boolean(item.imageUrl && isSafeHttpUrl(item.imageUrl));
      if (item.category === "deal") {
        if (hasImg && item.imageUrl) fallbackDealImages.push(item.imageUrl);
        continue;
      }
      if (hasImg && item.imageUrl) {
        voucherImages.push(item.imageUrl);
      }
      if (picks.length < 4 && item.title && item.title.length >= 8) {
        picks.push({
          title: item.title.replace(/^[^\p{L}\p{N}]+/u, "").trim(),
          codes: Array.isArray(item.codes) ? item.codes : [],
        });
      }
    }

    const recentSet = new Set(recentImageUrls.filter(Boolean));
    const allLiveImages = [...voucherImages, ...fallbackDealImages];
    // Prefer a fresh live voucher image that hasn't just been posted
    const freshImage =
      allLiveImages.find((u) => !recentSet.has(u)) || allLiveImages[0] || null;

    return { highlights: picks, imageUrl: freshImage };
  } catch {
    return { highlights: [], imageUrl: null };
  }
}

export function pickNextFacebookImage(
  settings: Pick<FacebookAutoPostSettings, "imageUrls" | "history">
): string | null {
  const images = settings.imageUrls.filter((u) => isSafeHttpUrl(u));
  if (images.length === 0) return null;
  if (images.length === 1) return images[0];

  const recentSuccess = (settings.history || []).filter((h) => h.status === "success");
  const lastImageUrl = recentSuccess.find((h) => typeof h.imageUrl === "string" && h.imageUrl)?.imageUrl;
  if (lastImageUrl) {
    const lastIdx = images.indexOf(lastImageUrl);
    if (lastIdx >= 0) {
      return images[(lastIdx + 1) % images.length];
    }
  }
  return images[recentSuccess.length % images.length];
}

async function publishFacebookPhotoByUrl(params: {
  pageId: string;
  accessToken: string;
  imageUrl: string;
  caption: string;
  fetcher: typeof fetch;
}): Promise<{ ok: boolean; postId?: string; error?: string }> {
  const form = new URLSearchParams();
  form.set("url", params.imageUrl);
  form.set("caption", params.caption);
  form.set("published", "true");
  form.set("access_token", params.accessToken);
  const res = await params.fetcher(
    `${FB_GRAPH_BASE}/${encodeURIComponent(params.pageId)}/photos`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
      signal: AbortSignal.timeout(20000),
    }
  );
  const data = (await res.json().catch(() => ({}))) as {
    id?: string;
    post_id?: string;
    error?: { message?: string };
  };
  if (!res.ok || data.error || (!data.post_id && !data.id)) {
    return {
      ok: false,
      error: data.error?.message || `Đăng ảnh thất bại (HTTP ${res.status})`,
    };
  }
  return { ok: true, postId: String(data.post_id || data.id) };
}

async function publishFacebookPhotoByMultipart(params: {
  pageId: string;
  accessToken: string;
  imageUrl: string;
  caption: string;
  fetcher: typeof fetch;
}): Promise<{ ok: boolean; postId?: string; error?: string }> {
  try {
    const imgRes = await params.fetcher(params.imageUrl, {
      method: "GET",
      signal: AbortSignal.timeout(10000),
    });
    if (!imgRes.ok) {
      return { ok: false, error: `Tải ảnh mã thất bại (HTTP ${imgRes.status})` };
    }
    const imgType = inferFbImageMimeAndExt(imgRes.headers.get("content-type"), params.imageUrl);
    if (!imgType) {
      return { ok: false, error: "Định dạng ảnh không hỗ trợ (chỉ JPEG/PNG/WebP)." };
    }
    const buf = await imgRes.arrayBuffer();
    if (buf.byteLength === 0 || buf.byteLength > 9 * 1024 * 1024) {
      return { ok: false, error: "Dung lượng ảnh vượt quá giới hạn Facebook." };
    }

    const form = new FormData();
    form.append("source", new Blob([buf], { type: imgType.mime }), `voucher.${imgType.ext}`);
    form.append("caption", params.caption);
    form.append("published", "true");
    form.append("access_token", params.accessToken);

    const res = await params.fetcher(
      `${FB_GRAPH_BASE}/${encodeURIComponent(params.pageId)}/photos`,
      {
        method: "POST",
        body: form,
        signal: AbortSignal.timeout(25000),
      }
    );
    const data = (await res.json().catch(() => ({}))) as {
      id?: string;
      post_id?: string;
      error?: { message?: string };
    };
    if (!res.ok || data.error || (!data.post_id && !data.id)) {
      return {
        ok: false,
        error: data.error?.message || `Upload ảnh Facebook thất bại (HTTP ${res.status})`,
      };
    }
    return { ok: true, postId: String(data.post_id || data.id) };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Upload ảnh lên Facebook thất bại.",
    };
  }
}

async function publishFacebookPhotoSmart(params: {
  pageId: string;
  accessToken: string;
  imageUrl: string;
  caption: string;
  fetcher: typeof fetch;
}): Promise<{ ok: boolean; postId?: string; error?: string }> {
  // Telegram CDN URLs can be blocked/expired when Meta crawls them directly -> upload binary directly
  if (isTelegramCdnImage(params.imageUrl)) {
    const mp = await publishFacebookPhotoByMultipart(params);
    if (mp.ok) return mp;
    return publishFacebookPhotoByUrl(params);
  }
  const byUrl = await publishFacebookPhotoByUrl(params);
  if (byUrl.ok) return byUrl;
  return publishFacebookPhotoByMultipart(params);
}

async function publishFacebookViaWebhook(params: {
  webhookUrl: string;
  pageId: string;
  pageName: string;
  slotKey: string;
  caption: string;
  firstComment: string;
  imageUrl: string | null;
  linkPlacement: FacebookLinkPlacement;
  generatedBy: "ai" | "template";
  nowMs: number;
  fetcher: typeof fetch;
}): Promise<{
  ok: boolean;
  postId?: string;
  commentId?: string | null;
  permalinkUrl?: string;
  error?: string;
}> {
  if (!isSafeHttpUrl(params.webhookUrl)) {
    return { ok: false, error: "Webhook URL không hợp lệ (cần dùng https://)." };
  }

  try {
    const payload = {
      source: "dealhoan",
      slotKey: params.slotKey,
      pageId: params.pageId || "",
      pageName: params.pageName || "",
      caption: params.caption,
      firstComment: params.firstComment || "",
      hasFirstComment: Boolean(params.firstComment && params.firstComment.trim()),
      imageUrl: params.imageUrl || "",
      hasImage: Boolean(params.imageUrl),
      linkPlacement: params.linkPlacement,
      generatedBy: params.generatedBy,
      postedAt: new Date(params.nowMs).toISOString(),
    };

    const res = await params.fetcher(params.webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(30000),
    });

    const rawText = await res.text().catch(() => "");
    let parsed: Record<string, unknown> | null = null;
    if (rawText.trim().startsWith("{")) {
      try {
        const json = JSON.parse(rawText) as unknown;
        if (json && typeof json === "object") {
          parsed = json as Record<string, unknown>;
        }
      } catch {}
    }

    if (!res.ok) {
      const errDetail =
        (parsed && typeof parsed.error === "string" && parsed.error) ||
        rawText.trim().slice(0, 200) ||
        `HTTP ${res.status}`;
      return { ok: false, error: `Make Webhook lỗi (${errDetail})` };
    }

    if (parsed && (parsed.success === false || typeof parsed.error === "string")) {
      return {
        ok: false,
        error:
          (typeof parsed.error === "string" && parsed.error) ||
          "Make Webhook trả về trạng thái thất bại.",
      };
    }

    const remotePostId =
      (parsed && typeof parsed.postId === "string" && parsed.postId.trim()) ||
      (parsed && typeof parsed.post_id === "string" && parsed.post_id.trim()) ||
      (parsed && typeof parsed.id === "string" && parsed.id.trim()) ||
      "";
    const remoteCommentId =
      (parsed && typeof parsed.commentId === "string" && parsed.commentId.trim()) ||
      (parsed && typeof parsed.comment_id === "string" && parsed.comment_id.trim()) ||
      null;
    const remotePermalink =
      (parsed && typeof parsed.permalinkUrl === "string" && isSafeHttpUrl(parsed.permalinkUrl)
        ? parsed.permalinkUrl.trim()
        : "") ||
      (parsed && typeof parsed.permalink_url === "string" && isSafeHttpUrl(parsed.permalink_url)
        ? parsed.permalink_url.trim()
        : "") ||
      (remotePostId
        ? `https://www.facebook.com/${remotePostId}`
        : params.pageId
          ? `https://www.facebook.com/${params.pageId}`
          : "");

    return {
      ok: true,
      postId: remotePostId || `make_${params.nowMs}`,
      commentId: remoteCommentId,
      permalinkUrl: remotePermalink,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Gọi Make Webhook thất bại.",
    };
  }
}

export async function publishFacebookVoucherPost(params: {
  settings: FacebookAutoPostSettings;
  slotKey?: string;
  actorType?: "admin" | "cron";
  actorId?: string;
  fetcher?: typeof fetch;
  aiFetcher?: typeof fetch;
  nowMs?: number;
}): Promise<{
  success: boolean;
  postId?: string;
  commentId?: string | null;
  permalinkUrl?: string;
  imageUrl?: string | null;
  caption?: string;
  firstComment?: string;
  generatedBy?: "ai" | "template";
  error?: string;
  updatedSettings?: FacebookAutoPostSettings;
}> {
  const fetcher = params.fetcher ?? fetch;
  const settings = params.settings;
  const nowMs = params.nowMs ?? Date.now();
  const { slotKey: defaultSlotKey } = getVietnamSlotKey(nowMs);
  const slotKey = params.slotKey || defaultSlotKey;
  const isWebhookMode = settings.publishMode === "make_webhook";

  if (isWebhookMode) {
    if (!isSafeHttpUrl(settings.webhookUrl)) {
      return { success: false, error: "Chưa cấu hình Make Webhook URL hợp lệ (https://...)." };
    }
  } else if (!settings.pageId || !settings.accessToken) {
    return { success: false, error: "Chưa cấu hình Page ID và Page Access Token." };
  }

  const recentPostedImages = (settings.history || [])
    .filter((h) => h.status === "success" && typeof h.imageUrl === "string" && h.imageUrl)
    .slice(0, 3)
    .map((h) => h.imageUrl as string);

  const shouldFetchLive =
    settings.includeLiveVouchers || settings.useLiveVoucherImage !== false;
  const liveBundle = shouldFetchLive
    ? await fetchLiveVoucherBundleForFacebook(recentPostedImages)
    : { highlights: [], imageUrl: null };

  const liveHighlights = settings.includeLiveVouchers ? liveBundle.highlights : [];
  const { caption, firstComment, generatedBy } = await generateFacebookPostWithAi(settings, {
    nowMs,
    liveHighlights,
    fetcher: params.aiFetcher ?? params.fetcher,
  });

  const useLiveImg = settings.useLiveVoucherImage !== false;
  const liveImage = useLiveImg ? liveBundle.imageUrl : null;
  const staticFallbackImage = useLiveImg ? null : pickNextFacebookImage(settings);
  const candidateImages = Array.from(
    new Set([liveImage, staticFallbackImage].filter((u): u is string => Boolean(u)))
  );

  let selectedImage: string | null = null;
  let postId = "";
  let commentId: string | null = null;
  let permalinkUrl = "";

  try {
    if (isWebhookMode) {
      selectedImage = candidateImages[0] || null;
      const whRes = await publishFacebookViaWebhook({
        webhookUrl: settings.webhookUrl,
        pageId: settings.pageId,
        pageName: settings.pageName,
        slotKey,
        caption,
        firstComment,
        imageUrl: selectedImage,
        linkPlacement: settings.linkPlacement,
        generatedBy,
        nowMs,
        fetcher,
      });
      if (!whRes.ok || !whRes.postId) {
        throw new Error(whRes.error || "Gửi bài qua Make Webhook thất bại.");
      }
      postId = whRes.postId;
      commentId = whRes.commentId ?? null;
      permalinkUrl = whRes.permalinkUrl || "";
    } else {
      let lastPhotoError: string | null = null;
      for (const imgUrl of candidateImages) {
        const photoRes = await publishFacebookPhotoSmart({
          pageId: settings.pageId,
          accessToken: settings.accessToken,
          imageUrl: imgUrl,
          caption,
          fetcher,
        });
        if (photoRes.ok && photoRes.postId) {
          postId = photoRes.postId;
          selectedImage = imgUrl;
          break;
        }
        lastPhotoError = photoRes.error || "Đăng ảnh thất bại";
        console.warn("[facebook-autopost] photo publish attempt failed:", lastPhotoError);
      }

      if (!postId) {
        // Fallback to text feed post if no image is configured or all candidate images failed
        if (candidateImages.length > 0 && !liveImage) {
          // Only static image was attempted and failed -> throw the real Graph API error
          throw new Error(lastPhotoError || "Đăng ảnh Facebook thất bại.");
        }
        const form = new URLSearchParams();
        form.set("message", caption);
        form.set("access_token", settings.accessToken);
        const res = await fetcher(`${FB_GRAPH_BASE}/${encodeURIComponent(settings.pageId)}/feed`, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: form.toString(),
          signal: AbortSignal.timeout(15000),
        });
        const data = (await res.json().catch(() => ({}))) as {
          id?: string;
          error?: { message?: string };
        };
        if (!res.ok || data.error || !data.id) {
          throw new Error(data.error?.message || `Đăng bài thất bại (HTTP ${res.status})`);
        }
        postId = String(data.id);
        selectedImage = null;
      }

      // Thả bình luận đầu tiên chứa link (nếu chọn chế độ bình luận 1)
      if (firstComment && postId) {
        const cForm = new URLSearchParams();
        cForm.set("message", firstComment);
        cForm.set("access_token", settings.accessToken);
        const cRes = await fetcher(`${FB_GRAPH_BASE}/${encodeURIComponent(postId)}/comments`, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: cForm.toString(),
          signal: AbortSignal.timeout(15000),
        });
        const cData = (await cRes.json().catch(() => ({}))) as {
          id?: string;
          error?: { message?: string };
        };
        if (cRes.ok && cData.id) {
          commentId = String(cData.id);
        } else if (cData.error?.message) {
          console.warn("[facebook-autopost] first comment warning:", cData.error.message);
        }
      }

      permalinkUrl = `https://www.facebook.com/${postId}`;
    }

    const postedAt = new Date(nowMs).toISOString();
    const historyItem: FacebookPostHistoryItem = {
      id: `${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
      slotKey,
      postId,
      commentId,
      permalinkUrl,
      captionPreview: caption.split("\n")[0]?.slice(0, 90) || "Bài săn mã Shopee",
      imageUrl: selectedImage,
      generatedBy,
      postedAt,
      status: "success",
      error: null,
    };

    const updatedSettings = await saveFacebookAutoPostSettings(
      {
        lastPostedSlotKey: slotKey,
        lastPostedAt: postedAt,
        history: [historyItem, ...settings.history].slice(0, 15),
      },
      params.actorId || params.actorType || "system"
    );

    void logAuditEvent({
      category: "system",
      action: "facebook_autopost_published",
      status: "success",
      actorType: params.actorType || "cron",
      actorId: params.actorId || "facebook_autopost",
      targetType: "facebook_page",
      targetId: settings.pageId || (isWebhookMode ? "make_webhook" : ""),
      summary: `Đã đăng bài săn mã lên Facebook Page (${settings.pageName || settings.pageId || "Make Webhook"})`,
      metadata: {
        slotKey,
        publishMode: settings.publishMode,
        postId,
        commentId,
        imageCount: selectedImage ? 1 : 0,
        imageUrl: selectedImage,
        linkPlacement: settings.linkPlacement,
        generatedBy,
      },
    });

    return {
      success: true,
      postId,
      commentId,
      permalinkUrl,
      imageUrl: selectedImage,
      caption,
      firstComment,
      generatedBy,
      updatedSettings,
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : "Đăng bài Facebook thất bại.";
    const failedItem: FacebookPostHistoryItem = {
      id: `${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
      slotKey,
      postId: "",
      commentId: null,
      permalinkUrl: "",
      captionPreview: caption.split("\n")[0]?.slice(0, 90) || "Bài săn mã Shopee",
      postedAt: new Date(nowMs).toISOString(),
      status: "failed",
      error: errMsg,
    };
    const updatedSettings = await saveFacebookAutoPostSettings(
      {
        history: [failedItem, ...settings.history].slice(0, 15),
      },
      params.actorId || params.actorType || "system"
    ).catch(() => settings);

    void logAuditEvent({
      category: "system",
      action: "facebook_autopost_failed",
      level: "error",
      status: "failed",
      actorType: params.actorType || "cron",
      actorId: params.actorId || "facebook_autopost",
      targetType: "facebook_page",
      targetId: settings.pageId,
      summary: "Tự động đăng bài Facebook thất bại",
      errorMessage: errMsg,
      metadata: { slotKey },
    });

    return {
      success: false,
      error: errMsg,
      caption,
      firstComment,
      updatedSettings,
    };
  }
}
