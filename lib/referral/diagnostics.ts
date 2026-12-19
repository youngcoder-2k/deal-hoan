export type ReferralDiagnosisSeverity = "ok" | "info" | "warn" | "error";

export interface ReferralDiagnosisItem {
  severity: ReferralDiagnosisSeverity;
  code: string;
  title: string;
  detail: string;
}

export interface ReferralErrorInfo {
  code: string;
  message: string;
}

const IN_APP_BROWSER_RE = /zalo|fbav|fban|messenger|bytelocale|tiktok|instagram|line\//i;

export function isInAppBrowserUserAgent(userAgent?: string | null): boolean {
  if (!userAgent) return false;
  return IN_APP_BROWSER_RE.test(userAgent);
}

/**
 * Chỉ xóa `?ref=` / `?invite=` khỏi thanh địa chỉ khi:
 * - Đã có kết quả xử lý (`ref_claimed`, `ref_error`, `ref_cleared`), HOẶC
 * - Người dùng đã đăng nhập trên trình duyệt ngoài (không phải WebView Zalo/Messenger/Facebook).
 *
 * Nếu người dùng CHƯA đăng nhập hoặc đang ở trong trình duyệt nội bộ Zalo/Messenger/Facebook,
 * PHẢI giữ nguyên `?ref=` trên thanh địa chỉ để khi bấm `··· -> Mở bằng Safari / Chrome`,
 * trình duyệt ngoài vẫn nhận được mã giới thiệu.
 */
export function shouldStripRefFromUrl(params: {
  isLoggedIn: boolean;
  isInAppBrowser: boolean;
  hasTerminalRefOutcome?: boolean;
}): boolean {
  if (params.hasTerminalRefOutcome) return true;
  if (params.isInAppBrowser) return false;
  return params.isLoggedIn;
}

/**
 * Đảm bảo URL luôn mang theo `?ref=CODE` khi mở sang trình duyệt ngoài (Chrome Intent / Safari).
 */
export function buildUrlPreservingRef(currentUrl: string, pendingRef?: string | null): string {
  const cleanRef = String(pendingRef || "").trim();
  if (!currentUrl) return currentUrl;
  try {
    const parsed = new URL(currentUrl);
    if (cleanRef && !parsed.searchParams.get("ref") && !parsed.searchParams.get("invite")) {
      parsed.searchParams.set("ref", cleanRef);
    }
    return parsed.toString();
  } catch {
    return currentUrl;
  }
}

export const REFERRAL_ERROR_MESSAGES: Record<string, string> = {
  already_referred: "Tài khoản này đã được gắn mã giới thiệu trước đó.",
  self_referral_not_allowed: "Bạn không thể tự dùng link mời của chính mình.",
  reciprocal_referral_not_allowed: "Không thể giới thiệu chéo giữa hai tài khoản.",
  existing_orders_not_eligible:
    "Quà 20.000đ chỉ áp dụng cho tài khoản mới chưa phát sinh đơn hàng trước đó.",
  existing_wallet_activity_not_eligible:
    "Tài khoản đã có lịch sử giao dịch ví nên không đủ điều kiện nhận quà giới thiệu.",
  account_too_old_for_referral:
    "Quà 20.000đ chỉ áp dụng cho tài khoản đăng ký mới trong vòng 24 giờ.",
  duplicate_email_self: "Email tài khoản trùng với người giới thiệu.",
  duplicate_email_already_claimed: "Email này đã từng nhận ưu đãi giới thiệu trước đó.",
  same_device_detected:
    "Hệ thống phát hiện cùng thiết bị với người giới thiệu nên không áp dụng quà 20.000đ.",
  same_device_fingerprint_detected:
    "Hệ thống phát hiện cùng trình duyệt/thiết bị với người giới thiệu nên không áp dụng quà 20.000đ.",
  device_already_claimed_referral:
    "Thiết bị này đã từng nhận thưởng giới thiệu cho một tài khoản khác.",
  fingerprint_already_claimed_referral:
    "Thiết bị này đã từng nhận thưởng giới thiệu trước đó.",
  missing_device_signal:
    "Không xác minh được thiết bị trình duyệt. Vui lòng mở bằng Safari hoặc Chrome và thử lại.",
  referrer_not_found: "Mã giới thiệu không tồn tại hoặc không hợp lệ.",
  referral_disabled: "Chương trình giới thiệu hiện đang tạm dừng.",
};

export function getReferralErrorMessage(
  code?: string | null,
  fallback?: string | null
): string {
  if (code && REFERRAL_ERROR_MESSAGES[code]) {
    return REFERRAL_ERROR_MESSAGES[code];
  }
  if (fallback && fallback.trim()) {
    return fallback.trim();
  }
  return "Chưa thể áp dụng mã giới thiệu lúc này. Vui lòng kiểm tra mục Ví hoàn tiền → Giới thiệu.";
}

