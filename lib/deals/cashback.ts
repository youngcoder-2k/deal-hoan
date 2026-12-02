import { getSupabaseServiceClient } from "@/lib/supabase/service";
import { parseUserIdFromSubId } from "@/lib/deals/affiliate";
import * as cashbackBooster from "@/lib/deals/cashback-booster";
import { isAdminSettledNote } from "@/lib/deals/shopee-payout";
import { logAuditEvent } from "@/lib/audit/logger";

export interface CashbackOrderRecord {
  id: string;
  user_id: string;
  order_id: string;
  platform: "Shopee" | "ShopeeFood" | "TikTok Shop" | "Lazada";
  product_name?: string | null;
  product_image?: string | null;
  order_value: number;
  commission_amount: number;
  cashback_amount: number;
  cashback_rate?: number;
  status: "pending" | "completed" | "rejected";
  sub_id?: string | null;
  note?: string | null;
  ordered_at: string;
  confirmed_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface RecordCashbackOrderParams {
  orderId: string;
  subId?: string;
  userId?: string;
  platform?: "Shopee" | "ShopeeFood" | "TikTok Shop" | "Lazada";
  productName?: string;
  productImage?: string;
  orderValue?: number;
  commissionAmount?: number;
  cashbackAmount?: number;
  status?: "pending" | "completed" | "rejected";
  note?: string;
  orderedAt?: string;
  /** Optional preloaded auth.users ID list to avoid N+1 listUsers calls during batch CSV imports. */
  preloadedUserIds?: string[] | null;
  /** Optional audit actor fields for wallet_ledger */
  actorType?: "system" | "user" | "admin" | "cron" | "webhook";
  actorId?: string;
}

async function resolveLiveBoosterSettings() {
  if (typeof cashbackBooster.getBoosterSettings === "function") {
    try {
      return await cashbackBooster.getBoosterSettings();
    } catch {
      // Fallback to sync settings
    }
  }
  return cashbackBooster.getBoosterSettingsSync();
}

function resolveSafetyMarginPercent(
  booster?: Partial<{ userCashbackPercent?: number; safetyMarginPercent?: number }> | null
): number {
  if (!booster) return NaN;
  if (typeof booster.safetyMarginPercent === "number" && Number.isFinite(booster.safetyMarginPercent)) {
    return booster.safetyMarginPercent;
  }
  if (typeof booster.userCashbackPercent === "number" && Number.isFinite(booster.userCashbackPercent)) {
    return Number((100 - booster.userCashbackPercent).toFixed(1));
  }
  return NaN;
}


const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Loads the complete list of Supabase Auth user IDs once per batch.
 * Returns null if the directory cannot be read completely (preserving the uniqueness invariant).
 */
export async function loadAllAuthUserIds(
  dbOverride?: ReturnType<typeof getSupabaseServiceClient>
): Promise<string[] | null> {
  const db = dbOverride ?? getSupabaseServiceClient();
  if (!db?.auth?.admin) return null;
  const userIds: string[] = [];
  const perPage = 1000;
  for (let page = 1; page <= 100; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage });
    if (error || !Array.isArray(data?.users)) return null;
    for (const user of data.users) {
      if (user?.id) userIds.push(user.id);
    }
    if (data.users.length < perPage) return userIds;
  }
  return null; // Truncated directory cannot prove uniqueness.
}

function matchShortPrefix(
  parsed: string,
  userIds: string[],
  provided?: string
): string | null {
  const prefix = parsed.toLowerCase();
  let match: string | null = null;
  for (const id of userIds) {
    if (id.toLowerCase().startsWith(prefix)) {
      if (match && match !== id) return null;
      match = id;
    }
  }
  return match && (!provided || provided.toLowerCase() === match.toLowerCase()) ? match : null;
}

