import { SITE_CONTACT } from "@/lib/content/contact";
import { getSupabaseServiceClient } from "@/lib/supabase/service";
import { logAuditEvent } from "@/lib/audit/logger";
import { getEmailSettings } from "./email-config";
import {
  buildDealHoanEmailHtml,
  formatVietnamCompactTime,
  formatVndCompact,
  getEmailSiteUrl,
  sendMailReliable,
} from "./email-layout";

export type BalanceAvailableKind = "cashback_approved" | "bonus_unlocked";

export interface BalanceAvailableEmailData {
  kind: BalanceAvailableKind;
  userId: string;
  userEmail: string;
  userName?: string;
  /** Positive VND amount newly credited to available balance */
  creditedAmount: number;
  /** Updated total available (withdrawable) balance in VND after credit */
  newAvailableBalance: number;
  /** Platform name(s) for cashback_approved (e.g. "Shopee", "Lazada", "TikTok Shop", "ShopeeFood") */
  platform?: string;
  /** Number of approved orders represented by this email (defaults to 1) */
  orderCount?: number;
  /** Optional custom lead sentence override (e.g. referrer commission or referrer bonus) */
  customLeadText?: string;
  /** Role for bonus_unlocked ('referee' = welcome gift, 'referrer' = referral reward) */
  bonusRole?: "referee" | "referrer" | "manual";
  /** ISO timestamp of credit/unlock event */
  creditedAt?: string;
}

export interface BalanceAvailableEvent {
  kind: BalanceAvailableKind;
  userId: string;
  creditedAmount: number;
  platform?: string;
  orderId?: string;
  referralId?: string;
  bonusRole?: "referee" | "referrer" | "manual";
  /** True when crediting referrer's lifetime 5% commission share instead of buyer's own order cashback */
  isReferralCommission?: boolean;
  /** Stable idempotency key stored in system_audit_logs to prevent duplicate emails across retries */
  dedupKey?: string;
  creditedAt?: string;
  /** Optional known post-credit balance; if omitted, resolved fresh from user_wallets */
  newAvailableBalance?: number;
  userEmail?: string;
  userName?: string;
}

export interface BuiltBalanceAvailableEmail {
  subject: string;
  html: string;
  text: string;
}

const RECENT_SENT_KEYS = new Map<string, number>();
const RECENT_TTL_MS = 10 * 60 * 1000;

function rememberDedupKey(key: string): boolean {
  const now = Date.now();
  if (RECENT_SENT_KEYS.size > 500) {
    for (const [k, exp] of RECENT_SENT_KEYS.entries()) {
      if (exp <= now) RECENT_SENT_KEYS.delete(k);
    }
  }
  const existing = RECENT_SENT_KEYS.get(key);
  if (existing && existing > now) return false;
  RECENT_SENT_KEYS.set(key, now + RECENT_TTL_MS);
  return true;
}

function buildLeadText(data: BalanceAvailableEmailData): string {
  if (data.customLeadText && data.customLeadText.trim()) {
    return data.customLeadText.trim();
  }

  if (data.kind === "bonus_unlocked") {
    if (data.bonusRole === "referrer") {
      return "Bạn đã đủ điều kiện mở khóa thưởng giới thiệu bạn bè. DealHoàn đã cộng tiền thưởng vào số dư khả dụng của bạn.";
    }
    if (data.bonusRole === "manual") {
      return "Khoản tiền thưởng đang khóa của bạn đã được duyệt mở khóa. DealHoàn đã cộng tiền thưởng vào số dư khả dụng của bạn.";
    }
    return "Bạn đã đủ điều kiện mở khóa quà chào mừng. DealHoàn đã cộng tiền thưởng vào số dư khả dụng của bạn.";
  }

  const orderCount = Math.max(1, Math.round(Number(data.orderCount) || 1));
  const platform = String(data.platform || "").trim();

  if (orderCount > 1) {
    if (platform) {
      return `DealHoàn đã cộng tiền hoàn từ ${orderCount} đơn hàng ${platform} vào số dư khả dụng của bạn.`;
    }
    return `DealHoàn đã cộng tiền hoàn từ ${orderCount} đơn hàng vào số dư khả dụng của bạn.`;
  }

  if (platform) {
    return `DealHoàn đã cộng tiền hoàn từ đơn hàng ${platform} vào số dư khả dụng của bạn.`;
  }
  return "DealHoàn đã cộng tiền hoàn đơn hàng vào số dư khả dụng của bạn.";
}

