const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const loadTs = require("./helpers/load-ts.cjs");

test("buildBalanceAvailableEmail renders cashback_approved and bonus_unlocked matching DealHoàn UI design", () => {
  const load = loadTs({
    "@supabase/supabase-js": { createClient: () => ({}) },
    nodemailer: { createTransport: () => ({ sendMail: async () => ({}) }) },
  });
  const { buildBalanceAvailableEmail } = load("lib/email/balance-available-notification.ts");

  const cashbackMail = buildBalanceAvailableEmail(
    {
      kind: "cashback_approved",
      userId: "11111111-1111-4111-8111-111111111111",
      userEmail: "minhanh@gmail.com",
      userName: "Minh <Anh>",
      creditedAmount: 32500,
      newAvailableBalance: 186000,
      platform: "Shopee",
      creditedAt: "2026-12-18T02:15:00.000Z",
    },
    "https://www.dealhoan.com"
  );

  assert.match(cashbackMail.subject, /\+32\.500đ/);
  assert.match(cashbackMail.html, /Tiền hoàn đã được duyệt/);
  assert.match(cashbackMail.html, /\+32\.500đ/);
  assert.match(cashbackMail.html, /Chào <strong[^>]*>Minh &lt;Anh&gt;<\/strong>,/);
  assert.match(cashbackMail.html, /đơn hàng Shopee vào số dư khả dụng/);
  assert.match(cashbackMail.html, /Chờ duyệt → Có thể rút/);
  assert.match(cashbackMail.html, /09:15 · 18\/12\/2026/);
  assert.match(cashbackMail.html, /Số dư khả dụng mới[\s\S]*186\.000đ/);
  assert.match(cashbackMail.html, /Xem ví hoàn tiền/);
  assert.match(cashbackMail.html, /https:\/\/www\.dealhoan\.com\/email\/hero-wallet\.png/);
  assert.match(cashbackMail.html, /https:\/\/www\.dealhoan\.com\/\?open=withdraw/);
  assert.match(cashbackMail.html, /0975 139 624/);

  const bonusMail = buildBalanceAvailableEmail(
    {
      kind: "bonus_unlocked",
      userId: "11111111-1111-4111-8111-111111111111",
      userEmail: "minhanh@gmail.com",
      userName: "Minh Anh",
      creditedAmount: 20000,
      newAvailableBalance: 206000,
      bonusRole: "referee",
      creditedAt: "2026-12-18T03:30:00.000Z",
    },
    "https://www.dealhoan.com"
  );

  assert.match(bonusMail.subject, /\+20\.000đ/);
  assert.match(bonusMail.html, /Đã mở khóa tiền thưởng/);
  assert.match(bonusMail.html, /\+20\.000đ/);
  assert.match(bonusMail.html, /quà chào mừng/);
  assert.match(bonusMail.html, /Đang khóa → Có thể rút/);
  assert.match(bonusMail.html, /10:30 · 18\/12\/2026/);
  assert.match(bonusMail.html, /Số dư khả dụng mới[\s\S]*206\.000đ/);
  assert.match(bonusMail.html, /https:\/\/www\.dealhoan\.com\/email\/hero-gift\.png/);
});

