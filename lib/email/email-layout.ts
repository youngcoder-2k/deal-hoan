import nodemailer from "nodemailer";
import { SITE_CONTACT } from "@/lib/content/contact";
import type { EmailNotificationSettings } from "./email-config";

export type EmailRowIcon =
  | "check"
  | "clock"
  | "bank"
  | "card"
  | "hash"
  | "person";

export type EmailHeroArt =
  | "hero-wallet.png"
  | "hero-gift.png"
  | "hero-coins.png"
  | "hero-admin-bell.png";

export interface EmailDetailRow {
  icon: EmailRowIcon;
  label: string;
  value: string;
}

export interface EmailSummaryRow {
  label: string;
  value: string;
}

export interface DealHoanEmailTemplateOptions {
  /** Document title / fallback aria label */
  documentTitle: string;
  /** Hidden inbox preview text */
  preheader: string;
  /** 'user' shows Ví hoàn tiền + Hotline footer; 'admin' shows Quản trị badge + internal footer */
  audience?: "user" | "admin";
  /** Hero headline (e.g. "Tiền hoàn đã được duyệt") */
  heroTitle: string;
  /** Prominent formatted amount (e.g. "+32.500đ" or "150.000đ") */
  heroAmount: string;
  /** Green (#13804b) for positive / success / withdrawable; Orange (#d24b11) for pending / admin action */
  amountTone: "green" | "orange";
  /** Right-side 3D hero PNG asset under /email/ */
  heroArt: EmailHeroArt;
  /** Greeting bold name (e.g. "Minh Anh" or "đội ngũ DealHoàn") */
  greetingName: string;
  /** Concise body sentence(s) right below greeting */
  leadText: string;
  /** Detail rows inside the rounded #fcfcfc box */
  rows?: EmailDetailRow[];
  /** Optional emphasized bottom row separated by a dashed divider (e.g. Số dư khả dụng mới) */
  summaryRow?: EmailSummaryRow;
  /** Primary full-width orange CTA label */
  ctaLabel: string;
  /** Primary CTA destination URL */
  ctaUrl: string;
  /** Base site URL used to resolve hosted /email/* PNG assets */
  siteUrl: string;
}

export function escapeHtml(value: string): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Formats integer VND using Vietnamese dot separators and compact lowercase `đ` (e.g. `32.500đ`).
 */
export function formatVndCompact(amount: number): string {
  const safe = Math.max(0, Math.round(Number(amount) || 0));
  return `${safe.toLocaleString("vi-VN")}đ`;
}

/**
 * Formats timestamp in Asia/Ho_Chi_Minh timezone matching the design: `HH:mm · DD/MM/YYYY`.
 */
export function formatVietnamCompactTime(input?: string | number | Date): string {
  try {
    const date = input instanceof Date ? input : input !== undefined ? new Date(input) : new Date();
    if (!Number.isFinite(date.getTime())) {
      return formatVietnamCompactTime(new Date());
    }
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Ho_Chi_Minh",
      hour: "2-digit",
      minute: "2-digit",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour12: false,
    }).formatToParts(date);

    const map: Record<string, string> = {};
    for (const part of parts) {
      map[part.type] = part.value;
    }
    const hh = map.hour || "00";
    const mm = map.minute || "00";
    const dd = map.day || "01";
    const mo = map.month || "01";
    const yyyy = map.year || String(date.getFullYear());
    return `${hh}:${mm} · ${dd}/${mo}/${yyyy}`;
  } catch {
    return typeof input === "string" && input ? input : new Date().toLocaleString("vi-VN");
  }
}

/**
 * Masks bank account number in clean bullet format for email UI: `•••• 6829`.
 */
export function maskBankAccountDisplay(accountNo?: string | null): string {
  const clean = String(accountNo || "").replace(/\s+/g, "").trim();
  if (!clean) return "";
  if (clean.length <= 4) return "••••";
  return `•••• ${clean.slice(-4)}`;
}

/**
 * Combines bank name + masked account number as `MB Bank · •••• 6829`.
 */
