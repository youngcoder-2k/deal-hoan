import nodemailer from "nodemailer";
import { SITE_CONTACT } from "@/lib/content/contact";
import { getSupabaseAdminClient } from "@/lib/auth/admin";
import { getEmailSettings, type EmailNotificationSettings } from "./email-config";
import {
  buildDealHoanEmailHtml,
  maskBankAccountDisplay,
  type EmailDetailRow,
} from "./email-layout";

export const MIN_WITHDRAWABLE_BALANCE = 10_000;
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

export interface WeeklyBalanceReminderRecipient {
  userId: string;
  email: string;
  userName?: string;
  balance: number;
  bankName?: string | null;
  bankAccountNo?: string | null;
}

export interface WeeklyReminderRunResult {
  success: boolean;
  dryRun: boolean;
  testMode: boolean;
  weekKey: string;
  minBalance: number;
  totalEligibleWallets: number;
  alreadySentCount: number;
  skippedNoEmailCount: number;
  attemptedCount: number;
  sentCount: number;
  failedCount: number;
  trackingTableAvailable: boolean;
  durationMs: number;
  error?: string;
  errors?: { email: string; error: string }[];
  preview?: { email: string; balance: number; hasBank: boolean }[];
}

export function formatVnd(amount: number): string {
  try {
    return `${new Intl.NumberFormat("vi-VN").format(Math.round(amount))}đ`;
  } catch {
    return `${Math.round(amount)}đ`;
  }
}

export function maskBankAccount(accountNo?: string | null): string {
  const clean = String(accountNo || "").trim();
  if (!clean) return "";
  if (clean.length <= 4) return "****";
  return `${"*".repeat(Math.min(8, clean.length - 4))}${clean.slice(-4)}`;
}

export function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  if (!local || !domain) return "***";
  if (local.length <= 2) return `${local[0] || "*"}***@${domain}`;
  return `${local.slice(0, 2)}***@${domain}`;
}

/**
 * Returns a stable weekly key in Asia/Ho_Chi_Minh (UTC+7) anchored to the week's Saturday
 * (YYYY-MM-DD). Retained for backward compatibility with existing callers/tests.
 */
