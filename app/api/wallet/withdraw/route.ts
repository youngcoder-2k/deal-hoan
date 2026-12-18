import { NextRequest, NextResponse, after } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getSupabaseAdminClient } from "@/lib/auth/admin";
import { parseJsonBody, handleApiError } from "@/lib/api/response";
import {
  sendWithdrawalCreatedEmails,
  awaitEmailWithinBudget,
} from "@/lib/email/withdrawal-notification";
import { appendWalletLedgerFallback } from "@/lib/referral/service";
import type { WithdrawalRecord } from "@/lib/deals/withdrawals-store";
import { extractClientIp } from "@/lib/security/guard";
import { recordSecurityEvent } from "@/lib/security/telemetry";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;
export type { WithdrawalRecord };

const DAILY_MAX_WITHDRAW_COUNT = 3;
const DAILY_MAX_WITHDRAW_AMOUNT = 50_000_000;
const DUPLICATE_WITHDRAW_WINDOW_MS = 15_000;
const MAX_SHARED_BANK_OTHER_USERS_BEFORE_BLOCK = 2;
const inFlightWithdrawUsers = new Set<string>();

export async function GET() {
  try {
    const supabase = await createSupabaseServerClient();
    if (!supabase) {
      return NextResponse.json({ history: [] });
    }

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ history: [] });
    }

    const adminClient = getSupabaseAdminClient();
    const dbClient = adminClient || supabase;

    const { data: history } = await dbClient
      .from("withdrawal_requests")
      .select("*")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false });

    const dbHistory = Array.isArray(history) ? [...history] : [];
    dbHistory.sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );

    return NextResponse.json({ history: dbHistory });
  } catch (err: unknown) {
    return handleApiError(err, "Không thể tải lịch sử rút tiền.");
  }
}

