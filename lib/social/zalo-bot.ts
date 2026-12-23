import crypto from "crypto";
import { getSupabaseServiceClient } from "@/lib/supabase/service";
import { getVietnamNowParts } from "@/lib/deals/flash-deals-shared";
import { queryLiveVouchers } from "@/lib/deals/live-vouchers-store";
import type { LiveVoucherPost } from "@/lib/deals/telegram-vouchers";
import { logAuditEvent } from "@/lib/audit/logger";
import {
  DEFAULT_FACEBOOK_LINKS,
  getFacebookAutoPostSettings,
  getVietnamSlotKey,
  isSafeHttpUrl,
  maskSecretToken,
  type FacebookVoucherLink,
  type LiveVoucherHighlight,
} from "@/lib/social/facebook-autopost";

export interface ZaloKnownChat {
  id: string;
  chatType: "GROUP" | "PRIVATE" | string;
  lastSender?: string;
  lastText?: string;
  lastSeenAt: string;
}

export interface ZaloBotHistoryItem {
  id: string;
  mode: "schedule" | "live" | "manual";
  slotKey?: string;
  messageId?: string | null;
  chatId: string;
  preview: string;
  imageUrl?: string | null;
  sentAt: string;
  status: "success" | "failed";
  error?: string | null;
}

export interface ZaloBotSettings {
  enabled: boolean;
  botToken: string;
  botName: string;
  botInviteUrl: string;
  groupUrl: string;
  chatId: string;
  webhookSecret: string;
  webhookConfigured: boolean;
  knownChats: ZaloKnownChat[];
  scheduleHours: number[];
  enableLiveAlerts: boolean;
  liveAlertCooldownMinutes: number;
  includeLiveVouchers: boolean;
  includePhoto: boolean;
  links: FacebookVoucherLink[];
  dealhoanUrl: string;
  lastSentSlotKey: string | null;
  lastSentAt: string | null;
  lastLiveAlertAt: string | null;
  lastAlertedVoucherIds: string[];
  history: ZaloBotHistoryItem[];
  updatedAt?: string;
  updatedBy?: string;
}

export interface PublicZaloBotSettings extends Omit<ZaloBotSettings, "botToken"> {
  hasBotToken: boolean;
  tokenMasked: string;
}

const SETTINGS_ROW_ID = "zalo_bot_autopost";
const ZALO_BOT_API_BASE = "https://bot-api.zaloplatforms.com";
const DEFAULT_WEBHOOK_URL = "https://www.dealhoan.com/api/webhooks/zalo-bot";
const MAX_ZALO_TEXT_LENGTH = 1950;

export function generateWebhookSecret(): string {
  return `dhz_${crypto.randomBytes(16).toString("hex")}`;
}

export const DEFAULT_ZALO_BOT_SETTINGS: ZaloBotSettings = {
  enabled: false,
  botToken: "",
  botName: "Bot Deal Hoàn",
  botInviteUrl: "https://bot.zaloplatforms.com/groups/invite/bot.bxgdwGfa",
  groupUrl: "https://zalo.me/g/gzjut5jvp7bwjs3dtkmj",
  chatId: "",
  webhookSecret: "",
  webhookConfigured: false,
  knownChats: [],
  scheduleHours: [8, 11, 14, 19, 22],
  enableLiveAlerts: true,
  liveAlertCooldownMinutes: 30,
  includeLiveVouchers: true,
  includePhoto: true,
  links: DEFAULT_FACEBOOK_LINKS.map((l) => ({ ...l })),
  dealhoanUrl: "https://dealhoan.com/ma-giam-gia",
  lastSentSlotKey: null,
  lastSentAt: null,
  lastLiveAlertAt: null,
  lastAlertedVoucherIds: [],
  history: [],
};

export function getCanonicalZaloWebhookUrl(): string {
  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://www.dealhoan.com")
    .trim()
    .replace(/\/+$/, "");
  if (isSafeHttpUrl(siteUrl)) {
    return `${siteUrl}/api/webhooks/zalo-bot`;
  }
  return DEFAULT_WEBHOOK_URL;
}

export function toPublicZaloBotSettings(settings: ZaloBotSettings): PublicZaloBotSettings {
  const { botToken, ...rest } = settings;
  return {
    ...rest,
    hasBotToken: Boolean(botToken && botToken.trim()),
    tokenMasked: maskSecretToken(botToken),
  };
}

