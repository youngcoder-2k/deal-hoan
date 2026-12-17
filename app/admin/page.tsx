import { Metadata } from "next";
import { cookies } from "next/headers";
import AdminUsersClient from "./admin-users-client";
import AdminForbiddenView from "./admin-forbidden";
import { isAdminUser } from "@/lib/auth/admin";
import { calculateKPIStats, fetchRealAdminUsers } from "@/lib/auth/admin-server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Quản Lý Người Dùng & Số Dư — DealHoàn Admin",
  description: "Trang quản trị danh sách người dùng, số dư ví và thông tin tài khoản ngân hàng hệ thống DealHoàn.",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function AdminPage(props: {
  searchParams?: Promise<{ key?: string; tab?: string }>;
}) {
  const cookieStore = await cookies();
  const searchParams = props.searchParams ? await props.searchParams : undefined;
  const adminKey = cookieStore.get("dealhoan_admin_key")?.value?.trim();
  const queryKey = searchParams?.key?.trim();
  const configuredKey = process.env.ADMIN_SECRET_KEY?.trim();

  let isAuthorized = false;
  let currentUserEmail: string | null = null;

  try {
    const supabase = await createSupabaseServerClient();
    if (supabase) {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (user) {
        currentUserEmail = user.email || null;
        if (isAdminUser(user)) {
          isAuthorized = true;
        }
      }
    }
  } catch (err) {
    console.warn("Server admin auth check error:", err);
  }

  // Cho phép xác thực qua ADMIN_SECRET_KEY nếu được cấu hình
  if (configuredKey && (adminKey === configuredKey || queryKey === configuredKey)) {
    isAuthorized = true;
  }

  // Cho phép truy cập trực tiếp trên môi trường dev (localhost)
  if (process.env.NODE_ENV !== "production") {
    isAuthorized = true;
  }

  // Nếu không phải Admin hệ thống, hiển thị màn hình từ chối truy cập (403 Forbidden)
  if (!isAuthorized) {
    return (
      <AdminForbiddenView
        currentUserEmail={currentUserEmail}
        hasSecretKeyConfigured={true}
      />
    );
  }

  // Lấy dữ liệu người dùng THẬT từ Supabase (auth.users, user_wallets, withdrawal_requests, cashback_orders)
  const { users: realUsers, isRealData, orders } = await fetchRealAdminUsers();
  const initialStats = calculateKPIStats(realUsers, orders);

  const initialTab =
    searchParams?.tab === "sync" || searchParams?.tab === "import" || searchParams?.tab === "shopee"
      ? "sync"
      : searchParams?.tab === "settings"
      ? "settings"
      : searchParams?.tab === "withdrawals" || searchParams?.tab === "rut-tien"
      ? "withdrawals"
      : searchParams?.tab === "referrals" || searchParams?.tab === "gioi-thieu"
      ? "referrals"
      : searchParams?.tab === "tracking" ||
        searchParams?.tab === "clicks" ||
        searchParams?.tab === "audit" ||
        searchParams?.tab === "logs" ||
        searchParams?.tab === "nhat-ky"
      ? "tracking"
      : searchParams?.tab === "ledger" || searchParams?.tab === "so-cai"
      ? "ledger"
      : searchParams?.tab === "security" || searchParams?.tab === "bao-mat"
      ? "security"
      : "users";

  return (
    <AdminUsersClient
      initialUsers={realUsers}
      initialStats={initialStats}
      isInitialRealData={isRealData}
      initialTab={initialTab}
    />
  );
}
