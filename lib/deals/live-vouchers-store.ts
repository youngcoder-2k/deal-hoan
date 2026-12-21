/**
 * Server-side store & sync coordinator for `public.live_voucher_feed`.
 * Persists parsed Telegram voucher posts into Supabase when configured,
 * and falls back gracefully to in-memory live fetching when the table is not yet created.
 */

import { unstable_cache } from "next/cache";
import { runInBackground } from "@/lib/cache/next-runtime";
import { getSupabaseServiceClient } from "@/lib/supabase/service";
import { normalizeVietnameseSearch } from "@/lib/deals/flash-deals-shared";
import { buildSignedGoPath } from "@/lib/security/go-token";
import {
  fetchTelegramChannelVouchers,
  getConfiguredTelegramChannels,
  isPeakVoucherBurstWindow,
  type LiveVoucherCategory,
  type LiveVoucherLink,
  type LiveVoucherPost,
} from "@/lib/deals/telegram-vouchers";

type DbVoucherRow = {
  id: string;
  source_channel: string;
  message_id: number;
  category: LiveVoucherCategory;
  title: string;
  body: string;
  codes: string[] | null;
  used_percent: number | null;
  links: LiveVoucherLink[] | null;
  image_url: string | null;
  posted_at: string;
  synced_at: string;
};

function rowToPost(row: DbVoucherRow): LiveVoucherPost {
  return {
    id: row.id,
    sourceChannel: row.source_channel,
    messageId: Number(row.message_id) || 0,
    category: row.category,
    title: row.title,
    body: row.body || "",
    codes: Array.isArray(row.codes) ? row.codes : [],
    usedPercent: typeof row.used_percent === "number" ? row.used_percent : null,
    links: Array.isArray(row.links) ? row.links : [],
    imageUrl: row.image_url || null,
    postedAt: row.posted_at,
    syncedAt: row.synced_at,
  };
}

function postToRow(post: LiveVoucherPost): DbVoucherRow {
  return {
    id: post.id,
    source_channel: post.sourceChannel,
    message_id: post.messageId,
    category: post.category,
    title: post.title,
    body: post.body,
    codes: post.codes,
    used_percent: post.usedPercent,
    links: post.links,
    image_url: post.imageUrl,
    posted_at: post.postedAt,
    synced_at: post.syncedAt,
  };
}

const VOUCHER_SELECT_COLUMNS =
  "id,source_channel,message_id,category,title,body,codes,used_percent,links,image_url,posted_at,synced_at";

/**
 * Collapses near-duplicate alerts (e.g. a bot reposting the exact same back code
 * 30 seconds later with/without photo), keeping the richest entry.
 */
export function deduplicateVoucherPosts(posts: LiveVoucherPost[]): LiveVoucherPost[] {
  if (posts.length <= 1) return posts;

  const enriched = posts.map((post) => ({
    post,
    ts: Date.parse(post.postedAt) || 0,
    normTitle: normalizeVietnameseSearch(post.title).slice(0, 70),
    codeKey: post.codes.join(","),
  }));

  enriched.sort((a, b) => b.ts - a.ts || b.post.messageId - a.post.messageId);

  const kept: typeof enriched = [];
  for (const entry of enriched) {
    const dupIdx = kept.findIndex((existing) => {
      if (Math.abs(existing.ts - entry.ts) > 180_000) return false; // 3-minute dedupe window
      if (entry.codeKey && existing.codeKey === entry.codeKey) return true;
      return Boolean(entry.normTitle && entry.normTitle === existing.normTitle);
    });

    if (dupIdx === -1) {
      kept.push(entry);
    } else if (!kept[dupIdx].post.imageUrl && entry.post.imageUrl) {
      // Prefer the duplicate that includes an image
      kept[dupIdx] = entry;
    }
  }
  return kept.map((entry) => entry.post);
}

// In-memory live cache (serves fast reads & protects Telegram + Supabase egress during concurrent traffic)
let memoryPosts: LiveVoucherPost[] = [];
let memoryFetchedAt = 0;
let memoryUpdatedAtMs = 0;
let memorySource: "supabase" | "live" = "live";
let inFlightSync: Promise<SyncPassResult> | null = null;
let lastBackgroundSyncAt = 0;
const lastUpsertedSignatures = new Map<string, string>();

