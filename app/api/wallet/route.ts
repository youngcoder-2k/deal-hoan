import { NextRequest, NextResponse, after } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { parseJsonBody, handleApiError } from "@/lib/api/response";
import {
  getSharedWallet,
  updateSharedWallet,
} from "@/lib/deals/user-wallet-store";
import { getSupabaseAdminClient, isAdminUser } from "@/lib/auth/admin";
import {
  appendWalletLedgerFallback,
  evaluateReferralUnlocks,
  getUserReferralSummary,
  reconcileWalletPendingBalance,
} from "@/lib/referral/service";
import { flushBalanceAvailableNotifications } from "@/lib/email/balance-available-notification";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const WALLET_COLUMNS =
  "balance, pending_balance, locked_balance, total_withdrawn, bank_name, bank_account_no, bank_account_name";
const ORDER_COLUMNS =
  "id, user_id, order_id, platform, product_name, product_image, order_value, commission_amount, cashback_amount, status, note, ordered_at";
const CLAIM_COLUMNS =
  "id, user_id, order_id, platform, product_name, order_value, created_at";
const WITHDRAWAL_COLUMNS =
  "id, amount, bank_name, bank_account_no, bank_account_name, status, note, created_at";
const REFERRAL_COLUMNS =
  "id, referrer_id, referee_id, ref_code, status, referrer_reward, referee_reward, referrer_min_qualifying, referee_min_qualifying, fraud_status, fraud_reasons, referee_email_normalized, expires_at, unlocked_at, expired_at, revoked_at, created_at, updated_at";

export interface WalletData {
  balance: number;
  pending_balance: number;
  locked_balance: number;
  total_withdrawn: number;
  bank_name: string;
  bank_account_no: string;
  bank_account_name: string;
}