export function getVietnamWeekKey(nowMs = Date.now()): string {
  const vn = new Date(nowMs + VN_OFFSET_MS);
  const dow = vn.getUTCDay(); // 0=Sun..6=Sat
  // Anchor Monday..Sunday to that week's Saturday (Sun -> -1 day, Mon -> +5 days, ..., Sat -> 0)
  const diffToSaturday = dow === 0 ? -1 : 6 - dow;
  const sat = new Date(Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), vn.getUTCDate() + diffToSaturday));
  const y = sat.getUTCFullYear();
  const m = String(sat.getUTCMonth() + 1).padStart(2, "0");
  const d = String(sat.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Returns the Vietnam calendar date key (`YYYY-MM-DD` in UTC+7) for idempotent per-run
 * deduplication across scheduled reminder slots (Tue 20:00, Fri 20:00, Sat 09:00 VN).
 * Retries on the same day share the same key so users never get duplicate emails, while
 * distinct reminder days in the same week each send cleanly.
 */
export function getVietnamReminderSlotKey(nowMs = Date.now()): string {
  const vn = new Date(nowMs + VN_OFFSET_MS);
  const y = vn.getUTCFullYear();
  const m = String(vn.getUTCMonth() + 1).padStart(2, "0");
  const d = String(vn.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function getSiteUrl(): string {
  const url =
    process.env.NEXT_PUBLIC_SITE_URL ||
    process.env.SITE_URL ||
    (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : "https://www.dealhoan.com");
  return url.replace(/\/+$/, "");
}

function isRetryableConnectionError(err: unknown): boolean {
  const code =
    typeof err === "object" && err && "code" in err
      ? String((err as { code?: unknown }).code || "")
      : "";
  const msg = err instanceof Error ? err.message : String(err || "");
  return /ETIMEDOUT|ECONNECTION|ESOCKET|ECONNREFUSED|ECONNRESET|Greeting never received|Connection timeout/i.test(
    `${code} ${msg}`
  );
}

export interface MailTransporterLike {
  sendMail: (options: {
    from: string;
    to: string;
    subject: string;
    text: string;
    html: string;
  }) => Promise<{ messageId?: string }>;
  close?: () => void;
}

function createPooledTransporter(
  settings: EmailNotificationSettings,
  portOverride?: number
): MailTransporterLike {
  const port = portOverride ?? settings.smtpPort;
  const isSsl = port === 465;

  return nodemailer.createTransport({
    pool: true,
    maxConnections: 3,
    maxMessages: 100,
    host: settings.smtpHost,
    port,
    secure: isSsl,
    requireTLS: !isSsl,
    auth: {
      user: settings.smtpUser,
      pass: settings.smtpPass,
    },
    tls: {
      rejectUnauthorized: false,
    },
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 10000,
  });
}

export function buildWeeklyBalanceReminderEmail(
  recipient: WeeklyBalanceReminderRecipient,
  siteUrl = getSiteUrl()
): { subject: string; text: string; html: string } {
  const balanceStr = formatVnd(recipient.balance);
  const displayName = (recipient.userName || "").trim() || "bạn";
  const withdrawUrl = `${siteUrl.replace(/\/+$/, "")}/?open=withdraw`;

  const bankName = (recipient.bankName || "").trim();
  const maskedAccDisplay = maskBankAccountDisplay(recipient.bankAccountNo);
  const hasBankName = Boolean(bankName);
  const hasMaskedAcc = Boolean(maskedAccDisplay);

  const subject = `DealHoàn: Bạn có ${balanceStr} có thể rút ngay`;
  const leadText =
    "Số dư của bạn đã đủ để rút về ngân hàng. Bạn có thể rút một phần hoặc toàn bộ số tiền này.";

  const rows: EmailDetailRow[] = [];
  if (hasBankName) {
    rows.push({ icon: "bank", label: "Ngân hàng nhận", value: bankName });
  }
  if (hasMaskedAcc) {
    rows.push({ icon: "card", label: "Số tài khoản", value: maskedAccDisplay });
  }

  const textLines = [
    `Chào ${displayName},`,
    "",
    leadText,
    "",
    `Số dư có thể rút: ${balanceStr}`,
    hasBankName ? `Ngân hàng nhận: ${bankName}` : "",
    hasMaskedAcc ? `Số tài khoản: ${maskedAccDisplay}` : "",
    "",
    `Rút tiền về ngân hàng: ${withdrawUrl}`,
    "",
    `Cần hỗ trợ? ${SITE_CONTACT.hotlineDisplay}`,
  ].filter((line, idx, arr) => !(line === "" && arr[idx - 1] === ""));

  const html = buildDealHoanEmailHtml({
    documentTitle: "Số dư có thể rút - DealHoàn",
    preheader: `Bạn có ${balanceStr} sẵn sàng rút về ngân hàng trên DealHoàn.`,
    audience: "user",
    heroTitle: "Số dư có thể rút",
    heroAmount: balanceStr,
    amountTone: "green",
    heroArt: "hero-coins.png",
    greetingName: displayName,
    leadText,
    rows,
    ctaLabel: "Rút tiền về ngân hàng",
    ctaUrl: withdrawUrl,
    siteUrl,
  });

  return {
    subject,
    text: textLines.join("\n"),
    html,
  };
}

interface WalletRow {
  user_id: string;
  balance: number;
  bank_name?: string | null;
  bank_account_no?: string | null;
}

interface WeeklyReminderDbClient {
  from: (table: string) => unknown;
  auth?: {
    admin?: {
      listUsers: (params?: { page?: number; perPage?: number }) => Promise<{
        data?: {
          users?: Array<{
            id: string;
            email?: string | null;
            user_metadata?: Record<string, unknown>;
          }>;
        } | null;
        error?: { message?: string } | null;
      }>;
      getUserById?: (uid: string) => Promise<{
        data?: {
          user?: {
            id: string;
            email?: string | null;
            user_metadata?: Record<string, unknown>;
          } | null;
        } | null;
      }>;
    };
  };
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchAuthUsersMap(
  dbClient: WeeklyReminderDbClient
): Promise<Map<string, { email: string; name: string }>> {
  const map = new Map<string, { email: string; name: string }>();
  const listUsers = dbClient.auth?.admin?.listUsers;
  if (!listUsers) return map;

  for (let page = 1; page <= 10; page++) {
    const res = await listUsers({ page, perPage: 1000 });
    const users = res?.data?.users;
    if (!Array.isArray(users) || users.length === 0) break;

    for (const u of users) {
      const email = (u.email || "").trim();
      if (!email) continue;
      const metaName =
        typeof u.user_metadata?.full_name === "string"
          ? u.user_metadata.full_name
          : typeof u.user_metadata?.name === "string"
            ? u.user_metadata.name
            : "";
      map.set(u.id, { email, name: metaName.trim() });
    }

    if (users.length < 1000) break;
  }

  return map;
}

/**
 * Runs the scheduled withdrawable balance reminder job (Tue 20:00, Fri 20:00, Sat 09:00 VN).
 * Queries all users with `user_wallets.balance >= minBalance` (default 10,000 VND),
 * deduplicates per scheduled day via `weekly_balance_notifications`, and emails each user cleanly.
 */
export async function runWeeklyBalanceReminderJob(options?: {
  minBalance?: number;
  dryRun?: boolean;
  force?: boolean;
  testEmail?: string;
  limit?: number;
  nowMs?: number;
  delayMs?: number;
  dbClient?: WeeklyReminderDbClient | null;
  transporterFactory?: (
    settings: EmailNotificationSettings,
    portOverride?: number
  ) => MailTransporterLike;
}): Promise<WeeklyReminderRunResult> {
  const startedAt = Date.now();
  const nowMs = options?.nowMs ?? startedAt;
  const weekKey = getVietnamReminderSlotKey(nowMs);
  const minBalance = Math.max(
    MIN_WITHDRAWABLE_BALANCE,
    Math.floor(Number(options?.minBalance) || MIN_WITHDRAWABLE_BALANCE)
  );
  const dryRun = Boolean(options?.dryRun);
  const force = Boolean(options?.force);
  const limit = Math.min(500, Math.max(1, Math.floor(Number(options?.limit) || 200)));
  const delayMs = options?.delayMs ?? 250;
  const makeTransporter = options?.transporterFactory ?? createPooledTransporter;
  const siteUrl = getSiteUrl();

  const settings = await getEmailSettings();

  // Optional single-email test preview mode (?testEmail=you@gmail.com)
  const testEmail = options?.testEmail?.trim();
  if (testEmail) {
    if (!testEmail.includes("@")) {
      return {
        success: false,
        dryRun: false,
        testMode: true,
        weekKey,
        minBalance,
        totalEligibleWallets: 0,
        alreadySentCount: 0,
        skippedNoEmailCount: 0,
        attemptedCount: 0,
        sentCount: 0,
        failedCount: 0,
        trackingTableAvailable: true,
        durationMs: Date.now() - startedAt,
        error: "Invalid testEmail address",
      };
    }
    if (!settings.enabled || !settings.smtpPass) {
      return {
        success: false,
        dryRun: false,
        testMode: true,
        weekKey,
        minBalance,
        totalEligibleWallets: 0,
        alreadySentCount: 0,
        skippedNoEmailCount: 0,
        attemptedCount: 0,
        sentCount: 0,
        failedCount: 0,
        trackingTableAvailable: true,
        durationMs: Date.now() - startedAt,
        error: !settings.enabled ? "Email notifications disabled" : "Missing SMTP_PASS",
      };
    }

    const previewMail = buildWeeklyBalanceReminderEmail(
      {
        userId: "test-preview",
        email: testEmail,
        userName: "Bạn",
        balance: 50_000,
        bankName: "MB Bank",
        bankAccountNo: "0123456789",
      },
      siteUrl
    );

    let transporter = makeTransporter(settings);
    try {
      try {
        await transporter.sendMail({
          from: `"${settings.senderName}" <${settings.senderEmail}>`,
          to: testEmail,
          ...previewMail,
        });
      } catch (err) {
        if (settings.smtpPort === 465 && isRetryableConnectionError(err)) {
          transporter.close?.();
          transporter = makeTransporter(settings, 587);
          await transporter.sendMail({
            from: `"${settings.senderName}" <${settings.senderEmail}>`,
            to: testEmail,
            ...previewMail,
          });
        } else {
          throw err;
        }
      }
      return {
        success: true,
        dryRun: false,
        testMode: true,
        weekKey,
        minBalance,
        totalEligibleWallets: 1,
        alreadySentCount: 0,
        skippedNoEmailCount: 0,
        attemptedCount: 1,
        sentCount: 1,
        failedCount: 0,
        trackingTableAvailable: true,
        durationMs: Date.now() - startedAt,
      };
    } catch (err) {
      return {
        success: false,
        dryRun: false,
        testMode: true,
        weekKey,
        minBalance,
        totalEligibleWallets: 1,
        alreadySentCount: 0,
        skippedNoEmailCount: 0,
        attemptedCount: 1,
        sentCount: 0,
        failedCount: 1,
        trackingTableAvailable: true,
        durationMs: Date.now() - startedAt,
        error: err instanceof Error ? err.message : String(err),
      };
    } finally {
      transporter.close?.();
    }
  }

  const dbClient =
    options?.dbClient !== undefined
      ? options.dbClient
      : (getSupabaseAdminClient() as unknown as WeeklyReminderDbClient | null);

  if (!dbClient) {
    return {
      success: false,
      dryRun,
      testMode: false,
      weekKey,
      minBalance,
      totalEligibleWallets: 0,
      alreadySentCount: 0,
      skippedNoEmailCount: 0,
      attemptedCount: 0,
      sentCount: 0,
      failedCount: 0,
      trackingTableAvailable: false,
      durationMs: Date.now() - startedAt,
      error: "Supabase Service Role client is not configured",
    };
  }

  // 1. Fetch all wallets with withdrawable balance >= minBalance
  const walletsQuery = (
    dbClient.from("user_wallets") as {
      select: (cols: string) => {
        gte: (col: string, val: number) => {
          order: (
            col: string,
            opts: { ascending: boolean }
          ) => Promise<{ data: WalletRow[] | null; error: { message?: string } | null }>;
        };
      };
    }
  )
    .select("user_id, balance, bank_name, bank_account_no")
    .gte("balance", minBalance)
    .order("balance", { ascending: false });

  const { data: walletRows, error: walletErr } = await walletsQuery;
  if (walletErr) {
    return {
      success: false,
      dryRun,
      testMode: false,
      weekKey,
      minBalance,
      totalEligibleWallets: 0,
      alreadySentCount: 0,
      skippedNoEmailCount: 0,
      attemptedCount: 0,
      sentCount: 0,
      failedCount: 0,
      trackingTableAvailable: false,
      durationMs: Date.now() - startedAt,
      error: `Failed to query user_wallets: ${walletErr.message || "unknown error"}`,
    };
  }

  const eligibleWallets = Array.isArray(walletRows)
    ? walletRows.filter((w) => Number(w.balance) >= minBalance)
    : [];

  if (eligibleWallets.length === 0) {
    return {
      success: true,
      dryRun,
      testMode: false,
      weekKey,
      minBalance,
      totalEligibleWallets: 0,
      alreadySentCount: 0,
      skippedNoEmailCount: 0,
      attemptedCount: 0,
      sentCount: 0,
      failedCount: 0,
      trackingTableAvailable: true,
      durationMs: Date.now() - startedAt,
    };
  }

  // 2. Check idempotency log for this week (prevent duplicate sends on retries)
  const alreadySentIds = new Set<string>();
  let trackingTableAvailable = true;
  if (!force) {
    try {
      const logRes = await (
        dbClient.from("weekly_balance_notifications") as {
          select: (cols: string) => {
            eq: (col: string, val: string) => {
              eq: (
                col2: string,
                val2: string
              ) => Promise<{
                data: Array<{ user_id: string }> | null;
                error: { message?: string } | null;
              }>;
            };
          };
        }
      )
        .select("user_id")
        .eq("week_key", weekKey)
        .eq("status", "sent");

      if (logRes.error) {
        trackingTableAvailable = false;
      } else if (Array.isArray(logRes.data)) {
        for (const row of logRes.data) {
          if (row.user_id) alreadySentIds.add(row.user_id);
        }
      }
    } catch {
      trackingTableAvailable = false;
    }
  }

  // 3. Resolve emails from auth.users
  const usersMap = await fetchAuthUsersMap(dbClient);
  const toSend: WeeklyBalanceReminderRecipient[] = [];
  let alreadySentCount = 0;
  let skippedNoEmailCount = 0;

  for (const w of eligibleWallets) {
    if (!force && alreadySentIds.has(w.user_id)) {
      alreadySentCount += 1;
      continue;
    }

    let profile = usersMap.get(w.user_id);
    if (!profile && dbClient.auth?.admin?.getUserById) {
      try {
        const res = await dbClient.auth.admin.getUserById(w.user_id);
        const u = res?.data?.user;
        if (u?.email) {
          const name =
            typeof u.user_metadata?.full_name === "string"
              ? u.user_metadata.full_name
              : typeof u.user_metadata?.name === "string"
                ? u.user_metadata.name
                : "";
          profile = { email: u.email.trim(), name: name.trim() };
        }
      } catch {
        // Ignore single lookup error
      }
    }

    if (!profile || !profile.email.includes("@")) {
      skippedNoEmailCount += 1;
      continue;
    }

    toSend.push({
      userId: w.user_id,
      email: profile.email,
      userName: profile.name || undefined,
      balance: Math.round(Number(w.balance)),
      bankName: w.bank_name,
      bankAccountNo: w.bank_account_no,
    });
  }

  const batch = toSend.slice(0, limit);

  if (dryRun) {
    return {
      success: true,
      dryRun: true,
      testMode: false,
      weekKey,
      minBalance,
      totalEligibleWallets: eligibleWallets.length,
      alreadySentCount,
      skippedNoEmailCount,
      attemptedCount: batch.length,
      sentCount: 0,
      failedCount: 0,
      trackingTableAvailable,
      durationMs: Date.now() - startedAt,
      preview: batch.slice(0, 20).map((r) => ({
        email: maskEmail(r.email),
        balance: r.balance,
        hasBank: Boolean(r.bankName && r.bankAccountNo),
      })),
    };
  }

  if (!settings.enabled || !settings.smtpPass) {
    return {
      success: false,
      dryRun: false,
      testMode: false,
      weekKey,
      minBalance,
      totalEligibleWallets: eligibleWallets.length,
      alreadySentCount,
      skippedNoEmailCount,
      attemptedCount: 0,
      sentCount: 0,
      failedCount: 0,
      trackingTableAvailable,
      durationMs: Date.now() - startedAt,
      error: !settings.enabled ? "Email notifications are disabled" : "Missing SMTP_PASS",
    };
  }

  // 4. Send emails using one pooled SMTP transporter with port 465 -> 587 automatic fallback
  let transporter = makeTransporter(settings);
  let usingFallbackPort = false;
  let sentCount = 0;
  let failedCount = 0;
  const errors: { email: string; error: string }[] = [];

  const recordLog = async (
    recipient: WeeklyBalanceReminderRecipient,
    status: "sent" | "failed",
    messageId?: string,
    errorMessage?: string
  ) => {
    if (!trackingTableAvailable) return;
    try {
      const table = dbClient.from("weekly_balance_notifications") as {
        upsert?: (
          row: Record<string, unknown>,
          opts: { onConflict: string }
        ) => Promise<{ error?: { message?: string } | null }>;
      };
      if (table?.upsert) {
        const { error } = await table.upsert(
          {
            user_id: recipient.userId,
            week_key: weekKey,
            email: recipient.email,
            balance_snapshot: recipient.balance,
            status,
            message_id: messageId || null,
            error_message: errorMessage ? errorMessage.slice(0, 300) : null,
            sent_at: new Date().toISOString(),
          },
          { onConflict: "user_id,week_key" }
        );
        if (error) trackingTableAvailable = false;
      }
    } catch {
      trackingTableAvailable = false;
    }
  };

  const sendOne = async (recipient: WeeklyBalanceReminderRecipient, allowPortFallback: boolean) => {
    const mail = buildWeeklyBalanceReminderEmail(recipient, siteUrl);
    const payload = {
      from: `"${settings.senderName}" <${settings.senderEmail}>`,
      to: recipient.email,
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
    };

    try {
      let info: { messageId?: string };
      try {
        info = await transporter.sendMail(payload);
      } catch (sendErr) {
        if (
          allowPortFallback &&
          !usingFallbackPort &&
          settings.smtpPort === 465 &&
          isRetryableConnectionError(sendErr)
        ) {
          transporter.close?.();
          transporter = makeTransporter(settings, 587);
          usingFallbackPort = true;
          info = await transporter.sendMail(payload);
        } else {
          throw sendErr;
        }
      }

      sentCount += 1;
      await recordLog(recipient, "sent", info?.messageId);
    } catch (err) {
      failedCount += 1;
      const msg = err instanceof Error ? err.message : String(err);
      if (errors.length < 10) {
        errors.push({ email: maskEmail(recipient.email), error: msg });
      }
      await recordLog(recipient, "failed", undefined, msg);
    }
  };

  try {
    if (batch.length > 0) {
      // Send first email sequentially so any 465 -> 587 SMTP fallback completes cleanly before parallelizing
      await sendOne(batch[0], true);

      // Send remaining emails with bounded async concurrency (3 parallel) so Gmail SMTP never rate-limits
      const CONCURRENCY = 3;
      for (let i = 1; i < batch.length; i += CONCURRENCY) {
        const chunk = batch.slice(i, i + CONCURRENCY);
        await Promise.all(chunk.map((recipient) => sendOne(recipient, false)));
        if (delayMs > 0 && i + CONCURRENCY < batch.length) {
          await sleep(delayMs);
        }
      }
    }
  } finally {
    transporter.close?.();
  }

  return {
    success: failedCount === 0 || sentCount > 0,
    dryRun: false,
    testMode: false,
    weekKey,
    minBalance,
    totalEligibleWallets: eligibleWallets.length,
    alreadySentCount,
    skippedNoEmailCount,
    attemptedCount: batch.length,
    sentCount,
    failedCount,
    trackingTableAvailable,
    durationMs: Date.now() - startedAt,
    ...(errors.length > 0 ? { errors } : {}),
  };
}