export function formatBankAccountSummary(
  bankName?: string | null,
  accountNo?: string | null
): string {
  const bank = String(bankName || "").trim();
  const masked = maskBankAccountDisplay(accountNo);
  if (bank && masked) return `${bank} · ${masked}`;
  return bank || masked || "Đang cập nhật";
}

/**
 * Formats withdrawal ID into a crisp short display code like `#DH8F21A4`.
 */
export function formatWithdrawalShortCode(withdrawalId: string): string {
  const raw = String(withdrawalId || "").trim();
  if (!raw) return "#DH000000";
  const compact = raw.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
  if (!compact) return `#${raw.slice(0, 12).toUpperCase()}`;
  if (compact.startsWith("DH")) {
    return `#${compact.slice(0, 8)}`;
  }
  if (/^[0-9A-F]{8,}$/.test(compact)) {
    return `#DH${compact.slice(0, 6)}`;
  }
  return `#${compact.slice(0, 10)}`;
}

export function getEmailSiteUrl(): string {
  const url =
    process.env.NEXT_PUBLIC_SITE_URL ||
    process.env.SITE_URL ||
    (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : "https://www.dealhoan.com");
  return url.replace(/\/+$/, "");
}

export function createSmtpTransporter(
  settings: EmailNotificationSettings,
  portOverride?: number
) {
  const port = portOverride ?? settings.smtpPort;
  const isSsl = port === 465;

  return nodemailer.createTransport({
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

export function isRetryableSmtpError(err: unknown): boolean {
  const code =
    typeof err === "object" && err && "code" in err
      ? String((err as { code?: unknown }).code || "")
      : "";
  const msg = err instanceof Error ? err.message : String(err || "");
  return /ETIMEDOUT|ECONNECTION|ESOCKET|ECONNREFUSED|ECONNRESET|Greeting never received|Connection timeout/i.test(
    `${code} ${msg}`
  );
}

export async function sendMailReliable(
  settings: EmailNotificationSettings,
  mailOptions: {
    from: string;
    to: string | string[];
    subject: string;
    text: string;
    html: string;
  }
) {
  const primaryTransporter = createSmtpTransporter(settings);
  try {
    return await primaryTransporter.sendMail(mailOptions);
  } catch (primaryErr) {
    // Fallback from SSL 465 to STARTTLS 587 on transient cloud network/timeout errors
    if (settings.smtpPort === 465 && isRetryableSmtpError(primaryErr)) {
      console.warn(
        "[Email Notification] Cổng 465 gặp lỗi kết nối, tự động thử lại qua cổng 587 (STARTTLS)..."
      );
      const fallbackTransporter = createSmtpTransporter(settings, 587);
      try {
        return await fallbackTransporter.sendMail(mailOptions);
      } finally {
        if (typeof fallbackTransporter.close === "function") {
          fallbackTransporter.close();
        }
      }
    }
    throw primaryErr;
  } finally {
    if (typeof primaryTransporter.close === "function") {
      primaryTransporter.close();
    }
  }
}

/**
 * Waits for an email promise within a safe timeout budget before returning an HTTP response
 * so serverless runtimes (Vercel) do not freeze before SMTP delivery completes.
 */
export async function awaitEmailWithinBudget<T>(
  promise: Promise<T>,
  budgetMs = 8000
): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), budgetMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

const HERO_ART_DIMENSIONS: Record<EmailHeroArt, { width: number; cellWidth: number; rightPad: number }> = {
  "hero-wallet.png": { width: 204, cellWidth: 210, rightPad: 0 },
  "hero-gift.png": { width: 170, cellWidth: 196, rightPad: 14 },
  "hero-coins.png": { width: 186, cellWidth: 198, rightPad: 8 },
  "hero-admin-bell.png": { width: 184, cellWidth: 196, rightPad: 8 },
};

/**
 * Renders the unified DealHoàn email card using email-client-safe tables, inline styles,
 * hosted 2x PNG illustrations & icons (zero stripped SVGs), and mobile responsive rules.
 */
export function buildDealHoanEmailHtml(options: DealHoanEmailTemplateOptions): string {
  const isAdmin = options.audience === "admin";
  const baseUrl = options.siteUrl.replace(/\/+$/, "");
  const assetBase = `${baseUrl}/email`;
  const amountColor = options.amountTone === "orange" ? "#d24b11" : "#13804b";
  const artMeta = HERO_ART_DIMENSIONS[options.heroArt];

  const safeTitle = escapeHtml(options.documentTitle);
  const safePreheader = escapeHtml(options.preheader);
  const safeHeroTitle = escapeHtml(options.heroTitle);
  const safeHeroAmount = escapeHtml(options.heroAmount);
  const safeGreetingName = escapeHtml(options.greetingName);
  const safeLeadText = escapeHtml(options.leadText);
  const safeCtaLabel = escapeHtml(options.ctaLabel);
  const safeCtaUrl = escapeHtml(options.ctaUrl);

  const rows = Array.isArray(options.rows) ? options.rows : [];
  const hasDetailsBox = rows.length > 0 || Boolean(options.summaryRow);

  const detailRowsHtml = rows
    .map((row, idx) => {
      const topPad = idx === 0 ? "0" : "12px";
      return `<tr>
                    <td class="dh-row-label" valign="middle" style="padding:${topPad} 8px 0 0;font-family:'Be Vietnam Pro',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:14px;line-height:1.45;color:#606775;white-space:nowrap;">
                      <img src="${assetBase}/icon-${row.icon}.png" width="16" height="16" alt="" style="display:inline-block;width:16px;height:16px;vertical-align:-3px;margin-right:8px;border:0;" class="dh-row-icon" />${escapeHtml(row.label)}
                    </td>
                    <td class="dh-row-value" align="right" valign="middle" style="padding:${topPad} 0 0 8px;font-family:'Be Vietnam Pro',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:14px;line-height:1.45;font-weight:600;color:#242c38;">
                      ${escapeHtml(row.value)}
                    </td>
                  </tr>`;
    })
    .join("\n");

  const summaryRowHtml = options.summaryRow
    ? `${
        rows.length > 0
          ? `<tr>
                    <td colspan="2" style="padding:13px 0 0 0;">
                      <div style="border-top:1px dashed #dadde1;font-size:0;line-height:0;height:1px;">&nbsp;</div>
                    </td>
                  </tr>`
          : ""
      }
                  <tr>
                    <td class="dh-sum-label" valign="middle" style="padding:${rows.length > 0 ? "13px" : "0"} 8px 0 0;font-family:'Be Vietnam Pro',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:14px;line-height:1.4;font-weight:600;color:#242c38;">
                      ${escapeHtml(options.summaryRow.label)}
                    </td>
                    <td class="dh-sum-value" align="right" valign="middle" style="padding:${rows.length > 0 ? "13px" : "0"} 0 0 8px;font-family:'Be Vietnam Pro',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:21px;line-height:1.25;font-weight:800;letter-spacing:-0.65px;color:#242c38;white-space:nowrap;">
                      ${escapeHtml(options.summaryRow.value)}
                    </td>
                  </tr>`
    : "";

  const detailsBoxHtml = hasDetailsBox
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:21px 0 24px 0;border-collapse:separate;border:1px solid #e8e8e9;border-radius:15px;background-color:#fcfcfc;" class="dh-details">
                <tr>
                  <td style="padding:15px 18px;" class="dh-details-pad">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
                      ${detailRowsHtml}
                      ${summaryRowHtml}
                    </table>
                  </td>
                </tr>
              </table>`
    : `<div style="height:22px;line-height:22px;font-size:0;">&nbsp;</div>`;

  const headerBadgeHtml = isAdmin
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="right" style="border-collapse:separate;background-color:#fff3e7;border-radius:18px;">
                    <tr>
                      <td class="dh-admin-pill" style="padding:6px 11px;font-family:'Be Vietnam Pro',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:13px;line-height:1.2;font-weight:600;color:#9b471a;white-space:nowrap;">
                        <img src="${assetBase}/icon-shield-admin.png" width="16" height="16" alt="" style="display:inline-block;width:16px;height:16px;vertical-align:-3px;margin-right:6px;border:0;" />Quản trị
                      </td>
                    </tr>
                  </table>`
    : `<span class="dh-header-badge" style="font-family:'Be Vietnam Pro',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:13px;line-height:1.2;font-weight:500;color:#69707c;white-space:nowrap;">
                    <img src="${assetBase}/icon-wallet.png" width="16" height="16" alt="" style="display:inline-block;width:16px;height:16px;vertical-align:-3px;margin-right:6px;border:0;" />Ví hoàn tiền
                  </span>`;

  const footerContentHtml = isAdmin
    ? `<img src="${assetBase}/icon-shield-footer.png" width="16" height="16" alt="" style="display:inline-block;width:16px;height:16px;vertical-align:-3px;margin-right:6px;border:0;" />Thông báo nội bộ · Chỉ dành cho quản trị viên`
    : `<img src="${assetBase}/icon-headset.png" width="16" height="16" alt="" style="display:inline-block;width:16px;height:16px;vertical-align:-3px;margin-right:6px;border:0;" />Cần hỗ trợ?&nbsp;<a href="${escapeHtml(
        SITE_CONTACT.hotlineHref
      )}" style="color:#333b48;font-weight:600;text-decoration:none;">${escapeHtml(
        SITE_CONTACT.hotlineDisplay
      )}</a>`;

  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="x-apple-disable-message-reformatting" />
  <meta name="color-scheme" content="light only" />
  <meta name="supported-color-schemes" content="light only" />
  <title>${safeTitle}</title>
  <style>
    @import url('https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;500;600;700;800&display=swap');
    body, table, td, a { -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
    table, td { mso-table-lspace: 0pt; mso-table-rspace: 0pt; }
    img { -ms-interpolation-mode: bicubic; border: 0; outline: none; text-decoration: none; }
    body { margin: 0 !important; padding: 0 !important; background-color: #f5f3f0 !important; }
    @media only screen and (max-width: 545px) {
      .dh-outer-pad { padding: 14px 10px !important; }
      .dh-card { border-radius: 16px !important; }
      .dh-header-pad { padding: 18px 17px !important; }
      .dh-logo { width: 124px !important; max-width: 124px !important; }
      .dh-header-badge { font-size: 11.5px !important; }
      .dh-admin-pill { padding: 4px 9px !important; font-size: 11.5px !important; }
      .dh-hero-left { padding: 24px 6px 26px 17px !important; }
      .dh-hero-title { font-size: 15px !important; letter-spacing: -0.3px !important; }
      .dh-amount { font-size: 31px !important; letter-spacing: -1px !important; }
      .dh-hero-right { width: 132px !important; padding: 4px 4px 4px 0 !important; }
      .dh-hero-art { width: 126px !important; max-width: 126px !important; }
      .dh-body-pad { padding: 20px 17px !important; }
      .dh-copy { font-size: 14px !important; }
      .dh-details { margin: 17px 0 19px 0 !important; }
      .dh-details-pad { padding: 13px 12px !important; }
      .dh-row-label, .dh-row-value { font-size: 12.5px !important; }
      .dh-row-icon { width: 14px !important; height: 14px !important; margin-right: 5px !important; }
      .dh-sum-label { font-size: 13px !important; }
      .dh-sum-value { font-size: 18px !important; }
      .dh-cta { height: 46px !important; line-height: 46px !important; font-size: 15px !important; }
      .dh-footer { font-size: 12px !important; padding: 15px 10px !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;background-color:#f5f3f0;font-family:'Be Vietnam Pro',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#20242e;-webkit-font-smoothing:antialiased;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:#f5f3f0;mso-hide:all;">${safePreheader}&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;</div>

  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f5f3f0;border-collapse:collapse;">
    <tr>
      <td align="center" class="dh-outer-pad" style="padding:28px 14px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="dh-card" style="max-width:560px;width:100%;background-color:#ffffff;border:1px solid #eae7e3;border-radius:22px;overflow:hidden;box-shadow:0 8px 24px rgba(68,49,19,0.04);border-collapse:separate;">
          <!-- Header -->
          <tr>
            <td class="dh-header-pad" style="padding:22px 30px;background-color:#ffffff;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
                <tr>
                  <td align="left" valign="middle">
                    <a href="${escapeHtml(baseUrl)}" target="_blank" rel="noopener noreferrer" style="text-decoration:none;">
                      <img src="${assetBase}/deal-hoan-header.png" width="156" alt="DealHoàn" class="dh-logo" style="display:block;width:156px;max-width:156px;height:auto;border:0;" />
                    </a>
                  </td>
                  <td align="right" valign="middle">
                    ${headerBadgeHtml}
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Warm Peach Hero Banner -->
          <tr>
            <td background="${assetBase}/hero-bg.png" style="background-color:#ffebd7;background-image:url('${assetBase}/hero-bg.png'),linear-gradient(110deg,#fff6ed 0%,#ffebd7 68%,#ffdcc1);background-size:cover;background-position:center;padding:0;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
                <tr>
                  <td class="dh-hero-left" valign="middle" style="padding:32px 6px 34px 30px;">
                    <h1 class="dh-hero-title" style="margin:0;font-family:'Be Vietnam Pro',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:19px;line-height:1.32;font-weight:700;letter-spacing:-0.5px;color:#562612;">
                      ${safeHeroTitle}
                    </h1>
                    <div class="dh-amount" style="margin:7px 0 0 0;font-family:'Be Vietnam Pro',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:44px;line-height:1.18;font-weight:800;letter-spacing:-1.8px;color:${amountColor};white-space:nowrap;">
                      ${safeHeroAmount}
                    </div>
                  </td>
                  <td class="dh-hero-right" width="${artMeta.cellWidth}" align="right" valign="middle" style="width:${artMeta.cellWidth}px;padding:6px ${artMeta.rightPad}px 6px 0;">
                    <img src="${assetBase}/${options.heroArt}" width="${artMeta.width}" alt="" class="dh-hero-art" style="display:block;width:${artMeta.width}px;max-width:${artMeta.width}px;height:auto;border:0;margin-left:auto;" />
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Main Body -->
          <tr>
            <td class="dh-body-pad" style="padding:26px 30px 24px 30px;background-color:#ffffff;">
              <p class="dh-copy" style="margin:0;font-family:'Be Vietnam Pro',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.58;color:#20242e;">
                Chào <strong style="font-weight:700;color:#20242e;">${safeGreetingName}</strong>,
              </p>
              <p class="dh-copy" style="margin:5px 0 0 0;font-family:'Be Vietnam Pro',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.58;color:#484f5a;">
                ${safeLeadText}
              </p>

              ${detailsBoxHtml}

              <!-- Full-width Primary CTA Button -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
                <tr>
                  <td align="center" style="border-radius:12px;background-color:#f24919;">
                    <a href="${safeCtaUrl}" target="_blank" rel="noopener noreferrer" class="dh-cta" style="display:block;width:100%;box-sizing:border-box;background-color:#f24919;color:#ffffff;text-decoration:none;text-align:center;font-family:'Be Vietnam Pro',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:16px;font-weight:700;line-height:52px;height:52px;border-radius:12px;">
                      ${safeCtaLabel}&nbsp;<img src="${assetBase}/icon-arrow-white.png" width="18" height="18" alt="→" style="display:inline-block;width:18px;height:18px;vertical-align:-3px;margin-left:4px;border:0;" />
                    </a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td class="dh-footer" align="center" style="border-top:1px solid #eeeef0;padding:18px 14px;background-color:#ffffff;font-family:'Be Vietnam Pro',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:13px;line-height:1.5;color:${isAdmin ? "#6b7280" : "#6e737e"};">
              ${footerContentHtml}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}
