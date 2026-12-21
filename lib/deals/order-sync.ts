import { recordCashbackOrder, type RecordCashbackOrderParams } from "./cashback";
import { parseShopeeApiReport, parseShopeeMoney } from "./shopee-import";
import { loadOrderSyncConfig } from "./order-sync-config";
import {
  flushBalanceAvailableNotifications,
  type BalanceAvailableEvent,
} from "@/lib/email/balance-available-notification";

/** Reuse only the Shopee Affiliate cookies from the server's existing Shopee session. */
export function getOrderSyncCookie(configCookie = "", env = process.env, now = Date.now()): string {
  if (configCookie.trim()) return configCookie.trim();
  if (env.SHOPEE_AFFILIATE_COOKIE?.trim()) return env.SHOPEE_AFFILIATE_COOKIE.trim();
  if (!env.SHOPEE_STORAGE_STATE) return "";
  try {
    const state = JSON.parse(env.SHOPEE_STORAGE_STATE);
    if (!Array.isArray(state?.cookies)) return "";
    return state.cookies.filter((cookie: {name?: string;value?: string;domain?: string;expires?: number}) =>
      [".shopee.vn", ".affiliate.shopee.vn", "affiliate.shopee.vn"].includes(cookie.domain || "") &&
      /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(cookie.name || "") &&
      typeof cookie.value === "string" && !/[\r\n;]/.test(cookie.value) &&
      (cookie.expires === -1 || (typeof cookie.expires === "number" && cookie.expires * 1000 > now))
    ).map((cookie: {name: string;value: string}) => `${cookie.name}=${cookie.value}`).join("; ");
  } catch { return ""; }
}

function isNestedShopeeV3Row(item: Record<string, unknown>): boolean {
  return (
    Array.isArray(item.orders) ||
    item.checkout_id !== undefined ||
    item.capped_commission !== undefined ||
    item.affiliate_net_commission !== undefined ||
    Number(item.tenant) === 2
  );
}