export async function POST(request: NextRequest) {
  try {
    const supabase = await createSupabaseServerClient();
    const body = (await parseJsonBody<Record<string, unknown>>(request)) || {};
    const rawAmount = body.amount;
    const amount = Number(rawAmount);

    // Rule 1: Số tiền phải là số nguyên dương hợp lệ
    if (
      typeof rawAmount === "undefined" ||
      rawAmount === null ||
      rawAmount === "" ||
      isNaN(amount) ||
      !Number.isInteger(amount) ||
      amount <= 0
    ) {
      return NextResponse.json(
        { error: "Số tiền muốn rút không hợp lệ. Vui lòng nhập một số nguyên dương." },
        { status: 400 }
      );
    }

    // Rule 2: Số tiền rút tối thiểu 10.000đ
    if (amount < 10000) {
      return NextResponse.json(
        { error: "Số tiền rút tối thiểu là 10.000đ." },
        { status: 400 }
      );
    }

    // Rule 3: Số tiền rút tối đa 50.000.000đ mỗi lần
    if (amount > 50000000) {
      return NextResponse.json(
        { error: "Số tiền rút tối đa mỗi lệnh là 50.000.000đ." },
        { status: 400 }
      );
    }

    // Rule 4: Bội số của 1.000đ
    if (amount % 1000 !== 0) {
      return NextResponse.json(
        {
          error:
            "Số tiền rút phải là bội số của 1.000đ (Ví dụ: 10.000đ, 20.000đ, 50.000đ...).",
        },
        { status: 400 }
      );
    }

    if (!supabase) {
      return NextResponse.json(
        { error: "Hệ thống chưa kết nối cơ sở dữ liệu. Vui lòng thử lại sau." },
        { status: 503 }
      );
    }

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        { error: "Vui lòng đăng nhập để thực hiện yêu cầu rút tiền." },
        { status: 401 }
      );
    }

    const adminClient = getSupabaseAdminClient();
    const dbClient = adminClient || supabase;
    const clientIp = extractClientIp(request.headers);

    // Rule 5: Chống double-submit / race condition song song từ cùng một tài khoản
    if (inFlightWithdrawUsers.has(user.id)) {
      return NextResponse.json(
        {
          error:
            "Yêu cầu rút tiền trước đó đang được xử lý. Vui lòng đợi vài giây rồi kiểm tra lại.",
        },
        { status: 409 }
      );
    }
    inFlightWithdrawUsers.add(user.id);
    try {

    // Lấy thông tin ví & ngân hàng của user (ưu tiên user_wallets, fallback user_metadata)
    const { data: wallet } = await dbClient
      .from("user_wallets")
      .select("*")
      .eq("user_id", user.id)
      .maybeSingle();

    const metaBankName = String(user.user_metadata?.bank_name || "");
    const metaAccountNo = String(user.user_metadata?.bank_account_no || "");
    const metaAccountName = String(user.user_metadata?.bank_account_name || "");

    // Rule 6 (Bank Destination Lock): Luôn lấy tài khoản ngân hàng đã lưu phía server
    // Không cho phép client tự ghi đè số tài khoản nhận tiền khác với tài khoản đã lưu trong ví
    const bank_name = String(wallet?.bank_name || metaBankName).trim();
    const rawSavedAccountNo = String(
      wallet?.bank_account_no || metaAccountNo
    ).trim();
    const bank_account_name = String(
      wallet?.bank_account_name || metaAccountName
    )
      .trim()
      .toUpperCase();
    const bank_account_no = rawSavedAccountNo.replace(/\D/g, "");

    if (!bank_name || !bank_account_no || !bank_account_name) {
      return NextResponse.json(
        {
          error:
            "Vui lòng lưu thông tin tài khoản ngân hàng nhận tiền trong Ví trước khi rút.",
        },
        { status: 400 }
      );
    }

    if (bank_account_no.length < 6 || bank_account_no.length > 20) {
      return NextResponse.json(
        {
          error:
            "Số tài khoản ngân hàng không hợp lệ (phải từ 6 đến 20 chữ số).",
        },
        { status: 400 }
      );
    }

    const requestedAccountNo =
      typeof body.bank_account_no === "string"
        ? body.bank_account_no.replace(/\D/g, "")
        : "";
    if (requestedAccountNo && requestedAccountNo !== bank_account_no) {
      void recordSecurityEvent({
        action: "withdraw_limit_exceeded",
        level: "warn",
        blocked: true,
        summary: `Cố tình gửi số tài khoản rút tiền khác với STK đã lưu (user ${user.id.slice(0, 8)})`,
        ip: clientIp,
        country: request.headers.get("x-vercel-ip-country"),
        city: request.headers.get("x-vercel-ip-city"),
        path: "/api/wallet/withdraw",
        method: "POST",
        userAgent: request.headers.get("user-agent") || "",
        source: "proxy",
        details: {
          signal: "bank_account_override_attempt",
          userId: user.id,
        },
      });
      return NextResponse.json(
        {
          error:
            "Số tài khoản nhận tiền không khớp với tài khoản đã lưu. Vui lòng cập nhật và lưu ngân hàng trong Ví trước khi rút.",
        },
        { status: 400 }
      );
    }

    // Rule 6b: Chống tạo lệnh trùng lặp trong 15 giây & giới hạn hạn mức rút tiền trong 24h
    const since24hIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { data: recentWithdrawals } = await dbClient
      .from("withdrawal_requests")
      .select("id, amount, status, created_at")
      .eq("user_id", user.id)
      .gte("created_at", since24hIso)
      .order("created_at", { ascending: false });

    const activeRecent = (Array.isArray(recentWithdrawals) ? recentWithdrawals : []).filter(
      (r) => r.status !== "rejected"
    );

    const nowMs = Date.now();
    const duplicateRecent = activeRecent.find(
      (r) =>
        r.status === "pending" &&
        Number(r.amount) === amount &&
        nowMs - new Date(String(r.created_at)).getTime() <= DUPLICATE_WITHDRAW_WINDOW_MS
    );
    if (duplicateRecent) {
      return NextResponse.json(
        {
          error:
            "Yêu cầu rút tiền này vừa được gửi. Vui lòng đợi hệ thống xử lý và không bấm nhiều lần.",
        },
        { status: 409 }
      );
    }

    const dailyTotalAmount = activeRecent.reduce((sum, r) => sum + Number(r.amount || 0), 0);
    if (
      activeRecent.length >= DAILY_MAX_WITHDRAW_COUNT ||
      dailyTotalAmount + amount > DAILY_MAX_WITHDRAW_AMOUNT
    ) {
      void recordSecurityEvent({
        action: "withdraw_limit_exceeded",
        level: "warn",
        blocked: true,
        summary: `Vượt hạn mức rút tiền 24h (${activeRecent.length} lệnh, ${(dailyTotalAmount + amount).toLocaleString("vi-VN")}đ)`,
        ip: clientIp,
        country: request.headers.get("x-vercel-ip-country"),
        city: request.headers.get("x-vercel-ip-city"),
        path: "/api/wallet/withdraw",
        method: "POST",
        userAgent: request.headers.get("user-agent") || "",
        source: "proxy",
        details: {
          signal: "daily_withdraw_limit",
          userId: user.id,
          recentCount: activeRecent.length,
          dailyTotalAmount,
          requestedAmount: amount,
        },
      });
      return NextResponse.json(
        {
          error:
            activeRecent.length >= DAILY_MAX_WITHDRAW_COUNT
              ? `Bạn đã đạt tối đa ${DAILY_MAX_WITHDRAW_COUNT} lệnh rút tiền trong 24 giờ qua. Vui lòng thử lại sau.`
              : `Tổng số tiền rút trong 24 giờ không được vượt quá ${DAILY_MAX_WITHDRAW_AMOUNT.toLocaleString("vi-VN")}đ.`,
        },
        { status: 429 }
      );
    }

    // Rule 6c: Phát hiện dùng chung 1 số tài khoản ngân hàng cho nhiều tài khoản DealHoàn khác nhau
    if (adminClient) {
      try {
        const [{ data: walletMatches }, { data: withdrawalMatches }] = await Promise.all([
          adminClient
            .from("user_wallets")
            .select("user_id")
            .eq("bank_account_no", bank_account_no)
            .neq("user_id", user.id)
            .limit(10),
          adminClient
            .from("withdrawal_requests")
            .select("user_id")
            .eq("bank_account_no", bank_account_no)
            .neq("user_id", user.id)
            .neq("status", "rejected")
            .limit(10),
        ]);

        const otherUserIds = new Set<string>();
        for (const row of Array.isArray(walletMatches) ? walletMatches : []) {
          if (row?.user_id) otherUserIds.add(String(row.user_id));
        }
        for (const row of Array.isArray(withdrawalMatches) ? withdrawalMatches : []) {
          if (row?.user_id) otherUserIds.add(String(row.user_id));
        }

        if (otherUserIds.size >= 1) {
          const shouldBlockShared = otherUserIds.size >= MAX_SHARED_BANK_OTHER_USERS_BEFORE_BLOCK;
          const maskedAccount =
            bank_account_no.length > 4
              ? `${"*".repeat(Math.max(2, bank_account_no.length - 4))}${bank_account_no.slice(-4)}`
              : "****";
          void recordSecurityEvent({
            action: "shared_bank_account_detected",
            level: shouldBlockShared ? "error" : "warn",
            blocked: shouldBlockShared,
            summary: `Phát hiện ${otherUserIds.size + 1} tài khoản dùng chung STK ${bank_name} (${maskedAccount})`,
            ip: clientIp,
            country: request.headers.get("x-vercel-ip-country"),
            city: request.headers.get("x-vercel-ip-city"),
            path: "/api/wallet/withdraw",
            method: "POST",
            userAgent: request.headers.get("user-agent") || "",
            source: "proxy",
            details: {
              signal: "shared_bank_account",
              userId: user.id,
              otherAccountCount: otherUserIds.size,
              bankName: bank_name,
              maskedAccount,
            },
          });

          if (shouldBlockShared) {
            return NextResponse.json(
              {
                error:
                  "Số tài khoản ngân hàng này đã được liên kết với nhiều tài khoản khác. Vui lòng liên hệ hỗ trợ để xác minh trước khi rút.",
              },
              { status: 403 }
            );
          }
        }
      } catch {
        // Không chặn người dùng thật nếu truy vấn kiểm tra chéo tạm lỗi
      }
    }

    // Rule 7: Thử gọi Stored Procedure nguyên tử create_withdrawal_request (Chống Race Condition)
    try {
      const { data: rpcRes, error: rpcErr } = await dbClient.rpc(
        "create_withdrawal_request",
        {
          p_user_id: user.id,
          p_amount: amount,
          p_bank_name: bank_name,
          p_bank_account_no: bank_account_no,
          p_bank_account_name: bank_account_name,
        }
      );

      if (!rpcErr && rpcRes && rpcRes.success) {
        const createdReq = (rpcRes.request as Record<string, unknown>) || {};
        const withdrawalId = String(createdReq.id || `w_${Date.now()}`);
        const createdAt = String(createdReq.created_at || new Date().toISOString());
        const userName = String(user.user_metadata?.full_name || bank_account_name || "");
        const userRefCode = String(user.user_metadata?.ref_code || `u_${user.id.slice(0, 8)}`);
        const withdrawalNote = typeof createdReq.note === "string" ? createdReq.note : null;

        // Gửi email thông báo cho Admin (ưu tiên trước) + email biên nhận cho User.
        // Chờ trực tiếp trong ngân sách 8s trước khi trả response để tránh Vercel đóng băng Lambda giữa lúc gửi SMTP,
        // đồng thời vẫn đăng ký after() làm dự phòng nếu SMTP chậm hơn 8s.
        const emailPromise = sendWithdrawalCreatedEmails(
          {
            withdrawalId,
            userId: user.id,
            userEmail: user.email || undefined,
            userName,
            userRefCode,
            amount,
            bankName: bank_name,
            bankAccountNo: bank_account_no,
            bankAccountName: bank_account_name,
            createdAt,
            note: withdrawalNote,
          },
          user.email
            ? {
                withdrawalId,
                userId: user.id,
                userEmail: user.email,
                userName,
                amount,
                bankName: bank_name,
                bankAccountNo: bank_account_no,
                bankAccountName: bank_account_name,
                createdAt,
                note: withdrawalNote,
              }
            : null
        ).catch((alertErr) => {
          console.error("Non-blocking withdrawal email error:", alertErr);
          return null;
        });

        try {
          after(async () => {
            await emailPromise;
          });
        } catch {
          // Fallback nếu gọi ngoài request context
        }

        await awaitEmailWithinBudget(emailPromise, 8000);

        return NextResponse.json({
          success: true,
          message: `Đã gửi yêu cầu rút ${amount.toLocaleString(
            "vi-VN"
          )}đ về ${bank_name}. Tiền sẽ được chuyển trong 24–48h làm việc.`,
          request: rpcRes.request,
          newBalance: rpcRes.new_balance,
        });
      }

      if (rpcErr && rpcErr.message?.includes("insufficient_balance")) {
        return NextResponse.json(
          {
            error: "Số dư khả dụng không đủ để thực hiện yêu cầu rút tiền này.",
          },
          { status: 400 }
        );
      }
    } catch (rpcCatchErr) {
      console.warn("RPC create_withdrawal_request fallback to direct atomic query:", rpcCatchErr);
    }

    // Fallback nếu Stored Procedure chưa được chạy trên Supabase:
    // Kiểm tra số dư và trừ tiền với điều kiện an toàn
    const currentBalance = Number(wallet?.balance ?? 0);
    if (currentBalance < 10000) {
      return NextResponse.json(
        {
          error: `Số dư khả dụng hiện tại (${currentBalance.toLocaleString(
            "vi-VN"
          )}đ) chưa đạt mức tối thiểu 10.000đ để rút.`,
        },
        { status: 400 }
      );
    }

    if (amount > currentBalance) {
      return NextResponse.json(
        {
          error: `Số tiền muốn rút (${amount.toLocaleString(
            "vi-VN"
          )}đ) vượt quá số dư khả dụng (${currentBalance.toLocaleString(
            "vi-VN"
          )}đ).`,
        },
        { status: 400 }
      );
    }

    // 1. Tạo lệnh rút trong withdrawal_requests TRƯỚC TIÊN
    const newRequest: WithdrawalRecord = {
      id: crypto.randomUUID(),
      user_id: user.id,
      amount,
      bank_name,
      bank_account_no,
      bank_account_name,
      status: "pending",
      note: "Đang chờ đối soát & chuyển khoản qua Napas247",
      created_at: new Date().toISOString(),
    };

    const { data: inserted, error: insertError } = await dbClient
      .from("withdrawal_requests")
      .insert(newRequest)
      .select()
      .maybeSingle();

    if (insertError) {
      console.error("Supabase insert withdrawal error:", insertError);
      return NextResponse.json(
        { error: "Không thể lưu yêu cầu rút tiền vào CSDL. Vui lòng thử lại sau." },
        { status: 500 }
      );
    }

    // 2. Sau khi ghi CSDL thành công, trừ số dư trong user_wallets kèm điều kiện lạc quan (balance >= amount)
    const newBalance = Math.max(0, currentBalance - amount);
    const newWithdrawn = Number(wallet?.total_withdrawn ?? 0) + amount;
    const finalRecord = inserted || newRequest;
    const finalWithdrawalId = String(finalRecord.id);

    const { data: updatedWalletRow, error: updateWalletError } = await dbClient
      .from("user_wallets")
      .update({
        balance: newBalance,
        total_withdrawn: newWithdrawn,
        updated_at: new Date().toISOString(),
      })
      .eq("user_id", user.id)
      .gte("balance", amount)
      .select("balance")
      .maybeSingle();

    if (updateWalletError || !updatedWalletRow) {
      // Hoàn tác lệnh rút vừa chèn để tuyệt đối không tạo lệnh rút mà chưa trừ được ví
      console.error("Wallet deduction failed in fallback, rolling back withdrawal:", updateWalletError);
      await dbClient.from("withdrawal_requests").delete().eq("id", finalWithdrawalId);
      return NextResponse.json(
        { error: "Số dư khả dụng vừa thay đổi hoặc không đủ để thực hiện lệnh rút này. Vui lòng thử lại." },
        { status: 400 }
      );
    }

    // Ghi Sổ cái cho nhánh fallback (tránh bỏ sót biến động rút tiền)
    await appendWalletLedgerFallback({
      userId: user.id,
      entryType: "withdrawal_requested",
      deltaBalance: -amount,
      deltaWithdrawn: amount,
      referenceType: "withdrawal_request",
      referenceId: finalWithdrawalId,
      idempotencyKey: `wd_req:${finalWithdrawalId}`,
      actorType: "user",
      actorId: user.id,
      note: `Yêu cầu rút ${amount.toLocaleString("vi-VN")}đ về ${bank_name} (${bank_account_no})`,
      metadata: {
        withdrawal_id: finalWithdrawalId,
        amount,
        bank_name,
        bank_account_no,
        bank_account_name,
      },
    });
    const finalCreatedAt = finalRecord.created_at;
    const finalUserName = String(user.user_metadata?.full_name || bank_account_name || "");
    const finalUserRefCode = String(user.user_metadata?.ref_code || `u_${user.id.slice(0, 8)}`);
    const finalNote = finalRecord.note || null;

    // Gửi email thông báo cho Admin (ưu tiên trước) + email biên nhận cho User.
    const emailPromise = sendWithdrawalCreatedEmails(
      {
        withdrawalId: finalWithdrawalId,
        userId: user.id,
        userEmail: user.email || undefined,
        userName: finalUserName,
        userRefCode: finalUserRefCode,
        amount,
        bankName: bank_name,
        bankAccountNo: bank_account_no,
        bankAccountName: bank_account_name,
        createdAt: finalCreatedAt,
        note: finalNote,
      },
      user.email
        ? {
            withdrawalId: finalWithdrawalId,
            userId: user.id,
            userEmail: user.email,
            userName: finalUserName,
            amount,
            bankName: bank_name,
            bankAccountNo: bank_account_no,
            bankAccountName: bank_account_name,
            createdAt: finalCreatedAt,
            note: finalNote,
          }
        : null
    ).catch((alertErr) => {
      console.error("Non-blocking withdrawal email error:", alertErr);
      return null;
    });

    try {
      after(async () => {
        await emailPromise;
      });
    } catch {
      // Fallback nếu gọi ngoài request context
    }

    await awaitEmailWithinBudget(emailPromise, 8000);

    return NextResponse.json({
      success: true,
      message: `Đã gửi yêu cầu rút ${amount.toLocaleString(
        "vi-VN"
      )}đ về ${bank_name}. Tiền sẽ được chuyển trong 24–48h làm việc.`,
      request: finalRecord,
      newBalance,
    });
    } finally {
      inFlightWithdrawUsers.delete(user.id);
    }
  } catch (err: unknown) {
    return handleApiError(err, "Không thể xử lý yêu cầu rút tiền lúc này.");
  }
}