export async function GET(request: NextRequest) {
  try {
    const isFull = request.nextUrl.searchParams.get("full") === "1";
    const includeReferral = request.nextUrl.searchParams.get("includeReferral") === "1";
    const supabase = await createSupabaseServerClient();
    if (!supabase) {
      const sw = getSharedWallet();
      const fallbackWallet = {
        balance: sw.balance,
        pending_balance: sw.pendingBalance,
        locked_balance: 0,
        total_withdrawn: sw.totalWithdrawn,
        bank_name: sw.bankName,
        bank_account_no: sw.bankAccountNo,
        bank_account_name: sw.bankAccountName,
      };
      if (isFull) {
        return NextResponse.json({
          wallet: fallbackWallet,
          orders: [],
          history: [],
          isAdmin: false,
          isReferredUser: false,
        });
      }
      return NextResponse.json({
        wallet: fallbackWallet,
        isAdmin: false,
        isReferredUser: false,
      });
    }

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      const sw = getSharedWallet();
      const fallbackWallet = {
        balance: sw.balance,
        pending_balance: sw.pendingBalance,
        locked_balance: 0,
        total_withdrawn: sw.totalWithdrawn,
        bank_name: sw.bankName,
        bank_account_no: sw.bankAccountNo,
        bank_account_name: sw.bankAccountName,
      };
      if (isFull) {
        return NextResponse.json({
          wallet: fallbackWallet,
          orders: [],
          history: [],
          isAdmin: false,
          isReferredUser: false,
        });
      }
      return NextResponse.json({
        wallet: fallbackWallet,
        isAdmin: false,
        isReferredUser: false,
      });
    }

    const metaBankName = String(user.user_metadata?.bank_name || "");
    const metaAccountNo = String(user.user_metadata?.bank_account_no || "");
    const metaAccountName = String(user.user_metadata?.bank_account_name || "");
    const adminClient = getSupabaseAdminClient();

    if (isFull) {
      const cleanHex = user.id.replace(/-/g, "").toLowerCase();
      const readClient = adminClient || supabase;

      // Truy vấn toàn bộ bảng ví + đơn + rút + referral song song trong 1 lượt duy nhất (không chờ tuần tự)
      const [walletRes, confirmedRes, claimsRes, historyRes, refsRes, refCommRes] = await Promise.all([
        readClient.from("user_wallets").select(WALLET_COLUMNS).eq("user_id", user.id).maybeSingle(),
        readClient
          .from("cashback_orders")
          .select(ORDER_COLUMNS)
          .or(`user_id.eq.${user.id},sub_id.ilike.%${cleanHex}%`)
          .order("ordered_at", { ascending: false })
          .limit(100),
        readClient
          .from("cashback_order_claims")
          .select(CLAIM_COLUMNS)
          .eq("user_id", user.id)
          .order("created_at", { ascending: false })
          .limit(50),
        readClient
          .from("withdrawal_requests")
          .select(WITHDRAWAL_COLUMNS)
          .eq("user_id", user.id)
          .order("created_at", { ascending: false })
          .limit(50),
        includeReferral
          ? readClient
              .from("user_referrals")
              .select(REFERRAL_COLUMNS)
              .or(`referrer_id.eq.${user.id},referee_id.eq.${user.id}`)
              .order("created_at", { ascending: false })
              .limit(100)
          : readClient
              .from("user_referrals")
              .select("id, referee_id, status")
              .eq("referee_id", user.id)
              .limit(1),
        includeReferral
          ? readClient
              .from("referral_order_commissions")
              .select("referral_id, referee_id, commission_amount, status")
              .eq("referrer_id", user.id)
              .neq("status", "rejected")
              .limit(300)
          : Promise.resolve({ data: null, error: null }),
      ]);
      let refRows = !refsRes.error && Array.isArray(refsRes.data) ? refsRes.data : [];
      const incomingRefRow = refRows.find((r) => r.referee_id === user.id) || null;
      const isReferredUser = Boolean(incomingRefRow?.id);
      const hasLockedRef = refRows.some(
        (r) => r.status === "locked" || r.status === "review_pending"
      );

      let wallet = walletRes.data;
      let evaluatedUnlocks = false;
      // Chỉ gọi evaluateReferralUnlocks khi user thực sự có số dư đang khóa hoặc referral đang khóa
      if (Number(wallet?.locked_balance ?? 0) > 0 || hasLockedRef) {
        evaluatedUnlocks = true;
        const evalRes = await evaluateReferralUnlocks(user.id, { deferNotification: true }).catch(() => ({
          unlocked: 0,
          review_pending: 0,
          expired: 0,
          unlockedEvents: [],
        }));
        if (evalRes.unlockedEvents && evalRes.unlockedEvents.length > 0) {
          const notifyPromise = flushBalanceAvailableNotifications(evalRes.unlockedEvents, {
            db: adminClient || undefined,
            actorType: "system",
            actorId: "wallet_auto_unlock",
          }).catch((err) => {
            console.warn("[api/wallet] Non-blocking bonus unlock email error:", err);
            return null;
          });
          try {
            after(async () => {
              await notifyPromise;
            });
          } catch {
            void notifyPromise;
          }
        }
        if (evalRes.unlocked > 0 || evalRes.expired > 0 || evalRes.review_pending > 0) {
          const [freshWalletRes, freshRefsRes] = await Promise.all([
            readClient.from("user_wallets").select(WALLET_COLUMNS).eq("user_id", user.id).maybeSingle(),
            includeReferral
              ? readClient
                  .from("user_referrals")
                  .select(REFERRAL_COLUMNS)
                  .or(`referrer_id.eq.${user.id},referee_id.eq.${user.id}`)
                  .order("created_at", { ascending: false })
                  .limit(100)
              : Promise.resolve({ data: null, error: null }),
          ]);
          if (freshWalletRes.data) wallet = freshWalletRes.data;
          if (includeReferral && Array.isArray(freshRefsRes.data)) refRows = freshRefsRes.data;
        }
      }

      let mergedWallet: WalletData;
      if (!wallet) {
        mergedWallet = {
          balance: 0,
          pending_balance: 0,
          locked_balance: 0,
          total_withdrawn: 0,
          bank_name: metaBankName,
          bank_account_no: metaAccountNo,
          bank_account_name: metaAccountName,
        };
        void readClient
          .from("user_wallets")
          .insert({
            user_id: user.id,
            balance: 0,
            pending_balance: 0,
            total_withdrawn: 0,
            bank_name: metaBankName,
            bank_account_no: metaAccountNo,
            bank_account_name: metaAccountName,
          })
          .then(null, () => {});
      } else {
        mergedWallet = {
          balance: Number(wallet.balance ?? 0),
          pending_balance: Number(wallet.pending_balance ?? 0),
          locked_balance: Number(wallet.locked_balance ?? 0),
          total_withdrawn: Number(wallet.total_withdrawn ?? 0),
          bank_name: wallet.bank_name || metaBankName,
          bank_account_no: wallet.bank_account_no || metaAccountNo,
          bank_account_name: wallet.bank_account_name || metaAccountName,
        };
      }

      const verified = confirmedRes.data || [];

      // Tự động đối soát số dư chờ duyệt từ các đơn pending của đúng user_id (qua RPC nguyên tử + ghi Sổ cái)
      const computedPending = verified
        .filter((o) => o.status === "pending" && o.user_id === user.id)
        .reduce((sum, o) => sum + Number(o.cashback_amount || 0), 0);

      if (computedPending > mergedWallet.pending_balance && adminClient) {
        const rpcSync = await reconcileWalletPendingBalance(user.id, "wallet_api_sync");
        if (rpcSync) {
          mergedWallet.pending_balance = rpcSync.pendingBalance;
        } else {
          // Fallback nếu DB chưa chạy migration RPC: chỉ cập nhật qua service_role & ghi Sổ cái
          const deltaPending = computedPending - mergedWallet.pending_balance;
          const { error: syncErr } = await adminClient
            .from("user_wallets")
            .update({ pending_balance: computedPending, updated_at: new Date().toISOString() })
            .eq("user_id", user.id)
            .eq("pending_balance", mergedWallet.pending_balance);
          if (!syncErr) {
            mergedWallet.pending_balance = computedPending;
            await appendWalletLedgerFallback({
              userId: user.id,
              entryType: "reconciliation_sync",
              deltaPending,
              referenceType: "wallet_pending_sync",
              referenceId: user.id,
              actorType: "system",
              actorId: "wallet_api_sync",
              note: "Đồng bộ số dư chờ duyệt từ đơn hàng pending đang có",
            });
          }
        }
      }

      const keys = new Set(verified.map(order => `${order.platform}:${order.order_id}`));
      const claims = (claimsRes.data || []).filter(claim => !keys.has(`${claim.platform}:${claim.order_id}`)).map(claim => ({
        ...claim, status: "pending", cashback_amount: 0, commission_amount: 0, ordered_at: claim.created_at,
        note: "Yêu cầu tra cứu — chưa có xác nhận và hoa hồng từ sàn.",
      }));

      const orders = [...verified, ...claims].sort((a,b) => Date.parse(b.ordered_at)-Date.parse(a.ordered_at));

      const dbHistory = Array.isArray(historyRes.data) ? [...historyRes.data] : [];
      dbHistory.sort(
        (a, b) =>
          new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      );
      const history = dbHistory;

      let referralSummary = undefined;
      if (includeReferral) {
        const host = request.headers.get("x-forwarded-host") || request.headers.get("host");
        const proto =
          request.headers.get("x-forwarded-proto") || (host?.includes("localhost") ? "http" : "https");
        const origin = host ? `${proto}://${host}` : undefined;
        referralSummary = await getUserReferralSummary(user.id, origin, {
          userCreatedAt: user.created_at ?? null,
          skipEvaluate: evaluatedUnlocks,
          preloadedWallet: mergedWallet,
          preloadedOrdersCount: verified.length,
          preloadedReferrals: refRows as never,
          preloadedCommissions: !refCommRes.error && Array.isArray(refCommRes.data) ? refCommRes.data : null,
        }).catch(() => null);
      }

      return NextResponse.json({
        wallet: mergedWallet,
        orders,
        history,
        isAdmin: isAdminUser(user),
        isReferredUser,
        ...(includeReferral ? { referral: referralSummary } : {}),
      });
    }

    const [walletQueryRes, incomingRefRes] = await Promise.all([
      supabase
        .from("user_wallets")
        .select(WALLET_COLUMNS)
        .eq("user_id", user.id)
        .maybeSingle(),
      (adminClient || supabase)
        .from("user_referrals")
        .select("id")
        .eq("referee_id", user.id)
        .limit(1)
        .maybeSingle(),
    ]);
    const { data: wallet, error: dbError } = walletQueryRes;
    const isReferredUser = Boolean(!incomingRefRes.error && incomingRefRes.data?.id);

    if (dbError) {
      console.warn("user_wallets query fallback:", dbError.message);
      return NextResponse.json({
        wallet: {
          balance: 0,
          pending_balance: 0,
          locked_balance: 0,
          total_withdrawn: 0,
          bank_name: metaBankName,
          bank_account_no: metaAccountNo,
          bank_account_name: metaAccountName,
        },
        isAdmin: isAdminUser(user),
        isReferredUser,
      });
    }

    if (!wallet) {
      const initialWallet = {
        user_id: user.id,
        balance: 0,
        pending_balance: 0,
        total_withdrawn: 0,
        bank_name: metaBankName,
        bank_account_no: metaAccountNo,
        bank_account_name: metaAccountName,
      };
      await supabase.from("user_wallets").insert(initialWallet);
      return NextResponse.json({
        wallet: { ...initialWallet, locked_balance: 0 },
        isAdmin: isAdminUser(user),
        isReferredUser,
      });
    }

    // Merge with user_metadata if user_wallets has empty bank fields
    const mergedWallet: WalletData = {
      balance: Number(wallet.balance ?? 0),
      pending_balance: Number(wallet.pending_balance ?? 0),
      locked_balance: Number(wallet.locked_balance ?? 0),
      total_withdrawn: Number(wallet.total_withdrawn ?? 0),
      bank_name: wallet.bank_name || metaBankName,
      bank_account_no: wallet.bank_account_no || metaAccountNo,
      bank_account_name: wallet.bank_account_name || metaAccountName,
    };

    return NextResponse.json({ wallet: mergedWallet, isAdmin: isAdminUser(user), isReferredUser });
  } catch (err: unknown) {
    return handleApiError(err, "Không thể tải dữ liệu ví.");
  }
}