test("flushBalanceAvailableNotifications aggregates batch cashback orders, separates bonus unlock, and deduplicates retries", async () => {
  const prevPass = process.env.SMTP_PASS;
  const prevEnabled = process.env.EMAIL_NOTIFICATIONS_ENABLED;
  const sentMails = [];
  const auditInserts = [];

  try {
    process.env.SMTP_PASS = "testpass12345678";
    delete process.env.EMAIL_NOTIFICATIONS_ENABLED;

    const load = loadTs({
      "@supabase/supabase-js": { createClient: () => ({}) },
      nodemailer: {
        createTransport: () => ({
          sendMail: async (opts) => {
            sentMails.push(opts);
            return { messageId: `msg-${sentMails.length}` };
          },
          close: () => {},
        }),
      },
    });
    const { flushBalanceAvailableNotifications } = load("lib/email/balance-available-notification.ts");

    const uid = "11111111-1111-4111-8111-111111111111";
    const mockDb = {
      from: (table) => {
        if (table === "system_audit_logs") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  in: async (_col, keys) => ({
                    data: auditInserts
                      .filter((r) => keys.includes(r.target_id))
                      .map((r) => ({ target_id: r.target_id })),
                    error: null,
                  }),
                }),
              }),
            }),
            insert: async (row) => {
              auditInserts.push(row);
              return { error: null };
            },
          };
        }
        if (table === "user_wallets") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: { balance: 206000, bank_account_name: "NGUYEN MINH ANH" },
                  error: null,
                }),
              }),
            }),
          };
        }
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: null, error: null }),
            }),
          }),
        };
      },
      auth: {
        admin: {
          getUserById: async () => ({
            data: {
              user: {
                id: uid,
                email: "minhanh@gmail.com",
                user_metadata: { full_name: "Minh Anh" },
              },
            },
          }),
        },
      },
    };

    const batchEvents = [
      {
        kind: "cashback_approved",
        userId: uid,
        creditedAmount: 12500,
        platform: "Shopee",
        orderId: "ORD-1",
        dedupKey: "cashback:Shopee:ORD-1",
      },
      {
        kind: "cashback_approved",
        userId: uid,
        creditedAmount: 20000,
        platform: "Shopee",
        orderId: "ORD-2",
        dedupKey: "cashback:Shopee:ORD-2",
      },
      {
        kind: "bonus_unlocked",
        userId: uid,
        creditedAmount: 20000,
        referralId: "ref-1",
        bonusRole: "referee",
        dedupKey: "bonus_unlock:ref-1:referee",
      },
    ];

    const firstRes = await flushBalanceAvailableNotifications(batchEvents, { db: mockDb });
    assert.equal(firstRes.sent, 2, "Should aggregate 2 cashback orders into 1 email + send 1 bonus unlock email");
    assert.equal(firstRes.failed, 0);
    assert.equal(sentMails.length, 2);

    const cashbackSent = sentMails.find((m) => /Tiền hoàn đã được duyệt/.test(m.html));
    const bonusSent = sentMails.find((m) => /Đã mở khóa tiền thưởng/.test(m.html));
    assert.ok(cashbackSent, "Cashback approved email must be sent");
    assert.ok(bonusSent, "Bonus unlocked email must be sent");
    assert.match(cashbackSent.html, /\+32\.500đ/, "Batch cashback email must sum credited amounts");
    assert.match(cashbackSent.html, /2 đơn hàng Shopee/);
    assert.match(bonusSent.html, /\+20\.000đ/);

    // Replaying exact same events must be deduplicated cleanly
    const secondRes = await flushBalanceAvailableNotifications(batchEvents, { db: mockDb });
    assert.equal(secondRes.sent, 0, "Retried events must never send duplicate emails");
    assert.equal(secondRes.skipped, 3);
    assert.equal(sentMails.length, 2);
  } finally {
    if (prevPass === undefined) delete process.env.SMTP_PASS;
    else process.env.SMTP_PASS = prevPass;
    if (prevEnabled === undefined) delete process.env.EMAIL_NOTIFICATIONS_ENABLED;
    else process.env.EMAIL_NOTIFICATIONS_ENABLED = prevEnabled;
  }
});

