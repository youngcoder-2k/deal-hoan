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

test("pickNextFacebookImage rotates through uploaded images 1 per post", () => {
  const imageUrls = [
    "https://cdn.example.com/voucher-1.png",
    "https://cdn.example.com/voucher-2.png",
    "https://cdn.example.com/voucher-3.png",
  ];
  assert.equal(fb.pickNextFacebookImage({ imageUrls: [], history: [] }), null);
  assert.equal(fb.pickNextFacebookImage({ imageUrls, history: [] }), imageUrls[0]);
  assert.equal(
    fb.pickNextFacebookImage({
      imageUrls,
      history: [{ id: "1", status: "success", imageUrl: imageUrls[0] }],
    }),
    imageUrls[1]
  );
  assert.equal(
    fb.pickNextFacebookImage({
      imageUrls,
      history: [{ id: "2", status: "success", imageUrl: imageUrls[2] }],
    }),
    imageUrls[0]
  );
});

test("publishFacebookVoucherPost publishes 1 rotating photo and auto-posts first comment via Graph API", async () => {
  const calls = [];
  const mockFetcher = async (url, init) => {
    calls.push({ url, body: init?.body || "" });
    if (url.endsWith("/photos")) {
      return {
        ok: true,
        status: 200,
        async json() {
          return { id: "photo_1", post_id: "999_111222" };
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
    useLiveVoucherImage: false,
    imageUrls: [
      "https://cdn.example.com/voucher-1.png",
      "https://cdn.example.com/voucher-2.png",
      "https://cdn.example.com/voucher-3.png",
    ],
    history: [
      {
        id: "prev",
        slotKey: "2026-12-19_22",
        postId: "999_000111",
        permalinkUrl: "https://facebook.com/999_000111",
        captionPreview: "Bài trước",
        imageUrl: "https://cdn.example.com/voucher-1.png",
        postedAt: "2026-12-19T15:20:00Z",
        status: "success",
      },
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
  assert.equal(calls.length, 2); // 1 published photo + 1 first comment
  assert.match(calls[0].url, /\/999\/photos$/);
  assert.match(calls[0].body, /published=true/);
  assert.match(decodeURIComponent(calls[0].body), /voucher-2\.png/);
  assert.match(calls[1].url, /\/999_111222\/comments$/);
  assert.match(decodeURIComponent(calls[1].body), /https:\/\/s\.shopee\.vn\/4B2QAeLlwW/);
  assert.equal(res.updatedSettings.history[0].imageUrl, "https://cdn.example.com/voucher-2.png");
});

test("generateFacebookPostWithAi uses Gemini OpenAI endpoint, avoids recent openings, strips leaked URLs, and keeps exact affiliate links", async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = "test-gemini-key";
  try {
    let seenBody = null;
    const mockAiFetcher = async (url, init) => {
      assert.match(url, /generativelanguage\.googleapis\.com\/v1beta\/openai\/chat\/completions/);
      seenBody = JSON.parse(init.body);
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    caption:
                      "Chốt đơn sớm nha cả nhà! Sắp tới khung 18H rồi, tranh thủ lưu mã ShopeeVIP & FB/IG kẻo hết lượt. Link mình để ở bình luận đầu tiên nhé https://spam.example.com/bad",
                    commentIntro: "Mọi người bấm lưu mã ở đây nha (đừng quên dealhoan.com):",
                  }),
                },
              },
            ],
          };
        },
      };
    };

    const settings = fb.normalizeFacebookSettings({
      useAiCopy: true,
      linkPlacement: "first_comment",
      history: [
        {
          id: "h1",
          slotKey: "2026-12-20_08",
          postId: "1",
          permalinkUrl: "https://facebook.com/1",
          captionPreview: "LỊCH SĂN MÃ SHOPEE HÔM NAY 20/12",
          postedAt: "2026-12-20T01:20:00Z",
          status: "success",
        },
      ],
    });

    const res = await fb.generateFacebookPostWithAi(settings, {
      nowMs: Date.parse("2026-12-20T10:20:00Z"), // 17:20 VN -> 18H
      fetcher: mockAiFetcher,
    });

    assert.equal(res.generatedBy, "ai");
    assert.ok(seenBody.messages[1].content.includes("LỊCH SĂN MÃ SHOPEE HÔM NAY 20/12"));
    assert.doesNotMatch(res.caption, /https?:\/\//i, "AI leaked URL must be stripped from caption");
    assert.doesNotMatch(res.firstComment, /spam\.example\.com/i);
    assert.match(res.firstComment, /https:\/\/s\.shopee\.vn\/4B2QAeLlwW/);
    assert.match(res.firstComment, /https:\/\/dealhoan\.com\/ma-giam-gia/);

    // When AI fails with HTTP 429, falls back cleanly to a template avoiding history[0]
    const failingAi = async () => ({ ok: false, status: 429, async json() { return {}; } });
    const fbRes = await fb.generateFacebookPostWithAi(
      {
        ...settings,
        history: [
          {
            id: "h2",
            slotKey: "2026-12-20_08",
            postId: "2",
            permalinkUrl: "https://facebook.com/2",
            captionPreview: "🔥 LỊCH SĂN MÃ SHOPEE HÔM NAY 20/12 — GIẢM 30% – 50%!",
            postedAt: "2026-12-20T01:20:00Z",
            status: "success",
          },
        ],
      },
      {
        nowMs: Date.parse("2026-12-20T01:20:00Z"),
        fetcher: failingAi,
        rng: () => 0,
      }
    );
    assert.equal(fbRes.generatedBy, "template");
    assert.ok(!fbRes.caption.startsWith("🔥 LỊCH SĂN MÃ SHOPEE HÔM NAY 20/12"));
    assert.match(fbRes.firstComment, /https:\/\/s\.shopee\.vn\/4B2QAeLlwW/);
  } finally {
    if (prevKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevKey;
  }
});