export async function POST(request: NextRequest) {
  try {
    const supabase = await createSupabaseServerClient();
    const body = (await parseJsonBody<Record<string, unknown>>(request)) || {};
    const bank_name = String(body.bank_name || "").trim();
    const rawAccountNo = String(body.bank_account_no || "").trim();
    const bank_account_name = String(body.bank_account_name || "").trim().toUpperCase();

    // 1. Kiểm tra không để trống
    if (!bank_name || !rawAccountNo || !bank_account_name) {
      return NextResponse.json(
        { error: "Vui lòng nhập đầy đủ Ngân hàng, Số tài khoản và Tên chủ tài khoản." },
        { status: 400 }
      );
    }

    // 2. Validate số tài khoản: chỉ số, độ dài 6-20 ký tự
    const cleanAccountNo = rawAccountNo.replace(/\D/g, "");
    if (cleanAccountNo.length < 6 || cleanAccountNo.length > 20) {
      return NextResponse.json(
        { error: "Số tài khoản ngân hàng không hợp lệ (phải từ 6 đến 20 chữ số)." },
        { status: 400 }
      );
    }

    // 3. Validate tên chủ tài khoản: tối thiểu 3 chữ cái, không chứa số/ký tự đặc biệt
    if (bank_account_name.length < 3 || /[0-9!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/.test(bank_account_name)) {
      return NextResponse.json(
        { error: "Tên chủ tài khoản không hợp lệ (tối thiểu 3 chữ cái, không chứa số hoặc ký tự đặc biệt)." },
        { status: 400 }
      );
    }

    if (!supabase) {
      const sw = updateSharedWallet({
        bankName: bank_name,
        bankAccountNo: cleanAccountNo,
        bankAccountName: bank_account_name,
      });
      return NextResponse.json({
        success: true,
        wallet: {
          balance: sw.balance,
          pending_balance: sw.pendingBalance,
          locked_balance: 0,
          total_withdrawn: sw.totalWithdrawn,
          bank_name: sw.bankName,
          bank_account_no: sw.bankAccountNo,
          bank_account_name: sw.bankAccountName,
        },
      });
    }

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: "Chưa đăng nhập" }, { status: 401 });
    }

    // A. Lưu vào Supabase Auth user_metadata để đảm bảo luôn luôn tồn tại
    try {
      await supabase.auth.updateUser({
        data: {
          bank_name,
          bank_account_no: cleanAccountNo,
          bank_account_name,
        },
      });
    } catch (metaErr) {
      console.warn("Update user_metadata error:", metaErr);
    }

    // B. Đồng thời lưu vào bảng user_wallets
    const { data: updatedWallet, error: upsertError } = await supabase
      .from("user_wallets")
      .upsert(
        {
          user_id: user.id,
          bank_name,
          bank_account_no: cleanAccountNo,
          bank_account_name,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id" }
      )
      .select()
      .maybeSingle();

    if (upsertError) {
      console.warn("user_wallets update fallback:", upsertError.message);
    }

    return NextResponse.json({
      success: true,
      wallet: {
        balance: Number(updatedWallet?.balance ?? 0),
        pending_balance: Number(updatedWallet?.pending_balance ?? 0),
        locked_balance: Number(updatedWallet?.locked_balance ?? 0),
        total_withdrawn: Number(updatedWallet?.total_withdrawn ?? 0),
        bank_name,
        bank_account_no: cleanAccountNo,
        bank_account_name,
      },
    });
  } catch (err: unknown) {
    return handleApiError(err, "Không thể cập nhật thông tin ngân hàng.");
  }
}
