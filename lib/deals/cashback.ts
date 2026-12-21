import { getSupabaseServiceClient } from "@/lib/supabase/service";
import { parseUserIdFromSubId } from "@/lib/deals/affiliate";
import * as cashbackBooster from "@/lib/deals/cashback-booster";
import { logAuditEvent } from "@/lib/audit/logger";
import {
  flushBalanceAvailableNotifications,
  type BalanceAvailableEvent,
} from "@/lib/email/balance-available-notification";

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
  /** When true, caller collects returned balanceEvents and flushes them in a single batch */
  deferBalanceNotification?: boolean;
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
  success: boolean;
  order?: CashbackOrderRecord;
  error?: string;
  balanceEvents?: BalanceAvailableEvent[];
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

  // Snapshot trạng thái trước khi cập nhật để phát hiện chính xác chuyển đổi sang số dư khả dụng
  let prevOrderStatus: string | null = null;
  let prevRefCommStatus: string | null = null;
  let prevLockedReferralIds: string[] = [];
  const canInspectTransitions = status === "completed" && typeof db.from === "function";
  if (canInspectTransitions) {
    try {
      const [prevOrderRes, prevRefCommRes, prevLockedRes] = await Promise.all([
        db
          .from("cashback_orders")
          .select("status")
          .eq("order_id", orderId)
          .eq("platform", platform)
          .maybeSingle(),
        db
          .from("referral_order_commissions")
          .select("status")
          .eq("order_id", orderId)
          .eq("platform", platform)
          .maybeSingle(),
        db
          .from("user_referrals")
          .select("id")
          .eq("referee_id", userId)
          .in("status", ["locked", "review_pending"]),
      ]);
      prevOrderStatus = typeof prevOrderRes?.data?.status === "string" ? prevOrderRes.data.status : null;
      prevRefCommStatus = typeof prevRefCommRes?.data?.status === "string" ? prevRefCommRes.data.status : null;
      if (Array.isArray(prevLockedRes?.data)) {
        prevLockedReferralIds = prevLockedRes.data
          .map((r: { id?: unknown }) => String(r?.id || ""))
          .filter(Boolean);
      }
    } catch {
      // Non-fatal: mock DBs or missing optional tables must never block order recording
    }
  }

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

  const savedOrder = data as CashbackOrderRecord;
  const balanceEvents: BalanceAvailableEvent[] = [];

  if (canInspectTransitions && savedOrder.status === "completed") {
    const creditedAt = savedOrder.confirmed_at || new Date().toISOString();
    const savedCashback = Math.round(Number(savedOrder.cashback_amount || 0));

    // 1. Tiền hoàn đơn hàng chuyển từ chờ duyệt (hoặc mới duyệt thẳng) vào khả dụng
    if (savedCashback > 0 && prevOrderStatus !== "completed") {
      balanceEvents.push({
        kind: "cashback_approved",
        userId,
        creditedAmount: savedCashback,
        platform,
        orderId,
        dedupKey: `cashback:${platform}:${orderId}`,
        creditedAt,
      });
    }

    // 2. Hoa hồng giới thiệu 5% của người mời A vừa chuyển từ chờ duyệt vào khả dụng
    if (prevRefCommStatus !== "completed") {
      try {
        const { data: afterRefComm } = await db
          .from("referral_order_commissions")
          .select("referrer_id, status, commission_amount")
          .eq("order_id", orderId)
          .eq("platform", platform)
          .maybeSingle();
        const refCommAmount = Math.round(Number(afterRefComm?.commission_amount || 0));
        if (
          afterRefComm &&
          afterRefComm.status === "completed" &&
          refCommAmount > 0 &&
          typeof afterRefComm.referrer_id === "string" &&
          afterRefComm.referrer_id
        ) {
          balanceEvents.push({
            kind: "cashback_approved",
            userId: afterRefComm.referrer_id,
            creditedAmount: refCommAmount,
            platform,
            orderId,
            isReferralCommission: true,
            dedupKey: `ref_comm:${platform}:${orderId}`,
            creditedAt,
          });
        }
      } catch {
        // Non-fatal
      }
    }

    // 3. Thưởng giới thiệu đang khóa vừa được SQL tự động mở khóa sang khả dụng bên trong record_cashback_order
    if (prevLockedReferralIds.length > 0) {
      try {
        const { data: unlockedRefs } = await db
          .from("user_referrals")
          .select("id, status, referrer_id, referee_id, referrer_reward, referee_reward, unlocked_at")
          .in("id", prevLockedReferralIds)
          .eq("status", "unlocked");
        for (const ref of unlockedRefs || []) {
          const refId = String(ref.id || "");
          const unlockedAt = typeof ref.unlocked_at === "string" ? ref.unlocked_at : creditedAt;
          const refereeReward = Math.round(Number(ref.referee_reward || 0));
          const referrerReward = Math.round(Number(ref.referrer_reward || 0));
          if (refereeReward > 0 && ref.referee_id) {
            balanceEvents.push({
              kind: "bonus_unlocked",
              userId: String(ref.referee_id),
              creditedAmount: refereeReward,
              referralId: refId,
              bonusRole: "referee",
              dedupKey: `bonus_unlock:${refId}:referee`,
              creditedAt: unlockedAt,
            });
          }
          if (referrerReward > 0 && ref.referrer_id) {
            balanceEvents.push({
              kind: "bonus_unlocked",
              userId: String(ref.referrer_id),
              creditedAmount: referrerReward,
              referralId: refId,
              bonusRole: "referrer",
              dedupKey: `bonus_unlock:${refId}:referrer`,
              creditedAt: unlockedAt,
            });
          }
        }
      } catch {
        // Non-fatal
      }
    }

    if (!params.deferBalanceNotification && balanceEvents.length > 0) {
      try {
        await flushBalanceAvailableNotifications(balanceEvents, {
          db,
          actorType: params.actorType || "system",
          actorId: params.actorId || "recordCashbackOrder",
        });
      } catch (notifyErr) {
        console.warn("[cashback] Non-blocking balance notification error:", notifyErr);
      }
    }
  }

  return { success: true, order: savedOrder, balanceEvents };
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
 * - Không tự động chuyển từ 'pending' sang 'completed' theo số ngày (đã bỏ quy tắc T+15).
 *   Đơn chỉ chuyển 'completed' khi sàn báo "Đã thanh toán" hoặc Admin duyệt giải ngân.
 * - Chuẩn hóa số dư các đơn pending nếu trước đó bị tính vượt trần sau thuế 11% + % hoàn tiền Admin.
 */
export async function autoSettleHoldPeriodOrders(options: {
  db?: ReturnType<typeof getSupabaseServiceClient>;
} = {}): Promise<{
  settledCount: number;
  revertedCount: number;
  reconciledCount: number;
}> {
  const db = options.db || getSupabaseServiceClient();
  if (!db) return { settledCount: 0, revertedCount: 0, reconciledCount: 0 };

  const settledCount = 0;
  const revertedCount = 0;
  let reconciledCount = 0;

  try {
    // Quét các đơn pending để chuẩn hóa trần hoàn tiền sau thuế 11% (không tự động duyệt theo ngày)
    const { data: pendingOrders } = await db
      .from("cashback_orders")
      .select("id, order_id, user_id, platform, sub_id, order_value, commission_amount, cashback_amount, note")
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
  } catch (err) {
    console.error("[autoSettleHoldPeriodOrders] error:", err);
  }

  return { settledCount, revertedCount, reconciledCount };
}