/** Legacy short reference codes are accepted only when they resolve unambiguously. */
export async function resolveUserIdFromSubId(
  subId?: string | null,
  providedUserId?: string | null,
  preloadedUserIds?: string[] | null
): Promise<string | null> {
  const provided = providedUserId?.trim();
  const parsed = parseUserIdFromSubId(subId);
  if (provided && !UUID.test(provided)) return null;
  if (!parsed) return provided || null;
  if (UUID.test(parsed)) return !provided || parsed.toLowerCase() === provided.toLowerCase() ? parsed : null;
  if (!/^[0-9a-f]{8,32}$/i.test(parsed)) return null;
  if (preloadedUserIds === null) return null;
  if (Array.isArray(preloadedUserIds)) {
    return matchShortPrefix(parsed, preloadedUserIds, provided);
  }
  const db = getSupabaseServiceClient();
  if (!db) return null;
  let match: string | null = null;
  for (let page = 1; page <= 100; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 100 });
    if (error) return null;
    for (const user of data.users) {
      if (user.id.toLowerCase().startsWith(parsed.toLowerCase())) {
        if (match && match !== user.id) return null;
        match = user.id;
      }
    }
    if (data.users.length < 100) return match && (!provided || provided === match) ? match : null;
  }
  return null; // A truncated user directory is not proof of a unique match.
}

/** The RPC commits the order and wallet delta together; retrying never credits twice. */
export async function recordCashbackOrder(params: RecordCashbackOrderParams): Promise<{
  success: boolean; order?: CashbackOrderRecord; error?: string;
}> {
  const orderId = params.orderId?.trim();
  if (!orderId || orderId.length > 128) return { success: false, error: "Mã đơn hàng không hợp lệ." };
  const db = getSupabaseServiceClient();
  if (!db) return { success: false, error: "Chưa cấu hình kết nối ghi nhận đơn hàng. Vui lòng liên hệ quản trị viên." };
  const userId = await resolveUserIdFromSubId(params.subId, params.userId, params.preloadedUserIds);
  if (!userId) return { success: false, error: "Mã tracking không khớp tài khoản khách hàng." };
  const platform = params.platform || "Shopee";
  const status = params.status || "pending";
  if (!["Shopee", "ShopeeFood", "TikTok Shop", "Lazada"].includes(platform) || !["pending", "completed", "rejected"].includes(status)) {
    return { success: false, error: "Trạng thái hoặc nền tảng không hợp lệ." };
  }
  for (const value of [params.orderValue, params.commissionAmount, params.cashbackAmount]) {
    if (value !== undefined && (!Number.isSafeInteger(value) || value < 0)) return { success: false, error: "Giá trị tiền phải là số nguyên không âm." };
  }
  // Never invent commission from order value. Status-only updates retain stored amounts.
  const booster = await resolveLiveBoosterSettings();
  const margin = resolveSafetyMarginPercent(booster);
  if (!Number.isFinite(margin) || margin < 0 || margin > 100) return { success: false, error: "Cấu hình tỷ lệ hoàn tiền không hợp lệ." };
  if (params.cashbackAmount !== undefined && params.commissionAmount === undefined) return { success: false, error: "Cần hoa hồng đối soát để cập nhật khoản hoàn." };
  // Bóc tách thuế & phí: 10% TNCN + 1% phí dịch vụ sàn (hoa hồng thực nhận là 89%)
  const netCommission = params.commissionAmount === undefined ? undefined : Math.round(params.commissionAmount * 0.89);
  const limit = netCommission === undefined ? undefined : Math.round(netCommission * (100 - margin) / 100);
  // Đơn bị hủy/từ chối luôn ép tiền hoàn về 0đ để không bao giờ lưu số dương trên đơn hủy
  const cashback =
    status === "rejected"
      ? 0
      : limit === undefined
        ? undefined
        : Math.min(params.cashbackAmount ?? limit, limit);
  const { data, error } = await db.rpc("record_cashback_order", { p_order: {
    user_id: userId, order_id: orderId, platform, status,
    product_name: params.productName, product_image: params.productImage,
    order_value: params.orderValue, commission_amount: params.commissionAmount,
    cashback_amount: cashback, sub_id: params.subId || `u_${userId}`,
    note: params.note, ordered_at: params.orderedAt,
    ...(params.actorType ? { actor_type: params.actorType } : {}),
    ...(params.actorId ? { actor_id: params.actorId } : {}),
  } });
  if (error || !data) {
    const rawErr = error?.message || error?.code || "empty_result";
    const isWalletUnderflow = /wallet_reconciliation_required/i.test(rawErr);
    console.error("[cashback] atomic record failed", { code: error?.code || "empty_result", orderId, platform, status });
    void logAuditEvent(
      {
        category: "order_sync",
        action: isWalletUnderflow ? "order_cancel_wallet_underflow" : "record_cashback_order_failed",
        level: "error",
        status: "failed",
        actorType: params.actorType || "system",
        actorId: params.actorId || null,
        targetType: "order",
        targetId: `${platform}:${orderId}`,
        summary: isWalletUnderflow
          ? `Không thể trừ tiền hoàn đơn hủy ${platform}:${orderId} do ví khách không đủ số dư`
          : `Lỗi lưu đơn ${platform}:${orderId} (${status})`,
        errorMessage: rawErr,
        metadata: {
          orderId,
          platform,
          userId,
          status,
          orderValue: params.orderValue,
          commissionAmount: params.commissionAmount,
          cashbackAmount: cashback,
        },
      },
      db
    );
    return {
      success: false,
      error: isWalletUnderflow
        ? "Ví khách không đủ số dư để trừ lại tiền hoàn đơn bị hủy (khách có thể đã rút trước khi sàn hủy) — cần Admin kiểm tra đối soát."
        : "Chưa lưu được đơn và tiền hoàn. Hệ thống cần đồng bộ lại; không ghi nhận thành công khi ví lỗi.",
    };
  }
  return { success: true, order: data as CashbackOrderRecord };
}

