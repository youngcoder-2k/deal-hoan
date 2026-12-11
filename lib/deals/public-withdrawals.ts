import { getSupabaseServiceClient } from "@/lib/supabase/service";
import { isHqvTestWithdrawal } from "@/lib/auth/admin";

export interface PublicWithdrawalTickerItem {
  id: string;
  displayName: string;
  amount: number;
  bankShort: string;
  dateLabel: string;
  completedAt: string;
}

function toTitleCaseIfAllCaps(input: string): string {
  const trimmed = input.trim().replace(/\s+/g, " ");
  if (!trimmed) return "";
  // Keep original casing when input already contains lowercase characters (e.g. Google display name)
  if (/[a-zà-ỹ]/.test(trimmed)) return trimmed;
  return trimmed
    .toLowerCase()
    .split(" ")
    .map((word) => (word ? word[0].toUpperCase() + word.slice(1) : ""))
    .join(" ");
}

/**
 * Masks a real user's name for public withdrawal display without leaking PII.
 * - "Nguyễn Văn An" -> "Nguyễn *** An"
 * - "NGUYEN VAN AN" -> "Nguyen *** An"
 * - "Trung Quân" -> "Trung Q."
 * - single word / email -> "mi***9"
 */
export function formatPublicMaskedName(
  fullName?: string | null,
  bankAccountName?: string | null,
  email?: string | null
): string {
  const rawPrimary = String(fullName || "").trim();
  const rawBank = String(bankAccountName || "").trim();
  const chosen = toTitleCaseIfAllCaps(rawPrimary || rawBank);

  if (chosen) {
    const words = chosen.split(/\s+/).filter(Boolean);
    if (words.length >= 3) {
      return `${words[0]} *** ${words[words.length - 1]}`;
    }
    if (words.length === 2) {
      const lastInitial = words[1].charAt(0).toUpperCase();
      return `${words[0]} ${lastInitial}.`;
    }
    const single = words[0];
    if (single.length >= 5) {
      return `${single.slice(0, 2)}***${single.slice(-1)}`;
    }
    if (single.length >= 2) {
      return `${single.slice(0, 1)}***`;
    }
  }

  const localEmail = String(email || "").split("@")[0]?.trim() || "";
  if (localEmail.length >= 4) {
    return `${localEmail.slice(0, 2)}***${localEmail.slice(-1)}`;
  }
  if (localEmail.length >= 1) {
    return `${localEmail.slice(0, 1)}***`;
  }

  return "Thành viên DealHoàn";
}

/**
 * Shortens bank labels such as "MB Bank (MBB)" -> "MB Bank" or
 * "Ngân hàng TMCP Quân đội (MB)" -> "MB".
 */
export function formatShortBankName(bankName?: string | null): string {
  const raw = String(bankName || "").trim();
  if (!raw) return "ngân hàng";
  // Strip trailing ticker code in parentheses like " (MBB)" when prefix is already meaningful
  const withoutCode = raw.replace(/\s*\([^)]{2,12}\)\s*$/, "").trim();
  const cleaned = (withoutCode || raw)
    .replace(/^Ngân hàng\s+(TMCP\s+)?/i, "")
    .trim();
  if (!cleaned) return "ngân hàng";
  return cleaned.length > 22 ? `${cleaned.slice(0, 20).trim()}…` : cleaned;
}

export function formatWithdrawalDateShort(iso?: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  try {
    const parts = new Intl.DateTimeFormat("vi-VN", {
      timeZone: "Asia/Ho_Chi_Minh",
      day: "2-digit",
      month: "2-digit",
    }).formatToParts(date);
    const day = parts.find((p) => p.type === "day")?.value;
    const month = parts.find((p) => p.type === "month")?.value;
    return day && month ? `${day}/${month}` : "";
  } catch {
    return "";
  }
}

async function resolveUserProfiles(
  db: NonNullable<ReturnType<typeof getSupabaseServiceClient>>,
  userIds: string[]
): Promise<Map<string, { fullName: string; email: string }>> {
  const map = new Map<string, { fullName: string; email: string }>();
  if (!db.auth?.admin || userIds.length === 0) return map;

  const uniqueIds = Array.from(new Set(userIds.filter(Boolean))).slice(0, 30);
  const work = Promise.allSettled(
    uniqueIds.map(async (uid) => {
      const { data, error } = await db.auth.admin.getUserById(uid);
      if (error || !data?.user) return;
      const u = data.user;
      const fullName = String(
        u.user_metadata?.full_name || u.user_metadata?.name || ""
      ).trim();
      map.set(uid, {
        fullName,
        email: String(u.email || "").trim(),
      });
    })
  );

  await Promise.race([work, new Promise((resolve) => setTimeout(resolve, 2000))]);
  return map;
}

/**
 * Loads real completed withdrawal requests from Supabase for the homepage
 * social-proof ticker. Returns an empty array when Supabase is unconfigured
 * or no real completed withdrawals exist (never fabricates fake users).
 */
export async function getPublicCompletedWithdrawals(
  limit = 50
): Promise<PublicWithdrawalTickerItem[]> {
  const db = getSupabaseServiceClient();
  if (!db) return [];

  try {
    const { data, error } = await db
      .from("withdrawal_requests")
      .select(
        "id, user_id, amount, bank_name, bank_account_name, bank_account_no, note, status, created_at, updated_at"
      )
      .eq("status", "completed")
      .order("created_at", { ascending: false })
      .limit(Math.max(1, Math.min(limit, 100)));

    if (error || !Array.isArray(data) || data.length === 0) {
      return [];
    }

    const preliminary = data.filter((row) => {
      const amount = Number(row.amount ?? 0);
      if (!Number.isFinite(amount) || amount <= 0) return false;
      return !isHqvTestWithdrawal({
        userId: String(row.user_id || ""),
        bankAccountName: String(row.bank_account_name || ""),
        bankAccountNo: String(row.bank_account_no || ""),
        note: row.note ? String(row.note) : null,
        amount,
      });
    });

    if (preliminary.length === 0) return [];

    const profiles = await resolveUserProfiles(
      db,
      preliminary.map((r) => String(r.user_id || ""))
    );

    const results: PublicWithdrawalTickerItem[] = [];
    for (const row of preliminary) {
      const uid = String(row.user_id || "");
      const profile = profiles.get(uid);
      const amount = Math.round(Number(row.amount ?? 0));

      if (
        profile &&
        isHqvTestWithdrawal(
          {
            userId: uid,
            userEmail: profile.email,
            userName: profile.fullName,
            bankAccountName: String(row.bank_account_name || ""),
            bankAccountNo: String(row.bank_account_no || ""),
            note: row.note ? String(row.note) : null,
            amount,
          },
          profile
        )
      ) {
        continue;
      }

      const completedAt = String(row.updated_at || row.created_at || "");
      results.push({
        id: String(row.id || `${uid}-${completedAt}`),
        displayName: formatPublicMaskedName(
          profile?.fullName,
          row.bank_account_name ? String(row.bank_account_name) : null,
          profile?.email
        ),
        amount,
        bankShort: formatShortBankName(row.bank_name ? String(row.bank_name) : null),
        dateLabel: formatWithdrawalDateShort(completedAt),
        completedAt,
      });
    }

    return results;
  } catch (err) {
    console.warn("[public-withdrawals] Failed to load completed withdrawals:", err);
    return [];
  }
}
