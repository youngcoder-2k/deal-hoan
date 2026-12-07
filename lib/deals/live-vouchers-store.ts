/**
 * Server-side store & sync coordinator for `public.live_voucher_feed`.
 * Persists parsed Telegram voucher posts into Supabase when configured,
 * and falls back gracefully to in-memory live fetching when the table is not yet created.
 */

import { getSupabaseServiceClient } from "@/lib/supabase/service";
import { normalizeVietnameseSearch } from "@/lib/deals/flash-deals";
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

/**
 * Collapses near-duplicate alerts (e.g. a bot reposting the exact same back code
 * 30 seconds later with/without photo), keeping the richest entry.
 */
export function deduplicateVoucherPosts(posts: LiveVoucherPost[]): LiveVoucherPost[] {
  const sorted = [...posts].sort(
    (a, b) => Date.parse(b.postedAt) - Date.parse(a.postedAt) || b.messageId - a.messageId
  );

  const kept: LiveVoucherPost[] = [];
  for (const post of sorted) {
    const postTs = Date.parse(post.postedAt) || 0;
    const normTitle = normalizeVietnameseSearch(post.title).slice(0, 70);
    const codeKey = post.codes.join(",");

    const dupIdx = kept.findIndex((existing) => {
      const diffMs = Math.abs((Date.parse(existing.postedAt) || 0) - postTs);
      if (diffMs > 180_000) return false; // 3-minute dedupe window
      if (codeKey && existing.codes.join(",") === codeKey) return true;
      const existingTitle = normalizeVietnameseSearch(existing.title).slice(0, 70);
      return Boolean(normTitle && normTitle === existingTitle);
    });

    if (dupIdx === -1) {
      kept.push(post);
    } else if (!kept[dupIdx].imageUrl && post.imageUrl) {
      // Prefer the duplicate that includes an image
      kept[dupIdx] = post;
    }
  }
  return kept;
}

// In-memory live cache (serves fast reads & protects Telegram during concurrent traffic)
let memoryPosts: LiveVoucherPost[] = [];
let memoryFetchedAt = 0;
let inFlightSync: Promise<SyncPassResult> | null = null;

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
      .select("*")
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
    const res = await upsertPostsToSupabase(allNewPosts);
    upserted = res.upserted;
    dbAvailable = res.dbAvailable;

    // Merge into local memory cache too
    const byId = new Map<string, LiveVoucherPost>();
    for (const p of [...allNewPosts, ...memoryPosts]) {
      if (!byId.has(p.id)) byId.set(p.id, p);
    }
    memoryPosts = deduplicateVoucherPosts(Array.from(byId.values())).slice(0, 80);
    memoryFetchedAt = Date.now();
  } else if (!rateLimited && errors.length === 0) {
    memoryFetchedAt = Date.now();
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

/**
 * Public read query for `/ma-giam-gia` and `GET /api/live-vouchers`.
 * Reads fast from Supabase when synced; automatically refreshes live if DB table
 * hasn't been created yet or data is stale relative to the current sale window.
 */
export async function queryLiveVouchers(params?: {
  category?: "all" | LiveVoucherCategory;
  q?: string;
  limit?: number;
  forceRefresh?: boolean;
}): Promise<LiveVouchersQueryResult> {
  const now = Date.now();
  const isPeakWindow = isPeakVoucherBurstWindow(now);
  const freshnessTtlMs = isPeakWindow ? 4_000 : 10 * 60 * 1000;

  let posts: LiveVoucherPost[] = [];
  let source: "supabase" | "live" = "live";
  let updatedAtMs = memoryFetchedAt;

  // 1. Try Supabase first (unless forceRefresh requested)
  if (!params?.forceRefresh) {
    const db = await readPostsFromSupabase(80);
    if (db.dbAvailable && db.posts.length > 0) {
      posts = db.posts;
      updatedAtMs = db.latestSyncedAtMs || now;
      source = "supabase";
    }
  }

  // 2. If Supabase empty/unavailable or stale past TTL, run deduplicated live sync
  const isStale =
    params?.forceRefresh ||
    posts.length === 0 ||
    now - updatedAtMs > freshnessTtlMs;

  if (isStale) {
    const memoryFresh =
      !params?.forceRefresh &&
      memoryPosts.length > 0 &&
      now - memoryFetchedAt < freshnessTtlMs;

    if (memoryFresh) {
      posts = memoryPosts;
      updatedAtMs = memoryFetchedAt;
      source = "live";
    } else {
      try {
        if (!inFlightSync) {
          inFlightSync = syncTelegramVouchersOnce().finally(() => {
            inFlightSync = null;
          });
        }
        const synced = await inFlightSync;
        if (synced.dbAvailable && synced.upserted > 0) {
          const freshDb = await readPostsFromSupabase(80);
          if (freshDb.posts.length > 0) {
            posts = freshDb.posts;
            updatedAtMs = freshDb.latestSyncedAtMs || Date.now();
            source = "supabase";
          }
        }
        if (posts.length === 0 && memoryPosts.length > 0) {
          posts = memoryPosts;
          updatedAtMs = memoryFetchedAt || Date.now();
          source = "live";
        }
      } catch {
        if (posts.length === 0 && memoryPosts.length > 0) {
          posts = memoryPosts;
          updatedAtMs = memoryFetchedAt;
        }
      }
    }
  }

  const deduped = deduplicateVoucherPosts(posts);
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
  return {
    items: filtered.slice(0, limit),
    total: filtered.length,
    counts,
    isPeakWindow,
    source,
    updatedAt: new Date(updatedAtMs || now).toISOString(),
  };
}