export async function getUserCashbackOrders(userId: string): Promise<CashbackOrderRecord[]> {
  const db = getSupabaseServiceClient();
  if (!db) throw new Error("Cashback database is not configured");
  const { data, error } = await db.from("cashback_orders").select("*").eq("user_id", userId).order("ordered_at", { ascending: false });
  if (error) throw new Error("Cashback orders could not be loaded");
  return data || [];
}

/**
 * Đối soát an toàn các đơn hàng Shopee đang chờ duyệt:
 * - KHÔNG tự động duyệt T+15 từ 'pending' sang 'completed' để tránh cộng nhầm tiền khả dụng
 *   cho đơn bị hủy/hoàn trả trước khi Shopee thanh toán thật về tài khoản ngân hàng.
 *   (Chỉ Admin bấm "Duyệt khả dụng" trong Đối Soát Giải Ngân hoặc CSV ghi rõ "Đã thanh toán" mới chuyển completed.)
 * - Chuẩn hóa số dư các đơn pending nếu trước đó bị tính vượt trần sau thuế 11% + % hoàn tiền Admin.
 * - Bảo toàn quỹ nền tảng: Nếu đơn Shopee ở 'completed' nhưng chưa đủ 15 ngày và không phải Admin duyệt tay
 *   thì đưa về 'pending'.
 */