function postContentSignature(post: LiveVoucherPost): string {
  return `${post.title}|${post.body}|${post.codes.join(",")}|${post.usedPercent ?? ""}|${post.links.length}|${post.imageUrl ?? ""}`;
}

export type SyncPassResult = {
  channels: string[];
  fetched: number;
  upserted: number;
  rateLimited: boolean;
  maxIds: Record<string, number>;
  dbAvailable: boolean;
  posts: LiveVoucherPost[];
  errors: string[];
};

async function upsertPostsToSupabase(posts: LiveVoucherPost[]): Promise<{
  upserted: number;
  dbAvailable: boolean;
}> {
  if (posts.length === 0) return { upserted: 0, dbAvailable: true };
  const sb = getSupabaseServiceClient();
  if (!sb) return { upserted: 0, dbAvailable: false };

  try {
    const rows = posts.map(postToRow);
    const { error } = await sb
      .from("live_voucher_feed")
      .upsert(rows, { onConflict: "id" });
    if (error) {
      console.warn("[live-vouchers] supabase upsert error:", error.message);
      return { upserted: 0, dbAvailable: false };
    }
    return { upserted: rows.length, dbAvailable: true };
  } catch (err) {
    console.warn(
      "[live-vouchers] supabase upsert exception:",
      err instanceof Error ? err.message : err
    );
    return { upserted: 0, dbAvailable: false };
  }
}

async function readPostsFromSupabase(limit = 60): Promise<{
  posts: LiveVoucherPost[];
  latestSyncedAtMs: number;
  dbAvailable: boolean;
}> {
  const sb = getSupabaseServiceClient();
  if (!sb) return { posts: [], latestSyncedAtMs: 0, dbAvailable: false };

  try {
    const { data, error } = await sb
      .from("live_voucher_feed")
      .select(VOUCHER_SELECT_COLUMNS)
      .order("posted_at", { ascending: false })
      .limit(limit);

    if (error || !Array.isArray(data)) {
      return { posts: [], latestSyncedAtMs: 0, dbAvailable: false };
    }

    const posts = (data as DbVoucherRow[]).map(rowToPost);
    const latestSyncedAtMs = posts.reduce((max, p) => {
      const ts = Date.parse(p.syncedAt) || 0;
      return ts > max ? ts : max;
    }, 0);

    return { posts, latestSyncedAtMs, dbAvailable: true };
  } catch {
    return { posts: [], latestSyncedAtMs: 0, dbAvailable: false };
  }
}

/**
 * Runs one sync pass across configured public Telegram channels and upserts any new posts to Supabase.
 * Passing `afterIds` during 1s burst polling skips unchanged messages so each pass stays ultra-fast.
 */
export async function syncTelegramVouchersOnce(options?: {
  channels?: string[];
  afterIds?: Record<string, number>;
  fetcher?: typeof fetch;
}): Promise<SyncPassResult> {
  const channels = options?.channels ?? getConfiguredTelegramChannels();
  const afterIds = options?.afterIds ?? {};

  const results = await Promise.all(
    channels.map((ch) =>
      fetchTelegramChannelVouchers(ch, {
        afterMessageId: afterIds[ch],
        fetcher: options?.fetcher,
      })
    )
  );

  const allNewPosts: LiveVoucherPost[] = [];
  const maxIds: Record<string, number> = { ...afterIds };
  const errors: string[] = [];
  let rateLimited = false;

  for (const r of results) {
    if (r.rateLimited) rateLimited = true;
    if (r.error) errors.push(`${r.channel}: ${r.error}`);
    if (r.maxMessageId > (maxIds[r.channel] || 0)) {
      maxIds[r.channel] = r.maxMessageId;
    }
    allNewPosts.push(...r.posts);
  }

  let upserted = 0;
  let dbAvailable = true;
  if (allNewPosts.length > 0) {
    // Only upsert posts that are genuinely new or changed to avoid burning Supabase egress/WAL on repeated cron runs
    const changedPosts = allNewPosts.filter((p) => {
      const sig = postContentSignature(p);
      return lastUpsertedSignatures.get(p.id) !== sig;
    });

    if (changedPosts.length > 0) {
      const res = await upsertPostsToSupabase(changedPosts);
      upserted = res.upserted;
      dbAvailable = res.dbAvailable;
      if (res.dbAvailable) {
        for (const p of changedPosts) {
          lastUpsertedSignatures.set(p.id, postContentSignature(p));
        }
        if (lastUpsertedSignatures.size > 400) {
          const oldestKeys = Array.from(lastUpsertedSignatures.keys()).slice(0, 150);
          for (const k of oldestKeys) lastUpsertedSignatures.delete(k);
        }
      }
    }

    // Merge into local memory cache too
    const byId = new Map<string, LiveVoucherPost>();
    for (const p of [...allNewPosts, ...memoryPosts]) {
      if (!byId.has(p.id)) byId.set(p.id, p);
    }
    const nowTs = Date.now();
    memoryPosts = deduplicateVoucherPosts(Array.from(byId.values())).slice(0, 80);
    memoryFetchedAt = nowTs;
    memoryUpdatedAtMs = nowTs;
    memorySource = dbAvailable ? "supabase" : "live";
  } else if (!rateLimited && errors.length === 0) {
    const nowTs = Date.now();
    memoryFetchedAt = nowTs;
    if (memoryPosts.length > 0) {
      memoryUpdatedAtMs = nowTs;
    }
  }

  return {
    channels,
    fetched: allNewPosts.length,
    upserted,
    rateLimited,
    maxIds,
    dbAvailable,
    posts: allNewPosts,
    errors,
  };
}