export function buildBalanceAvailableEmail(
  data: BalanceAvailableEmailData,
  siteUrl = getEmailSiteUrl()
): BuiltBalanceAvailableEmail {
  const isBonus = data.kind === "bonus_unlocked";
  const creditedStr = formatVndCompact(data.creditedAmount);
  const newBalanceStr = formatVndCompact(data.newAvailableBalance);
  const timeStr = formatVietnamCompactTime(data.creditedAt);
  const displayName = (data.userName || data.userEmail.split("@")[0] || "bạn").trim();
  const statusTransition = isBonus ? "Đang khóa → Có thể rút" : "Chờ duyệt → Có thể rút";
  const heroTitle = isBonus ? "Đã mở khóa tiền thưởng" : "Tiền hoàn đã được duyệt";
  const leadText = buildLeadText(data);
  const walletUrl = `${siteUrl.replace(/\/+$/, "")}/?open=withdraw`;

  const subject = isBonus
    ? `DealHoàn: Đã mở khóa tiền thưởng +${creditedStr}`
    : `DealHoàn: Tiền hoàn +${creditedStr} đã được duyệt`;

  const preheader = isBonus
    ? `+${creditedStr} đã mở khóa vào số dư khả dụng (${newBalanceStr}). Xem ví hoàn tiền DealHoàn.`
    : `+${creditedStr} tiền hoàn đã được duyệt vào số dư khả dụng (${newBalanceStr}). Xem ví hoàn tiền DealHoàn.`;

  const html = buildDealHoanEmailHtml({
    documentTitle: `${heroTitle} - DealHoàn`,
    preheader,
    audience: "user",
    heroTitle,
    heroAmount: `+${creditedStr}`,
    amountTone: "green",
    heroArt: isBonus ? "hero-gift.png" : "hero-wallet.png",
    greetingName: displayName,
    leadText,
    rows: [
      { icon: "check", label: "Trạng thái", value: statusTransition },
      { icon: "clock", label: "Thời gian", value: timeStr },
    ],
    summaryRow: {
      label: "Số dư khả dụng mới",
      value: newBalanceStr,
    },
    ctaLabel: "Xem ví hoàn tiền",
    ctaUrl: walletUrl,
    siteUrl,
  });

  const text = [
    `[DealHoàn] ${heroTitle}: +${creditedStr}`,
    "",
    `Chào ${displayName},`,
    leadText,
    "",
    `- Trạng thái: ${statusTransition}`,
    `- Thời gian: ${timeStr}`,
    `- Số dư khả dụng mới: ${newBalanceStr}`,
    "",
    `Xem ví hoàn tiền: ${walletUrl}`,
    `Cần hỗ trợ? ${SITE_CONTACT.hotlineDisplay}`,
  ].join("\n");

  return { subject, html, text };
}

