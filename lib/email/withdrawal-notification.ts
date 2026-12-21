import { SITE_CONTACT } from "@/lib/content/contact";
import { getEmailSettings } from "./email-config";
import {
  awaitEmailWithinBudget,
  buildDealHoanEmailHtml,
  formatBankAccountSummary,
  formatVietnamCompactTime,
  formatVndCompact,
  formatWithdrawalShortCode,
  getEmailSiteUrl,
  sendMailReliable,
} from "./email-layout";

export { awaitEmailWithinBudget };

export interface WithdrawalAlertData {
  withdrawalId: string;
  userId: string;
  userEmail?: string;
  userName?: string;
  userRefCode?: string;
  amount: number;
  bankName: string;
  bankAccountNo: string;
  bankAccountName: string;
  createdAt?: string;
  note?: string | null;
}

export interface UserWithdrawalSuccessAlertData {
  withdrawalId: string;
  userId: string;
  userEmail: string;
  userName?: string;
  amount: number;
  bankName: string;
  bankAccountNo: string;
  bankAccountName: string;
  completedAt?: string;
  note?: string | null;
}

export interface BuiltWithdrawalEmail {
  subject: string;
  html: string;
  text: string;
}

export function buildWithdrawalAdminEmail(
  data: WithdrawalAlertData,
  siteUrl = getEmailSiteUrl()
): BuiltWithdrawalEmail {
  const formattedAmount = formatVndCompact(data.amount);
  const timeStr = formatVietnamCompactTime(data.createdAt);
  const requesterName = (data.userName || data.bankAccountName || data.userEmail || "Khách hàng").trim();
  const userRef = (data.userRefCode || `u_${data.userId.slice(0, 8)}`).trim();
  const shortCode = formatWithdrawalShortCode(data.withdrawalId);
  const accountSummary = formatBankAccountSummary(data.bankName, data.bankAccountNo);
  const adminUrl = `${siteUrl.replace(/\/+$/, "")}/admin?tab=withdrawals`;

  const subject = `[Quản trị] Lệnh rút ${formattedAmount} đang chờ xử lý`;
  const leadText = `${requesterName} vừa gửi yêu cầu rút tiền. Vui lòng đối chiếu thông tin người nhận trước khi duyệt.`;

  const html = buildDealHoanEmailHtml({
    documentTitle: "Có lệnh rút tiền mới - DealHoàn",
    preheader: `${requesterName} vừa gửi yêu cầu rút ${formattedAmount} (${shortCode}). Kiểm tra lệnh rút trên trang quản trị.`,
    audience: "admin",
    heroTitle: "Có lệnh rút tiền mới",
    heroAmount: formattedAmount,
    amountTone: "orange",
    heroArt: "hero-admin-bell.png",
    greetingName: "đội ngũ DealHoàn",
    leadText,
    rows: [
      { icon: "hash", label: "Mã lệnh rút", value: shortCode },
      { icon: "person", label: "Mã người dùng", value: userRef },
      { icon: "bank", label: "Tài khoản nhận", value: accountSummary },
      { icon: "clock", label: "Thời gian gửi", value: timeStr },
    ],
    ctaLabel: "Kiểm tra lệnh rút",
    ctaUrl: adminUrl,
    siteUrl,
  });

  const text = [
    `[Quản trị] Có lệnh rút tiền mới: ${formattedAmount}`,
    "",
    "Chào đội ngũ DealHoàn,",
    leadText,
    "",
    `- Mã lệnh rút: ${shortCode} (${data.withdrawalId})`,
    `- Mã người dùng: ${userRef}`,
    `- Email người dùng: ${data.userEmail || "Chưa cập nhật"}`,
    `- Tài khoản nhận: ${accountSummary}`,
    `- Chủ tài khoản: ${(data.bankAccountName || "").toUpperCase()}`,
    `- Thời gian gửi: ${timeStr}`,
    "",
    `Kiểm tra lệnh rút: ${adminUrl}`,
    "Thông báo nội bộ · Chỉ dành cho quản trị viên",
  ].join("\n");

  return { subject, html, text };
}