export interface ReferralDiagnosisInput {
  userCreatedAt?: string | null;
  maxAccountAgeDays: number;
  refereeReward: number;
  wallet: {
    balance: number;
    pending_balance: number;
    locked_balance: number;
    total_withdrawn: number;
  };
  ordersCount: number;
  incomingReferral: {
    id: string;
    referrer_id: string;
    referrerLabel?: string;
    ref_code: string;
    status: string;
    referee_reward: number;
    fraud_status: string;
    fraud_reasons?: string[] | null;
    created_at: string;
    expires_at?: string | null;
  } | null;
  deviceSignalsCount: number;
  sameDeviceIdCollisions: Array<{
    otherUserId: string;
    otherLabel: string;
    source: "device_signal" | "referral_history";
  }>;
  sameFingerprintCollisions: Array<{
    otherUserId: string;
    otherLabel: string;
    sameIp: boolean;
    source: "device_signal" | "referral_history";
  }>;
  recentClaimLogs: Array<{
    created_at: string;
    action: string;
    status: string;
    summary: string;
    error_message?: string | null;
    metadata?: Record<string, unknown> | null;
  }>;
  now?: Date;
}

/**
 * Phân tích tự động nguyên nhân vì sao một user không có (hoặc không thấy) 20.000đ thưởng giới thiệu.
 */
