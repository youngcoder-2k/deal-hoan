import { NextRequest, NextResponse, after } from "next/server";
import { checkAdminApiAuth, fetchRealAdminUsers } from "@/lib/auth/admin-server";
import { getSupabaseAdminClient } from "@/lib/auth/admin";
import {
  evaluateReferralUnlocks,
  expireOverdueReferrals,
  getUserQualifyingCashback,
} from "@/lib/referral/service";
import { getReferralSettings } from "@/lib/referral/config";
import type { UserReferralRecord } from "@/lib/referral/types";
import { logAuditEvent } from "@/lib/audit/logger";
import { awaitEmailWithinBudget } from "@/lib/email/email-layout";
import {
  flushBalanceAvailableNotifications,
  type BalanceAvailableEvent,
} from "@/lib/email/balance-available-notification";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const auth = await checkAdminApiAuth(request);
    if (!auth.isAuthorized) {
      return NextResponse.json({ error: "Không có quyền truy cập dữ liệu giới thiệu." }, { status: 403 });
    }

    const db = getSupabaseAdminClient();
    const settings = await getReferralSettings();
    if (!db) {
      return NextResponse.json({
        success: true,
        referrals: [],
        settings,
        stats: {
          total: 0,
          locked: 0,
          reviewPending: 0,
          unlocked: 0,
          expired: 0,
          revoked: 0,
          totalLockedAmount: 0,
          totalUnlockedAmount: 0,
          totalCommissionPending: 0,
          totalCommissionCompleted: 0,
        },
      });
    }

    const { searchParams } = new URL(request.url);
    const statusFilter = (searchParams.get("status") || "all").trim();
    const fraudFilter = (searchParams.get("fraud") || "all").trim();
    const q = (searchParams.get("q") || "").trim().toLowerCase();

    const { data: rawRows, error } = await db
      .from("user_referrals")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(500);

    if (error) {
      return NextResponse.json({
        success: true,
        referrals: [],
        settings,
        migrationNeeded: true,
        warning: `Bảng user_referrals chưa được khởi tạo (${error.message}). Chạy supabase/schema-referral-ledger.sql trong Supabase SQL Editor.`,
        stats: {
          total: 0,
          locked: 0,
          reviewPending: 0,
          unlocked: 0,
          expired: 0,
          revoked: 0,
          totalLockedAmount: 0,
          totalUnlockedAmount: 0,
          totalCommissionPending: 0,
          totalCommissionCompleted: 0,
        },
      });
    }

    const rows = (Array.isArray(rawRows) ? rawRows : []) as UserReferralRecord[];
    const { users } = await fetchRealAdminUsers();
    const userMap = new Map(users.map((u) => [u.id, u]));

    const involvedUserIds = Array.from(
      new Set(rows.flatMap((r) => [r.referrer_id, r.referee_id]).filter(Boolean))
    );
    const qualifyingMap = new Map<string, number>();
    const QUAL_BATCH_SIZE = 15;
    for (let i = 0; i < involvedUserIds.length; i += QUAL_BATCH_SIZE) {
      const batch = involvedUserIds.slice(i, i + QUAL_BATCH_SIZE);
      await Promise.all(
        batch.map(async (uid) => {
          qualifyingMap.set(uid, await getUserQualifyingCashback(uid));
        })
      );
    }

    const commByReferral = new Map<string, { pending: number; completed: number; count: number }>();
    const { data: commRows, error: commErr } = await db
      .from("referral_order_commissions")
      .select("referral_id, commission_amount, status")
      .neq("status", "rejected")
      .limit(2000);
    if (!commErr && Array.isArray(commRows)) {
      for (const c of commRows as Array<{
        referral_id: string;
        commission_amount: number;
        status: string;
      }>) {
        const rid = String(c.referral_id || "");
        if (!rid) continue;
        const cur = commByReferral.get(rid) || { pending: 0, completed: 0, count: 0 };
        const amt = Math.max(0, Number(c.commission_amount || 0));
        if (c.status === "pending") {
          cur.pending += amt;
          cur.count += 1;
        } else if (c.status === "completed") {
          cur.completed += amt;
          cur.count += 1;
        }
        commByReferral.set(rid, cur);
      }
    }

    const enriched = rows.map((row) => {
      const a = userMap.get(row.referrer_id);
      const b = userMap.get(row.referee_id);
      const comm = commByReferral.get(row.id) || { pending: 0, completed: 0, count: 0 };
      return {
        ...row,
        referrerEmail: a?.email || "",
        referrerName: a?.fullName || a?.email?.split("@")[0] || row.referrer_id.slice(0, 8),
        referrerRefCode: a?.refCode || `u_${row.referrer_id.slice(0, 8)}`,
        referrerBankAccountNo: a?.bankAccountNo || "",
        referrerQualifying: qualifyingMap.get(row.referrer_id) || 0,
        refereeEmail: b?.email || "",
        refereeName: b?.fullName || b?.email?.split("@")[0] || row.referee_id.slice(0, 8),
        refereeRefCode: b?.refCode || `u_${row.referee_id.slice(0, 8)}`,
        refereeBankAccountNo: b?.bankAccountNo || "",
        refereeQualifying: qualifyingMap.get(row.referee_id) || 0,
        commissionPending: comm.pending,
        commissionCompleted: comm.completed,
        commissionOrderCount: comm.count,
      };
    });

    const stats = {
      total: enriched.length,
      locked: enriched.filter((r) => r.status === "locked").length,
      reviewPending: enriched.filter((r) => r.status === "review_pending").length,
      unlocked: enriched.filter((r) => r.status === "unlocked").length,
      expired: enriched.filter((r) => r.status === "expired").length,
      revoked: enriched.filter((r) => r.status === "revoked").length,
      totalLockedAmount: enriched
        .filter((r) => r.status === "locked" || r.status === "review_pending")
        .reduce((s, r) => s + Number(r.referrer_reward || 0) + Number(r.referee_reward || 0), 0),
      totalUnlockedAmount: enriched
        .filter((r) => r.status === "unlocked")
        .reduce((s, r) => s + Number(r.referrer_reward || 0) + Number(r.referee_reward || 0), 0),
      totalCommissionPending: enriched.reduce((s, r) => s + Number(r.commissionPending || 0), 0),
      totalCommissionCompleted: enriched.reduce((s, r) => s + Number(r.commissionCompleted || 0), 0),
    };

    const filtered = enriched.filter((item) => {
      if (statusFilter !== "all" && item.status !== statusFilter) return false;
      if (fraudFilter !== "all" && item.fraud_status !== fraudFilter) return false;
      if (q) {
        const hay = [
          item.referrerEmail,
          item.referrerName,
          item.referrerRefCode,
          item.refereeEmail,
          item.refereeName,
          item.refereeRefCode,
          item.ref_code,
          item.id,
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    // Đưa các mục chờ Admin duyệt (review_pending) lên đầu
    filtered.sort((x, y) => {
      if (x.status === "review_pending" && y.status !== "review_pending") return -1;
      if (x.status !== "review_pending" && y.status === "review_pending") return 1;
      return new Date(y.created_at).getTime() - new Date(x.created_at).getTime();
    });

    return NextResponse.json({
      success: true,
      referrals: filtered,
      stats,
      settings,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Internal error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const auth = await checkAdminApiAuth(request);
    if (!auth.isAuthorized) {
      return NextResponse.json({ error: "Không có quyền duyệt thưởng giới thiệu." }, { status: 403 });
    }

    const db = getSupabaseAdminClient();
    if (!db) {
      return NextResponse.json({ error: "Chưa kết nối CSDL Supabase." }, { status: 500 });
    }

    const body = await request.json().catch(() => ({}));
    const referralId = String(body.referralId || "").trim();
    const action = String(body.action || "").trim();
    const note = typeof body.note === "string" ? body.note.trim() : "";

    if (!referralId || !["approve", "revoke"].includes(action)) {
      return NextResponse.json(
        { error: "Thiếu referralId hoặc action không hợp lệ ('approve' hoặc 'revoke')." },
        { status: 400 }
      );
    }

    const adminEmail = auth.user?.email || "admin";
    const { data, error } = await db.rpc("admin_decide_referral", {
      p_referral_id: referralId,
      p_action: action,
      p_admin_email: adminEmail,
      p_note: note || null,
    });

    if (error) {
      void logAuditEvent({
        category: "referral",
        action: `admin_referral_${action}_failed`,
        status: "failed",
        actorType: "admin",
        actorId: adminEmail,
        targetType: "referral",
        targetId: referralId,
        summary: `Xử lý thưởng giới thiệu (${action}) thất bại`,
        errorMessage: error.message || "Không thể xử lý quyết định.",
        metadata: { referralId, action, note },
      });
      return NextResponse.json({ error: error.message || "Không thể xử lý quyết định." }, { status: 400 });
    }

    void logAuditEvent({
      category: "referral",
      action: action === "approve" ? "admin_referral_approve" : "admin_referral_revoke",
      status: "success",
      actorType: "admin",
      actorId: adminEmail,
      targetType: "referral",
      targetId: referralId,
      summary:
        action === "approve"
          ? `Duyệt mở khóa thưởng giới thiệu #${referralId.slice(0, 8)}`
          : `Thu hồi thưởng giới thiệu #${referralId.slice(0, 8)}${note ? `: ${note}` : ""}`,
      metadata: { referralId, action, note },
    });

    if (action === "approve" && data?.referral) {
      const ref = data.referral as Partial<UserReferralRecord>;
      const refId = String(ref.id || referralId);
      const unlockedAt = typeof ref.unlocked_at === "string" ? ref.unlocked_at : new Date().toISOString();
      const events: BalanceAvailableEvent[] = [];
      const refereeReward = Math.round(Number(ref.referee_reward || 0));
      const referrerReward = Math.round(Number(ref.referrer_reward || 0));

      if (refereeReward > 0 && ref.referee_id) {
        events.push({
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
        events.push({
          kind: "bonus_unlocked",
          userId: String(ref.referrer_id),
          creditedAmount: referrerReward,
          referralId: refId,
          bonusRole: "referrer",
          dedupKey: `bonus_unlock:${refId}:referrer`,
          creditedAt: unlockedAt,
        });
      }

      if (events.length > 0) {
        const notifyPromise = flushBalanceAvailableNotifications(events, {
          db,
          actorType: "admin",
          actorId: adminEmail,
        }).catch((err) => {
          console.warn("[admin/referrals PATCH] Non-blocking bonus unlock email error:", err);
          return null;
        });
        try {
          after(async () => {
            await notifyPromise;
          });
        } catch {}
        await awaitEmailWithinBudget(notifyPromise, 8000);
      }
    }

    return NextResponse.json({
      success: true,
      message:
        action === "approve"
          ? "✅ Đã duyệt mở khóa thưởng giới thiệu sang số dư khả dụng và ghi Sổ cái!"
          : "❌ Đã thu hồi thưởng giới thiệu và ghi Sổ cái!",
      referral: data?.referral,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Internal error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await checkAdminApiAuth(request);
    if (!auth.isAuthorized) {
      return NextResponse.json({ error: "Không có quyền thực hiện." }, { status: 403 });
    }

    const db = getSupabaseAdminClient();
    if (!db) {
      return NextResponse.json({ error: "Chưa kết nối CSDL Supabase." }, { status: 500 });
    }

    const expiredCount = await expireOverdueReferrals();

    const { data: activeRows } = await db
      .from("user_referrals")
      .select("referee_id")
      .eq("status", "locked")
      .limit(200);

    let unlockedCount = 0;
    let reviewCount = 0;
    const collectedUnlockEvents: BalanceAvailableEvent[] = [];
    for (const row of activeRows || []) {
      const res = await evaluateReferralUnlocks(String(row.referee_id), {
        deferNotification: true,
      });
      unlockedCount += res.unlocked;
      reviewCount += res.review_pending;
      if (res.unlockedEvents && res.unlockedEvents.length > 0) {
        collectedUnlockEvents.push(...res.unlockedEvents);
      }
    }

    if (collectedUnlockEvents.length > 0) {
      const notifyPromise = flushBalanceAvailableNotifications(collectedUnlockEvents, {
        db,
        actorType: "admin",
        actorId: auth.user?.email || "admin",
      }).catch((err) => {
        console.warn("[admin/referrals POST] Non-blocking bonus unlock email error:", err);
        return null;
      });
      try {
        after(async () => {
          await notifyPromise;
        });
      } catch {}
      await awaitEmailWithinBudget(notifyPromise, 10000);
    }

    void logAuditEvent({
      category: "referral",
      action: "admin_referral_scan",
      status: "success",
      actorType: "admin",
      actorId: auth.user?.email || "admin",
      targetType: "referral",
      targetId: "batch_scan",
      summary: `Rà soát thưởng giới thiệu: mở khóa ${unlockedCount}, duyệt tay ${reviewCount}, hết hạn ${expiredCount}`,
      metadata: { unlockedCount, reviewCount, expiredCount },
    });

    return NextResponse.json({
      success: true,
      expiredCount,
      unlockedCount,
      reviewCount,
      message: `Đã rà soát: mở khóa ${unlockedCount}, chuyển duyệt tay ${reviewCount}, hết hạn ${expiredCount}.`,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Internal error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