export async function syncShopeeOrders(options: {
  cookie?: string;
  fetcher?: typeof fetch;
  record?: typeof recordCashbackOrder;
  now?: number;
  tenant?: 0 | 2;
  daysBack?: number;
} = {}) {
  const config = await loadOrderSyncConfig();
  if (!config.autoSyncEnabled) return { code: 409, body: { success: false, status: "sync_disabled", message: "Đồng bộ đơn đang tắt." } };
  const cookie = getOrderSyncCookie(options.cookie || config.shopeeCookie);
  if (!cookie) return { code: 503, body: { success: false, status: "shopee_session_missing", message: "Chưa có phiên Shopee Affiliate để lấy đơn. Cần cấu hình SHOPEE_AFFILIATE_COOKIE hoặc SHOPEE_STORAGE_STATE trên máy chủ." } };
  const fetcher = options.fetcher || fetch;
  const record = options.record || recordCashbackOrder;
  const deferNotifications = !options.record;
  const collectedBalanceEvents: BalanceAvailableEvent[] = [];
  const flushEvents = async () => {
    if (!deferNotifications || collectedBalanceEvents.length === 0) return;
    await flushBalanceAvailableNotifications(collectedBalanceEvents, {
      actorType: "cron",
      actorId: options.tenant === 2 ? "syncShopeeFoodOrders" : "syncShopeeOrders",
    }).catch((err) => console.warn("[shopee-sync] Non-blocking balance email error:", err));
  };
  const now = Math.floor((options.now ?? Date.now()) / 1000);
  const daysBack = Math.max(1, Math.min(90, Number(options.daysBack) || (options.tenant === 2 ? 60 : 30)));
  const startSec = now - daysBack * 86400;
  const pageSize = options.tenant === 2 ? 100 : 50;
  let processed = 0, scanned = 0, unmatched = 0, failed = 0;
  const seen = new Set<string>();
  const counts = () => ({ processed, scanned, unmatched, failed });
  for (let page = 1; page <= 20; page++) {
    const url = new URL("https://affiliate.shopee.vn/api/v3/report/list");
    const paramsObj: Record<string, string> = {
      version: "1",
      purchase_time_s: String(startSec),
      purchase_time_e: String(now),
      page_num: String(page),
      page: String(page),
      page_size: String(pageSize),
    };
    if (options.tenant !== undefined) {
      paramsObj.tenant = String(options.tenant);
    }
    url.search = new URLSearchParams(paramsObj).toString();
    let response: Response;
    try {
      response = await fetcher(url, {
        headers: {
          Cookie: cookie,
          Accept: "application/json",
          Referer: "https://affiliate.shopee.vn/report/conversion_report",
        },
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(9000),
      });
    } catch { return { code: 502, body: { success: false, status: "shopee_source_unavailable", message: "Không thể kết nối đến máy chủ Shopee (bị chặn IP/mạng). Vui lòng dùng VPS Sync hoặc Nạp File CSV/JSON.", ...counts() } }; }
    const report = await response.json().catch(() => null);
    if (!response.ok || !report || (report.code !== undefined && report.code !== 0) || !Array.isArray(report.data?.list)) {
      return { code: 502, body: { success: false, status: "shopee_report_unavailable", upstreamStatus: response.status, message: `Shopee phản hồi lỗi (HTTP ${response.status || "chặn"}). Vui lòng dùng VPS Sync hoặc Nạp File CSV/JSON.`, ...counts() } };
    }
    const list = report.data.list as Record<string, unknown>[];
    const hasNestedV3 = list.some((row) => row && typeof row === "object" && isNestedShopeeV3Row(row));
    if (hasNestedV3) {
      const parsed = parseShopeeApiReport(
        { data: { list } },
        { forcePlatform: options.tenant === 2 ? "ShopeeFood" : undefined }
      );
      scanned += list.length;
      unmatched += parsed.unmatchedOrders.length;
      for (const ord of parsed.validOrders) {
        const dedupKey = `${ord.platform || "Shopee"}:${ord.orderId}`;
        if (seen.has(dedupKey)) continue;
        seen.add(dedupKey);
        const result = await record({
          orderId: ord.orderId,
          subId: ord.subId,
          userId: ord.userId || undefined,
          platform: ord.platform || (options.tenant === 2 ? "ShopeeFood" : "Shopee"),
          productName: ord.productName,
          orderValue: ord.orderValue,
          commissionAmount: ord.commissionAmount,
          cashbackAmount: ord.cashbackAmount,
          status: ord.status,
          orderedAt: ord.orderedAt,
          note: ord.note || "Đồng bộ từ báo cáo chuyển đổi Shopee Affiliate",
          actorType: "cron",
          actorId: options.tenant === 2 ? "syncShopeeFoodOrders" : "syncShopeeOrders",
          ...(deferNotifications ? { deferBalanceNotification: true } : {}),
        });
        if (result.success) {
          processed++;
          if (deferNotifications && result.balanceEvents?.length) {
            collectedBalanceEvents.push(...result.balanceEvents);
          }
        } else failed++;
      }
    } else {
      for (const item of list) {
        scanned++;
        const orderId = String(item.order_sn ?? item.order_id ?? "").trim();
        const subId = String(item.sub_id ?? item.sub1 ?? item.sub_1 ?? "").trim();
        if (!orderId || !subId || subId === "dealhoan" || subId === "calc") { unmatched++; continue; }
        // Never silently replace an order's commission with one item of a split report.
        if (seen.has(orderId)) { failed++; continue; }
        seen.add(orderId);
        const rawStatus = String(item.status ?? "pending").toLowerCase();
        const commissionStatus = String(item.commission_status ?? item.validation_status ?? "").toLowerCase();
        // A delivered/completed shopping order is NOT confirmation of affiliate payout.
        const status = ["approved", "confirmed", "paid", "completed"].includes(commissionStatus) ? "completed"
          : ["rejected", "cancelled"].includes(commissionStatus) || ["3", "cancelled", "rejected"].includes(rawStatus) ? "rejected"
          : ["0", "1", "2", "pending", "unpaid", "processing", "completed", "approved"].includes(rawStatus) ? "pending" : null;
        if (!status) { failed++; continue; }
        const commission = item.commission ?? item.pub_commission;
        if (commission === undefined || commission === null || commission === "" || /-/.test(String(commission)) || !/\d/.test(String(commission))) { failed++; continue; }
        const params: RecordCashbackOrderParams = {
          orderId, subId, platform: item.order_type === "food" || item.order_type === 2 || options.tenant === 2 ? "ShopeeFood" : "Shopee",
          productName: String(item.item_name ?? item.product_name ?? "Sản phẩm mua qua DealHoàn"),
          orderValue: parseShopeeMoney(item.gmv ?? item.order_amount ?? 0, { dotIsDecimal: true }),
          commissionAmount: parseShopeeMoney(commission, { dotIsDecimal: true }), status,
          orderedAt: Number.isFinite(Number(item.create_time)) && Number(item.create_time)>0 ? new Date(Number(item.create_time)*1000).toISOString() : undefined,
          note: "Đồng bộ từ báo cáo chuyển đổi Shopee Affiliate",
          actorType: "cron",
          actorId: "syncShopeeOrders",
          ...(deferNotifications ? { deferBalanceNotification: true } : {}),
        };
        const result = await record(params);
        if (result.success) {
          processed++;
          if (deferNotifications && result.balanceEvents?.length) {
            collectedBalanceEvents.push(...result.balanceEvents);
          }
        } else failed++;
      }
    }
    const totalValue = report.data.total ?? report.data.total_count;
    const total = totalValue === undefined || totalValue === null ? NaN : Number(totalValue);
    const more = report.data.has_more;
    if (more === false || (Number.isFinite(total) && total >= 0 && page * pageSize >= total) || (more !== true && list.length < pageSize)) {
      await flushEvents();
      return { code: failed ? 502 : 200, body: { success: failed === 0, status: failed ? "partial_failure" : "synced", ...counts() } };
    }
  }
  await flushEvents();
  return { code: 502, body: { success: false, status: "pagination_limit", ...counts() } };
}

/**
 * Syncs ShopeeFood Affiliate orders (`tenant=2`) from Shopee's live `/api/v3/report/list` endpoint.
 */
export async function syncShopeeFoodOrders(options: {
  cookie?: string;
  fetcher?: typeof fetch;
  record?: typeof recordCashbackOrder;
  now?: number;
  daysBack?: number;
} = {}) {
  return syncShopeeOrders({ ...options, tenant: 2, daysBack: options.daysBack ?? 60 });
}