export function buildWithdrawalSuccessEmail(
  data: UserWithdrawalSuccessAlertData,
  siteUrl = getEmailSiteUrl()
): BuiltWithdrawalEmail {
  const formattedAmount = formatVndCompact(data.amount);
  const timeStr = formatVietnamCompactTime(data.completedAt);
  const displayName = (data.userName || data.bankAccountName || data.userEmail.split("@")[0] || "bạn").trim();
  const shortCode = formatWithdrawalShortCode(data.withdrawalId);
  const accountSummary = formatBankAccountSummary(data.bankName, data.bankAccountNo);
  const accountOwner = (data.bankAccountName || displayName).trim().toUpperCase();
  const historyUrl = `${siteUrl.replace(/\/+$/, "")}/?open=withdraw`;
  const bankLabel = String(data.bankName || "").trim();

  const subject = bankLabel
    ? `DealHoàn đã chuyển thành công ${formattedAmount} đến ${bankLabel}`
    : `DealHoàn đã chuyển tiền thành công ${formattedAmount}`;
  const leadText =
    "DealHoàn đã chuyển tiền đến tài khoản bên dưới. Bạn có thể kiểm tra số dư trên ứng dụng ngân hàng.";

  const html = buildDealHoanEmailHtml({
    documentTitle: "Chuyển tiền thành công - DealHoàn",
    preheader: `DealHoàn đã chuyển ${formattedAmount} đến ${accountSummary}. Kiểm tra số dư trên ứng dụng ngân hàng.`,
    audience: "user",
    heroTitle: "Chuyển tiền thành công",
    heroAmount: formattedAmount,
    amountTone: "green",
    heroArt: "hero-wallet.png",
    greetingName: displayName,
    leadText,
    rows: [
      { icon: "hash", label: "Mã lệnh rút", value: shortCode },
      { icon: "bank", label: "Tài khoản nhận", value: accountSummary },
      { icon: "person", label: "Chủ tài khoản", value: accountOwner },
      { icon: "clock", label: "Đã chuyển lúc", value: timeStr },
    ],
    ctaLabel: "Xem lịch sử rút tiền",
    ctaUrl: historyUrl,
    siteUrl,
  });

  const text = [
    `[DealHoàn] Chuyển tiền thành công: ${formattedAmount}`,
    "",
    `Chào ${displayName},`,
    leadText,
    "",
    `- Mã lệnh rút: ${shortCode}`,
    `- Tài khoản nhận: ${accountSummary}`,
    `- Chủ tài khoản: ${accountOwner}`,
    `- Đã chuyển lúc: ${timeStr}`,
    "",
    `Xem lịch sử rút tiền: ${historyUrl}`,
    `Cần hỗ trợ? ${SITE_CONTACT.hotlineDisplay}`,
  ].join("\n");

  return { subject, html, text };
}

/**
 * Gửi email thông báo cho tất cả Admin khi có người dùng gửi lệnh rút tiền mới.
 * Hàm này an toàn (safe non-blocking) — không bao giờ ném ngoại lệ làm gián đoạn luồng rút tiền.
 */
