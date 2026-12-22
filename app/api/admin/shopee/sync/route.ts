import { NextRequest, NextResponse, after } from "next/server";
import { checkAdminApiAuth } from "@/lib/auth/admin-server";
import { isAuthorizedBearerCron } from "@/lib/cron/auth";
import { getSupabaseAdminClient } from "@/lib/auth/admin";
import type { ShopeeSyncConfig } from "@/lib/deals/shopee-sync-config";
import { loadOrderSyncConfig, saveOrderSyncConfig, publicOrderSyncConfig } from "@/lib/deals/order-sync-config";
import { syncShopeeOrders, syncShopeeFoodOrders } from "@/lib/deals/order-sync";
import { logAuditEvent } from "@/lib/audit/logger";
import { awaitEmailWithinBudget } from "@/lib/email/email-layout";
import {
  flushBalanceAvailableNotifications,
  type BalanceAvailableEvent,
} from "@/lib/email/balance-available-notification";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 150;

/**
 * Lấy cấu hình và trạng thái tự động chạy ngầm của Shopee
 */
export async function GET(request: NextRequest) {
  try {
    const auth = await checkAdminApiAuth(request);
    if (!auth.isAuthorized) {
      return NextResponse.json({ error: "Không có quyền truy cập." }, { status: 403 });
    }

    const config = await loadOrderSyncConfig();
    const supabaseAdmin = getSupabaseAdminClient();
    let recentOrders: Record<string, unknown>[] = [];
    if (supabaseAdmin) {
      const { autoSettleHoldPeriodOrders } = await import("@/lib/deals/cashback");
      await autoSettleHoldPeriodOrders();

      const { data } = await supabaseAdmin
        .from("cashback_orders")
        .select("*")
        .order("ordered_at", { ascending: false })
        .limit(300);

      const { isSyntheticTestOrder } = await import("@/lib/deals/shopee-import");
      const seenKeys = new Set<string>();
      recentOrders = (data || []).filter((o: Record<string, unknown>) => {
        if (isSyntheticTestOrder(o)) return false;
        const comm = Number(o.commission_amount) || 0;
        const cash = Number(o.cashback_amount) || 0;
        if (comm <= 0 && cash <= 0) return false;
        const normId = String(o.order_id || "").trim().toUpperCase();
        const plat = String(o.platform || "Shopee").trim();
        const dedupKey = `${plat}:${normId}`;
        if (!normId || seenKeys.has(dedupKey)) return false;
        seenKeys.add(dedupKey);
        return true;
      });
    }

    return NextResponse.json({
      success: true,
      config: publicOrderSyncConfig(config),
      recentOrders,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Internal error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

/**
 * API Kích hoạt đồng bộ hoặc lưu cấu hình tự động chạy ngầm
 */
export async function POST(request: NextRequest) {
  try {
    const isBearerCron = isAuthorizedBearerCron(request);
    const auth = isBearerCron
      ? { isAuthorized: false, user: null }
      : await checkAdminApiAuth(request);

    if (!auth.isAuthorized && !isBearerCron) {
      return NextResponse.json({ error: "Không có quyền thực hiện. Yêu cầu quyền Admin." }, { status: 403 });
    }

    const body = await request.json().catch(() => ({}));

    const hasOrdersBatch = Array.isArray(body.orders);
    const hasCsvContent = typeof body.csvContent === "string" && body.csvContent.trim().length > 0;
    const hasShopeeReport =
      body.shopeeReport !== undefined &&
      body.shopeeReport !== null &&
      (typeof body.shopeeReport === "object" ||
        (typeof body.shopeeReport === "string" && body.shopeeReport.trim().length > 0));
    const hasShopeeFoodReport =
      body.shopeeFoodReport !== undefined &&
      body.shopeeFoodReport !== null &&
      (typeof body.shopeeFoodReport === "object" ||
        (typeof body.shopeeFoodReport === "string" && body.shopeeFoodReport.trim().length > 0));
    const hasReportJson =
      body.reportJson !== undefined &&
      body.reportJson !== null &&
      (typeof body.reportJson === "object" ||
        (typeof body.reportJson === "string" && body.reportJson.trim().length > 0));
    const isChromeExtClient = request.headers.get("x-dealhoan-sync-client") === "chrome-ext-v1";
    const hasIngestionPayload =
      hasOrdersBatch || hasCsvContent || hasShopeeReport || hasShopeeFoodReport || hasReportJson;

    // Nguyên tắc đặc quyền tối thiểu: Bearer CRON_SECRET hoặc Chrome Extension chỉ được phép nạp đơn hàng,
    // tuyệt đối không được chỉnh sửa cấu hình Admin hay lưu bí mật hệ thống.
    if (((isBearerCron && !auth.isAuthorized) || isChromeExtClient) && !hasIngestionPayload) {
      return NextResponse.json(
        { error: "Token/Extension đồng bộ tự động chỉ được phép nạp báo cáo đơn hàng CSV/JSON." },
        { status: 403 }
      );
    }

    const isCronIngestion = isBearerCron && !auth.isAuthorized;
    const rawSource =
      typeof body.source === "string" && /^[a-zA-Z0-9._-]{2,60}$/.test(body.source.trim())
        ? body.source.trim()
        : "";
    const isExtensionIngestion = isChromeExtClient || rawSource.startsWith("chrome_ext");
    const cronActorId = rawSource || (isExtensionIngestion ? "chrome_ext_shopee_sync" : "vps_shopee_sync");

    // Cập nhật AccessTrade API Token
    if (typeof body.accesstradeToken === "string") {
      const updated = await saveOrderSyncConfig({ accesstradeToken: body.accesstradeToken.trim() });
      return NextResponse.json({
        success: true,
        message: "Đã lưu mã AccessTrade API Token cho TikTok Shop / Lazada thành công!",
        config: publicOrderSyncConfig(updated),
      });
    }

    // Cập nhật Shopee Open API (Hoa hồng Xtra & Báo cáo chuyển đổi)
    if (typeof body.shopeeAppId === "string" || typeof body.shopeeSecret === "string") {
      const updateData: Partial<ShopeeSyncConfig> = {};
      if (typeof body.shopeeAppId === "string") updateData.shopeeAppId = body.shopeeAppId.trim();
      if (typeof body.shopeeSecret === "string") updateData.shopeeSecret = body.shopeeSecret.trim();

      const updated = await saveOrderSyncConfig(updateData);
      return NextResponse.json({
        success: true,
        message: "Đã lưu Shopee Open API (App ID & Secret Key) thành công! Hệ thống sẽ tự động quét sản phẩm Hoa hồng Xtra.",
        config: publicOrderSyncConfig(updated),
      });
    }

    // Cập nhật bật/tắt chế độ tự động chạy ngầm
    if (typeof body.autoSyncEnabled === "boolean") {
      const updated = await saveOrderSyncConfig({ autoSyncEnabled: body.autoSyncEnabled });
      return NextResponse.json({
        success: true,
        message: `Đã ${body.autoSyncEnabled ? "BẬT" : "TẮT"} chế độ tự động đồng bộ ngầm 24/7!`,
        config: publicOrderSyncConfig(updated),
      });
    }

    // Nạp đơn hàng trực tiếp từ file CSV/JSON Shopee & ShopeeFood Affiliate
    // (hỗ trợ cả orders batch, csvContent, shopeeReport tenant=0, shopeeFoodReport tenant=2, reportJson, hoặc gộp shopeeReport + shopeeFoodReport)
    if (hasIngestionPayload) {
      const { parseShopeeConversionReport, parseShopeeApiReport } = await import("@/lib/deals/shopee-import");
      const { recordCashbackOrder, loadAllAuthUserIds } = await import("@/lib/deals/cashback");
      const { getBoosterSettings } = await import("@/lib/deals/cashback-booster");
      const { isAdminSettledNote, buildAdminSettlementNote } = await import("@/lib/deals/shopee-payout");
      const { parseUserIdFromSubId } = await import("@/lib/deals/affiliate");

      const boosterSettings = await getBoosterSettings({ forceRefresh: true });
      const safeMultiplier = Math.max(0.5, Math.min(0.98, (boosterSettings.userCashbackPercent ?? 88) / 100));

      interface NormalizedImportOrder {
        orderId: string;
        platform: "Shopee" | "ShopeeFood";
        subId: string;
        userId?: string | null;
        productName: string;
        orderValue: number;
        commissionAmount: number;
        cashbackAmount: number;
        status: "pending" | "completed" | "rejected";
        orderedAt?: string;
        completedAt?: string;
        note?: string;
      }

      let validOrders: NormalizedImportOrder[] = [];
      let unmatchedOrders: Array<{
        orderId: string;
        platform?: "Shopee" | "ShopeeFood";
        subId: string;
        productName: string;
        commissionAmount: number;
        orderedAt: string;
        status: "pending" | "completed" | "rejected";
      }> = [];
      let totalRows = 0;
      let warnings: string[] = [];

      const parseJsonReportSource = (
        rawSource: unknown,
        forcePlatform?: "Shopee" | "ShopeeFood"
      ): { error?: string } => {
        let parsedPayload: unknown = rawSource;
        if (typeof rawSource === "string") {
          try {
            parsedPayload = JSON.parse(rawSource);
          } catch {
            return { error: "Nội dung báo cáo JSON không hợp lệ." };
          }
        }
        const report = parseShopeeApiReport(parsedPayload, {
          userCashbackPercent: boosterSettings.userCashbackPercent,
          forcePlatform,
        });
        validOrders.push(
          ...report.validOrders.map((o) => ({
            ...o,
            platform:
              forcePlatform === "ShopeeFood" || o.platform === "ShopeeFood"
                ? ("ShopeeFood" as const)
                : ("Shopee" as const),
          }))
        );
        unmatchedOrders.push(
          ...report.unmatchedOrders.map((u) => ({
            orderId: u.orderId,
            platform:
              forcePlatform === "ShopeeFood" || u.platform === "ShopeeFood"
                ? ("ShopeeFood" as const)
                : ("Shopee" as const),
            subId: u.subId || "(trống)",
            productName: u.productName,
            commissionAmount: u.commissionAmount,
            orderedAt: u.orderedAt,
            status: u.status,
          }))
        );
        totalRows += report.totalRows;
        if (report.totalRows > 0 && report.warnings.length > 0) {
          warnings.push(...report.warnings);
        }
        return {};
      };

      if (hasShopeeReport || hasShopeeFoodReport || hasReportJson) {
        if (hasShopeeReport) {
          const parsedRes = parseJsonReportSource(body.shopeeReport, "Shopee");
          if (parsedRes.error) return NextResponse.json({ error: parsedRes.error }, { status: 400 });
        }
        if (hasShopeeFoodReport) {
          const parsedRes = parseJsonReportSource(body.shopeeFoodReport, "ShopeeFood");
          if (parsedRes.error) return NextResponse.json({ error: parsedRes.error }, { status: 400 });
        }
        if (hasReportJson && !hasShopeeReport && !hasShopeeFoodReport) {
          const parsedRes = parseJsonReportSource(body.reportJson, undefined);
          if (parsedRes.error) return NextResponse.json({ error: parsedRes.error }, { status: 400 });
        }
      } else if (hasCsvContent) {
        const report = parseShopeeConversionReport(body.csvContent, {
          userCashbackPercent: boosterSettings.userCashbackPercent,
        });
        validOrders = report.validOrders.map((o) => ({
          ...o,
          platform: o.platform === "ShopeeFood" ? "ShopeeFood" : "Shopee",
        }));
        unmatchedOrders = report.unmatchedOrders.map((u) => ({
          orderId: u.orderId,
          platform: u.platform === "ShopeeFood" ? "ShopeeFood" : "Shopee",
          subId: u.subId || "(trống)",
          productName: u.productName,
          commissionAmount: u.commissionAmount,
          orderedAt: u.orderedAt,
          status: u.status,
        }));
        totalRows = report.totalRows;
        warnings = report.warnings;
      } else {
        const rawOrders = body.orders as Array<Record<string, unknown>>;
        totalRows = typeof body.totalRows === "number" && body.totalRows >= 0 ? body.totalRows : rawOrders.length;
        for (const item of rawOrders) {
          const orderId = String(item?.orderId || "").trim();
          const subId = String(item?.subId || "").trim();
          if (!orderId || !subId) continue;
          const rawStatus = String(item?.status || "pending");
          const status: "pending" | "completed" | "rejected" =
            rawStatus === "completed" || rawStatus === "rejected" ? rawStatus : "pending";
          const orderValue = Math.max(0, Math.round(Number(item?.orderValue) || 0));
          const commissionAmount =
            status === "rejected" ? 0 : Math.max(0, Math.round(Number(item?.commissionAmount) || 0));
          // Luôn tính lại tiền hoàn phía server sau thuế/phí 11% để đảm bảo đồng nhất cấu hình; đơn hủy luôn 0đ
          const netCommission = Math.round(commissionAmount * 0.89);
          const cashbackAmount = status === "rejected" ? 0 : Math.round(netCommission * safeMultiplier);
          const parsedUid = parseUserIdFromSubId(subId);
          const itemPlatform: "Shopee" | "ShopeeFood" =
            item?.platform === "ShopeeFood" ? "ShopeeFood" : "Shopee";
          validOrders.push({
            orderId,
            platform: itemPlatform,
            subId,
            userId: parsedUid || (typeof item?.userId === "string" ? item.userId.trim() : null),
            productName:
              String(item?.productName || (itemPlatform === "ShopeeFood" ? "Đơn ShopeeFood" : "Sản phẩm Shopee")).trim() ||
              (itemPlatform === "ShopeeFood" ? "Đơn ShopeeFood" : "Sản phẩm Shopee"),
            orderValue,
            commissionAmount,
            cashbackAmount,
            status,
            orderedAt: typeof item?.orderedAt === "string" && item.orderedAt ? item.orderedAt : undefined,
            completedAt: typeof item?.completedAt === "string" && item.completedAt ? item.completedAt : undefined,
            note: typeof item?.note === "string" && item.note ? item.note : undefined,
          });
        }
      }

      const existingMap = new Map<
        string,
        {
          platform: "Shopee" | "ShopeeFood";
          status: string;
          order_value: number;
          commission_amount: number;
          cashback_amount: number;
          note?: string | null;
        }
      >();
      const supabaseAdmin = getSupabaseAdminClient();
      const importOrderIds = Array.from(new Set(validOrders.map((o) => o.orderId).filter(Boolean)));
      // Truy vấn theo từng lô 100 mã đơn để tránh vượt giới hạn độ dài URL của PostgREST (.in)
      if (supabaseAdmin && importOrderIds.length > 0) {
        const EXISTING_CHUNK = 100;
        for (let i = 0; i < importOrderIds.length; i += EXISTING_CHUNK) {
          const idChunk = importOrderIds.slice(i, i + EXISTING_CHUNK);
          const { data: existingRows } = await supabaseAdmin
            .from("cashback_orders")
            .select("order_id,platform,status,order_value,commission_amount,cashback_amount,note")
            .in("platform", ["Shopee", "ShopeeFood"])
            .in("order_id", idChunk);
          for (const row of existingRows || []) {
            const rowPlat: "Shopee" | "ShopeeFood" = row.platform === "ShopeeFood" ? "ShopeeFood" : "Shopee";
            const normId = String(row.order_id || "").trim().toUpperCase();
            existingMap.set(`${rowPlat}:${normId}`, {
              platform: rowPlat,
              status: String(row.status || ""),
              order_value: Math.round(Number(row.order_value) || 0),
              commission_amount: Math.round(Number(row.commission_amount) || 0),
              cashback_amount: Math.round(Number(row.cashback_amount) || 0),
              note: row.note,
            });
          }
        }
      }

      const FULL_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      // Nạp danh sách user auth 1 lần duy nhất nếu có Sub_ID ngắn dạng cũ (tránh gọi N+1 listUsers gây timeout)
      const needsShortIdLookup = validOrders.some((ord) => {
        const parsed = parseUserIdFromSubId(ord.subId);
        return Boolean(parsed && !FULL_UUID_RE.test(parsed));
      });
      const preloadedUserIds = needsShortIdLookup ? await loadAllAuthUserIds(supabaseAdmin) : undefined;

      let importedCount = 0;
      let unchangedCount = 0;
      let shopeeUnchangedCount = 0;
      let foodUnchangedCount = 0;
      const syncedOrders: Array<Record<string, unknown>> = [];
      const failedOrders: Array<{ orderId: string; subId: string; productName: string; commissionAmount: number; error: string }> = [];
      const collectedBalanceEvents: BalanceAvailableEvent[] = [];

      const recordSingleOrder = async (ord: NormalizedImportOrder) => {
        if (!ord.orderId || !ord.subId) return;
        const explicitUuid = ord.userId && FULL_UUID_RE.test(ord.userId) ? ord.userId : undefined;
        const normOrderId = ord.orderId.trim().toUpperCase();
        // Nếu đơn đã được lưu trước đây dưới platform "Shopee", cập nhật đúng bản ghi đó thay vì tạo thêm bản ghi "ShopeeFood" bị trùng
        const exactPrev = existingMap.get(`${ord.platform}:${normOrderId}`);
        const fallbackShopeePrev =
          !exactPrev && ord.platform === "ShopeeFood" ? existingMap.get(`Shopee:${normOrderId}`) : undefined;
        const prev = exactPrev || fallbackShopeePrev;
        const effectivePlatform: "Shopee" | "ShopeeFood" = fallbackShopeePrev ? "Shopee" : ord.platform;
        const keepAdminSettled =
          prev &&
          prev.status === "completed" &&
          isAdminSettledNote(prev.note) &&
          ord.status !== "rejected";
        const effectiveStatus = keepAdminSettled ? "completed" : ord.status;
        const effectiveNote = keepAdminSettled
          ? buildAdminSettlementNote(prev.note || "Admin đã duyệt hoàn tiền", ord.note)
          : ord.note;

        // Tối ưu tài nguyên Supabase: nếu đơn đã có trong DB và trạng thái, giá trị, hoa hồng, ghi chú hoàn toàn không đổi
        // -> bỏ qua gọi RPC record_cashback_order (tránh phát sinh hàng trăm RPC thừa khi đồng bộ định kỳ 30p/lần)
        const isUnchangedInDb =
          Boolean(prev) &&
          prev!.status === effectiveStatus &&
          prev!.commission_amount === ord.commissionAmount &&
          prev!.order_value === ord.orderValue &&
          (effectiveStatus === "rejected"
            ? prev!.cashback_amount === 0
            : prev!.cashback_amount > 0 || ord.cashbackAmount === 0) &&
          String(prev!.note || "").trim() === String(effectiveNote || "").trim();

        if (isUnchangedInDb) {
          unchangedCount++;
          if (effectivePlatform === "ShopeeFood") foodUnchangedCount++;
          else shopeeUnchangedCount++;
          return;
        }

        const rec = await recordCashbackOrder({
          orderId: ord.orderId,
          subId: ord.subId,
          userId: explicitUuid,
          platform: effectivePlatform,
          productName: ord.productName,
          orderValue: ord.orderValue,
          commissionAmount: ord.commissionAmount,
          cashbackAmount: ord.cashbackAmount,
          status: effectiveStatus,
          orderedAt: ord.orderedAt,
          note: effectiveNote,
          preloadedUserIds,
          actorType: isCronIngestion || isExtensionIngestion ? "cron" : "admin",
          actorId:
            isCronIngestion || isExtensionIngestion
              ? cronActorId
              : (auth.user?.email || "admin_csv_import"),
          deferBalanceNotification: true,
        });
        if (rec.success) {
          importedCount++;
          if (rec.balanceEvents && rec.balanceEvents.length > 0) {
            collectedBalanceEvents.push(...rec.balanceEvents);
          }
          syncedOrders.push({
            orderId: ord.orderId,
            platform: effectivePlatform,
            subId: ord.subId,
            userId: rec.order?.user_id || ord.userId || "",
            productName: ord.productName,
            orderValue: ord.orderValue,
            commissionAmount: ord.commissionAmount,
            cashbackAmount: rec.order?.cashback_amount ?? ord.cashbackAmount,
            status: effectiveStatus,
            orderedAt: ord.orderedAt,
            confirmedAt: rec.order?.confirmed_at || ord.completedAt || undefined,
            note: rec.order?.note || effectiveNote || undefined,
          });
        } else {
          failedOrders.push({
            orderId: ord.orderId,
            subId: ord.subId,
            productName: ord.productName,
            commissionAmount: ord.commissionAmount,
            error: rec.error || "Không thể ghi nhận vào cơ sở dữ liệu",
          });
        }
      };

      // Chạy song song giới hạn 5 đơn/lượt để tăng tốc gấp ~5 lần mà vẫn đảm bảo an toàn DB
      const CONCURRENCY = 5;
      let cursor = 0;
      const workers = Array.from({ length: Math.min(CONCURRENCY, validOrders.length) }, async () => {
        while (cursor < validOrders.length) {
          const idx = cursor++;
          await recordSingleOrder(validOrders[idx]);
        }
      });
      await Promise.all(workers);

      if (collectedBalanceEvents.length > 0) {
        const notifyPromise = flushBalanceAvailableNotifications(collectedBalanceEvents, {
          db: supabaseAdmin,
          actorType: isCronIngestion || isExtensionIngestion ? "cron" : "admin",
          actorId:
            isCronIngestion || isExtensionIngestion
              ? cronActorId
              : (auth.user?.email || "admin_csv_import"),
        }).catch((err) => {
          console.warn("[admin/shopee/sync] Non-blocking balance email error:", err);
          return null;
        });
        try {
          after(async () => {
            await notifyPromise;
          });
        } catch {}
        await awaitEmailWithinBudget(notifyPromise, 10000);
      }

      const extraNotices: string[] = [];
      if (unchangedCount > 0) extraNotices.push(`${unchangedCount} đơn không đổi`);
      if (unmatchedOrders.length > 0) extraNotices.push(`${unmatchedOrders.length} đơn chưa khớp Sub_ID`);
      if (failedOrders.length > 0) extraNotices.push(`${failedOrders.length} đơn lưu lỗi`);
      const suffix = extraNotices.length > 0 ? ` (${extraNotices.join(", ")})` : "";

      const foodImportedCount = syncedOrders.filter((o) => o.platform === "ShopeeFood").length;
      const shopeeImportedCount = syncedOrders.filter((o) => o.platform === "Shopee").length;
      const isCombinedShopeeSync = hasShopeeReport && hasShopeeFoodReport;
      const syncLabel = isExtensionIngestion
        ? "Chrome Extension đồng bộ Shopee + ShopeeFood"
        : isCombinedShopeeSync
          ? "Đồng bộ Shopee + ShopeeFood"
          : hasShopeeFoodReport
            ? isCronIngestion
              ? "VPS đồng bộ ShopeeFood"
              : "Nạp ShopeeFood JSON"
            : isCronIngestion
              ? "VPS đồng bộ CSV"
              : "Nạp CSV";

      if (body.skipConfigUpdate !== true) {
        const summary = body.summary as
          | {
              importedCount?: number;
              unchangedCount?: number;
              totalRows?: number;
              unmatchedCount?: number;
              failedCount?: number;
            }
          | undefined;
        const finalImported =
          typeof summary?.importedCount === "number" ? summary.importedCount + importedCount : importedCount;
        const finalUnchanged =
          typeof summary?.unchangedCount === "number" ? summary.unchangedCount + unchangedCount : unchangedCount;
        const finalTotal = typeof summary?.totalRows === "number" ? summary.totalRows : totalRows;
        const finalUnmatched =
          typeof summary?.unmatchedCount === "number" ? summary.unmatchedCount : unmatchedOrders.length;
        const finalFailed =
          typeof summary?.failedCount === "number" ? summary.failedCount + failedOrders.length : failedOrders.length;
        const summaryNotices: string[] = [];
        if (finalUnchanged > 0) summaryNotices.push(`${finalUnchanged} đơn giữ nguyên`);
        if (finalUnmatched > 0) summaryNotices.push(`${finalUnmatched} đơn chưa khớp Sub_ID`);
        if (finalFailed > 0) summaryNotices.push(`${finalFailed} đơn lưu lỗi`);
        const summarySuffix = summaryNotices.length > 0 ? ` (${summaryNotices.join(", ")})` : "";
        try {
          await saveOrderSyncConfig({
            lastSyncAt: new Date().toISOString(),
            lastSyncResult: `${syncLabel}: ${finalImported}/${finalTotal} đơn${summarySuffix}`,
            lastOrdersCount: finalImported + finalUnchanged,
          });
        } catch (cfgErr) {
          console.warn("saveOrderSyncConfig warning after CSV import:", cfgErr);
        }
      }

      const rejectedImportedCount = syncedOrders.filter((o) => o.status === "rejected").length;
      const shouldSkipQuietExtAudit =
        isExtensionIngestion && importedCount === 0 && failedOrders.length === 0;
      if ((body.skipConfigUpdate !== true || failedOrders.length > 0) && !shouldSkipQuietExtAudit) {
        const finalSummary = body.summary as
          | {
              importedCount?: number;
              unchangedCount?: number;
              totalRows?: number;
              unmatchedCount?: number;
              failedCount?: number;
            }
          | undefined;
        const logImported =
          typeof finalSummary?.importedCount === "number" ? finalSummary.importedCount + importedCount : importedCount;
        const logUnchanged =
          typeof finalSummary?.unchangedCount === "number"
            ? finalSummary.unchangedCount + unchangedCount
            : unchangedCount;
        const logTotal = typeof finalSummary?.totalRows === "number" ? finalSummary.totalRows : totalRows;
        const logUnmatched =
          typeof finalSummary?.unmatchedCount === "number"
            ? finalSummary.unmatchedCount
            : unmatchedOrders.length;
        const logFailed =
          typeof finalSummary?.failedCount === "number" ? finalSummary.failedCount + failedOrders.length : failedOrders.length;

        void logAuditEvent({
          category: "order_sync",
          action: isExtensionIngestion
            ? "chrome_ext_shopee_sync"
            : isCombinedShopeeSync
              ? "shopee_combined_json_sync"
              : hasShopeeFoodReport
                ? isCronIngestion
                  ? "vps_shopeefood_sync"
                  : "shopeefood_json_import"
                : isCronIngestion
                  ? "vps_shopee_csv_sync"
                  : "shopee_csv_import",
          status: logFailed > 0 ? (logImported > 0 ? "partial" : "failed") : "success",
          level: logFailed > 0 ? "warn" : "info",
          actorType: isCronIngestion || isExtensionIngestion ? "cron" : "admin",
          actorId:
            isCronIngestion || isExtensionIngestion
              ? cronActorId
              : (auth.user?.email || "admin"),
          targetType: "sync_batch",
          targetId: isCombinedShopeeSync || isExtensionIngestion
            ? "Shopee+ShopeeFood"
            : hasShopeeFoodReport
              ? "ShopeeFood"
              : "Shopee",
          summary: `${syncLabel}: ${logImported}/${logTotal} đơn (${shopeeImportedCount > 0 ? `${shopeeImportedCount} Shopee, ` : ""}${foodImportedCount > 0 ? `${foodImportedCount} ShopeeFood, ` : ""}${logUnchanged > 0 ? `${logUnchanged} không đổi, ` : ""}${rejectedImportedCount} đơn hủy, ${logUnmatched} thiếu Sub_ID, ${logFailed} lỗi)`,
          errorMessage:
            failedOrders.length > 0
              ? failedOrders.slice(0, 5).map((f) => `${f.orderId}: ${f.error}`).join(" | ")
              : null,
          metadata: {
            importedCount: logImported,
            unchangedCount: logUnchanged,
            shopeeImportedCount,
            foodImportedCount,
            totalRows: logTotal,
            rejectedCount: rejectedImportedCount,
            unmatchedCount: logUnmatched,
            failedCount: logFailed,
            failedOrders: failedOrders.slice(0, 10),
          },
        });
      }

      const responseMessage = isCombinedShopeeSync || isExtensionIngestion
        ? importedCount > 0
          ? `Đã cập nhật ${importedCount} đơn mới/thay đổi (${shopeeImportedCount} Shopee, ${foodImportedCount} ShopeeFood)${suffix}`
          : `Đã kiểm tra ${totalRows} đơn Shopee + ShopeeFood — chưa có đơn mới thay đổi${suffix}`
        : hasShopeeFoodReport
          ? `Đã nạp ${importedCount}/${totalRows} đơn hàng ShopeeFood!${suffix}`
          : `Đã nạp ${importedCount}/${totalRows} đơn hàng từ báo cáo Shopee!${suffix}`;

      return NextResponse.json({
        success: true,
        message: responseMessage,
        importedCount,
        unchangedCount,
        shopeeImportedCount,
        foodImportedCount,
        shopeeUnchangedCount,
        foodUnchangedCount,
        totalRows,
        syncedOrders,
        unmatchedOrders,
        failedOrders,
        warnings,
      });
    }

    const cookie = typeof body.cookie === "string" ? body.cookie.trim() : undefined;
    if (cookie) await saveOrderSyncConfig({ shopeeCookie: cookie });
    const [result, foodResult] = await Promise.all([
      syncShopeeOrders({ cookie, tenant: 0 }),
      syncShopeeFoodOrders({ cookie }),
    ]);
    const combinedSuccess = Boolean(result.body.success || foodResult.body.success);
    return NextResponse.json(
      {
        ...result.body,
        success: combinedSuccess,
        shopeeFood: foodResult.body,
      },
      { status: combinedSuccess ? 200 : result.code }
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Internal error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
