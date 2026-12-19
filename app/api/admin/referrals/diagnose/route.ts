import { NextRequest, NextResponse } from "next/server";
import { checkAdminApiAuth, fetchRealAdminUsers } from "@/lib/auth/admin-server";
import { getSupabaseAdminClient } from "@/lib/auth/admin";
import { getReferralSettings } from "@/lib/referral/config";
import { resolveReferrerByCode } from "@/lib/referral/service";
import { normalizeEmailForFraudCheck } from "@/lib/referral/anti-fraud";
import { buildReferralDiagnosis } from "@/lib/referral/diagnostics";
import { parseClientEnvironment } from "@/lib/deals/click-tracking";
import { logAuditEvent } from "@/lib/audit/logger";

export const dynamic = "force-dynamic";

const FULL_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function normalizeSearchText(value?: string | null): string {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .trim();
}

export async function GET(request: NextRequest) {
  try {
    const auth = await checkAdminApiAuth(request);
    if (!auth.isAuthorized) {
      return NextResponse.json(
        { error: "Không có quyền truy cập công cụ chẩn đoán giới thiệu." },
        { status: 403 }
      );
    }

    const db = getSupabaseAdminClient();
    if (!db) {
      return NextResponse.json({ error: "Chưa kết nối CSDL Supabase." }, { status: 500 });
    }

    const { searchParams } = new URL(request.url);
    const rawQuery = (searchParams.get("q") || "").trim();
    if (!rawQuery) {
      return NextResponse.json(
        { error: "Vui lòng nhập tên, email hoặc mã mời của user cần kiểm tra." },
        { status: 400 }
      );
    }

    const normQuery = normalizeSearchText(rawQuery);
    const [{ users }, settings] = await Promise.all([
      fetchRealAdminUsers(),
      getReferralSettings({ forceRefresh: true }),
    ]);

    const userMap = new Map(users.map((u) => [u.id, u]));
    const matchedUsers = users
      .filter((u) => {
        const haystack = [
          u.fullName,
          u.email,
          u.refCode,
          u.id,
          u.bankAccountName,
        ]
          .map(normalizeSearchText)
          .join(" ");
        return haystack.includes(normQuery);
      })
      .slice(0, 8);

    const results = await Promise.all(
      matchedUsers.map(async (u) => {
        const [walletRes, ordersRes, referralsRes, signalsRes, auditRes] = await Promise.all([
          db
            .from("user_wallets")
            .select("balance, pending_balance, locked_balance, total_withdrawn, bank_account_no, created_at")
            .eq("user_id", u.id)
            .maybeSingle(),
          db
            .from("cashback_orders")
            .select("order_id, platform, status, cashback_amount, ordered_at", { count: "exact" })
            .eq("user_id", u.id)
            .order("ordered_at", { ascending: false })
            .limit(5),
          db
            .from("user_referrals")
            .select("*")
            .or(`referee_id.eq.${u.id},referrer_id.eq.${u.id}`)
            .order("created_at", { ascending: false }),
          db
            .from("user_device_signals")
            .select("device_id, fingerprint_hash, ip_hash, user_agent, first_seen_at, last_seen_at")
            .eq("user_id", u.id)
            .order("last_seen_at", { ascending: false })
            .limit(10),
          db
            .from("system_audit_logs")
            .select("created_at, action, level, status, summary, error_message, metadata")
            .eq("category", "referral")
            .eq("actor_id", u.id)
            .order("created_at", { ascending: false })
            .limit(10),
        ]);

        const wallet = {
          balance: Number(walletRes.data?.balance ?? u.balance ?? 0),
          pending_balance: Number(walletRes.data?.pending_balance ?? u.pendingBalance ?? 0),
          locked_balance: Number(walletRes.data?.locked_balance ?? u.lockedBalance ?? 0),
          total_withdrawn: Number(walletRes.data?.total_withdrawn ?? u.totalWithdrawn ?? 0),
        };

        const ordersCount = Number(ordersRes.count ?? (Array.isArray(ordersRes.data) ? ordersRes.data.length : 0));
        const referralRows = Array.isArray(referralsRes.data) ? referralsRes.data : [];
        const incomingRaw = referralRows.find((r) => r.referee_id === u.id) || null;
        const outgoingCount = referralRows.filter((r) => r.referrer_id === u.id).length;

        const signals = Array.isArray(signalsRes.data) ? signalsRes.data : [];
        const deviceIds = Array.from(
          new Set(signals.map((s) => String(s.device_id || "").trim()).filter(Boolean))
        );
        const fpHashes = Array.from(
          new Set(signals.map((s) => String(s.fingerprint_hash || "").trim()).filter(Boolean))
        );
        const ipHashSet = new Set(
          signals.map((s) => String(s.ip_hash || "").trim()).filter(Boolean)
        );

        const sameDeviceIdCollisions: Array<{
          otherUserId: string;
          otherLabel: string;
          source: "device_signal" | "referral_history";
        }> = [];
        const sameFingerprintCollisions: Array<{
          otherUserId: string;
          otherLabel: string;
          sameIp: boolean;
          source: "device_signal" | "referral_history";
        }> = [];

        const labelForUser = (uid: string) => {
          const found = userMap.get(uid);
          if (!found) return uid.slice(0, 8);
          return found.fullName && found.email
            ? `${found.fullName} (${found.email})`
            : found.fullName || found.email || uid.slice(0, 8);
        };

        if (deviceIds.length > 0 || fpHashes.length > 0) {
          const [otherDevSigRes, otherFpSigRes, otherRefDevRes, otherRefFpRes] = await Promise.all([
            deviceIds.length > 0
              ? db
                  .from("user_device_signals")
                  .select("user_id, device_id, ip_hash")
                  .neq("user_id", u.id)
                  .in("device_id", deviceIds)
                  .limit(30)
              : Promise.resolve({ data: [], error: null }),
            fpHashes.length > 0
              ? db
                  .from("user_device_signals")
                  .select("user_id, fingerprint_hash, ip_hash")
                  .neq("user_id", u.id)
                  .in("fingerprint_hash", fpHashes)
                  .limit(30)
              : Promise.resolve({ data: [], error: null }),
            deviceIds.length > 0
              ? db
                  .from("user_referrals")
                  .select("referee_id, referee_device_id, signup_ip_hash")
                  .neq("referee_id", u.id)
                  .in("referee_device_id", deviceIds)
                  .limit(30)
              : Promise.resolve({ data: [], error: null }),
            fpHashes.length > 0
              ? db
                  .from("user_referrals")
                  .select("referee_id, referee_fingerprint_hash, signup_ip_hash")
                  .neq("referee_id", u.id)
                  .in("referee_fingerprint_hash", fpHashes)
                  .limit(30)
              : Promise.resolve({ data: [], error: null }),
          ]);

          const seenDevUsers = new Set<string>();
          for (const row of otherDevSigRes.data || []) {
            const oid = String(row.user_id || "");
            if (!oid || seenDevUsers.has(oid)) continue;
            seenDevUsers.add(oid);
            sameDeviceIdCollisions.push({
              otherUserId: oid,
              otherLabel: labelForUser(oid),
              source: "device_signal",
            });
          }
          for (const row of otherRefDevRes.data || []) {
            const oid = String(row.referee_id || "");
            if (!oid || seenDevUsers.has(oid)) continue;
            seenDevUsers.add(oid);
            sameDeviceIdCollisions.push({
              otherUserId: oid,
              otherLabel: labelForUser(oid),
              source: "referral_history",
            });
          }

          const seenFpMap = new Map<
            string,
            { otherUserId: string; otherLabel: string; sameIp: boolean; source: "device_signal" | "referral_history" }
          >();
          for (const row of otherFpSigRes.data || []) {
            const oid = String(row.user_id || "");
            if (!oid) continue;
            const sameIp = Boolean(row.ip_hash && ipHashSet.has(String(row.ip_hash)));
            const existing = seenFpMap.get(oid);
            if (!existing || (sameIp && !existing.sameIp)) {
              seenFpMap.set(oid, {
                otherUserId: oid,
                otherLabel: labelForUser(oid),
                sameIp,
                source: "device_signal",
              });
            }
          }
          for (const row of otherRefFpRes.data || []) {
            const oid = String(row.referee_id || "");
            if (!oid) continue;
            const sameIp = Boolean(row.signup_ip_hash && ipHashSet.has(String(row.signup_ip_hash)));
            const existing = seenFpMap.get(oid);
            if (!existing || (sameIp && !existing.sameIp)) {
              seenFpMap.set(oid, {
                otherUserId: oid,
                otherLabel: labelForUser(oid),
                sameIp,
                source: "referral_history",
              });
            }
          }
          sameFingerprintCollisions.push(...seenFpMap.values());
        }

        const recentClaimLogs = (Array.isArray(auditRes.data) ? auditRes.data : []).map((row) => ({
          created_at: String(row.created_at || ""),
          action: String(row.action || ""),
          status: String(row.status || ""),
          summary: String(row.summary || ""),
          error_message: row.error_message ? String(row.error_message) : null,
          metadata: (row.metadata && typeof row.metadata === "object" ? row.metadata : null) as Record<
            string,
            unknown
          > | null,
        }));

        const incomingReferral = incomingRaw
          ? {
              id: String(incomingRaw.id),
              referrer_id: String(incomingRaw.referrer_id),
              referrerLabel: labelForUser(String(incomingRaw.referrer_id)),
              ref_code: String(incomingRaw.ref_code || ""),
              status: String(incomingRaw.status || ""),
              referee_reward: Number(incomingRaw.referee_reward || 0),
              fraud_status: String(incomingRaw.fraud_status || "clean"),
              fraud_reasons: Array.isArray(incomingRaw.fraud_reasons) ? incomingRaw.fraud_reasons : [],
              created_at: String(incomingRaw.created_at || ""),
              expires_at: incomingRaw.expires_at ? String(incomingRaw.expires_at) : null,
            }
          : null;

        const diagnosis = buildReferralDiagnosis({
          userCreatedAt: u.createdAt,
          maxAccountAgeDays: settings.maxAccountAgeDays,
          refereeReward: settings.refereeReward,
          wallet,
          ordersCount,
          incomingReferral,
          deviceSignalsCount: signals.length,
          sameDeviceIdCollisions,
          sameFingerprintCollisions,
          recentClaimLogs,
        });

        const latestEnv = signals[0]?.user_agent
          ? parseClientEnvironment(String(signals[0].user_agent))
          : null;

        return {
          user: {
            id: u.id,
            fullName: u.fullName || u.email?.split("@")[0] || u.id.slice(0, 8),
            email: u.email || "",
            refCode: u.refCode,
            createdAt: u.createdAt || null,
            lastSignInAt: u.lastSignInAt || null,
          },
          wallet,
          ordersCount,
          incomingReferral,
          outgoingCount,
          deviceSignalsCount: signals.length,
          latestBrowserLabel: latestEnv ? latestEnv.browserLabel : null,
          latestDeviceSeenAt: signals[0]?.last_seen_at || null,
          sameDeviceIdCollisions,
          sameFingerprintCollisions,
          recentClaimLogs,
          diagnosis,
        };
      })
    );

    return NextResponse.json({
      success: true,
      query: rawQuery,
      settings: {
        enabled: settings.enabled,
        refereeReward: settings.refereeReward,
        refereeMinQualifyingCashback: settings.refereeMinQualifyingCashback,
        expiryDays: settings.expiryDays,
        maxAccountAgeDays: settings.maxAccountAgeDays,
      },
      results,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Lỗi kiểm tra giới thiệu.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await checkAdminApiAuth(request);
    if (!auth.isAuthorized) {
      return NextResponse.json(
        { error: "Không có quyền gắn mã giới thiệu thủ công." },
        { status: 403 }
      );
    }

    const db = getSupabaseAdminClient();
    if (!db) {
      return NextResponse.json({ error: "Chưa kết nối CSDL Supabase." }, { status: 500 });
    }

    const body = await request.json().catch(() => ({}));
    const refereeId = String(body.refereeId || "").trim();
    const referrerQuery = String(body.referrerQuery || "").trim();
    const customNote = typeof body.note === "string" ? body.note.trim() : "";

    if (!FULL_UUID_RE.test(refereeId)) {
      return NextResponse.json({ error: "refereeId không hợp lệ." }, { status: 400 });
    }
    if (!referrerQuery) {
      return NextResponse.json(
        { error: "Vui lòng nhập mã mời, link mời hoặc email của người giới thiệu (A)." },
        { status: 400 }
      );
    }

    const { users } = await fetchRealAdminUsers();
    const refereeUser = users.find((u) => u.id === refereeId);
    if (!refereeUser) {
      return NextResponse.json({ error: "Không tìm thấy tài khoản người được mời." }, { status: 404 });
    }

    // Tra cứu người mời (A) theo mã mời / link mời, nếu không ra thì tìm theo email hoặc tên
    let referrer: { id: string; email: string; fullName: string } | null =
      await resolveReferrerByCode(referrerQuery);

    if (!referrer) {
      const normRefQuery = normalizeSearchText(referrerQuery);
      const emailMatch = users.find((u) => normalizeSearchText(u.email) === normRefQuery);
      if (emailMatch) {
        referrer = {
          id: emailMatch.id,
          email: emailMatch.email || "",
          fullName: emailMatch.fullName || "",
        };
      } else {
        const nameMatches = users.filter((u) =>
          [u.fullName, u.email, u.refCode].map(normalizeSearchText).join(" ").includes(normRefQuery)
        );
        if (nameMatches.length === 1) {
          referrer = {
            id: nameMatches[0].id,
            email: nameMatches[0].email || "",
            fullName: nameMatches[0].fullName || "",
          };
        } else if (nameMatches.length > 1) {
          return NextResponse.json(
            {
              error: `Tìm thấy ${nameMatches.length} người mời trùng từ khóa "${referrerQuery}". Vui lòng nhập chính xác email hoặc mã mời (vd: F773C1C7).`,
            },
            { status: 400 }
          );
        }
      }
    }

    if (!referrer) {
      return NextResponse.json(
        { error: `Không tìm thấy người giới thiệu khớp với "${referrerQuery}".` },
        { status: 404 }
      );
    }

    if (referrer.id === refereeId) {
      return NextResponse.json(
        { error: "Không thể tự gắn người giới thiệu là chính tài khoản đó." },
        { status: 400 }
      );
    }

    // Kiểm tra referee chưa từng có bản ghi giới thiệu
    const { data: existingRef } = await db
      .from("user_referrals")
      .select("id, status, ref_code")
      .eq("referee_id", refereeId)
      .maybeSingle();

    if (existingRef) {
      return NextResponse.json(
        {
          error: `Tài khoản này đã có bản ghi giới thiệu (${existingRef.ref_code}, trạng thái: ${existingRef.status}).`,
        },
        { status: 400 }
      );
    }

    const settings = await getReferralSettings({ forceRefresh: true });
    const adminEmail = auth.user?.email || "admin";
    const refereeReward = Math.max(0, Math.round(settings.refereeReward || 20000));
    const referrerReward = Math.max(0, Math.round(settings.referrerReward || 0));
    const refereeMin = Math.max(0, Math.round(settings.refereeMinQualifyingCashback || 100000));
    const referrerMin = Math.max(0, Math.round(settings.referrerMinQualifyingCashback || 0));
    const expiryDays = Math.max(1, Math.min(365, Math.round(settings.expiryDays || 90)));
    const expiresAt = new Date(Date.now() + expiryDays * 24 * 60 * 60 * 1000).toISOString();
    const canonicalRefCode = `u_${referrer.id.slice(0, 8)}`;
    const decisionNote =
      customNote || `Admin (${adminEmail}) gắn mã mời thủ công`;

    // Đảm bảo ví của cả 2 user đều tồn tại trước khi ghi Sổ cái
    await db
      .from("user_wallets")
      .upsert(
        [{ user_id: refereeId }, { user_id: referrer.id }],
        { onConflict: "user_id", ignoreDuplicates: true }
      );

    // Chèn bản ghi user_referrals
    const { data: insertedRef, error: insertErr } = await db
      .from("user_referrals")
      .insert({
        referrer_id: referrer.id,
        referee_id: refereeId,
        ref_code: canonicalRefCode,
        status: "locked",
        referrer_reward: referrerReward,
        referee_reward: refereeReward,
        referrer_min_qualifying: referrerMin,
        referee_min_qualifying: refereeMin,
        fraud_status: "clean",
        fraud_reasons: [],
        referee_email_normalized: normalizeEmailForFraudCheck(refereeUser.email) || null,
        expires_at: expiresAt,
        decided_by: adminEmail,
        decision_note: decisionNote,
      })
      .select("*")
      .single();

    if (insertErr || !insertedRef) {
      return NextResponse.json(
        { error: insertErr?.message || "Không thể tạo bản ghi giới thiệu." },
        { status: 500 }
      );
    }

    // Cộng locked_balance cho B + ghi Sổ cái bất biến
    if (refereeReward > 0) {
      const { data: wB, error: wBErr } = await db
        .from("user_wallets")
        .select("locked_balance")
        .eq("user_id", refereeId)
        .single();

      if (wBErr) {
        await db.from("user_referrals").delete().eq("id", insertedRef.id);
        return NextResponse.json(
          { error: `Không đọc được ví người được mời: ${wBErr.message}` },
          { status: 500 }
        );
      }

      const nextLocked = Number(wB?.locked_balance || 0) + refereeReward;
      const { error: updBErr } = await db
        .from("user_wallets")
        .update({ locked_balance: nextLocked, updated_at: new Date().toISOString() })
        .eq("user_id", refereeId);

      if (updBErr) {
        await db.from("user_referrals").delete().eq("id", insertedRef.id);
        return NextResponse.json(
          { error: `Không cập nhật được locked_balance: ${updBErr.message}` },
          { status: 500 }
        );
      }

      const { error: ledgerErr } = await db.rpc("append_wallet_ledger", {
        p_user_id: refereeId,
        p_entry_type: "referral_locked",
        p_delta_balance: 0,
        p_delta_pending: 0,
        p_delta_locked: refereeReward,
        p_delta_withdrawn: 0,
        p_reference_type: "referral",
        p_reference_id: String(insertedRef.id),
        p_idempotency_key: `ref_lock:${insertedRef.id}:referee`,
        p_actor_type: "admin",
        p_actor_id: adminEmail,
        p_note: `Admin gắn mã mời thủ công (${canonicalRefCode}) — cộng thưởng chào mừng Đang khóa`,
        p_metadata: {
          role: "referee",
          referrer_id: referrer.id,
          ref_code: canonicalRefCode,
          min_qualifying_referee: refereeMin,
          expires_at: expiresAt,
          manual_attach: true,
          note: decisionNote,
        },
      });
      if (ledgerErr) {
        console.warn("[admin/referrals/diagnose] append_wallet_ledger warning:", ledgerErr.message);
      }
    }

    // Nếu cấu hình có thưởng cố định cho A -> cộng luôn vào locked_balance của A + Sổ cái
    if (referrerReward > 0) {
      const { data: wA } = await db
        .from("user_wallets")
        .select("locked_balance")
        .eq("user_id", referrer.id)
        .maybeSingle();
      const nextLockedA = Number(wA?.locked_balance || 0) + referrerReward;
      await db
        .from("user_wallets")
        .update({ locked_balance: nextLockedA, updated_at: new Date().toISOString() })
        .eq("user_id", referrer.id);

      await db.rpc("append_wallet_ledger", {
        p_user_id: referrer.id,
        p_entry_type: "referral_locked",
        p_delta_balance: 0,
        p_delta_pending: 0,
        p_delta_locked: referrerReward,
        p_delta_withdrawn: 0,
        p_reference_type: "referral",
        p_reference_id: String(insertedRef.id),
        p_idempotency_key: `ref_lock:${insertedRef.id}:referrer`,
        p_actor_type: "admin",
        p_actor_id: adminEmail,
        p_note: `Admin gắn mã mời thủ công — cộng thưởng giới thiệu Đang khóa`,
        p_metadata: {
          role: "referrer",
          referee_id: refereeId,
          ref_code: canonicalRefCode,
          manual_attach: true,
          note: decisionNote,
        },
      });
    }

    await logAuditEvent({
      category: "referral",
      action: "admin_manual_attach_referral",
      level: "info",
      status: "success",
      actorType: "admin",
      actorId: adminEmail,
      targetType: "referral",
      targetId: String(insertedRef.id),
      summary: `Admin gắn mã mời ${canonicalRefCode} cho ${refereeUser.fullName || refereeUser.email} (+${refereeReward.toLocaleString("vi-VN")}đ Đang khóa)`,
      metadata: {
        refereeId,
        refereeEmail: refereeUser.email,
        referrerId: referrer.id,
        referrerEmail: referrer.email,
        refCode: canonicalRefCode,
        refereeReward,
        referrerReward,
        note: decisionNote,
      },
    });

    return NextResponse.json({
      success: true,
      message: `Đã gắn mã mời của ${referrer.fullName || referrer.email} và cộng +${refereeReward.toLocaleString("vi-VN")}đ vào mục Đang khóa cho ${refereeUser.fullName || refereeUser.email}.`,
      referral: insertedRef,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Lỗi gắn mã giới thiệu thủ công.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