test("publishFacebookVoucherPost prioritizes synced live voucher image via multipart upload and skips already-posted image", async () => {
  const fbWithLive = loadTs({
    "@/lib/supabase/service": { getSupabaseServiceClient: () => null },
    "@/lib/deals/live-vouchers-store": {
      queryLiveVouchers: async () => ({
        items: [
          {
            id: "tg-old-img",
            category: "voucher",
            title: "Mã ShopeeVIP 50% tối đa 500K",
            codes: ["SVIP500"],
            imageUrl: "https://cdn4.telesco.pe/file/already-used.jpg",
          },
          {
            id: "tg-fresh-img",
            category: "back",
            title: "Back mã toàn sàn 20% tối đa 100K",
            codes: ["BACK100"],
            imageUrl: "https://cdn4.telesco.pe/file/fresh-voucher.jpg",
          },
        ],
      }),
    },
    "@/lib/audit/logger": { logAuditEvent: async () => true },
  })("lib/social/facebook-autopost.ts");

  const calls = [];
  const mockFetcher = async (url, init) => {
    calls.push({ url, body: init?.body });
    if (url === "https://cdn4.telesco.pe/file/fresh-voucher.jpg") {
      return {
        ok: true,
        status: 200,
        headers: new Headers({ "content-type": "image/jpeg" }),
        async arrayBuffer() {
          return new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]).buffer;
        },
      };
    }
    if (url.endsWith("/999/photos")) {
      assert.ok(init.body instanceof FormData, "Telegram CDN voucher photo must upload as multipart FormData");
      assert.ok(init.body.get("source") instanceof Blob);
      assert.match(String(init.body.get("caption")), /SVIP500/);
      assert.match(String(init.body.get("caption")), /BACK100/);
      return {
        ok: true,
        status: 200,
        async json() {
          return { id: "ph_live", post_id: "999_777888" };
        },
      };
    }
    if (url.endsWith("/999_777888/comments")) {
      return {
        ok: true,
        status: 200,
        async json() {
          return { id: "cmt_777" };
        },
      };
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const settings = fbWithLive.normalizeFacebookSettings({
    enabled: true,
    pageId: "999",
    pageName: "Deal Hoàn",
    accessToken: "EAA_TEST",
    useAiCopy: false,
    includeLiveVouchers: true,
    useLiveVoucherImage: true,
    imageUrls: ["https://cdn.example.com/static-fallback.png"],
    history: [
      {
        id: "prev",
        slotKey: "2026-12-23_08",
        postId: "999_111",
        permalinkUrl: "https://facebook.com/999_111",
        captionPreview: "Bài cũ",
        imageUrl: "https://cdn4.telesco.pe/file/already-used.jpg",
        postedAt: "2026-12-23T01:20:00Z",
        status: "success",
      },
    ],
  });

  const res = await fbWithLive.publishFacebookVoucherPost({
    settings,
    slotKey: "2026-12-23_11",
    actorType: "cron",
    fetcher: mockFetcher,
    nowMs: Date.parse("2026-12-23T04:20:00Z"),
  });

  assert.equal(res.success, true);
  assert.equal(res.postId, "999_777888");
  assert.equal(res.imageUrl, "https://cdn4.telesco.pe/file/fresh-voucher.jpg");
  assert.equal(res.updatedSettings.history[0].imageUrl, "https://cdn4.telesco.pe/file/fresh-voucher.jpg");
  assert.equal(calls.length, 3); // 1 GET fresh image + 1 POST multipart /photos + 1 POST /comments
});

