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
  postedAt: string;
  status: "success" | "failed";
  error?: string | null;
}

export type FacebookLinkPlacement = "first_comment" | "caption";

export interface FacebookAutoPostSettings {
  enabled: boolean;
  pageId: string;
  pageName: string;
  accessToken: string;
  scheduleHours: number[];
  linkPlacement: FacebookLinkPlacement;
  links: FacebookVoucherLink[];
  imageUrls: string[];
  includeLiveVouchers: boolean;
  dealhoanUrl: string;
  lastPostedSlotKey: string | null;
  lastPostedAt: string | null;
  history: FacebookPostHistoryItem[];
  updatedAt?: string;
  updatedBy?: string;
}

export interface PublicFacebookAutoPostSettings
  extends Omit<FacebookAutoPostSettings, "accessToken"> {
  hasAccessToken: boolean;
  tokenMasked: string;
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
  pageId: "",
  pageName: "",
  accessToken: "",
  scheduleHours: [8, 22],
  linkPlacement: "first_comment",
  links: DEFAULT_FACEBOOK_LINKS.map((l) => ({ ...l })),
  imageUrls: [],
  includeLiveVouchers: true,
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

export function toPublicFacebookSettings(
  settings: FacebookAutoPostSettings
): PublicFacebookAutoPostSettings {
  const { accessToken, ...rest } = settings;
  return {
    ...rest,
    hasAccessToken: Boolean(accessToken && accessToken.trim()),
    tokenMasked: maskSecretToken(accessToken),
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
  if (!settings.pageId || !settings.accessToken) {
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

export function buildFacebookPostContent(
  settings: FacebookAutoPostSettings,
  options?: {
    nowMs?: number;
    liveHighlights?: LiveVoucherHighlight[];
  }
): { caption: string; firstComment: string } {
  const nowMs = options?.nowMs ?? Date.now();
  const { vnHour, dateLabel } = getVietnamSlotKey(nowMs);
  const isNightPreview = vnHour >= 21;
  const targetDateLabel = isNightPreview
    ? getVietnamSlotKey(nowMs + 4 * 60 * 60 * 1000).dateLabel
    : dateLabel;

  // Khi đăng buổi tối (21h–23h), báo lịch 0H ngày mới; ban ngày báo khung sale kế tiếp + các khung còn lại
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

  const heading = isNightPreview
    ? `🔥 LỊCH SĂN MÃ SHOPEE 0H ĐÊM NAY (${targetDateLabel}) — GIẢM TỚI 50%!`
    : `🔥 LỊCH SĂN MÃ SHOPEE HÔM NAY ${targetDateLabel} — GIẢM 30% – 50%!`;

  const highlights = (options?.liveHighlights || [])
    .filter((h) => h.title && h.title.trim())
    .slice(0, 3);

  const highlightLines: string[] = [];
  if (highlights.length > 0) {
    highlightLines.push("✨ Mã nổi bật vừa cập nhật:");
    for (const h of highlights) {
      const codeSuffix = h.codes.length > 0 ? ` (Nhập mã: ${h.codes[0]})` : "";
      highlightLines.push(`• ${h.title.slice(0, 95)}${codeSuffix}`);
    }
  }

  const enabledLinks = settings.links.filter((l) => l.enabled && isSafeHttpUrl(l.url));
  const linkLines = enabledLinks.map((l, i) => `${i + 1}. ${l.label}:\n👉 ${l.url}`);
  if (isSafeHttpUrl(settings.dealhoanUrl)) {
    linkLines.push(
      `🎁 Lấy mã + nhận thêm tiền hoàn về ví ngân hàng:\n👉 ${settings.dealhoanUrl}`
    );
  }
  const linksBlock = linkLines.join("\n\n");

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

  // Mặc định (khuyên dùng cho Page mới): bài sạch không chứa link, link thả ở bình luận đầu tiên
  const captionParts = [
    heading,
    slotLine,
    ...(highlightLines.length > 0 ? ["", highlightLines.join("\n")] : []),
    "",
    "👇 Toàn bộ link lưu mã (ShopeeVIP, FB/IG 50%, Hàng Việt, Hoàn xu & Kho Voucher) mình để gọn ở bình luận đầu tiên nha!",
  ];

  const firstComment = linksBlock
    ? `📌 TỔNG HỢP LINK LƯU MÃ SHOPEE ${targetDateLabel}:\n\n${linksBlock}`
    : "";

  return {
    caption: captionParts.join("\n").trim(),
    firstComment,
  };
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

async function fetchLiveHighlightsForPost(): Promise<LiveVoucherHighlight[]> {
  try {
    const feed = await queryLiveVouchers({ category: "all", limit: 15 });
    const picks: LiveVoucherHighlight[] = [];
    for (const item of feed.items || []) {
      if (item.category === "deal") continue;
      if (!item.title || item.title.length < 8) continue;
      picks.push({
        title: item.title.replace(/^[^\p{L}\p{N}]+/u, "").trim(),
        codes: Array.isArray(item.codes) ? item.codes : [],
      });
      if (picks.length >= 3) break;
    }
    return picks;
  } catch {
    return [];
  }
}

export async function publishFacebookVoucherPost(params: {
  settings: FacebookAutoPostSettings;
  slotKey?: string;
  actorType?: "admin" | "cron";
  actorId?: string;
  fetcher?: typeof fetch;
  nowMs?: number;
}): Promise<{
  success: boolean;
  postId?: string;
  commentId?: string | null;
  permalinkUrl?: string;
  caption?: string;
  firstComment?: string;
  error?: string;
  updatedSettings?: FacebookAutoPostSettings;
}> {
  const fetcher = params.fetcher ?? fetch;
  const settings = params.settings;
  const nowMs = params.nowMs ?? Date.now();
  const { slotKey: defaultSlotKey } = getVietnamSlotKey(nowMs);
  const slotKey = params.slotKey || defaultSlotKey;

  if (!settings.pageId || !settings.accessToken) {
    return { success: false, error: "Chưa cấu hình Page ID và Page Access Token." };
  }

  const liveHighlights = settings.includeLiveVouchers
    ? await fetchLiveHighlightsForPost()
    : [];
  const { caption, firstComment } = buildFacebookPostContent(settings, {
    nowMs,
    liveHighlights,
  });

  const images = settings.imageUrls.filter((u) => isSafeHttpUrl(u)).slice(0, 4);
  let postId = "";
  let commentId: string | null = null;

  try {
    if (images.length === 0) {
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
    } else if (images.length === 1) {
      const form = new URLSearchParams();
      form.set("url", images[0]);
      form.set("caption", caption);
      form.set("published", "true");
      form.set("access_token", settings.accessToken);
      const res = await fetcher(`${FB_GRAPH_BASE}/${encodeURIComponent(settings.pageId)}/photos`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: form.toString(),
        signal: AbortSignal.timeout(20000),
      });
      const data = (await res.json().catch(() => ({}))) as {
        id?: string;
        post_id?: string;
        error?: { message?: string };
      };
      if (!res.ok || data.error || (!data.post_id && !data.id)) {
        throw new Error(data.error?.message || `Đăng ảnh thất bại (HTTP ${res.status})`);
      }
      postId = String(data.post_id || data.id);
    } else {
      // Multi-photo post: upload unpublished photos first, then publish feed post attaching all media_fbids
      const mediaIds: string[] = [];
      for (const imgUrl of images) {
        const upForm = new URLSearchParams();
        upForm.set("url", imgUrl);
        upForm.set("published", "false");
        upForm.set("access_token", settings.accessToken);
        const upRes = await fetcher(
          `${FB_GRAPH_BASE}/${encodeURIComponent(settings.pageId)}/photos`,
          {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: upForm.toString(),
            signal: AbortSignal.timeout(20000),
          }
        );
        const upData = (await upRes.json().catch(() => ({}))) as {
          id?: string;
          error?: { message?: string };
        };
        if (!upRes.ok || upData.error || !upData.id) {
          throw new Error(upData.error?.message || `Tải ảnh lên Facebook thất bại (HTTP ${upRes.status})`);
        }
        mediaIds.push(String(upData.id));
      }

      const feedForm = new URLSearchParams();
      feedForm.set("message", caption);
      mediaIds.forEach((mid, i) => {
        feedForm.set(`attached_media[${i}]`, JSON.stringify({ media_fbid: mid }));
      });
      feedForm.set("access_token", settings.accessToken);

      const feedRes = await fetcher(`${FB_GRAPH_BASE}/${encodeURIComponent(settings.pageId)}/feed`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: feedForm.toString(),
        signal: AbortSignal.timeout(20000),
      });
      const feedData = (await feedRes.json().catch(() => ({}))) as {
        id?: string;
        error?: { message?: string };
      };
      if (!feedRes.ok || feedData.error || !feedData.id) {
        throw new Error(feedData.error?.message || `Đăng bài nhiều ảnh thất bại (HTTP ${feedRes.status})`);
      }
      postId = String(feedData.id);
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

    const permalinkUrl = `https://www.facebook.com/${postId}`;
    const postedAt = new Date(nowMs).toISOString();
    const historyItem: FacebookPostHistoryItem = {
      id: `${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
      slotKey,
      postId,
      commentId,
      permalinkUrl,
      captionPreview: caption.split("\n")[0]?.slice(0, 90) || "Bài săn mã Shopee",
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
      targetId: settings.pageId,
      summary: `Đã đăng bài săn mã lên Facebook Page (${settings.pageName || settings.pageId})`,
      metadata: {
        slotKey,
        postId,
        commentId,
        imageCount: images.length,
        linkPlacement: settings.linkPlacement,
      },
    });

    return {
      success: true,
      postId,
      commentId,
      permalinkUrl,
      caption,
      firstComment,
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