export function normalizeZaloBotSettings(
  raw?: Partial<ZaloBotSettings> | null,
  existing?: ZaloBotSettings | null
): ZaloBotSettings {
  const base = existing || DEFAULT_ZALO_BOT_SETTINGS;
  if (!raw || typeof raw !== "object") {
    return {
      ...base,
      knownChats: base.knownChats.map((c) => ({ ...c })),
      scheduleHours: [...base.scheduleHours],
      links: base.links.map((l) => ({ ...l })),
      lastAlertedVoucherIds: [...base.lastAlertedVoucherIds],
      history: base.history.map((h) => ({ ...h })),
    };
  }

  const incomingToken = typeof raw.botToken === "string" ? raw.botToken.trim() : "";
  const botToken = incomingToken ? incomingToken.slice(0, 400) : base.botToken;

  const botName =
    typeof raw.botName === "string" && raw.botName.trim()
      ? raw.botName.trim().slice(0, 120)
      : base.botName;

  const botInviteUrl =
    typeof raw.botInviteUrl === "string" && isSafeHttpUrl(raw.botInviteUrl.trim())
      ? raw.botInviteUrl.trim()
      : base.botInviteUrl;

  const groupUrl =
    typeof raw.groupUrl === "string" && isSafeHttpUrl(raw.groupUrl.trim())
      ? raw.groupUrl.trim()
      : base.groupUrl;

  const chatId =
    typeof raw.chatId === "string"
      ? raw.chatId.trim().replace(/[^\w.:-]/g, "").slice(0, 140)
      : base.chatId;

  const incomingSecret =
    typeof raw.webhookSecret === "string"
      ? raw.webhookSecret.trim().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 128)
      : "";
  const webhookSecret =
    incomingSecret.length >= 8
      ? incomingSecret
      : base.webhookSecret && base.webhookSecret.length >= 8
        ? base.webhookSecret
        : generateWebhookSecret();

  const knownChats: ZaloKnownChat[] = Array.isArray(raw.knownChats)
    ? raw.knownChats
        .filter((item): item is ZaloKnownChat => Boolean(item && typeof item === "object" && item.id))
        .map((item) => ({
          id: String(item.id).trim().replace(/[^\w.:-]/g, "").slice(0, 140),
          chatType: String(item.chatType || "UNKNOWN").trim().toUpperCase().slice(0, 32),
          lastSender: item.lastSender ? String(item.lastSender).trim().slice(0, 80) : undefined,
          lastText: item.lastText ? String(item.lastText).trim().slice(0, 120) : undefined,
          lastSeenAt:
            typeof item.lastSeenAt === "string" && item.lastSeenAt
              ? item.lastSeenAt
              : new Date().toISOString(),
        }))
        .filter((item) => Boolean(item.id))
        .slice(0, 10)
    : base.knownChats.map((c) => ({ ...c }));

  const scheduleHours = Array.isArray(raw.scheduleHours)
    ? Array.from(
        new Set(
          raw.scheduleHours
            .map((h) => Math.floor(Number(h)))
            .filter((h) => Number.isFinite(h) && h >= 0 && h <= 23)
        )
      )
        .sort((a, b) => a - b)
        .slice(0, 12)
    : [...base.scheduleHours];

  const rawCooldown = Number(raw.liveAlertCooldownMinutes);
  const liveAlertCooldownMinutes = Number.isFinite(rawCooldown)
    ? Math.max(10, Math.min(180, Math.floor(rawCooldown)))
    : base.liveAlertCooldownMinutes;

  const links: FacebookVoucherLink[] = Array.isArray(raw.links)
    ? raw.links
        .filter((item): item is FacebookVoucherLink => Boolean(item && typeof item === "object"))
        .map((item, idx) => ({
          id:
            typeof item.id === "string" && item.id.trim()
              ? item.id.trim().slice(0, 60)
              : `zalo-link-${idx + 1}`,
          label: String(item.label || "").trim().slice(0, 80) || `Link ${idx + 1}`,
          url: String(item.url || "").trim(),
          enabled: item.enabled !== false,
        }))
        .filter((item) => isSafeHttpUrl(item.url))
        .slice(0, 12)
    : base.links.map((l) => ({ ...l }));

  const dealhoanUrl =
    typeof raw.dealhoanUrl === "string" && isSafeHttpUrl(raw.dealhoanUrl.trim())
      ? raw.dealhoanUrl.trim()
      : base.dealhoanUrl;

  const lastAlertedVoucherIds = Array.isArray(raw.lastAlertedVoucherIds)
    ? Array.from(
        new Set(
          raw.lastAlertedVoucherIds
            .map((id) => String(id || "").trim())
            .filter(Boolean)
        )
      ).slice(0, 60)
    : [...base.lastAlertedVoucherIds];

  const history: ZaloBotHistoryItem[] = Array.isArray(raw.history)
    ? raw.history.slice(0, 15)
    : base.history.map((h) => ({ ...h }));

  return {
    enabled: typeof raw.enabled === "boolean" ? raw.enabled : base.enabled,
    botToken,
    botName,
    botInviteUrl,
    groupUrl,
    chatId,
    webhookSecret,
    webhookConfigured:
      typeof raw.webhookConfigured === "boolean"
        ? raw.webhookConfigured
        : base.webhookConfigured,
    knownChats,
    scheduleHours: scheduleHours.length > 0 ? scheduleHours : [8, 11, 14, 19, 22],
    enableLiveAlerts:
      typeof raw.enableLiveAlerts === "boolean"
        ? raw.enableLiveAlerts
        : base.enableLiveAlerts,
    liveAlertCooldownMinutes,
    includeLiveVouchers:
      typeof raw.includeLiveVouchers === "boolean"
        ? raw.includeLiveVouchers
        : base.includeLiveVouchers,
    includePhoto:
      typeof raw.includePhoto === "boolean" ? raw.includePhoto : base.includePhoto,
    links,
    dealhoanUrl,
    lastSentSlotKey:
      raw.lastSentSlotKey !== undefined ? raw.lastSentSlotKey : base.lastSentSlotKey,
    lastSentAt: raw.lastSentAt !== undefined ? raw.lastSentAt : base.lastSentAt,
    lastLiveAlertAt:
      raw.lastLiveAlertAt !== undefined ? raw.lastLiveAlertAt : base.lastLiveAlertAt,
    lastAlertedVoucherIds,
    history,
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : base.updatedAt,
    updatedBy: typeof raw.updatedBy === "string" ? raw.updatedBy : base.updatedBy,
  };
}

export async function getZaloBotSettings(): Promise<ZaloBotSettings> {
  const db = getSupabaseServiceClient();
  if (!db) return normalizeZaloBotSettings({});
  try {
    const { data, error } = await db
      .from("app_settings")
      .select("settings, updated_at, updated_by")
      .eq("id", SETTINGS_ROW_ID)
      .maybeSingle();
    if (!error && data?.settings) {
      const raw = data.settings as Partial<ZaloBotSettings>;
      return normalizeZaloBotSettings({
        ...raw,
        updatedAt: data.updated_at || raw.updatedAt,
        updatedBy: data.updated_by || raw.updatedBy,
      });
    }
  } catch (err) {
    console.warn("[zalo-bot] read settings failed:", err);
  }
  return normalizeZaloBotSettings({});
}

export async function saveZaloBotSettings(
  patch: Partial<ZaloBotSettings>,
  updatedBy = "admin"
): Promise<ZaloBotSettings> {
  const current = await getZaloBotSettings();
  const next = normalizeZaloBotSettings(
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
      throw new Error(`Không lưu được cấu hình Zalo Bot: ${error.message}`);
    }
  }

  return next;
}