export type LiveVouchersQueryResult = {
  items: LiveVoucherPost[];
  total: number;
  counts: {
    all: number;
    back: number;
    voucher: number;
    deal: number;
  };
  isPeakWindow: boolean;
  source: "supabase" | "live";
  updatedAt: string;
};

const readCachedPostsFromSupabaseOffPeak = unstable_cache(
  async () => readPostsFromSupabase(60),
  ["live-vouchers-db-offpeak-v2"],
  { revalidate: 120 }
);

const readCachedPostsFromSupabasePeak = unstable_cache(
  async () => readPostsFromSupabase(60),
  ["live-vouchers-db-peak-v2"],
  { revalidate: 15 }
);

function startDeduplicatedVoucherSync(): Promise<SyncPassResult> {
  if (!inFlightSync) {
    inFlightSync = syncTelegramVouchersOnce().finally(() => {
      inFlightSync = null;
    });
  }
  return inFlightSync;
}

/**
 * Public read query for `/ma-giam-gia` and `GET /api/live-vouchers`.
 * Serves fast from in-memory & cross-instance cache when warm, and refreshes stale
 * feeds in the background (stale-while-revalidate) so page transitions never stall.
 */
export async function queryLiveVouchers(params?: {
  category?: "all" | LiveVoucherCategory;
  q?: string;
  limit?: number;
  forceRefresh?: boolean;
  skipBackgroundSync?: boolean;
}): Promise<LiveVouchersQueryResult> {
  const now = Date.now();
  const isPeakWindow = isPeakVoucherBurstWindow(now);
  const freshnessTtlMs = isPeakWindow ? 60_000 : 30 * 60 * 1000;
  const memoryReadTtlMs = isPeakWindow ? 15_000 : 120_000;
  const minBgSyncIntervalMs = isPeakWindow ? 60_000 : 15 * 60 * 1000;

  let posts: LiveVoucherPost[] = [];
  let source: "supabase" | "live" = memorySource;
  let updatedAtMs = memoryUpdatedAtMs || memoryFetchedAt;
  let alreadyDeduped = false;

  // 1. Check fresh in-memory cache first (0ms, avoids Supabase round-trip on warm lambdas)
  if (
    !params?.forceRefresh &&
    memoryPosts.length > 0 &&
    now - memoryFetchedAt < memoryReadTtlMs
  ) {
    posts = memoryPosts;
    updatedAtMs = memoryUpdatedAtMs || memoryFetchedAt;
    source = memorySource;
    alreadyDeduped = true;
  }

  // 2. Otherwise read from Supabase (always via cross-instance Next.js cache to protect egress)
  if (!params?.forceRefresh && posts.length === 0) {
    let db: Awaited<ReturnType<typeof readPostsFromSupabase>>;
    try {
      db = isPeakWindow
        ? await readCachedPostsFromSupabasePeak()
        : await readCachedPostsFromSupabaseOffPeak();
    } catch {
      db = await readPostsFromSupabase(60);
    }

    if (db.dbAvailable && db.posts.length > 0) {
      const dedupedDb = deduplicateVoucherPosts(db.posts).slice(0, 80);
      posts = dedupedDb;
      updatedAtMs = db.latestSyncedAtMs || now;
      source = "supabase";
      alreadyDeduped = true;
      memoryPosts = dedupedDb;
      memoryFetchedAt = now;
      memoryUpdatedAtMs = updatedAtMs;
      memorySource = "supabase";
    }
  }

  // 3. Stale handling:
  //    - If we already have posts & caller didn't forceRefresh -> serve immediately and sync in background!
  //    - Only block synchronously on empty cold-start or explicit forceRefresh.
  const isStale =
    params?.forceRefresh ||
    posts.length === 0 ||
    now - updatedAtMs > freshnessTtlMs;

  if (isStale && !params?.skipBackgroundSync) {
    if (posts.length > 0 && !params?.forceRefresh) {
      if (now - lastBackgroundSyncAt >= minBgSyncIntervalMs) {
        lastBackgroundSyncAt = now;
        runInBackground(() => startDeduplicatedVoucherSync());
      }
    } else {
      const memoryFresh =
        !params?.forceRefresh &&
        memoryPosts.length > 0 &&
        now - memoryFetchedAt < freshnessTtlMs;

      if (memoryFresh) {
        posts = memoryPosts;
        updatedAtMs = memoryUpdatedAtMs || memoryFetchedAt;
        source = memorySource;
        alreadyDeduped = true;
      } else {
        try {
          const synced = await startDeduplicatedVoucherSync();
          if (synced.dbAvailable && synced.upserted > 0) {
            const freshDb = await readPostsFromSupabase(60);
            if (freshDb.posts.length > 0) {
              const dedupedDb = deduplicateVoucherPosts(freshDb.posts).slice(0, 80);
              posts = dedupedDb;
              updatedAtMs = freshDb.latestSyncedAtMs || Date.now();
              source = "supabase";
              alreadyDeduped = true;
              memoryPosts = dedupedDb;
              memoryFetchedAt = Date.now();
              memoryUpdatedAtMs = updatedAtMs;
              memorySource = "supabase";
            }
          }
          if (posts.length === 0 && memoryPosts.length > 0) {
            posts = memoryPosts;
            updatedAtMs = memoryUpdatedAtMs || memoryFetchedAt || Date.now();
            source = memorySource;
            alreadyDeduped = true;
          }
        } catch {
          if (posts.length === 0 && memoryPosts.length > 0) {
            posts = memoryPosts;
            updatedAtMs = memoryUpdatedAtMs || memoryFetchedAt;
            alreadyDeduped = true;
          }
        }
      }
    }
  }

  const deduped = alreadyDeduped ? posts : deduplicateVoucherPosts(posts);
  const counts = {
    all: deduped.length,
    back: 0,
    voucher: 0,
    deal: 0,
  };
  for (const item of deduped) {
    counts[item.category] += 1;
  }

  const category = params?.category || "all";
  const queryNorm = normalizeVietnameseSearch(params?.q || "");
  const tokens = queryNorm ? queryNorm.split(" ").filter(Boolean) : [];

  let filtered = category === "all" ? deduped : deduped.filter((p) => p.category === category);
  if (tokens.length > 0) {
    filtered = filtered.filter((p) => {
      const hay = normalizeVietnameseSearch(`${p.title} ${p.body} ${p.codes.join(" ")}`);
      return tokens.every((t) => hay.includes(t));
    });
  }

  const limit = Math.min(80, Math.max(1, Number(params?.limit) || 40));
  const signedItems = filtered.slice(0, limit).map((post) => ({
    ...post,
    links: post.links.map((link) => ({
      ...link,
      goUrl: buildSignedGoPath({ url: link.cleanShopeeUrl, productName: post.title }),
    })),
  }));
  return {
    items: signedItems,
    total: filtered.length,
    counts,
    isPeakWindow,
    source,
    updatedAt: new Date(updatedAtMs || now).toISOString(),
  };
}
