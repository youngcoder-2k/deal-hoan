import { NextRequest, NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { handleApiError } from "@/lib/api/response";
import { logAuditEvent } from "@/lib/audit/logger";
import { parseClientEnvironment } from "@/lib/deals/click-tracking";
import { formatSubIdForUser } from "@/lib/deals/affiliate";

export const dynamic = "force-dynamic";

const ALLOWED_ACTION_TYPES = new Set(["buy_click", "link_click", "copy_link"]);

async function readBeaconOrJsonBody(request: NextRequest): Promise<Record<string, unknown> | null> {
  try {
    const raw = await request.text();
    if (!raw || !raw.trim()) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export async function GET() {
  try {
    const supabase = await createSupabaseServerClient();
    if (!supabase) {
      return NextResponse.json({ success: true, sessions: [] });
    }

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ success: true, sessions: [] });
    }

    const { data, error } = await supabase
      .from("shopping_sessions")
      .select("*")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(20);

    if (error) {
      return NextResponse.json({ success: true, sessions: [] });
    }

    return NextResponse.json({ success: true, sessions: data || [] });
  } catch (err: unknown) {
    return handleApiError(err, "Không thể tải phiên hoàn tiền.");
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await readBeaconOrJsonBody(request);
    if (!body) {
      return NextResponse.json({ error: "Dữ liệu không hợp lệ." }, { status: 400 });
    }

    const clientEnv = parseClientEnvironment(request.headers.get("user-agent"));
    const rawAction = String(body.actionType || "buy_click").trim();
    const actionType = ALLOWED_ACTION_TYPES.has(rawAction) ? rawAction : "buy_click";
    const auditAction =
      actionType === "copy_link"
        ? "outbound_copy_link"
        : actionType === "link_click"
          ? "outbound_link_click"
          : "outbound_buy_click";

    const platform = String(body.platform || "Shopee").slice(0, 60);
    const productName = String(body.productName || "Sản phẩm mua qua DealHoàn").slice(0, 500);
    const productImage = body.productImage ? String(body.productImage).slice(0, 1000) : null;
    const orderValue = Math.max(0, Math.round(Number(body.orderValue) || 0));
    const cashbackAmount = Math.max(0, Math.round(Number(body.cashbackAmount) || 0));
    const rawUrl = body.rawUrl ? String(body.rawUrl).slice(0, 500) : null;
    const canonicalUrl = body.canonicalUrl ? String(body.canonicalUrl).slice(0, 500) : null;
    const trackedLink = body.trackedLink ? String(body.trackedLink).slice(0, 500) : null;
    const restaurantId = body.restaurantId ? String(body.restaurantId).slice(0, 64) : null;
    const brandIdNum = Number(body.brandId);
    const brandId = Number.isFinite(brandIdNum) && brandIdNum > 0 ? Math.trunc(brandIdNum) : null;
    const hasContract = typeof body.hasContract === "boolean" ? body.hasContract : null;

    const actionVerb =
      actionType === "copy_link"
        ? "Copy link hoàn tiền"
        : actionType === "link_click"
          ? "Bấm link rút gọn"
          : platform.toLowerCase().includes("food")
            ? "Bấm Đặt món ngay"
            : "Bấm Mua ngay";

    const envTag = `${actionVerb} · ${clientEnv.browserLabel}`;
    const userNote = String(body.note || "").trim();
    const note = (userNote ? `${envTag} · ${userNote}` : envTag).slice(0, 500);

    const supabase = await createSupabaseServerClient();
    if (!supabase) {
      return NextResponse.json({
        success: true,
        session: {
          id: `sess_${Date.now()}`,
          order_id: "ĐANG-CHỜ-SÀN",
          platform,
          product_name: productName,
          product_image: productImage,
          order_value: orderValue,
          cashback_amount: cashbackAmount,
          status: "tracking",
          note,
          created_at: new Date().toISOString(),
          is_tracking_session: true,
        },
      });
    }

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        { error: "Vui lòng đăng nhập để lưu phiên hoàn tiền." },
        { status: 401 }
      );
    }

    const subId = body.subId ? String(body.subId).slice(0, 128) : formatSubIdForUser(user.id);

    // Chống ghi trùng khi người dùng bấm đúp nút "Mua ngay" trong lúc Safari/app đang chuyển trang (cửa sổ 10 giây)
    const tenSecondsAgoIso = new Date(Date.now() - 10_000).toISOString();
    const { data: recentDup } = await supabase
      .from("shopping_sessions")
      .select("*")
      .eq("user_id", user.id)
      .eq("platform", platform)
      .eq("product_name", productName)
      .gte("created_at", tenSecondsAgoIso)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (recentDup) {
      return NextResponse.json({
        success: true,
        deduplicated: true,
        session: {
          ...recentDup,
          is_tracking_session: true,
        },
      });
    }

    // Ghi đồng thời vào shopping_sessions (theo user) và system_audit_logs (cho Admin Tracking & Chẩn đoán)
    const [insertRes] = await Promise.all([
      supabase
        .from("shopping_sessions")
        .insert({
          user_id: user.id,
          order_id: "ĐANG-CHỜ-SÀN",
          platform,
          product_name: productName,
          product_image: productImage,
          order_value: orderValue,
          cashback_amount: cashbackAmount,
          sub_id: subId,
          status: "tracking",
          note,
        })
        .select("*")
        .single(),
      logAuditEvent({
        category: "link_resolve",
        action: auditAction,
        level: clientEnv.isInAppBrowser ? "warn" : "info",
        status: "success",
        actorType: "user",
        actorId: user.id,
        targetType: "link",
        targetId: platform,
        summary: `${actionVerb} (${platform}): ${productName.slice(0, 120)}`,
        metadata: {
          actionType,
          platform,
          productName,
          orderValue,
          cashbackAmount,
          subId,
          userEmail: user.email || null,
          rawUrl,
          canonicalUrl,
          trackedLink,
          restaurantId,
          brandId,
          hasContract,
          ...clientEnv,
        },
      }),
    ]);

    if (insertRes.error) {
      console.warn("Lỗi lưu shopping_sessions vào CSDL:", insertRes.error.message);
      return NextResponse.json({
        success: true,
        session: {
          id: `sess_${Date.now()}`,
          order_id: "ĐANG-CHỜ-SÀN",
          platform,
          product_name: productName,
          product_image: productImage,
          order_value: orderValue,
          cashback_amount: cashbackAmount,
          sub_id: subId,
          status: "tracking",
          note,
          created_at: new Date().toISOString(),
          is_tracking_session: true,
        },
      });
    }

    return NextResponse.json({
      success: true,
      session: {
        ...insertRes.data,
        is_tracking_session: true,
      },
    });
  } catch (err: unknown) {
    return handleApiError(err, "Không thể lưu phiên hoàn tiền.");
  }
}