export async function autoSettleHoldPeriodOrders(options: {
  holdDays?: number;
  db?: ReturnType<typeof getSupabaseServiceClient>;
  now?: number;
} = {}): Promise<{
  settledCount: number;
  revertedCount: number;
  reconciledCount: number;
}> {
  const db = options.db || getSupabaseServiceClient();
  if (!db) return { settledCount: 0, revertedCount: 0, reconciledCount: 0 };

  const holdDays = options.holdDays ?? 15;
  const HOLD_MS = holdDays * 24 * 60 * 60 * 1000;
  const now = options.now ?? Date.now();
  const settledCount = 0;
  let revertedCount = 0;
  let reconciledCount = 0;

  try {
    // 1. Quét các đơn pending để chuẩn hóa trần hoàn tiền (tuyệt đối KHÔNG tự duyệt completed theo ngày T+15)
    const { data: pendingOrders } = await db
      .from("cashback_orders")
      .select("*")
      .eq("status", "pending")
      .limit(100);

    if (Array.isArray(pendingOrders)) {
      const liveBooster = await resolveLiveBoosterSettings();
      const liveMargin = resolveSafetyMarginPercent(liveBooster);
      const liveUserShare = Math.max(
        0.5,
        Math.min(0.98, (100 - (Number.isFinite(liveMargin) ? liveMargin : 12)) / 100)
      );

      // Tải trước hoa hồng giới thiệu đã tách cho các đơn pending (nếu bảng đã có)
      const pendingOrderIds = pendingOrders.map((o) => String(o.order_id || "")).filter(Boolean);
      const refCommMap = new Map<string, number>();
      if (pendingOrderIds.length > 0) {
        try {
          const refCommQuery = db
            .from("referral_order_commissions")
            .select("order_id, platform, commission_amount");
          if (refCommQuery && typeof (refCommQuery as unknown as { in?: unknown }).in === "function") {
            const { data: refCommRows, error: refCommErr } = await refCommQuery
              .in("order_id", pendingOrderIds)
              .eq("status", "pending");
            if (!refCommErr && Array.isArray(refCommRows)) {
              for (const rc of refCommRows) {
                refCommMap.set(`${rc.platform}:${rc.order_id}`, Number(rc.commission_amount || 0));
              }
            }
          }
        } catch {
          // Bảng referral_order_commissions chưa tồn tại hoặc mock DB rút gọn
        }
      }

      for (const ord of pendingOrders) {
        if (ord.platform === "Lazada" || ord.platform === "TikTok Shop") {
          continue;
        }
        const note = String(ord.note || "").toLowerCase();
        if (note.includes("hủy") || note.includes("huỷ") || note.includes("từ chối") || note.includes("reject")) {
          continue;
        }

        // Chuẩn hóa lại cashbackAmount theo cấu hình % hoàn tiền động của Admin (sau thuế 11%)
        const comm = Number(ord.commission_amount) || 0;
        const currentCashback = Number(ord.cashback_amount) || 0;
        const existingRefComm = refCommMap.get(`${ord.platform}:${ord.order_id}`) || 0;
        if (comm > 0) {
          const netComm = Math.round(comm * 0.89);
          const safeMaxCashback = Math.round(netComm * liveUserShare);
          if (currentCashback + existingRefComm > safeMaxCashback) {
            const res = await recordCashbackOrder({
              orderId: ord.order_id,
              subId: ord.sub_id,
              userId: ord.user_id,
              platform: ord.platform,
              orderValue: Number(ord.order_value),
              commissionAmount: comm,
              cashbackAmount: safeMaxCashback,
              status: "pending",
              note: ord.note || "Chuẩn hóa tiền hoàn sau thuế 11%",
              actorType: "cron",
              actorId: "autoSettleHoldPeriodOrders",
            });
            if (res.success) reconciledCount++;
          }
        }
      }
    }

    // 2. Bảo toàn quỹ: Nếu đơn Shopee completed nhưng chưa đủ 15 ngày và không phải admin duyệt tay
    const { data: prematureOrders } = await db
      .from("cashback_orders")
      .select("*")
      .eq("status", "completed")
      .eq("platform", "Shopee")
      .order("created_at", { ascending: false })
      .limit(50);

    if (Array.isArray(prematureOrders)) {
      for (const ord of prematureOrders) {
        const ordDate = new Date(ord.ordered_at || ord.created_at || "").getTime();
        const isUnder15Days = !isNaN(ordDate) && (now - ordDate < HOLD_MS);
        if (isUnder15Days && !isAdminSettledNote(ord.note)) {
          const res = await recordCashbackOrder({
            orderId: ord.order_id,
            subId: ord.sub_id,
            userId: ord.user_id,
            platform: ord.platform,
            orderValue: Number(ord.order_value),
            status: "pending",
            note: "Chờ đối soát Shopee T+15 (tự động bảo toàn quỹ)",
            actorType: "cron",
            actorId: "autoSettleHoldPeriodOrders",
          });
          if (res.success) revertedCount++;
        }
      }
    }
  } catch (err) {
    console.error("[autoSettleHoldPeriodOrders] error:", err);
  }

  return { settledCount, revertedCount, reconciledCount };
}