export function mergeKnownChats(
  existing: ZaloKnownChat[],
  incoming: ZaloKnownChat[]
): ZaloKnownChat[] {
  const byId = new Map<string, ZaloKnownChat>();
  for (const item of [...incoming, ...existing]) {
    if (!item.id) continue;
    const prev = byId.get(item.id);
    if (!prev) {
      byId.set(item.id, item);
    } else {
      const prevTs = Date.parse(prev.lastSeenAt) || 0;
      const curTs = Date.parse(item.lastSeenAt) || 0;
      if (curTs > prevTs) {
        byId.set(item.id, { ...prev, ...item });
      }
    }
  }
  return Array.from(byId.values())
    .sort((a, b) => {
      // Prioritize GROUP chats at top for quick admin selection
      const aGroup = a.chatType === "GROUP" ? 1 : 0;
      const bGroup = b.chatType === "GROUP" ? 1 : 0;
      if (aGroup !== bGroup) return bGroup - aGroup;
      return (Date.parse(b.lastSeenAt) || 0) - (Date.parse(a.lastSeenAt) || 0);
    })
    .slice(0, 10);
}

// ---------------------------------------------------------------------------
// Zalo Bot Platform HTTP API Client
// ---------------------------------------------------------------------------

interface ZaloApiResponse<T = Record<string, unknown>> {
  ok?: boolean;
  result?: T;
  description?: string;
  error_code?: number;
  message?: string;
}

function buildZaloEndpoint(token: string, method: string): string {
  const cleanToken = token.trim();
  return `${ZALO_BOT_API_BASE}/bot${encodeURIComponent(cleanToken)}/${method}`;
}

async function callZaloBotApi<T = Record<string, unknown>>(params: {
  botToken: string;
  method: string;
  body?: Record<string, unknown>;
  timeoutMs?: number;
  fetcher?: typeof fetch;
}): Promise<{ ok: boolean; result?: T; error?: string; status?: number }> {
  const token = params.botToken.trim();
  if (!token) {
    return { ok: false, error: "Chưa nhập Bot Token." };
  }
  const fetcher = params.fetcher ?? fetch;
  try {
    const res = await fetcher(buildZaloEndpoint(token, params.method), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(params.body ?? {}),
      signal: AbortSignal.timeout(params.timeoutMs ?? 12000),
    });
    const data = (await res.json().catch(() => ({}))) as ZaloApiResponse<T>;
    if (!res.ok || data.ok === false) {
      return {
        ok: false,
        status: res.status,
        error:
          data.description ||
          data.message ||
          `Zalo Bot API trả lỗi HTTP ${res.status}`,
      };
    }
    return {
      ok: true,
      status: res.status,
      result: data.result,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Không kết nối được Zalo Bot API.",
    };
  }
}

export async function verifyZaloBotToken(params: {
  botToken: string;
  fetcher?: typeof fetch;
}): Promise<{ ok: boolean; botId?: string; botName?: string; error?: string }> {
  const res = await callZaloBotApi<Record<string, unknown>>({
    botToken: params.botToken,
    method: "getMe",
    fetcher: params.fetcher,
    timeoutMs: 10000,
  });
  if (!res.ok) {
    return { ok: false, error: res.error || "Bot Token không hợp lệ." };
  }
  const info = res.result || {};
  const botId = typeof info.id === "string" ? info.id : undefined;
  const botName = String(
    info.display_name ||
      info.account_name ||
      info.bot_name ||
      info.name ||
      info.username ||
      "Bot Deal Hoàn"
  ).trim();
  return { ok: true, botId, botName };
}

export async function registerZaloBotWebhook(params: {
  botToken: string;
  url: string;
  secretToken: string;
  fetcher?: typeof fetch;
}): Promise<{ ok: boolean; error?: string }> {
  if (!isSafeHttpUrl(params.url)) {
    return { ok: false, error: "Webhook URL phải là đường dẫn HTTPS hợp lệ." };
  }
  if (!params.secretToken || params.secretToken.length < 8) {
    return { ok: false, error: "Secret Token phải dài tối thiểu 8 ký tự." };
  }
  const res = await callZaloBotApi({
    botToken: params.botToken,
    method: "setWebhook",
    body: {
      url: params.url.trim(),
      secret_token: params.secretToken.trim(),
    },
    fetcher: params.fetcher,
    timeoutMs: 10000,
  });
  return res.ok ? { ok: true } : { ok: false, error: res.error };
}

export async function deleteZaloBotWebhook(params: {
  botToken: string;
  fetcher?: typeof fetch;
}): Promise<{ ok: boolean; error?: string }> {
  const res = await callZaloBotApi({
    botToken: params.botToken,
    method: "deleteWebhook",
    fetcher: params.fetcher,
    timeoutMs: 10000,
  });
  return res.ok ? { ok: true } : { ok: false, error: res.error };
}

export interface ParsedZaloIncomingMessage {
  eventName: string;
  chatId: string;
  chatType: string;
  senderId?: string;
  senderName?: string;
  text: string;
  dateIso: string;
}

export function extractZaloIncomingMessages(payload: unknown): ParsedZaloIncomingMessage[] {
  if (!payload || typeof payload !== "object") return [];
  const root = payload as Record<string, unknown>;

  const candidates: Array<Record<string, unknown>> = [];
  if (Array.isArray(root.result)) {
    for (const item of root.result) {
      if (item && typeof item === "object") candidates.push(item as Record<string, unknown>);
    }
  } else if (root.result && typeof root.result === "object") {
    candidates.push(root.result as Record<string, unknown>);
  } else {
    candidates.push(root);
  }

  const parsed: ParsedZaloIncomingMessage[] = [];
  for (const ev of candidates) {
    const msg =
      ev.message && typeof ev.message === "object"
        ? (ev.message as Record<string, unknown>)
        : ev;
    const chat =
      msg.chat && typeof msg.chat === "object"
        ? (msg.chat as Record<string, unknown>)
        : null;
    const from =
      msg.from && typeof msg.from === "object"
        ? (msg.from as Record<string, unknown>)
        : null;

    const rawChatId =
      (chat && typeof chat.id === "string" && chat.id) ||
      (typeof msg.chat_id === "string" && msg.chat_id) ||
      (from && typeof from.id === "string" && from.id) ||
      "";
    const chatId = rawChatId.trim();
    if (!chatId) continue;

    const rawChatType =
      (chat && typeof chat.chat_type === "string" && chat.chat_type) ||
      (chat && typeof chat.type === "string" && chat.type) ||
      "UNKNOWN";
    const chatType = rawChatType.trim().toUpperCase();

    const dateMs =
      typeof msg.date === "number" && Number.isFinite(msg.date)
        ? msg.date > 1e12
          ? msg.date
          : msg.date * 1000
        : Date.now();

    parsed.push({
      eventName:
        typeof ev.event_name === "string" ? ev.event_name : "message.received",
      chatId,
      chatType,
      senderId: from && typeof from.id === "string" ? from.id : undefined,
      senderName:
        from && typeof from.display_name === "string"
          ? from.display_name
          : from && typeof from.name === "string"
            ? from.name
            : undefined,
      text: typeof msg.text === "string" ? msg.text.trim() : "",
      dateIso: new Date(dateMs).toISOString(),
    });
  }

  return parsed;
}

