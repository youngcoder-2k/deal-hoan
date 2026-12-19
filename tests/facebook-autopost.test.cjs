const { test } = require("node:test");
const assert = require("node:assert/strict");
const loadTs = require("./helpers/load-ts.cjs");

const fb = loadTs({
  "@/lib/supabase/service": { getSupabaseServiceClient: () => null },
  "@/lib/deals/live-vouchers-store": {
    queryLiveVouchers: async () => ({ items: [] }),
  },
  "@/lib/audit/logger": { logAuditEvent: async () => true },
})("lib/social/facebook-autopost.ts");

test("normalizeFacebookSettings & toPublicFacebookSettings protect accessToken and sanitize links", () => {
  const existing = fb.normalizeFacebookSettings({
    enabled: true,
    pageId: "123456789",
    pageName: "Deal Hoàn",
    accessToken: "EAA_SUPER_SECRET_TOKEN_9876",
    scheduleHours: [8, 22],
  });

  // Saving without re-entering accessToken preserves existing secret
  const updated = fb.normalizeFacebookSettings(
    {
      scheduleHours: [22, 8, 8, 99, -1],
      links: [
        { id: "ok", label: "ShopeeVIP", url: "https://s.shopee.vn/40izyLMPHV", enabled: true },
        { id: "bad", label: "XSS", url: "javascript:alert(1)", enabled: true },
        { id: "http", label: "Insecure", url: "http://example.com", enabled: true },
      ],
    },
    existing
  );

  assert.equal(updated.accessToken, "EAA_SUPER_SECRET_TOKEN_9876");
  assert.deepEqual(Array.from(updated.scheduleHours), [8, 22]);
  assert.equal(updated.links.length, 1);

  const pub = fb.toPublicFacebookSettings(updated);
  assert.equal(pub.accessToken, undefined);
  assert.equal(pub.hasAccessToken, true);
  assert.equal(pub.tokenMasked, "EAA_SU••••9876");
});

test("shouldTriggerScheduledPost matches Vietnam hour and prevents duplicate posts in same slot", () => {
  const base = fb.normalizeFacebookSettings({
    enabled: true,
    pageId: "123456",
    accessToken: "EAA_TOKEN",
    scheduleHours: [8, 22],
    lastPostedSlotKey: null,
  });

  // 2026-12-20 08:20 VN = 2026-12-20T01:20:00Z
  const morningMs = Date.parse("2026-12-20T01:20:00Z");
  const r1 = fb.shouldTriggerScheduledPost(base, morningMs);
  assert.equal(r1.shouldPost, true);
  assert.equal(r1.slotKey, "2026-12-20_08");

  // Already posted in same slot -> skip
  const r2 = fb.shouldTriggerScheduledPost({ ...base, lastPostedSlotKey: "2026-12-20_08" }, morningMs);
  assert.equal(r2.shouldPost, false);
  assert.equal(r2.reason, "already_posted_this_slot");

  // 10:20 VN (not in [8, 22]) -> skip
  const offHourMs = Date.parse("2026-12-20T03:20:00Z");
  const r3 = fb.shouldTriggerScheduledPost(base, offHourMs);
  assert.equal(r3.shouldPost, false);
  assert.equal(r3.reason, "outside_schedule_hour");
});

test("buildFacebookPostContent keeps caption URL-free in first_comment mode and embeds links in caption mode", () => {
  const settings = fb.normalizeFacebookSettings({
    linkPlacement: "first_comment",
    dealhoanUrl: "https://dealhoan.com/ma-giam-gia",
  });
  const nowMs = Date.parse("2026-12-20T01:20:00Z"); // 08:20 VN

  const commentMode = fb.buildFacebookPostContent(settings, {
    nowMs,
    liveHighlights: [{ title: "Mã SVIP 50% tối đa 500K", codes: ["SALE2012"] }],
  });
  assert.doesNotMatch(commentMode.caption, /https?:\/\//i, "first_comment mode must keep caption link-free");
  assert.match(commentMode.caption, /SALE2012/);
  assert.match(commentMode.firstComment, /https:\/\/s\.shopee\.vn\/4B2QAeLlwW/);
  assert.match(commentMode.firstComment, /https:\/\/dealhoan\.com\/ma-giam-gia/);

  const captionMode = fb.buildFacebookPostContent(
    { ...settings, linkPlacement: "caption" },
    { nowMs }
  );
  assert.match(captionMode.caption, /https:\/\/s\.shopee\.vn\/4B2QAeLlwW/);
  assert.equal(captionMode.firstComment, "");

  // 17:20 VN -> reports upcoming 18H slot accurately
  const pre18Ms = Date.parse("2026-12-20T10:20:00Z");
  const pre18 = fb.buildFacebookPostContent(settings, { nowMs: pre18Ms });
  assert.match(pre18.caption, /Sắp mở khung 18H/);

  // 22:20 VN on 20/12 -> targets 0H of 21/12 in both caption and first comment
  const nightMs = Date.parse("2026-12-20T15:20:00Z");
  const nightPost = fb.buildFacebookPostContent(settings, { nowMs: nightMs });
  assert.match(nightPost.caption, /21\/12/);
  assert.match(nightPost.firstComment, /21\/12/);
});

test("publishFacebookVoucherPost publishes multi-photo post and auto-posts first comment via Graph API", async () => {
  const calls = [];
  const mockFetcher = async (url, init) => {
    calls.push({ url, body: init?.body || "" });
    if (url.endsWith("/photos")) {
      return {
        ok: true,
        status: 200,
        async json() {
          return { id: `photo_${calls.length}` };
        },
      };
    }
    if (url.endsWith("/feed")) {
      return {
        ok: true,
        status: 200,
        async json() {
          return { id: "999_111222" };
        },
      };
    }
    if (url.endsWith("/999_111222/comments")) {
      return {
        ok: true,
        status: 200,
        async json() {
          return { id: "comment_555" };
        },
      };
    }
    throw new Error(`Unexpected Graph API call: ${url}`);
  };

  const settings = fb.normalizeFacebookSettings({
    enabled: true,
    pageId: "999",
    pageName: "Deal Hoàn",
    accessToken: "EAA_TEST",
    linkPlacement: "first_comment",
    includeLiveVouchers: false,
    imageUrls: [
      "https://cdn.example.com/voucher-1.png",
      "https://cdn.example.com/voucher-2.png",
    ],
  });

  const res = await fb.publishFacebookVoucherPost({
    settings,
    slotKey: "2026-12-20_08",
    actorType: "cron",
    fetcher: mockFetcher,
    nowMs: Date.parse("2026-12-20T01:20:00Z"),
  });

  assert.equal(res.success, true);
  assert.equal(res.postId, "999_111222");
  assert.equal(res.commentId, "comment_555");
  assert.equal(calls.length, 4); // 2 unpublished photos + 1 feed post + 1 first comment
  assert.match(calls[0].body, /published=false/);
  assert.match(calls[2].body, /attached_media/);
  assert.match(calls[3].url, /\/999_111222\/comments$/);
  assert.match(decodeURIComponent(calls[3].body), /https:\/\/s\.shopee\.vn\/4B2QAeLlwW/);
});