export async function sendBalanceAvailableEmail(
  data: BalanceAvailableEmailData
): Promise<{ success: boolean; messageId?: string; error?: string }> {
  try {
    const creditedAmount = Math.round(Number(data.creditedAmount) || 0);
    if (creditedAmount <= 0) {
      return { success: false, error: "Credited amount must be positive" };
    }

    const settings = await getEmailSettings();
    if (!settings.enabled) {
      return { success: false, error: "Email notification is disabled" };
    }
    if (!settings.smtpPass) {
      console.warn("[Balance Email] Thiếu SMTP_PASS để gửi email thông báo cộng số dư.");
      return { success: false, error: "Missing SMTP password" };
    }
    if (!data.userEmail || !data.userEmail.includes("@")) {
      return { success: false, error: "Invalid user email" };
    }

    const siteUrl = getEmailSiteUrl();
    const built = buildBalanceAvailableEmail(
      {
        ...data,
        creditedAmount,
        newAvailableBalance: Math.max(creditedAmount, Math.round(Number(data.newAvailableBalance) || 0)),
      },
      siteUrl
    );

    const info = await sendMailReliable(settings, {
      from: `"${settings.senderName}" <${settings.senderEmail}>`,
      to: data.userEmail.trim(),
      subject: built.subject,
      text: built.text,
      html: built.html,
    });

    console.log(
      `[Balance Email] ✅ Đã gửi email (${data.kind}, +${formatVndCompact(creditedAmount)}) tới [${data.userEmail}] - MessageId: ${info.messageId}`
    );
    return { success: true, messageId: info.messageId };
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    console.error("[Balance Email] ❌ Lỗi khi gửi email thông báo cộng số dư:", errorMsg);
    return { success: false, error: errorMsg };
  }
}

type DbLike = ReturnType<typeof getSupabaseServiceClient>;

async function hasAlreadySentDedupKeys(db: DbLike, dedupKeys: string[]): Promise<Set<string>> {
  const sent = new Set<string>();
  const cleanKeys = Array.from(new Set(dedupKeys.filter(Boolean)));
  if (!db || typeof db.from !== "function" || cleanKeys.length === 0) return sent;

  try {
    const query = db.from("system_audit_logs").select("target_id");
    if (
      query &&
      typeof query.eq === "function"
    ) {
      const q1 = query.eq("target_type", "balance_email");
      if (q1 && typeof q1.eq === "function") {
        const q2 = q1.eq("status", "success");
        if (q2 && typeof q2.in === "function") {
          const { data, error } = await q2.in("target_id", cleanKeys);
          if (!error && Array.isArray(data)) {
            for (const row of data) {
              if (row && typeof row.target_id === "string") {
                sent.add(row.target_id);
              }
            }
          }
        }
      }
    }
  } catch {
    // Fail open safely if system_audit_logs does not exist or mock DB is minimal
  }
  return sent;
}

async function resolveUserRecipientAndBalance(
  db: DbLike,
  userId: string,
  fallback?: { email?: string; name?: string; balance?: number }
): Promise<{ email: string; name: string; balance: number } | null> {
  let email = (fallback?.email || "").trim();
  let name = (fallback?.name || "").trim();
  let balance = typeof fallback?.balance === "number" && Number.isFinite(fallback.balance) ? fallback.balance : NaN;

  if (db) {
    // 1. Auth admin lookup for email & display name
    if ((!email || !name) && db.auth?.admin && typeof db.auth.admin.getUserById === "function") {
      try {
        const { data } = await db.auth.admin.getUserById(userId);
        const u = data?.user;
        if (u) {
          if (!email && typeof u.email === "string") email = u.email.trim();
          if (!name) {
            const meta = (u.user_metadata || {}) as Record<string, unknown>;
            name = String(meta.full_name || meta.name || meta.bank_account_name || "").trim();
          }
        }
      } catch {}
    }

    // 2. Latest wallet balance + fallback bank_account_name
    if ((Number.isNaN(balance) || !name) && typeof db.from === "function") {
      try {
        const { data: wallet } = await db
          .from("user_wallets")
          .select("balance, bank_account_name")
          .eq("user_id", userId)
          .maybeSingle();
        if (wallet) {
          if (Number.isNaN(balance) && wallet.balance !== undefined && wallet.balance !== null) {
            balance = Math.max(0, Math.round(Number(wallet.balance) || 0));
          }
          if (!name && typeof wallet.bank_account_name === "string" && wallet.bank_account_name.trim()) {
            name = wallet.bank_account_name.trim();
          }
        }
      } catch {}
    }

    // 3. Fallback admin_user_overview if email still missing
    if (!email && typeof db.from === "function") {
      try {
        const { data: ov } = await db
          .from("admin_user_overview")
          .select("email, full_name")
          .eq("user_id", userId)
          .maybeSingle();
        if (ov && typeof ov.email === "string" && ov.email.includes("@")) {
          email = ov.email.trim();
          if (!name && typeof ov.full_name === "string") {
            name = ov.full_name.trim();
          }
        }
      } catch {}
    }
  }

  if (!email || !email.includes("@")) return null;
  if (!name) name = email.split("@")[0] || "bạn";
  return {
    email,
    name,
    balance: Number.isNaN(balance) ? 0 : balance,
  };
}

