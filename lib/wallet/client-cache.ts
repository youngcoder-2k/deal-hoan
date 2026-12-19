import type { UserReferralSummary } from "@/lib/referral/types";

export interface CachedWalletData {
  balance: number;
  pending_balance: number;
  locked_balance: number;
  total_withdrawn: number;
  bank_name: string;
  bank_account_no: string;
  bank_account_name: string;
}

export interface CachedWithdrawalItem {
  id: string;
  amount: number;
  bank_name: string;
  bank_account_no: string;
  bank_account_name: string;
  status: "pending" | "completed" | "rejected";
  note?: string | null;
  created_at: string;
}

export interface CachedCashbackOrderItem {
  id: string;
  order_id: string;
  platform: "Shopee" | "ShopeeFood" | "TikTok Shop" | "Lazada";
  product_name?: string | null;
  product_image?: string | null;
  order_value: number;
  cashback_amount: number;
  status: "tracking" | "pending" | "completed" | "rejected";
  note?: string | null;
  ordered_at: string;
  is_tracking_session?: boolean;
}

export interface UserAccountSnapshot {
  userId: string;
  wallet: CachedWalletData;
  orders: CachedCashbackOrderItem[];
  history: CachedWithdrawalItem[];
  isAdmin: boolean;
  isReferredUser: boolean;
  referral: UserReferralSummary | null;
  updatedAt: number;
}

const CACHE_PREFIX = "dealhoan_account_cache_v1_";
const SESSION_TTL_MS = 5 * 60 * 1000;

const memoryCache = new Map<string, UserAccountSnapshot>();
const inflightMap = new Map<string, Promise<UserAccountSnapshot | null>>();

function readSessionCache(userId: string): UserAccountSnapshot | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(CACHE_PREFIX + userId);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as UserAccountSnapshot;
    if (!parsed || parsed.userId !== userId || !parsed.wallet) return null;
    if (Date.now() - Number(parsed.updatedAt || 0) > SESSION_TTL_MS) {
      sessionStorage.removeItem(CACHE_PREFIX + userId);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeSessionCache(snapshot: UserAccountSnapshot) {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.setItem(CACHE_PREFIX + snapshot.userId, JSON.stringify(snapshot));
  } catch {}
}

export function getCachedAccount(userId?: string | null): UserAccountSnapshot | null {
  if (!userId) return null;
  const mem = memoryCache.get(userId);
  if (mem) return mem;
  const stored = readSessionCache(userId);
  if (stored) {
    memoryCache.set(userId, stored);
    return stored;
  }
  return null;
}

export function patchCachedAccount(
  userId: string,
  patch: Partial<Omit<UserAccountSnapshot, "userId">>
): UserAccountSnapshot | null {
  if (!userId) return null;
  const current = getCachedAccount(userId);
  if (!current) return null;
  const next: UserAccountSnapshot = {
    ...current,
    ...patch,
    userId,
    updatedAt: Date.now(),
  };
  memoryCache.set(userId, next);
  writeSessionCache(next);
  return next;
}

export function clearAccountCache(userId?: string | null) {
  if (userId) {
    memoryCache.delete(userId);
    inflightMap.delete(userId);
    if (typeof window !== "undefined") {
      try {
        sessionStorage.removeItem(CACHE_PREFIX + userId);
      } catch {}
    }
    return;
  }
  memoryCache.clear();
  inflightMap.clear();
  if (typeof window !== "undefined") {
    try {
      const toRemove: string[] = [];
      for (let i = 0; i < sessionStorage.length; i++) {
        const k = sessionStorage.key(i);
        if (k && k.startsWith(CACHE_PREFIX)) toRemove.push(k);
      }
      toRemove.forEach((k) => sessionStorage.removeItem(k));
    } catch {}
  }
}

export async function fetchUserAccount(
  userId: string,
  options?: { force?: boolean; maxAgeMs?: number }
): Promise<UserAccountSnapshot | null> {
  if (!userId) return null;
  const force = Boolean(options?.force);
  const maxAgeMs = options?.maxAgeMs ?? 3 * 60_000;

  if (!force) {
    const cached = getCachedAccount(userId);
    if (cached && Date.now() - cached.updatedAt < maxAgeMs) {
      return cached;
    }
    const existing = inflightMap.get(userId);
    if (existing) return existing;
  }

  const promise = (async (): Promise<UserAccountSnapshot | null> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    try {
      const res = await fetch("/api/wallet?full=1&includeReferral=1", {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!res.ok) return null;
      const data = await res.json();
      if (!data?.wallet) return null;

      const snapshot: UserAccountSnapshot = {
        userId,
        wallet: {
          balance: Number(data.wallet.balance ?? 0),
          pending_balance: Number(data.wallet.pending_balance ?? 0),
          locked_balance: Number(data.wallet.locked_balance ?? 0),
          total_withdrawn: Number(data.wallet.total_withdrawn ?? 0),
          bank_name: String(data.wallet.bank_name || ""),
          bank_account_no: String(data.wallet.bank_account_no || ""),
          bank_account_name: String(data.wallet.bank_account_name || ""),
        },
        orders: Array.isArray(data.orders) ? data.orders : [],
        history: Array.isArray(data.history) ? data.history : [],
        isAdmin: Boolean(data.isAdmin),
        isReferredUser: Boolean(data.isReferredUser),
        referral: data.referral && typeof data.referral === "object" ? (data.referral as UserReferralSummary) : null,
        updatedAt: Date.now(),
      };
      memoryCache.set(userId, snapshot);
      writeSessionCache(snapshot);
      return snapshot;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  })();

  const tracked = promise.finally(() => {
    if (inflightMap.get(userId) === tracked) {
      inflightMap.delete(userId);
    }
  });

  inflightMap.set(userId, tracked);
  return tracked;
}
