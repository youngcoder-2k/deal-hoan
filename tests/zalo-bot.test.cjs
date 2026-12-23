const { test } = require("node:test");
const assert = require("node:assert/strict");
const loadTs = require("./helpers/load-ts.cjs");

let savedRow = null;
const mockDb = {
  from(table) {
    assert.equal(table, "app_settings");
    return {
      select() {
        return {
          eq() {
            return {
              async maybeSingle() {
                if (!savedRow) return { data: null, error: null };
                return {
                  data: {
                    settings: savedRow,
                    updated_at: savedRow.updatedAt,
                    updated_by: savedRow.updatedBy,
                  },
                  error: null,
                };
              },
            };
          },
        };
      },
      async upsert(payload) {
        savedRow = payload.settings;
        return { error: null };
      },
    };
  },
};

const zalo = loadTs({
  "@/lib/supabase/service": { getSupabaseServiceClient: () => mockDb },
  "@/lib/deals/live-vouchers-store": {
    queryLiveVouchers: async () => ({
      items: [
        {
          id: "v-1",
          category: "voucher",
          title: "Mã ShopeeVIP giảm 50% tối đa 500K",
          codes: ["SVIP500"],
          links: [{ label: "Lưu mã", url: "https://s.shopee.vn/40izyLMPHV" }],
          postedAt: new Date().toISOString(),
        },
      ],
    }),
  },
  "@/lib/audit/logger": { logAuditEvent: async () => true },
})("lib/social/zalo-bot.ts");

test("normalizeZaloBotSettings & toPublicZaloBotSettings protect botToken and sanitize links", () => {
  const existing = zalo.normalizeZaloBotSettings({
    enabled: true,
    botToken: "123456:ZALO_SUPER_SECRET_9876",
    chatId: "group.abc_123",
    webhookSecret: "dhz_valid_secret_1234",
  });

  const updated = zalo.normalizeZaloBotSettings(
    {
      scheduleHours: [22, 8, 8, 99, -1],
      liveAlertCooldownMinutes: 3, // clamped to 10
      links: [
        { id: "ok", label: "ShopeeVIP", url: "https://s.shopee.vn/40izyLMPHV", enabled: true },
        { id: "bad", label: "XSS", url: "javascript:alert(1)", enabled: true },
        { id: "http", label: "Insecure", url: "http://example.com", enabled: true },
      ],
    },
    existing
  );

  assert.equal(updated.botToken, "123456:ZALO_SUPER_SECRET_9876");
  assert.deepEqual(Array.from(updated.scheduleHours), [8, 22]);
  assert.equal(updated.liveAlertCooldownMinutes, 10);
  assert.equal(updated.links.length, 1);

  const pub = zalo.toPublicZaloBotSettings(updated);
  assert.equal(pub.botToken, undefined);
  assert.equal(pub.hasBotToken, true);
  assert.equal(pub.tokenMasked, "123456••••9876");
});

test("shouldSendScheduledZaloDigest matches Vietnam hour and prevents duplicate sends in same slot", () => {
  const base = zalo.normalizeZaloBotSettings({
    enabled: true,
    botToken: "ZALO_TOK",
    chatId: "grp_999",
    scheduleHours: [8, 11, 22],
    lastSentSlotKey: null,
  });

  // 2026-12-23 08:20 VN = 2026-12-23T01:20:00Z
  const morningMs = Date.parse("2026-12-23T01:20:00Z");
  const r1 = zalo.shouldSendScheduledZaloDigest(base, morningMs);
  assert.equal(r1.shouldSend, true);
  assert.equal(r1.slotKey, "2026-12-23_08");

  const r2 = zalo.shouldSendScheduledZaloDigest(
    { ...base, lastSentSlotKey: "2026-12-23_08" },
    morningMs
  );
  assert.equal(r2.shouldSend, false);
  assert.equal(r2.reason, "already_sent_this_slot");

  // 10:20 VN -> outside schedule
  const offMs = Date.parse("2026-12-23T03:20:00Z");
  const r3 = zalo.shouldSendScheduledZaloDigest(base, offMs);
  assert.equal(r3.shouldSend, false);
  assert.equal(r3.reason, "outside_schedule_hour");
});