export function buildReferralDiagnosis(input: ReferralDiagnosisInput): ReferralDiagnosisItem[] {
  const items: ReferralDiagnosisItem[] = [];
  const nowMs = (input.now ?? new Date()).getTime();
  const rewardLabel = `${Math.round(input.refereeReward || 20000).toLocaleString("vi-VN")}đ`;

  // 1. Trường hợp thực ra ĐÃ CÓ bản ghi user_referrals
  if (input.incomingReferral) {
    const ref = input.incomingReferral;
    const refRewardLabel = `${Math.round(ref.referee_reward || 0).toLocaleString("vi-VN")}đ`;
    if (ref.status === "locked" || ref.status === "review_pending") {
      if (input.wallet.locked_balance >= ref.referee_reward && ref.referee_reward > 0) {
        items.push({
          severity: "ok",
          code: "already_credited_in_locked",
          title: `User ĐÃ CÓ ${refRewardLabel} trong mục "Đang khóa"`,
          detail: `Tài khoản đã gắn mã ${ref.ref_code}${ref.referrerLabel ? ` (${ref.referrerLabel})` : ""} và đang có ${input.wallet.locked_balance.toLocaleString("vi-VN")}đ ở mục Đang khóa (không phải mục Có thể rút). Khách có thể nhìn nhầm sang mục Có thể rút (${input.wallet.balance.toLocaleString("vi-VN")}đ).`,
        });
      } else {
        items.push({
          severity: "warn",
          code: "referral_exists_locked_mismatch",
          title: "Có bản ghi giới thiệu nhưng số dư Đang khóa không khớp",
          detail: `Bản ghi referral đang ở trạng thái "${ref.status}" với mức thưởng ${refRewardLabel}, nhưng ví chỉ có locked_balance = ${input.wallet.locked_balance.toLocaleString("vi-VN")}đ.`,
        });
      }
    } else if (ref.status === "unlocked") {
      items.push({
        severity: "ok",
        code: "already_unlocked",
        title: `Thưởng ${refRewardLabel} ĐÃ MỞ KHÓA sang số dư Có thể rút`,
        detail: `Lượt giới thiệu đã hoàn thành mốc mở khóa và cộng ${refRewardLabel} vào số dư khả dụng của khách.`,
      });
    } else if (ref.status === "expired") {
      items.push({
        severity: "warn",
        code: "referral_expired",
        title: `Thưởng ${refRewardLabel} đã hết hạn mở khóa`,
        detail: "Lượt giới thiệu đã quá thời hạn mở khóa nên hệ thống đã tự thu hồi khỏi mục Đang khóa.",
      });
    } else if (ref.status === "revoked") {
      items.push({
        severity: "error",
        code: "referral_revoked",
        title: `Thưởng ${refRewardLabel} đã bị thu hồi (revoked)`,
        detail: "Lượt giới thiệu trước đó đã bị Admin thu hồi.",
      });
    }
    return items;
  }

  // 2. Chưa có bản ghi user_referrals -> kiểm tra nhật ký claim thất bại (nếu có)
  const failedClaimLog = input.recentClaimLogs.find(
    (log) => log.status === "failed" || log.action.includes("rejected")
  );
  if (failedClaimLog) {
    const code = String(failedClaimLog.metadata?.code || "");
    items.push({
      severity: "error",
      code: code ? `logged_${code}` : "logged_claim_rejected",
      title: `Hệ thống ghi nhận lần áp mã bị từ chối${code ? ` (${code})` : ""}`,
      detail: failedClaimLog.error_message || failedClaimLog.summary,
    });
  }

  // 3. Kiểm tra trùng Browser Fingerprint (đặc biệt lỗi trùng dòng iPhone trên Safari VN!)
  if (input.sameFingerprintCollisions.length > 0) {
    const anySameIp = input.sameFingerprintCollisions.some((c) => c.sameIp);
    const sample = input.sameFingerprintCollisions
      .slice(0, 3)
      .map((c) => `${c.otherLabel}${c.sameIp ? " (cùng IP)" : " (khác IP)"}`)
      .join(", ");
    items.push({
      severity: "error",
      code: anySameIp ? "same_fingerprint_same_ip" : "iphone_fingerprint_collision",
      title: anySameIp
        ? "Trùng dấu vân tay trình duyệt + cùng IP với tài khoản khác"
        : "Bị chặn oan do trùng dấu vân tay trình duyệt (lỗi trùng dòng iPhone/Safari)",
      detail: anySameIp
        ? `Browser fingerprint trùng với ${sample} và cùng IP mạng -> RPC register_user_referral chặn cứng.`
        : `Browser fingerprint của khách giống hệt ${sample} dù khác Device ID và khác IP. Trên iOS Safari, các máy cùng đời iPhone ở Việt Nam có cùng fingerprint nên RPC cũ đã chặn nhầm (fingerprint_already_claimed_referral / same_device_fingerprint_detected).`,
    });
  }

  // 4. Kiểm tra trùng Device ID (cùng máy thật)
  if (input.sameDeviceIdCollisions.length > 0) {
    const sample = input.sameDeviceIdCollisions
      .slice(0, 3)
      .map((c) => c.otherLabel)
      .join(", ");
    items.push({
      severity: "error",
      code: "same_device_id_collision",
      title: "Trùng mã thiết bị (Device ID) với tài khoản khác",
      detail: `Cùng trình duyệt/máy đã từng đăng nhập hoặc nhận thưởng cho: ${sample}. Hệ thống chặn tự giới thiệu trên cùng thiết bị.`,
    });
  }

  // 5. Kiểm tra tuổi tài khoản (> maxAccountAgeDays)
  if (input.userCreatedAt && input.maxAccountAgeDays > 0) {
    const createdMs = new Date(input.userCreatedAt).getTime();
    if (Number.isFinite(createdMs)) {
      const ageHours = (nowMs - createdMs) / (1000 * 60 * 60);
      if (ageHours > input.maxAccountAgeDays * 24) {
        const ageDays = (ageHours / 24).toFixed(1);
        items.push({
          severity: "warn",
          code: "account_too_old",
          title: `Tài khoản đã tạo ${ageDays} ngày (quá hạn ${input.maxAccountAgeDays} ngày)`,
          detail: `Cấu hình hiện tại chỉ cho phép tài khoản đăng ký mới trong vòng ${input.maxAccountAgeDays} ngày nhận ${rewardLabel}. Nếu khách từng đăng nhập DealHoàn từ trước rồi mới bấm link mời thì sẽ bị từ chối (account_too_old_for_referral).`,
        });
      }
    }
  }

  // 6. Kiểm tra đã có đơn hàng hoặc giao dịch ví
  if (input.ordersCount > 0) {
    items.push({
      severity: "warn",
      code: "has_existing_orders",
      title: `Tài khoản đã phát sinh ${input.ordersCount} đơn hàng`,
      detail: `Nếu đơn phát sinh trước khi áp mã mời, hệ thống sẽ từ chối (existing_orders_not_eligible).`,
    });
  } else if (
    input.wallet.balance > 0 ||
    input.wallet.pending_balance > 0 ||
    input.wallet.total_withdrawn > 0
  ) {
    items.push({
      severity: "warn",
      code: "has_wallet_activity",
      title: "Ví đã có số dư / lịch sử giao dịch trước đó",
      detail: `Số dư hiện tại: khả dụng ${input.wallet.balance.toLocaleString("vi-VN")}đ, chờ duyệt ${input.wallet.pending_balance.toLocaleString("vi-VN")}đ, đã rút ${input.wallet.total_withdrawn.toLocaleString("vi-VN")}đ (existing_wallet_activity_not_eligible).`,
    });
  }

  // 7. Nếu KHÔNG có bất kỳ vi phạm nào ở trên -> 99% rớt ?ref= khi mở link từ Zalo / Messenger rồi chuyển sang Safari / Chrome!
  if (items.length === 0) {
    items.push({
      severity: "warn",
      code: "likely_webview_ref_lost",
      title: "Không thấy bản ghi mã mời — nhiều khả năng rơi ?ref= khi chuyển từ Zalo/Messenger sang Safari/Chrome",
      detail:
        "Trước bản vá này, khi khách bấm link mời trong Zalo/Messenger/Facebook, web xóa ngay ?ref= trên thanh địa chỉ trước khi khách bấm 'Mở bằng Safari/Chrome' để đăng nhập Google, khiến trình duyệt ngoài mất hoàn toàn mã mời. Bạn có thể gắn mã mời thủ công cho khách ngay bên dưới.",
    });
  }

  return items;
}