export async function pollZaloBotUpdates(params: {
  botToken: string;
  timeoutSec?: number;
  fetcher?: typeof fetch;
}): Promise<{ ok: boolean; messages: ParsedZaloIncomingMessage[]; error?: string }> {
  const timeout = Math.max(1, Math.min(10, Math.floor(params.timeoutSec ?? 2)));
  const res = await callZaloBotApi<unknown>({
    botToken: params.botToken,
    method: "getUpdates",
    body: { timeout },
    timeoutMs: (timeout + 5) * 1000,
    fetcher: params.fetcher,
  });

  if (!res.ok) {
    return { ok: false, messages: [], error: res.error };
  }

  const messages = extractZaloIncomingMessages({ result: res.result });
  return { ok: true, messages };
}

export async function sendZaloBotMessage(params: {
  botToken: string;
  chatId: string;
  text: string;
  fetcher?: typeof fetch;
}): Promise<{ ok: boolean; messageId?: string | null; error?: string }> {
  const chatId = params.chatId.trim();
  if (!chatId) return { ok: false, error: "Chưa cấu hình Chat ID của nhóm Zalo." };

  const cleanText = params.text.trim().slice(0, MAX_ZALO_TEXT_LENGTH);
  if (!cleanText) return { ok: false, error: "Nội dung tin nhắn đang trống." };

  const res = await callZaloBotApi<{ message_id?: string }>({
    botToken: params.botToken,
    method: "sendMessage",
    body: {
      chat_id: chatId,
      text: cleanText,
    },
    fetcher: params.fetcher,
    timeoutMs: 15000,
  });

  if (!res.ok) {
    return { ok: false, error: res.error || "Gửi tin nhắn Zalo thất bại." };
  }

  return {
    ok: true,
    messageId:
      res.result && typeof res.result.message_id === "string"
        ? res.result.message_id
        : null,
  };
}