interface AggregatedNotificationBucket {
  kind: BalanceAvailableKind;
  userId: string;
  isReferralCommission: boolean;
  bonusRole?: "referee" | "referrer" | "manual";
  totalCredited: number;
  platforms: Set<string>;
  orderCount: number;
  dedupKeys: string[];
  creditedAt?: string;
  fallbackEmail?: string;
  fallbackName?: string;
  fallbackBalance?: number;
}

/**
 * Deduplicates, aggregates per-user batch events cleanly, resolves user email & new balance,
 * and sends branded DealHoàn balance-available emails sequentially so Gmail SMTP never throttles.
 */
export async function flushBalanceAvailableNotifications(
  events: BalanceAvailableEvent[],
  options: {
    db?: DbLike;
    actorType?: "system" | "admin" | "cron" | "webhook" | "user";
    actorId?: string;
  } = {}
): Promise<{ sent: number; skipped: number; failed: number }> {
  const validEvents = (events || []).filter(
    (ev) => ev && ev.userId && Number(ev.creditedAmount) > 0
  );
  if (validEvents.length === 0) {
    return { sent: 0, skipped: 0, failed: 0 };
  }

  // Fast exit if SMTP is disabled or unconfigured (avoids extra DB lookups in tests/local)
  const settings = await getEmailSettings();
  if (!settings.enabled || !settings.smtpPass) {
    return { sent: 0, skipped: validEvents.length, failed: 0 };
  }

  const db = options.db ?? getSupabaseServiceClient();

  // Persistent + in-memory dedup so sync retries or concurrent workers never double-send
  const candidateKeys = validEvents
    .map((ev) => ev.dedupKey || "")
    .filter(Boolean);
  const alreadySentInDb = await hasAlreadySentDedupKeys(db, candidateKeys);

  const buckets = new Map<string, AggregatedNotificationBucket>();
  let skipped = 0;

  for (const ev of validEvents) {
    if (ev.dedupKey) {
      if (alreadySentInDb.has(ev.dedupKey) || !rememberDedupKey(ev.dedupKey)) {
        skipped++;
        continue;
      }
    }

    const isRefComm = Boolean(ev.isReferralCommission);
    const bucketKey =
      ev.kind === "bonus_unlocked"
        ? `${ev.userId}:bonus:${ev.bonusRole || "referee"}`
        : `${ev.userId}:cashback:${isRefComm ? "refcomm" : "order"}`;

    const existing = buckets.get(bucketKey);
    if (existing) {
      existing.totalCredited += Math.round(ev.creditedAmount);
      existing.orderCount += 1;
      if (ev.platform) existing.platforms.add(ev.platform);
      if (ev.dedupKey) existing.dedupKeys.push(ev.dedupKey);
      if (ev.creditedAt) existing.creditedAt = ev.creditedAt;
      if (typeof ev.newAvailableBalance === "number") {
        existing.fallbackBalance = Math.max(
          existing.fallbackBalance ?? 0,
          ev.newAvailableBalance
        );
      }
    } else {
      buckets.set(bucketKey, {
        kind: ev.kind,
        userId: ev.userId,
        isReferralCommission: isRefComm,
        bonusRole: ev.bonusRole,
        totalCredited: Math.round(ev.creditedAmount),
        platforms: new Set(ev.platform ? [ev.platform] : []),
        orderCount: 1,
        dedupKeys: ev.dedupKey ? [ev.dedupKey] : [],
        creditedAt: ev.creditedAt || new Date().toISOString(),
        fallbackEmail: ev.userEmail,
        fallbackName: ev.userName,
        fallbackBalance: ev.newAvailableBalance,
      });
    }
  }

  let sent = 0;
  let failed = 0;

  for (const bucket of buckets.values()) {
    const recipient = await resolveUserRecipientAndBalance(db, bucket.userId, {
      email: bucket.fallbackEmail,
      name: bucket.fallbackName,
      balance: bucket.fallbackBalance,
    });

    if (!recipient) {
      skipped++;
      continue;
    }

    const platforms = Array.from(bucket.platforms);
    const singlePlatform = platforms.length === 1 ? platforms[0] : undefined;

    let customLeadText: string | undefined;
    if (bucket.kind === "cashback_approved" && bucket.isReferralCommission) {
      if (bucket.orderCount > 1) {
        customLeadText = singlePlatform
          ? `DealHoàn đã cộng hoa hồng giới thiệu từ ${bucket.orderCount} đơn hàng ${singlePlatform} vào số dư khả dụng của bạn.`
          : `DealHoàn đã cộng hoa hồng giới thiệu từ ${bucket.orderCount} đơn hàng vào số dư khả dụng của bạn.`;
      } else {
        customLeadText = singlePlatform
          ? `DealHoàn đã cộng hoa hồng giới thiệu từ đơn hàng ${singlePlatform} vào số dư khả dụng của bạn.`
          : "DealHoàn đã cộng hoa hồng giới thiệu vào số dư khả dụng của bạn.";
      }
    }

    const res = await sendBalanceAvailableEmail({
      kind: bucket.kind,
      userId: bucket.userId,
      userEmail: recipient.email,
      userName: recipient.name,
      creditedAmount: bucket.totalCredited,
      newAvailableBalance: Math.max(bucket.totalCredited, recipient.balance),
      platform: singlePlatform,
      orderCount: bucket.orderCount,
      bonusRole: bucket.bonusRole,
      customLeadText,
      creditedAt: bucket.creditedAt,
    });

    if (res.success) {
      sent++;
      const keysToRecord =
        bucket.dedupKeys.length > 0
          ? bucket.dedupKeys
          : [`${bucket.kind}:${bucket.userId}:${Date.now()}`];
      for (const dedupKey of keysToRecord) {
        await logAuditEvent(
          {
            category: "system",
            action: "balance_available_email_sent",
            level: "info",
            status: "success",
            actorType: options.actorType || "system",
            actorId: options.actorId || "balance_notification",
            targetType: "balance_email",
            targetId: dedupKey,
            summary: `Đã gửi email thông báo ${
              bucket.kind === "bonus_unlocked" ? "mở khóa tiền thưởng" : "duyệt tiền hoàn"
            } +${formatVndCompact(bucket.totalCredited)} tới ${recipient.email}`,
            metadata: {
              kind: bucket.kind,
              userId: bucket.userId,
              userEmail: recipient.email,
              creditedAmount: bucket.totalCredited,
              newAvailableBalance: Math.max(bucket.totalCredited, recipient.balance),
              orderCount: bucket.orderCount,
              platforms,
              messageId: res.messageId || null,
            },
          },
          db
        );
      }
    } else {
      failed++;
      // Release in-memory dedup keys on SMTP failure so a later retry can deliver
      for (const k of bucket.dedupKeys) {
        RECENT_SENT_KEYS.delete(k);
      }
    }
  }

  return { sent, skipped, failed };
}