test("make_webhook mode protects webhookUrl, triggers cron without Graph token, and posts JSON payload to Make", async () => {
  const settings = fb.normalizeFacebookSettings({
    enabled: true,
    publishMode: "make_webhook",
    webhookUrl: "https://hook.eu2.make.com/abc123secret9876",
    pageId: "999888",
    pageName: "Deal Hoàn",
    scheduleHours: [8, 22],
    linkPlacement: "first_comment",
    includeLiveVouchers: false,
    useLiveVoucherImage: false,
    useAiCopy: false,
    imageUrls: ["https://cdn.example.com/voucher-1.png"],
  });

  // Public serialization hides raw webhookUrl and exposes masked form
  const pub = fb.toPublicFacebookSettings(settings);
  assert.equal(pub.webhookUrl, undefined);
  assert.equal(pub.hasWebhookUrl, true);
  assert.equal(pub.webhookUrlMasked, "https://hook.eu2.make.com/••••9876");

  // Re-saving without re-typing webhookUrl preserves stored URL
  const preserved = fb.normalizeFacebookSettings({ enabled: true }, settings);
  assert.equal(preserved.webhookUrl, "https://hook.eu2.make.com/abc123secret9876");

  // Cron trigger succeeds even without accessToken
  const morningMs = Date.parse("2026-12-28T01:20:00Z"); // 08:20 VN
  const trigger = fb.shouldTriggerScheduledPost(settings, morningMs);
  assert.equal(trigger.shouldPost, true);

  // Publishing sends structured JSON payload and handles Make's default plain-text "Accepted" response
  let seenCall = null;
  const mockWebhookFetcher = async (url, init) => {
    seenCall = { url, method: init?.method, body: JSON.parse(init?.body || "{}") };
    return {
      ok: true,
      status: 200,
      async text() {
        return "Accepted";
      },
    };
  };

  const res = await fb.publishFacebookVoucherPost({
    settings,
    slotKey: "2026-12-28_08",
    actorType: "cron",
    fetcher: mockWebhookFetcher,
    nowMs: morningMs,
  });

  assert.equal(res.success, true);
  assert.equal(seenCall.url, "https://hook.eu2.make.com/abc123secret9876");
  assert.equal(seenCall.method, "POST");
  assert.equal(seenCall.body.source, "dealhoan");
  assert.equal(seenCall.body.hasImage, true);
  assert.equal(seenCall.body.imageUrl, "https://cdn.example.com/voucher-1.png");
  assert.equal(seenCall.body.hasFirstComment, true);
  assert.match(seenCall.body.firstComment, /https:\/\/s\.shopee\.vn\/4B2QAeLlwW/);
  assert.doesNotMatch(seenCall.body.caption, /https?:\/\//i);
  assert.equal(res.permalinkUrl, "https://www.facebook.com/999888");
  assert.equal(res.updatedSettings.lastPostedSlotKey, "2026-12-28_08");

  // Also supports optional JSON response from Make's Webhook Response module
  const jsonRes = await fb.publishFacebookVoucherPost({
    settings,
    slotKey: "2026-12-28_22",
    actorType: "admin",
    fetcher: async () => ({
      ok: true,
      status: 200,
      async text() {
        return JSON.stringify({ postId: "999888_445566", commentId: "cmt_99" });
      },
    }),
    nowMs: morningMs,
  });
  assert.equal(jsonRes.success, true);
  assert.equal(jsonRes.postId, "999888_445566");
  assert.equal(jsonRes.commentId, "cmt_99");
  assert.equal(jsonRes.permalinkUrl, "https://www.facebook.com/999888_445566");
});
