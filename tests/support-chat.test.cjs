const { test } = require("node:test");
const assert = require("node:assert/strict");
const loadTs = require("./helpers/load-ts.cjs");

const support = loadTs({})("lib/support/knowledge.ts");

test("loadSupportKnowledge loads customer-facing data/ai-knowledge.md without technical schema terms", () => {
  const md = support.loadSupportKnowledge();
  assert.ok(md.length > 500, "knowledge markdown should be populated");
  assert.match(md, /10\.000đ/);
  assert.match(md, /0975 139 624/);
  assert.doesNotMatch(md, /Supabase/i);
  assert.doesNotMatch(md, /user_wallets/i);
});

test("maskBankForSupport masks account numbers and keeps only last 4 digits", () => {
  assert.equal(support.maskBankForSupport("MB Bank", "0123456789"), "MB Bank (••••6789)");
  assert.equal(support.maskBankForSupport("Vietcombank", "9876 5432 10"), "Vietcombank (••••3210)");
  assert.equal(support.maskBankForSupport("Techcombank", ""), "Techcombank");
  assert.equal(support.maskBankForSupport("", "123456"), "••••3456");
  assert.equal(support.maskBankForSupport("", ""), null);
});

test("buildSupportSystemPrompt includes safety rules and authenticated user context without leaking raw account digits", () => {
  const knowledge = support.loadSupportKnowledge();
  const prompt = support.buildSupportSystemPrompt(knowledge, {
    authenticated: true,
    displayName: "Nguyễn An",
    balance: 45000,
    pendingBalance: 12000,
    lockedBalance: 20000,
    totalWithdrawn: 100000,
    bankSummary: support.maskBankForSupport("MB Bank", "190366669999"),
    orders: [
      {
        order_id: "SPX123456",
        platform: "Shopee",
        product_name: "Tai nghe Bluetooth",
        order_value: 250000,
        cashback_amount: 12000,
        status: "pending",
        ordered_at: "2026-12-10T08:00:00Z",
      },
    ],
    withdrawals: [
      {
        amount: 50000,
        bank_name: "MB Bank",
        status: "completed",
        created_at: "2026-12-09T08:00:00Z",
      },
    ],
    referralSettings: {
      enabled: true,
      referrerCommissionSharePercent: 5,
      refereeReward: 20000,
      refereeMinQualifyingCashback: 100000,
      expiryDays: 90,
    },
  });

  assert.match(prompt, /KHÔNG bao giờ nói quy tắc T\+15/);
  assert.match(prompt, /Nguyễn An/);
  assert.match(prompt, /45\.000đ/);
  assert.match(prompt, /SPX123456/);
  assert.match(prompt, /MB Bank \(••••9999\)/);
  assert.doesNotMatch(prompt, /190366669999/);

  const guestPrompt = support.buildSupportSystemPrompt(knowledge, { authenticated: false });
  assert.match(guestPrompt, /Khách chưa đăng nhập/);
});

test("ThinkTagStripper strips single-chunk and split-chunk reasoning tags safely", () => {
  const s1 = new support.ThinkTagStripper();
  const out1 = s1.push("<think>suy nghĩ nội bộ</think>\nXin chào bạn!") + s1.flush();
  assert.equal(out1, "Xin chào bạn!");

  const s2 = new support.ThinkTagStripper();
  const chunks = [
    "Lời chào ",
    "<thi",
    "nk>ẩn đoạn này ",
    "dài hơn nữa</thi",
    "nk>  Mức rút tối thiểu là 10.000đ.",
  ];
  let out2 = "";
  for (const c of chunks) out2 += s2.push(c);
  out2 += s2.flush();
  assert.equal(out2, "Lời chào Mức rút tối thiểu là 10.000đ.");
});

test("answerFromKnowledgeFallback answers core DealHoàn Q&A topics and quick prompts accurately", () => {
  const howToAns = support.answerFromKnowledgeFallback("Cách mua nhận hoàn tiền?");
  assert.match(howToAns, /4 bước/);
  assert.match(howToAns, /Đăng nhập Google/);

  const withdrawAns = support.answerFromKnowledgeFallback("Bao nhiêu tiền được rút?");
  assert.match(withdrawAns, /10\.000đ/);
  assert.match(withdrawAns, /50\.000\.000đ/);
  assert.match(withdrawAns, /bội số của 1\.000đ/);

  const pendingAns = support.answerFromKnowledgeFallback("Đơn chờ duyệt bao lâu, có phải T+15 không?");
  assert.match(pendingAns, /không có mốc T\+15/i);
  assert.match(pendingAns, /đối soát/i);

  const referralAns = support.answerFromKnowledgeFallback("Giới thiệu bạn bè nhận được gì?", {
    authenticated: false,
    referralSettings: {
      enabled: true,
      referrerCommissionSharePercent: 5,
      refereeReward: 20000,
      refereeMinQualifyingCashback: 100000,
      expiryDays: 90,
    },
  });
  assert.match(referralAns, /5% hoa hồng trọn đời/);
  assert.match(referralAns, /20\.000đ/);
  assert.match(referralAns, /100\.000đ/);

  const missingOrderAns = support.answerFromKnowledgeFallback("Mua rồi mà không thấy đơn đâu");
  assert.match(missingOrderAns, /24–48 giờ/);
  assert.match(missingOrderAns, /0975 139 624/);

  const guestWalletAns = support.answerFromKnowledgeFallback("Kiểm tra số dư ví của tôi", {
    authenticated: false,
  });
  assert.match(guestWalletAns, /chưa đăng nhập/i);

  const authedWalletAns = support.answerFromKnowledgeFallback("Kiểm tra số dư ví của tôi", {
    authenticated: true,
    balance: 35000,
    pendingBalance: 15000,
    lockedBalance: 20000,
    totalWithdrawn: 50000,
  });
  assert.match(authedWalletAns, /35\.000đ/);
  assert.match(authedWalletAns, /15\.000đ/);
  assert.match(authedWalletAns, /20\.000đ/);

  const emptyOrdersAns = support.answerFromKnowledgeFallback("kiểm tra đơn hàng", {
    authenticated: true,
    orders: [],
  });
  assert.match(emptyOrdersAns, /chưa có đơn hàng nào/i);
  assert.ok(emptyOrdersAns.length < 240, "empty order reply must stay concise");

  const hasOrdersAns = support.answerFromKnowledgeFallback("kiểm tra đơn hàng", {
    authenticated: true,
    orders: [
      {
        order_id: "SP999",
        platform: "Shopee",
        product_name: "Áo thun cotton",
        order_value: 150000,
        cashback_amount: 12000,
        status: "pending",
        ordered_at: "2026-12-19T10:00:00Z",
      },
    ],
  });
  assert.match(hasOrdersAns, /Áo thun cotton/);
  assert.match(hasOrdersAns, /12\.000đ/);
});