test("buildZaloScheduleMessage & buildZaloLiveAlertMessage format crisp notifications with links and codes", () => {
  const settings = zalo.normalizeZaloBotSettings({
    dealhoanUrl: "https://dealhoan.com/ma-giam-gia",
  });

  const morningMs = Date.parse("2026-12-23T01:20:00Z"); // 08:20 VN -> 9H
  const digest = zalo.buildZaloScheduleMessage(settings, {
    nowMs: morningMs,
    liveHighlights: [{ title: "Mã SVIP 50% tối đa 500K", codes: ["SVIP500"] }],
  });
  assert.match(digest, /9H SÁNG \(23\/12\)/);
  assert.match(digest, /SVIP500/);
  assert.match(digest, /https:\/\/s\.shopee\.vn\/4B2QAeLlwW/);
  assert.match(digest, /https:\/\/dealhoan\.com\/ma-giam-gia/);

  const liveMsg = zalo.buildZaloLiveAlertMessage(
    [
      {
        id: "tg-1",
        category: "back",
        title: "Back mã 20% tối đa 100K toàn sàn",
        codes: ["BACK20"],
        links: [{ label: "Lưu mã", cleanShopeeUrl: "https://shopee.vn/m/ma-giam-gia", isProduct: false }],
        postedAt: new Date(morningMs).toISOString(),
      },
    ],
    settings,
    { nowMs: morningMs }
  );
  assert.match(liveMsg, /08:20/);
  assert.match(liveMsg, /BACK20/);
  assert.match(liveMsg, /https:\/\/dealhoan\.com\/ma-giam-gia/);
});

test("extractZaloIncomingMessages handles single getUpdates object, array, and raw webhook payloads", () => {
  const fromGetUpdates = zalo.extractZaloIncomingMessages({
    ok: true,
    result: {
      event_name: "message.text.received",
      message: {
        date: 1750316131602,
        from: { id: "u1", display_name: "Huy" },
        chat: { id: "g_12345", chat_type: "GROUP" },
        text: "@Bot Deal Hoàn /ketnoi",
      },
    },
  });
  assert.equal(fromGetUpdates.length, 1);
  assert.equal(fromGetUpdates[0].chatId, "g_12345");
  assert.equal(fromGetUpdates[0].chatType, "GROUP");
  assert.equal(fromGetUpdates[0].senderName, "Huy");

  const fromRawWebhook = zalo.extractZaloIncomingMessages({
    event_name: "message.text.received",
    message: {
      date: 1750316131602,
      from: { id: "u2", display_name: "Lan" },
      chat: { id: "p_999", chat_type: "PRIVATE" },
      text: "xin chào",
    },
  });
  assert.equal(fromRawWebhook.length, 1);
  assert.equal(fromRawWebhook[0].chatId, "p_999");
  assert.equal(fromRawWebhook[0].chatType, "PRIVATE");
});