export async function sendWithdrawalAlertToAdmins(
  data: WithdrawalAlertData
): Promise<{ success: boolean; messageId?: string; error?: string }> {
  try {
    const settings = await getEmailSettings();

    if (!settings.enabled) {
      console.log("[Email Notification] Bỏ qua gửi email: Tính năng thông báo đang tắt.");
      return { success: false, error: "Email notification is disabled" };
    }

    if (!settings.smtpPass) {
      console.warn(
        `[Email Notification] Chưa cấu hình biến môi trường SMTP_PASS hoặc GMAIL_APP_PASSWORD cho ${settings.senderEmail}.`
      );
      return { success: false, error: "Missing SMTP password / Gmail app password" };
    }

    const recipients = settings.adminEmails.filter((e) => e && e.includes("@"));
    if (recipients.length === 0) {
      console.warn("[Email Notification] Không có địa chỉ email admin nào nhận thông báo.");
      return { success: false, error: "No admin recipient emails configured" };
    }

    const siteUrl = getEmailSiteUrl();
    const built = buildWithdrawalAdminEmail(data, siteUrl);

    const mailOptions = {
      from: `"${settings.senderName}" <${settings.senderEmail}>`,
      to: recipients.join(", "),
      subject: built.subject,
      text: built.text,
      html: built.html,
    };

    const info = await sendMailReliable(settings, mailOptions);
    console.log(
      `[Email Notification] ✅ Đã gửi email thông báo rút tiền tới [${recipients.join(
        ", "
      )}] - MessageId: ${info.messageId}`
    );

    return { success: true, messageId: info.messageId };
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    console.error("[Email Notification] ❌ Lỗi khi gửi email thông báo rút tiền:", errorMsg);
    return { success: false, error: errorMsg };
  }
}

/**
 * Gửi email thông báo cho người dùng khi Admin phê duyệt yêu cầu rút tiền thành công.
 * Hàm này an toàn (safe non-blocking) — không bao giờ ném ngoại lệ làm gián đoạn luồng xử lý của admin.
 */
export async function sendWithdrawalSuccessAlertToUser(
  data: UserWithdrawalSuccessAlertData
): Promise<{ success: boolean; messageId?: string; error?: string }> {
  try {
    const settings = await getEmailSettings();

    if (!settings.enabled) {
      console.log("[User Email Notification] Bỏ qua gửi email: Tính năng thông báo đang tắt.");
      return { success: false, error: "Email notification is disabled" };
    }

    if (!settings.smtpPass) {
      console.warn("[User Email Notification] Thiếu SMTP_PASS để gửi email cho user.");
      return { success: false, error: "Missing SMTP password" };
    }

    if (!data.userEmail || !data.userEmail.includes("@")) {
      console.warn(`[User Email Notification] User không có email hợp lệ: ${data.userEmail}`);
      return { success: false, error: "Invalid user email" };
    }

    const siteUrl = getEmailSiteUrl();
    const built = buildWithdrawalSuccessEmail(data, siteUrl);

    const mailOptions = {
      from: `"${settings.senderName}" <${settings.senderEmail}>`,
      to: data.userEmail.trim(),
      subject: built.subject,
      text: built.text,
      html: built.html,
    };

    const info = await sendMailReliable(settings, mailOptions);
    console.log(
      `[User Email Notification] ✅ Đã gửi email thông báo rút tiền thành công tới user [${data.userEmail}] - MessageId: ${info.messageId}`
    );

    return { success: true, messageId: info.messageId };
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    console.error("[User Email Notification] ❌ Lỗi khi gửi email thông báo cho user:", errorMsg);
    return { success: false, error: errorMsg };
  }
}

/**
 * Tự động tìm thông tin email người dùng và gửi email thông báo rút tiền thành công.
 * Non-blocking, chạy ngầm an toàn mà không làm chậm API phản hồi cho Admin.
 */
interface WithdrawalLookupQuery {
  select: (columns: string) => {
    eq: (column: string, value: string) => {
      maybeSingle: () => PromiseLike<{ data: Record<string, unknown> | null }>;
    };
  };
}

interface WithdrawalNotificationDbClient {
  from?: (table: string) => WithdrawalLookupQuery;
  auth?: {
    admin?: {
      getUserById: (uid: string) => Promise<{
        data?: {
          user?: {
            email?: string | null;
            user_metadata?: Record<string, unknown>;
          } | null;
        } | null;
      }>;
    };
  };
}