function isTelegramCdnUrl(url: string): boolean {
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

function inferImageMimeAndExt(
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

async function uploadPhotoViaMultipart(params: {
  botToken: string;
  chatId: string;
  photoUrl: string;
  caption: string;
  fetcher: typeof fetch;
}): Promise<{ ok: boolean; messageId?: string | null; error?: string }> {
  try {
    const imgRes = await params.fetcher(params.photoUrl, {
      method: "GET",
      signal: AbortSignal.timeout(10000),
    });
    if (!imgRes.ok) {
      return { ok: false, error: `Tải ảnh nguồn thất bại (HTTP ${imgRes.status})` };
    }

    const imgType = inferImageMimeAndExt(imgRes.headers.get("content-type"), params.photoUrl);
    if (!imgType) {
      return { ok: false, error: "Định dạng ảnh không được Zalo hỗ trợ (chỉ JPEG/PNG/WebP)." };
    }

    const buf = await imgRes.arrayBuffer();
    if (buf.byteLength === 0 || buf.byteLength > 9 * 1024 * 1024) {
      return { ok: false, error: "Dung lượng ảnh vượt quá giới hạn Zalo (tối đa 10MB)." };
    }

    const form = new FormData();
    form.append("chat_id", params.chatId);
    if (params.caption) {
      form.append("caption", params.caption);
    }
    form.append("photo", new Blob([buf], { type: imgType.mime }), `voucher.${imgType.ext}`);

    const res = await params.fetcher(buildZaloEndpoint(params.botToken, "sendPhoto"), {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(20000),
    });
    const data = (await res.json().catch(() => ({}))) as ZaloApiResponse<{
      message_id?: string;
    }>;

    if (!res.ok || data.ok === false) {
      return {
        ok: false,
        error: data.description || data.message || `Zalo sendPhoto multipart lỗi HTTP ${res.status}`,
      };
    }

    return {
      ok: true,
      messageId:
        data.result && typeof data.result.message_id === "string"
          ? data.result.message_id
          : null,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Upload ảnh qua Zalo sendPhoto thất bại.",
    };
  }
}

/**
 * Gửi ảnh kèm chú thích vào nhóm/chat Zalo qua `sendPhoto`.
 * - Với ảnh từ Telegram CDN (`telesco.pe` / `cdn-telegram.org`), tải về trên server rồi upload trực tiếp
 *   bằng `multipart/form-data` để tránh server Zalo tại VN không tải được ảnh Telegram.
 * - Với ảnh HTTPS công khai khác, gửi thẳng URL trước và tự retry bằng `multipart/form-data` nếu cần.
 */
export async function sendZaloBotPhoto(params: {
  botToken: string;
  chatId: string;
  photoUrl: string;
  caption?: string;
  fetcher?: typeof fetch;
}): Promise<{ ok: boolean; messageId?: string | null; error?: string }> {
  const chatId = params.chatId.trim();
  const photoUrl = params.photoUrl.trim();
  if (!chatId) return { ok: false, error: "Chưa cấu hình Chat ID của nhóm Zalo." };
  if (!isSafeHttpUrl(photoUrl)) return { ok: false, error: "URL ảnh không hợp lệ." };

  const fetcher = params.fetcher ?? fetch;
  const cleanCaption = (params.caption || "").trim().slice(0, MAX_ZALO_TEXT_LENGTH);

  // Telegram CDN hosts often fail direct fetch from VN servers — upload binary directly via multipart
  if (isTelegramCdnUrl(photoUrl)) {
    const uploaded = await uploadPhotoViaMultipart({
      botToken: params.botToken,
      chatId,
      photoUrl,
      caption: cleanCaption,
      fetcher,
    });
    if (uploaded.ok) return uploaded;
  }

  // Try direct HTTPS URL JSON payload
  const jsonRes = await callZaloBotApi<{ message_id?: string }>({
    botToken: params.botToken,
    method: "sendPhoto",
    body: {
      chat_id: chatId,
      photo: photoUrl,
      ...(cleanCaption ? { caption: cleanCaption } : {}),
    },
    fetcher,
    timeoutMs: 15000,
  });

  if (jsonRes.ok) {
    return {
      ok: true,
      messageId:
        jsonRes.result && typeof jsonRes.result.message_id === "string"
          ? jsonRes.result.message_id
          : null,
    };
  }

  // Fallback to multipart upload for non-Telegram URLs (e.g. >2MB URL limit or hotlink block)
  if (!isTelegramCdnUrl(photoUrl)) {
    const retry = await uploadPhotoViaMultipart({
      botToken: params.botToken,
      chatId,
      photoUrl,
      caption: cleanCaption,
      fetcher,
    });
    if (retry.ok) return retry;
  }

  return { ok: false, error: jsonRes.error || "Gửi ảnh Zalo thất bại." };
}

export async function sendZaloMessageWithOptionalPhoto(params: {
  botToken: string;
  chatId: string;
  text: string;
  photoUrl?: string | null;
  fetcher?: typeof fetch;
}): Promise<{
  ok: boolean;
  messageId?: string | null;
  usedPhotoUrl?: string | null;
  error?: string;
}> {
  const candidatePhoto =
    typeof params.photoUrl === "string" && isSafeHttpUrl(params.photoUrl.trim())
      ? params.photoUrl.trim()
      : null;

  if (candidatePhoto) {
    const photoRes = await sendZaloBotPhoto({
      botToken: params.botToken,
      chatId: params.chatId,
      photoUrl: candidatePhoto,
      caption: params.text,
      fetcher: params.fetcher,
    });
    if (photoRes.ok) {
      return {
        ok: true,
        messageId: photoRes.messageId || null,
        usedPhotoUrl: candidatePhoto,
      };
    }
    console.warn("[zalo-bot] sendPhoto failed, falling back to sendMessage:", photoRes.error);
  }

  const textRes = await sendZaloBotMessage({
    botToken: params.botToken,
    chatId: params.chatId,
    text: params.text,
    fetcher: params.fetcher,
  });
  return {
    ok: textRes.ok,
    messageId: textRes.messageId || null,
    usedPhotoUrl: null,
    error: textRes.error,
  };
}

// ---------------------------------------------------------------------------
// Message Builders & Scheduling Logic
// ---------------------------------------------------------------------------

function truncateAtWordBoundary(input: string, maxLen: number): string {
  const clean = input.replace(/\s+/g, " ").trim();
  if (clean.length <= maxLen) return clean;
  const sliced = clean.slice(0, maxLen);
  const lastSpace = sliced.lastIndexOf(" ");
  const cut = lastSpace >= Math.floor(maxLen * 0.6) ? sliced.slice(0, lastSpace) : sliced;
  return cut.replace(/[,.;:(\-–—]+$/, "").trim();
}

export function formatZaloVoucherLine(title: string, codes: string[]): string {
  const stripped = title
    .replace(/^[^\p{L}\p{N}]+/u, "")
    .replace(/\s*[.,\-–—|]*\s*đã\s+dùng\s+\d+%?.*$/i, "")
    .replace(/\s*\(?\s*đã\s+dùng.*$/i, "")
    .replace(/\s+/g, " ")
    .trim();

  const cleanTitle = truncateAtWordBoundary(stripped, 74);
  const primaryCode = (codes || []).find((c) => c && c.trim())?.trim() || "";
  const alreadyHasCode =
    primaryCode.length > 0 &&
    cleanTitle.toUpperCase().includes(primaryCode.toUpperCase());

  return primaryCode && !alreadyHasCode
    ? `🎟️ ${cleanTitle} (Mã: ${primaryCode})`
    : `🎟️ ${cleanTitle}`;
}

function buildZaloLinksSection(settings: ZaloBotSettings): string {
  const enabledLinks = settings.links.filter((l) => l.enabled && isSafeHttpUrl(l.url));
  const lines: string[] = enabledLinks.map((l) => `👉 ${l.label}: ${l.url}`);
  if (isSafeHttpUrl(settings.dealhoanUrl)) {
    lines.push(`🎁 Xem đủ mã & hoàn tiền mặt: ${settings.dealhoanUrl}`);
  }
  return lines.join("\n");
}

function getUpcomingSlotContext(vnHour: number, dateLabel: string, nowMs: number) {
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

  const nextSlotsShort = isNightPreview
    ? "9H · 12H · 15H · 18H · 20H"
    : vnHour < 9
      ? "9H · 12H · 15H · 18H · 20H"
      : vnHour < 12
        ? "15H · 18H · 20H"
        : vnHour < 15
          ? "18H · 20H"
          : vnHour < 18
            ? "20H · 0H"
            : "0H";

  return { isNightPreview, targetDateLabel, upcomingSlot, nextSlotsShort };
}

export function buildZaloScheduleMessage(
  settings: ZaloBotSettings,
  options?: {
    nowMs?: number;
    liveHighlights?: LiveVoucherHighlight[];
  }
): string {
  const nowMs = options?.nowMs ?? Date.now();
  const { vnHour, dateLabel } = getVietnamSlotKey(nowMs);
  const { isNightPreview, targetDateLabel, upcomingSlot, nextSlotsShort } = getUpcomingSlotContext(
    vnHour,
    dateLabel,
    nowMs
  );

  // Zalo sendPhoto caption adds visual spacing on every `\n`, so keep lines tight with ZERO `\n\n`
  const heading = isNightPreview
    ? `🔥 MÃ SHOPEE 0H (${targetDateLabel}) · Back tiếp: ${nextSlotsShort}`
    : `🔥 MÃ SHOPEE ${upcomingSlot.toUpperCase()} (${targetDateLabel}) · Tiếp: ${nextSlotsShort}`;

  const highlights = (options?.liveHighlights || [])
    .filter((h) => h.title && h.title.trim())
    .slice(0, 3);

  const lines: string[] = [heading];
  for (const h of highlights) {
    lines.push(formatZaloVoucherLine(h.title, h.codes));
  }

  const linksSection = buildZaloLinksSection(settings);
  if (linksSection) {
    lines.push(linksSection);
  }

  return lines.join("\n").trim().slice(0, MAX_ZALO_TEXT_LENGTH);
}

export function buildZaloLiveAlertMessage(
  vouchers: LiveVoucherPost[],
  settings: ZaloBotSettings,
  options?: { nowMs?: number }
): string {
  const nowMs = options?.nowMs ?? Date.now();
  const vn = getVietnamNowParts(nowMs);
  const timeLabel = `${String(vn.hour).padStart(2, "0")}:${String(vn.minute).padStart(2, "0")}`;

  const picks = vouchers.slice(0, 3);
  const lines: string[] = [`⚡ MÃ SHOPEE MỚI VỀ (${timeLabel})`];

  for (const v of picks) {
    lines.push(formatZaloVoucherLine(v.title, v.codes));
  }

  const quickSaveLink = settings.links.find((l) => l.enabled && isSafeHttpUrl(l.url));
  if (isSafeHttpUrl(settings.dealhoanUrl)) {
    lines.push(`🎁 Lưu mã & hoàn tiền mặt: ${settings.dealhoanUrl}`);
  } else if (quickSaveLink) {
    lines.push(`👉 ${quickSaveLink.label}: ${quickSaveLink.url}`);
  }

  return lines.join("\n").trim().slice(0, MAX_ZALO_TEXT_LENGTH);
}

export function shouldSendScheduledZaloDigest(
  settings: ZaloBotSettings,
  nowMs = Date.now()
): { shouldSend: boolean; reason: string; slotKey: string; vnHour: number } {
  const { slotKey, vnHour } = getVietnamSlotKey(nowMs);
  if (!settings.enabled) {
    return { shouldSend: false, reason: "zalo_bot_disabled", slotKey, vnHour };
  }
  if (!settings.botToken || !settings.chatId) {
    return { shouldSend: false, reason: "missing_credentials", slotKey, vnHour };
  }
  if (!settings.scheduleHours.includes(vnHour)) {
    return { shouldSend: false, reason: "outside_schedule_hour", slotKey, vnHour };
  }
  if (settings.lastSentSlotKey === slotKey) {
    return { shouldSend: false, reason: "already_sent_this_slot", slotKey, vnHour };
  }
  return { shouldSend: true, reason: "scheduled_slot_match", slotKey, vnHour };
}

export function isWithinZaloQuietHours(nowMs = Date.now()): boolean {
  const vn = getVietnamNowParts(nowMs);
  const mins = vn.hour * 60 + vn.minute;
  // Quiet between 23:35 and 07:55 VN time so group members aren't woken up overnight
  return mins >= 23 * 60 + 35 || mins < 7 * 60 + 55;
}

export function selectFreshVouchersForZaloAlert(
  candidates: LiveVoucherPost[],
  settings: ZaloBotSettings,
  nowMs = Date.now()
): LiveVoucherPost[] {
  const alertedSet = new Set(settings.lastAlertedVoucherIds || []);
  const maxAgeMs = 30 * 60 * 1000;

  return candidates
    .filter((v) => {
      if (!v.id || alertedSet.has(v.id)) return false;
      if (v.category === "deal") return false;
      if (!v.title || v.title.trim().length < 6) return false;
      const postedTs = Date.parse(v.postedAt) || 0;
      if (postedTs > 0 && nowMs - postedTs > maxAgeMs) return false;
      return true;
    })
    .sort((a, b) => (Date.parse(b.postedAt) || 0) - (Date.parse(a.postedAt) || 0))
    .slice(0, 4);
}

async function fetchLiveHighlightsForZalo(): Promise<{
  highlights: LiveVoucherHighlight[];
  imageUrl: string | null;
}> {
  try {
    const feed = await queryLiveVouchers({
      category: "all",
      limit: 20,
      skipBackgroundSync: true,
    });
    const picks: LiveVoucherHighlight[] = [];
    let bestImageUrl: string | null = null;

    for (const item of feed.items || []) {
      if (item.category === "deal") continue;
      if (!bestImageUrl && item.imageUrl && isSafeHttpUrl(item.imageUrl)) {
        bestImageUrl = item.imageUrl;
      }
      if (picks.length < 4 && item.title && item.title.length >= 8) {
        picks.push({
          title: item.title.replace(/^[^\p{L}\p{N}]+/u, "").trim(),
          codes: Array.isArray(item.codes) ? item.codes : [],
        });
      }
      if (picks.length >= 4 && bestImageUrl) break;
    }

    // Fall back to any feed item's image (including deals) or uploaded Facebook promo image
    if (!bestImageUrl) {
      const anyImg = (feed.items || []).find(
        (item) => item.imageUrl && isSafeHttpUrl(item.imageUrl)
      )?.imageUrl;
      if (anyImg) {
        bestImageUrl = anyImg;
      }
    }

    if (!bestImageUrl) {
      const fbSettings = await getFacebookAutoPostSettings().catch(() => null);
      const fbImg = fbSettings?.imageUrls?.find((u) => isSafeHttpUrl(u));
      if (fbImg) bestImageUrl = fbImg;
    }

    return { highlights: picks, imageUrl: bestImageUrl };
  } catch {
    return { highlights: [], imageUrl: null };
  }
}

export async function publishZaloVoucherDigest(params: {
  settings: ZaloBotSettings;
  mode?: "schedule" | "manual";
  slotKey?: string;
  actorType?: "admin" | "cron";
  actorId?: string;
  fetcher?: typeof fetch;
  nowMs?: number;
}): Promise<{
  success: boolean;
  messageId?: string | null;
  imageUrl?: string | null;
  text?: string;
  error?: string;
  updatedSettings?: ZaloBotSettings;
}> {
  const settings = params.settings;
  const nowMs = params.nowMs ?? Date.now();
  const mode = params.mode || "schedule";
  const { slotKey: defaultSlotKey } = getVietnamSlotKey(nowMs);
  const slotKey = params.slotKey || defaultSlotKey;

  if (!settings.botToken || !settings.chatId) {
    return {
      success: false,
      error: "Chưa cấu hình Bot Token hoặc Chat ID của nhóm Zalo.",
    };
  }

  const liveData =
    settings.includeLiveVouchers || settings.includePhoto !== false
      ? await fetchLiveHighlightsForZalo()
      : { highlights: [], imageUrl: null };
  const liveHighlights = settings.includeLiveVouchers ? liveData.highlights : [];
  const candidatePhotoUrl = settings.includePhoto !== false ? liveData.imageUrl : null;
  const text = buildZaloScheduleMessage(settings, { nowMs, liveHighlights });

  const sendRes = await sendZaloMessageWithOptionalPhoto({
    botToken: settings.botToken,
    chatId: settings.chatId,
    text,
    photoUrl: candidatePhotoUrl,
    fetcher: params.fetcher,
  });

  const sentAt = new Date(nowMs).toISOString();
  const preview = text.split("\n")[0]?.slice(0, 90) || "Thông báo mã Shopee";

  if (!sendRes.ok) {
    const failedItem: ZaloBotHistoryItem = {
      id: `${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
      mode,
      slotKey,
      messageId: null,
      chatId: settings.chatId,
      preview,
      imageUrl: null,
      sentAt,
      status: "failed",
      error: sendRes.error || "Gửi tin Zalo thất bại.",
    };
    const updatedSettings = await saveZaloBotSettings(
      { history: [failedItem, ...settings.history].slice(0, 15) },
      params.actorId || params.actorType || "system"
    ).catch(() => settings);

    void logAuditEvent({
      category: "system",
      action: "zalo_bot_send_failed",
      level: "error",
      status: "failed",
      actorType: params.actorType || "cron",
      actorId: params.actorId || "zalo_bot",
      targetType: "zalo_chat",
      targetId: settings.chatId,
      summary: "Gửi thông báo mã giảm giá qua Zalo Bot thất bại",
      errorMessage: sendRes.error || "Unknown error",
      metadata: { mode, slotKey },
    });

    return {
      success: false,
      error: sendRes.error || "Gửi tin Zalo thất bại.",
      text,
      updatedSettings,
    };
  }

  const successItem: ZaloBotHistoryItem = {
    id: `${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
    mode,
    slotKey,
    messageId: sendRes.messageId || null,
    chatId: settings.chatId,
    preview,
    imageUrl: sendRes.usedPhotoUrl || null,
    sentAt,
    status: "success",
    error: null,
  };

  const patch: Partial<ZaloBotSettings> = {
    lastSentAt: sentAt,
    history: [successItem, ...settings.history].slice(0, 15),
  };
  if (mode === "schedule") {
    patch.lastSentSlotKey = slotKey;
  }

  const updatedSettings = await saveZaloBotSettings(
    patch,
    params.actorId || params.actorType || "system"
  );

  void logAuditEvent({
    category: "system",
    action: "zalo_bot_sent",
    status: "success",
    actorType: params.actorType || "cron",
    actorId: params.actorId || "zalo_bot",
    targetType: "zalo_chat",
    targetId: settings.chatId,
    summary: `Đã gửi thông báo mã Shopee vào nhóm Zalo (${mode}${sendRes.usedPhotoUrl ? ", có ảnh" : ""})`,
    metadata: {
      mode,
      slotKey,
      messageId: sendRes.messageId,
      hasPhoto: Boolean(sendRes.usedPhotoUrl),
    },
  });

  return {
    success: true,
    messageId: sendRes.messageId || null,
    imageUrl: sendRes.usedPhotoUrl || null,
    text,
    updatedSettings,
  };
}

export async function runScheduledZaloDigest(options?: {
  force?: boolean;
  nowMs?: number;
  actorType?: "admin" | "cron";
  actorId?: string;
  fetcher?: typeof fetch;
}): Promise<{
  skipped: boolean;
  reason?: string;
  success?: boolean;
  slotKey?: string;
  messageId?: string | null;
  error?: string | null;
}> {
  const nowMs = options?.nowMs ?? Date.now();
  const settings = await getZaloBotSettings();
  const check = shouldSendScheduledZaloDigest(settings, nowMs);

  if (!options?.force && !check.shouldSend) {
    return {
      skipped: true,
      reason: check.reason,
      slotKey: check.slotKey,
    };
  }

  if (!settings.botToken || !settings.chatId) {
    return {
      skipped: true,
      reason: "missing_credentials",
      slotKey: check.slotKey,
    };
  }

  const res = await publishZaloVoucherDigest({
    settings,
    mode: "schedule",
    slotKey: check.slotKey,
    actorType: options?.actorType || "cron",
    actorId: options?.actorId || "zalo_bot_cron",
    fetcher: options?.fetcher,
    nowMs,
  });

  return {
    skipped: false,
    success: res.success,
    slotKey: check.slotKey,
    messageId: res.messageId || null,
    error: res.error || null,
  };
}

export async function maybeSendLiveVoucherZaloAlert(
  candidates: LiveVoucherPost[],
  options?: { nowMs?: number; fetcher?: typeof fetch }
): Promise<{ sent: boolean; reason: string; count?: number; messageId?: string | null }> {
  if (!Array.isArray(candidates) || candidates.length === 0) {
    return { sent: false, reason: "no_candidates" };
  }

  const nowMs = options?.nowMs ?? Date.now();
  const settings = await getZaloBotSettings();
  if (!settings.enabled || !settings.enableLiveAlerts) {
    return { sent: false, reason: "live_alerts_disabled" };
  }
  if (!settings.botToken || !settings.chatId) {
    return { sent: false, reason: "missing_credentials" };
  }
  if (isWithinZaloQuietHours(nowMs)) {
    return { sent: false, reason: "quiet_hours" };
  }

  const cooldownMs = settings.liveAlertCooldownMinutes * 60_000;
  const lastLiveTs = settings.lastLiveAlertAt ? Date.parse(settings.lastLiveAlertAt) || 0 : 0;
  if (lastLiveTs > 0 && nowMs - lastLiveTs < cooldownMs) {
    return { sent: false, reason: "cooldown_active" };
  }

  // Also avoid double-pinging right after a scheduled digest
  const lastSentTs = settings.lastSentAt ? Date.parse(settings.lastSentAt) || 0 : 0;
  if (lastSentTs > 0 && nowMs - lastSentTs < 10 * 60_000) {
    return { sent: false, reason: "recent_digest_sent" };
  }

  const fresh = selectFreshVouchersForZaloAlert(candidates, settings, nowMs);
  if (fresh.length === 0) {
    return { sent: false, reason: "no_fresh_vouchers" };
  }

  const text = buildZaloLiveAlertMessage(fresh, settings, { nowMs });
  const freshPhotoUrl =
    settings.includePhoto !== false
      ? fresh.find((v) => v.imageUrl && isSafeHttpUrl(v.imageUrl))?.imageUrl || null
      : null;

  const sendRes = await sendZaloMessageWithOptionalPhoto({
    botToken: settings.botToken,
    chatId: settings.chatId,
    text,
    photoUrl: freshPhotoUrl,
    fetcher: options?.fetcher,
  });

  const sentAt = new Date(nowMs).toISOString();
  const newIds = fresh.map((v) => v.id);
  const mergedAlertedIds = Array.from(
    new Set([...newIds, ...settings.lastAlertedVoucherIds])
  ).slice(0, 60);

  if (!sendRes.ok) {
    const failedItem: ZaloBotHistoryItem = {
      id: `${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
      mode: "live",
      messageId: null,
      chatId: settings.chatId,
      preview: text.split("\n")[0]?.slice(0, 90) || "Báo nóng mã mới",
      sentAt,
      status: "failed",
      error: sendRes.error || "Gửi báo nóng Zalo thất bại",
    };
    await saveZaloBotSettings(
      { history: [failedItem, ...settings.history].slice(0, 15) },
      "zalo_live_alert"
    ).catch(() => {});
    return { sent: false, reason: sendRes.error || "send_failed" };
  }

  const successItem: ZaloBotHistoryItem = {
    id: `${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
    mode: "live",
    messageId: sendRes.messageId || null,
    chatId: settings.chatId,
    preview: text.split("\n")[0]?.slice(0, 90) || "Báo nóng mã mới",
    imageUrl: sendRes.usedPhotoUrl || null,
    sentAt,
    status: "success",
    error: null,
  };

  await saveZaloBotSettings(
    {
      lastLiveAlertAt: sentAt,
      lastAlertedVoucherIds: mergedAlertedIds,
      history: [successItem, ...settings.history].slice(0, 15),
    },
    "zalo_live_alert"
  );

  return {
    sent: true,
    reason: "sent",
    count: fresh.length,
    messageId: sendRes.messageId || null,
  };
}

// ---------------------------------------------------------------------------
// Webhook Verification & Event Handling
// ---------------------------------------------------------------------------

export function verifyWebhookSecretHeader(
  receivedHeader: string | null | undefined,
  expectedSecret: string
): boolean {
  const received = String(receivedHeader || "").trim();
  const expected = String(expectedSecret || "").trim();
  if (!received || !expected) return false;
  const a = Buffer.from(received, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function processZaloWebhookPayload(params: {
  payload: unknown;
  secretHeader: string | null;
  fetcher?: typeof fetch;
}): Promise<{
  ok: boolean;
  status: number;
  capturedChats: number;
  autoBoundChatId?: string | null;
  replied?: boolean;
  error?: string;
}> {
  const settings = await getZaloBotSettings();
  if (!settings.webhookSecret || !verifyWebhookSecretHeader(params.secretHeader, settings.webhookSecret)) {
    return { ok: false, status: 401, capturedChats: 0, error: "Invalid secret token" };
  }

  const messages = extractZaloIncomingMessages(params.payload);
  if (messages.length === 0) {
    return { ok: true, status: 200, capturedChats: 0 };
  }

  const discovered: ZaloKnownChat[] = messages.map((m) => ({
    id: m.chatId,
    chatType: m.chatType,
    lastSender: m.senderName,
    lastText: m.text,
    lastSeenAt: m.dateIso,
  }));

  const mergedChats = mergeKnownChats(settings.knownChats, discovered);
  let nextChatId = settings.chatId;
  let autoBoundChatId: string | null = null;
  let replied = false;

  // Auto-bind first GROUP chat when chatId isn't set yet, or when explicit `/ketnoi` command is sent
  for (const m of messages) {
    const normalizedText = m.text.toLowerCase();
    const isBindCommand = /\/(ketnoi|connect|id)\b/.test(normalizedText);
    const isVoucherCommand =
      /\/(ma|voucher|deal)\b/.test(normalizedText) ||
      /\b(mã giảm giá|săn mã|lấy mã)\b/i.test(normalizedText);

    if (!nextChatId && m.chatType === "GROUP") {
      nextChatId = m.chatId;
      autoBoundChatId = m.chatId;
    } else if (isBindCommand && m.chatType === "GROUP") {
      nextChatId = m.chatId;
      autoBoundChatId = m.chatId;
    }

    if (settings.botToken) {
      if (autoBoundChatId === m.chatId || isBindCommand) {
        const replyText =
          m.chatType === "GROUP"
            ? `✅ Đã kết nối Bot Deal Hoàn với nhóm này!\nID nhóm: ${m.chatId}\nTừ giờ bot sẽ tự động gửi thông báo mã giảm giá Shopee vào đây nhé 🎁`
            : `👋 Xin chào! Chat ID của bạn là: ${m.chatId}\nĐể bot tự báo mã vào nhóm, hãy thêm bot vào nhóm Zalo rồi nhắn @${settings.botName} /ketnoi nhé!`;
        const r = await sendZaloBotMessage({
          botToken: settings.botToken,
          chatId: m.chatId,
          text: replyText,
          fetcher: params.fetcher,
        });
        if (r.ok) replied = true;
      } else if (isVoucherCommand) {
        const liveData = await fetchLiveHighlightsForZalo();
        const replyText = buildZaloScheduleMessage(settings, {
          liveHighlights: liveData.highlights,
        });
        const r = await sendZaloMessageWithOptionalPhoto({
          botToken: settings.botToken,
          chatId: m.chatId,
          text: replyText,
          photoUrl: settings.includePhoto !== false ? liveData.imageUrl : null,
          fetcher: params.fetcher,
        });
        if (r.ok) replied = true;
      }
    }
  }

  await saveZaloBotSettings(
    {
      knownChats: mergedChats,
      chatId: nextChatId,
      webhookConfigured: true,
    },
    "zalo_webhook"
  );

  return {
    ok: true,
    status: 200,
    capturedChats: discovered.length,
    autoBoundChatId,
    replied,
  };
}
