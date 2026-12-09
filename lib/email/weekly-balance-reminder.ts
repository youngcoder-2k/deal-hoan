import nodemailer from "nodemailer";
import { SITE_CONTACT } from "@/lib/content/contact";
import { getSupabaseAdminClient } from "@/lib/auth/admin";
import { getEmailSettings, type EmailNotificationSettings } from "./email-config";

export const MIN_WITHDRAWABLE_BALANCE = 10_000;
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

export interface WeeklyBalanceReminderRecipient {
  userId: string;
  email: string;
  userName?: string;
  balance: number;
  pendingBalance?: number;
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
  preview?: { email: string; balance: number; pendingBalance: number; hasBank: boolean }[];
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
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
 * (YYYY-MM-DD), so duplicate triggers within the same weekly cycle never spam users twice.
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
    maxConnections: 2,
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
  const pendingBalance = Math.max(0, Math.round(recipient.pendingBalance || 0));
  const pendingStr = pendingBalance > 0 ? formatVnd(pendingBalance) : "";
  const displayName = (recipient.userName || "").trim() || "bạn";
  const safeName = escapeHtml(displayName);
  const safeBalance = escapeHtml(balanceStr);
  const safePending = escapeHtml(pendingStr);
  const withdrawUrl = `${siteUrl.replace(/\/+$/, "")}/?open=withdraw`;
  const safeWithdrawUrl = escapeHtml(withdrawUrl);

  const bankName = (recipient.bankName || "").trim();
  const maskedAcc = maskBankAccount(recipient.bankAccountNo);
  const hasBank = Boolean(bankName && maskedAcc);
  const safeBankSummary = escapeHtml(`${bankName} · ${maskedAcc}`);

  const subject = `[DealHoàn] 💰 Bạn đang có ${balanceStr} có thể rút về ngân hàng!`;

  const textLines = [
    `Xin chào ${displayName},`,
    "",
    `Cuối tuần vui vẻ! Ví DealHoàn của bạn hiện đang có số dư khả dụng: ${balanceStr} (đã đủ mức rút tối thiểu 10.000đ).`,
    pendingStr ? `Ngoài ra, bạn còn ${pendingStr} tiền hoàn từ đơn hàng đang chờ duyệt.` : "",
    hasBank
      ? `Tài khoản nhận tiền đã lưu: ${bankName} (${maskedAcc}).`
      : "Bạn chỉ cần vào Ví DealHoàn, cập nhật số tài khoản ngân hàng và gửi lệnh rút trong 30 giây.",
    "",
    `Vào ví rút tiền ngay: ${withdrawUrl}`,
    "",
    `Hỗ trợ DealHoàn · Hotline: ${SITE_CONTACT.hotlineDisplay} · Email: dealhoan@gmail.com`,
  ].filter((line, idx, arr) => !(line === "" && arr[idx - 1] === ""));

  const html = `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Nhắc Rút Tiền Hoàn DealHoàn</title>
</head>
<body style="margin:0;padding:0;background-color:#faf3ef;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#171717;">
  <div style="width:100%;background-color:#faf3ef;padding:28px 14px;box-sizing:border-box;">
    <div style="max-width:540px;margin:0 auto;background-color:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #f0e4dc;box-shadow:0 6px 24px rgba(180,76,16,0.08);">
      <div style="background:linear-gradient(135deg,#d73211 0%,#fa4b23 60%,#ff7a45 100%);padding:22px 24px;text-align:center;color:#ffffff;">
        <h1 style="margin:0;font-size:23px;font-weight:800;letter-spacing:-0.4px;">DealHoàn</h1>
        <p style="margin:6px 0 0;font-size:13px;opacity:0.94;">Thông báo số dư khả dụng cuối tuần</p>
      </div>

      <div style="padding:26px 24px;">
        <p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#334155;">
          Xin chào <strong>${safeName}</strong>,<br>
          Ví hoàn tiền DealHoàn của bạn đã đủ điều kiện rút về tài khoản ngân hàng (tối thiểu 10.000đ).
        </p>

        <div style="background-color:#f0fdf4;border:1px solid #bbf7d0;border-radius:14px;padding:18px 16px;text-align:center;margin-bottom:18px;">
          <div style="font-size:12px;font-weight:700;color:#15803d;text-transform:uppercase;letter-spacing:0.4px;margin-bottom:4px;">
            Số dư khả dụng có thể rút
          </div>
          <div style="font-size:34px;font-weight:900;color:#16a34a;letter-spacing:-1px;line-height:1.15;">
            ${safeBalance}
          </div>
          ${
            pendingStr
              ? `<div style="margin-top:8px;font-size:12.5px;color:#475569;">Đang chờ duyệt thêm: <strong>${safePending}</strong></div>`
              : ""
          }
        </div>

        <div style="background-color:#fffaf7;border:1px solid #f2e4dc;border-radius:12px;padding:13px 15px;font-size:13.5px;line-height:1.55;color:#475569;margin-bottom:20px;">
          ${
            hasBank
              ? `🏦 Tài khoản nhận tiền đã lưu: <strong style="color:#171717;">${safeBankSummary}</strong>`
              : "🏦 Bạn chưa lưu tài khoản ngân hàng — chỉ mất 30 giây cập nhật ngay trong mục <strong>Rút tiền</strong>."
          }
        </div>

        <a href="${safeWithdrawUrl}" target="_blank" style="display:block;width:100%;box-sizing:border-box;background-color:#fa4b23;color:#ffffff;text-align:center;padding:14px 20px;border-radius:11px;text-decoration:none;font-size:15px;font-weight:800;">
          👉 Vào Ví Rút Tiền Ngay
        </a>

        <p style="margin:14px 0 0;text-align:center;font-size:12px;color:#94a3b8;">
          Rút tiền miễn phí 24/7 qua Napas247 · Không giới hạn thời gian giữ số dư
        </p>
      </div>

      <div style="background-color:#faf8f6;border-top:1px solid #f0e4dc;padding:16px 24px;text-align:center;font-size:12px;color:#94a3b8;line-height:1.6;">
        Thông báo định kỳ lúc 9:00 sáng Thứ 7 hàng tuần từ <strong>DealHoàn</strong>.<br>
        Hotline: ${escapeHtml(SITE_CONTACT.hotlineDisplay)} · Email: dealhoan@gmail.com
      </div>
    </div>
  </div>
</body>
</html>`;

  return {
    subject,
    text: textLines.join("\n"),
    html,
  };
}

interface WalletRow {
  user_id: string;
  balance: number;
  pending_balance?: number | null;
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
 * Runs the weekly Saturday 09:00 AM (VN) withdrawable balance reminder job.
 * Queries all users with `user_wallets.balance >= minBalance` (default 10,000 VND),
 * deduplicates per week via `weekly_balance_notifications`, and emails each user cleanly.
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
  const weekKey = getVietnamWeekKey(nowMs);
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
        pendingBalance: 15_000,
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
    .select("user_id, balance, pending_balance, bank_name, bank_account_no")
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
      pendingBalance: Math.round(Number(w.pending_balance || 0)),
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
        pendingBalance: r.pendingBalance || 0,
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

  try {
    for (let i = 0; i < batch.length; i++) {
      const recipient = batch[i];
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
          if (!usingFallbackPort && settings.smtpPort === 465 && isRetryableConnectionError(sendErr)) {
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

      if (delayMs > 0 && i < batch.length - 1) {
        await sleep(delayMs);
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