export async function notifyUserWithdrawalApproved(
  clientToUse: WithdrawalNotificationDbClient | null | undefined,
  withdrawalId: string,
  wrData?: {
    user_id?: string;
    amount?: number;
    bank_name?: string;
    bank_account_no?: string;
    bank_account_name?: string;
    note?: string | null;
  }
): Promise<void> {
  try {
    let wr: {
      user_id?: string;
      amount?: number;
      bank_name?: string;
      bank_account_no?: string;
      bank_account_name?: string;
      note?: string | null;
    } = wrData ? { ...wrData } : {};

    if (!wr.user_id || !wr.amount || !wr.bank_name || !wr.bank_account_no || !wr.bank_account_name) {
      if (clientToUse?.from) {
        const { data } = await clientToUse
          .from("withdrawal_requests")
          .select("*")
          .eq("id", withdrawalId)
          .maybeSingle();
        if (data) {
          wr = {
            ...data,
            ...(wr.user_id ? { user_id: wr.user_id } : {}),
            ...(wr.amount ? { amount: wr.amount } : {}),
            ...(wr.bank_name ? { bank_name: wr.bank_name } : {}),
            ...(wr.bank_account_no ? { bank_account_no: wr.bank_account_no } : {}),
            ...(wr.bank_account_name ? { bank_account_name: wr.bank_account_name } : {}),
            ...(wr.note !== undefined ? { note: wr.note } : {}),
          };
        }
      }
    }
    if (!wr || !wr.user_id) return;

    let userEmail = "";
    let userName = wr.bank_account_name || "";

    // 1. Lấy thông tin user từ auth.admin nếu có
    if (clientToUse?.auth?.admin) {
      try {
        const { data: userData } = await clientToUse.auth.admin.getUserById(String(wr.user_id));
        if (userData?.user?.email) {
          userEmail = userData.user.email;
          userName = String(
            userData.user.user_metadata?.full_name ||
              userData.user.user_metadata?.name ||
              userName ||
              userEmail.split("@")[0]
          );
        }
      } catch (err) {
        console.warn("auth.admin.getUserById error in notifyUserWithdrawalApproved:", err);
      }
    }

    // 2. Thử view admin_withdrawals_overview nếu chưa có email
    if (!userEmail && clientToUse?.from) {
      try {
        const { data: ovData } = await clientToUse
          .from("admin_withdrawals_overview")
          .select("user_email, user_name")
          .eq("id", withdrawalId)
          .maybeSingle();
        if (typeof ovData?.user_email === "string" && ovData.user_email) {
          userEmail = ovData.user_email;
          if (typeof ovData.user_name === "string" && ovData.user_name) {
            userName = ovData.user_name;
          }
        }
      } catch {}
    }

    // 3. Thử view admin_user_overview theo user_id nếu vẫn chưa có email
    if (!userEmail && clientToUse?.from) {
      try {
        const { data: userOvData } = await clientToUse
          .from("admin_user_overview")
          .select("email, full_name")
          .eq("user_id", String(wr.user_id))
          .maybeSingle();
        if (typeof userOvData?.email === "string" && userOvData.email) {
          userEmail = userOvData.email;
          if (typeof userOvData.full_name === "string" && userOvData.full_name) {
            userName = userOvData.full_name;
          }
        }
      } catch {}
    }

    if (userEmail && userEmail.includes("@")) {
      await sendWithdrawalSuccessAlertToUser({
        withdrawalId,
        userId: String(wr.user_id),
        userEmail,
        userName,
        amount: Number(wr.amount || 0),
        bankName: String(wr.bank_name || ""),
        bankAccountNo: String(wr.bank_account_no || ""),
        bankAccountName: String(wr.bank_account_name || ""),
        completedAt: new Date().toISOString(),
        note: wr.note || null,
      });
    } else {
      console.log(`[User Email Notification] Bỏ qua gửi email: Không tìm thấy email của user ${wr.user_id}`);
    }
  } catch (err) {
    console.warn("notifyUserWithdrawalApproved catch error:", err);
  }
}