test("processZaloWebhookPayload validates secret header, auto-binds GROUP chat_id, and replies", async () => {
  savedRow = zalo.normalizeZaloBotSettings({
    enabled: true,
    botToken: "ZALO_TOKEN_ABC",
    botName: "Bot Deal Hoàn",
    chatId: "",
    webhookSecret: "dhz_secret_token_test_1234",
  });

  const sentCalls = [];
  const mockFetcher = async (url, init) => {
    sentCalls.push({ url, body: JSON.parse(init.body) });
    return {
      ok: true,
      status: 200,
      async json() {
        return { ok: true, result: { message_id: "m_ok_1" } };
      },
    };
  };

  // Wrong secret -> 401
  const bad = await zalo.processZaloWebhookPayload({
    payload: { event_name: "message.text.received" },
    secretHeader: "wrong_secret",
    fetcher: mockFetcher,
  });
  assert.equal(bad.ok, false);
  assert.equal(bad.status, 401);

  // Valid group mention -> auto-binds chatId and confirms in group
  const ok = await zalo.processZaloWebhookPayload({
    payload: {
      event_name: "message.text.received",
      message: {
        date: Date.now(),
        from: { id: "u1", display_name: "Huy" },
        chat: { id: "grp_dealhoan_01", chat_type: "GROUP" },
        text: "@Bot Deal Hoàn alo",
      },
    },
    secretHeader: "dhz_secret_token_test_1234",
    fetcher: mockFetcher,
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.autoBoundChatId, "grp_dealhoan_01");
  assert.equal(ok.replied, true);
  assert.equal(savedRow.chatId, "grp_dealhoan_01");
  assert.equal(sentCalls.length, 1);
  assert.match(sentCalls[0].url, /\/botZALO_TOKEN_ABC\/sendMessage$/);
  assert.equal(sentCalls[0].body.chat_id, "grp_dealhoan_01");
  assert.match(sentCalls[0].body.text, /Đã kết nối Bot Deal Hoàn/);
});

test("maybeSendLiveVoucherZaloAlert respects quiet hours, cooldown, and deduplicates alerted voucher IDs", async () => {
  const sentCalls = [];
  const mockFetcher = async (url, init) => {
    sentCalls.push({ url, body: JSON.parse(init.body) });
    return {
      ok: true,
      status: 200,
      async json() {
        return { ok: true, result: { message_id: "m_live_1" } };
      },
    };
  };

  // 12:05 VN = 05:05 UTC (awake window)
  const noonMs = Date.parse("2026-12-23T05:05:00Z");
  savedRow = zalo.normalizeZaloBotSettings({
    enabled: true,
    enableLiveAlerts: true,
    liveAlertCooldownMinutes: 30,
    botToken: "ZALO_LIVE_TOK",
    chatId: "grp_dealhoan_01",
    lastLiveAlertAt: null,
    lastSentAt: null,
    lastAlertedVoucherIds: [],
  });

  const sampleVouchers = [
    {
      id: "v_new_1",
      category: "back",
      title: "Back mã 50% tối đa 100K toàn sàn",
      codes: ["BACK50"],
      links: [{ label: "Lưu mã", url: "https://s.shopee.vn/4B2QAeLlwW" }],
      postedAt: new Date(noonMs - 60_000).toISOString(),
    },
  ];

  // Quiet hours (02:00 VN = 19:00 UTC previous day) -> skipped
  const quietMs = Date.parse("2026-12-22T19:00:00Z");
  const rQuiet = await zalo.maybeSendLiveVoucherZaloAlert(sampleVouchers, {
    nowMs: quietMs,
    fetcher: mockFetcher,
  });
  assert.equal(rQuiet.sent, false);
  assert.equal(rQuiet.reason, "quiet_hours");

  // Awake window -> sends once
  const r1 = await zalo.maybeSendLiveVoucherZaloAlert(sampleVouchers, {
    nowMs: noonMs,
    fetcher: mockFetcher,
  });
  assert.equal(r1.sent, true);
  assert.equal(r1.count, 1);
  assert.equal(sentCalls.length, 1);
  assert.match(sentCalls[0].body.text, /BACK50/);

  // 5 minutes later -> blocked by 30-min cooldown
  const r2 = await zalo.maybeSendLiveVoucherZaloAlert(
    [{ ...sampleVouchers[0], id: "v_new_2", postedAt: new Date(noonMs + 4 * 60_000).toISOString() }],
    { nowMs: noonMs + 5 * 60_000, fetcher: mockFetcher }
  );
  assert.equal(r2.sent, false);
  assert.equal(r2.reason, "cooldown_active");

  // 35 minutes later with SAME voucher ID -> deduped
  const r3 = await zalo.maybeSendLiveVoucherZaloAlert(
    [{ ...sampleVouchers[0], postedAt: new Date(noonMs + 34 * 60_000).toISOString() }],
    { nowMs: noonMs + 35 * 60_000, fetcher: mockFetcher }
  );
  assert.equal(r3.sent, false);
  assert.equal(r3.reason, "no_fresh_vouchers");
});