test("recordCashbackOrder detects pending -> completed transition + auto-unlocked bonus, and skips retries", async () => {
  const uid = "11111111-1111-4111-8111-111111111111";
  let currentOrderStatus = "pending";
  let currentRefStatus = "locked";

  const mockDb = {
    from: (table) => {
      if (table === "cashback_orders") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: { status: currentOrderStatus }, error: null }),
              }),
            }),
          }),
        };
      }
      if (table === "referral_order_commissions") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: null, error: null }),
              }),
            }),
          }),
        };
      }
      if (table === "user_referrals") {
        return {
          select: () => ({
            eq: () => ({
              in: async () => ({
                data: currentRefStatus === "locked" ? [{ id: "ref-abc" }] : [],
                error: null,
              }),
            }),
            in: () => ({
              eq: async () => ({
                data:
                  currentRefStatus === "unlocked"
                    ? [
                        {
                          id: "ref-abc",
                          status: "unlocked",
                          referrer_id: "22222222-2222-4222-8222-222222222222",
                          referee_id: uid,
                          referrer_reward: 0,
                          referee_reward: 20000,
                          unlocked_at: "2026-12-18T03:30:00.000Z",
                        },
                      ]
                    : [],
                error: null,
              }),
            }),
          }),
        };
      }
      return {
        insert: async () => ({ error: null }),
      };
    },
    rpc: async (_fn, { p_order }) => {
      currentOrderStatus = p_order.status;
      if (p_order.status === "completed") {
        currentRefStatus = "unlocked";
      }
      return {
        data: {
          ...p_order,
          confirmed_at: "2026-12-18T02:15:00.000Z",
        },
        error: null,
      };
    },
  };

  const load = loadTs({
    "@/lib/supabase/service": { getSupabaseServiceClient: () => mockDb },
    "@/lib/deals/cashback-booster": { getBoosterSettingsSync: () => ({ safetyMarginPercent: 12 }) },
    "@supabase/supabase-js": { createClient: () => ({}) },
    nodemailer: { createTransport: () => ({ sendMail: async () => ({}) }) },
  });

  const { recordCashbackOrder } = load("lib/deals/cashback.ts");

  // 1. Transition pending -> completed (also auto-unlocks locked 20k welcome gift)
  const res1 = await recordCashbackOrder({
    orderId: "SPX-999",
    userId: uid,
    platform: "Shopee",
    commissionAmount: 50000,
    status: "completed",
    deferBalanceNotification: true,
  });

  assert.equal(res1.success, true);
  assert.equal(res1.balanceEvents.length, 2);
  assert.equal(res1.balanceEvents[0].kind, "cashback_approved");
  assert.equal(res1.balanceEvents[0].userId, uid);
  assert.equal(res1.balanceEvents[0].creditedAmount, 39160);
  assert.equal(res1.balanceEvents[1].kind, "bonus_unlocked");
  assert.equal(res1.balanceEvents[1].creditedAmount, 20000);

  // 2. Retry already-completed order -> 0 events
  const res2 = await recordCashbackOrder({
    orderId: "SPX-999",
    userId: uid,
    platform: "Shopee",
    commissionAmount: 50000,
    status: "completed",
    deferBalanceNotification: true,
  });
  assert.equal(res2.success, true);
  assert.equal(res2.balanceEvents.length, 0, "Already-completed order retry must not emit notification events");
});

test("All balance-transition API routes configure Node runtime and wire balance available notifications", () => {
  const routes = [
    "app/api/admin/orders/route.ts",
    "app/api/admin/referrals/route.ts",
    "app/api/admin/users/route.ts",
    "app/api/admin/shopee/sync/route.ts",
    "app/api/affiliate/webhook/route.ts",
    "app/api/wallet/route.ts",
  ];

  for (const relPath of routes) {
    const content = fs.readFileSync(path.join(process.cwd(), relPath), "utf-8");
    assert.match(content, /export const runtime = "nodejs"/, `${relPath} must use Node.js runtime`);
    assert.match(
      content,
      /flushBalanceAvailableNotifications/,
      `${relPath} must wire flushBalanceAvailableNotifications`
    );
    assert.match(content, /after\(/, `${relPath} must register after() for serverless safety`);
  }

  // Verify all required email PNG assets exist in public/email/
  const requiredAssets = [
    "deal-hoan-header.png",
    "hero-bg.png",
    "hero-wallet.png",
    "hero-gift.png",
    "hero-coins.png",
    "hero-admin-bell.png",
    "icon-wallet.png",
    "icon-check.png",
    "icon-clock.png",
    "icon-bank.png",
    "icon-card.png",
    "icon-hash.png",
    "icon-person.png",
    "icon-headset.png",
    "icon-shield-admin.png",
    "icon-shield-footer.png",
    "icon-arrow-white.png",
  ];
  for (const file of requiredAssets) {
    assert.equal(
      fs.existsSync(path.join(process.cwd(), "public", "email", file)),
      true,
      `Missing hosted email PNG asset: public/email/${file}`
    );
  }
});
