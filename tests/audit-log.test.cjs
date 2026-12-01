const { test } = require("node:test");
const assert = require("node:assert/strict");
const loadTs = require("./helpers/load-ts.cjs");

test("logAuditEvent inserts sanitized payload, redacts secrets, and derives level/status safely", async () => {
  const inserted = [];
  const mockDb = {
    from: (table) => ({
      insert: async (payload) => {
        inserted.push({ table, payload });
        return { error: null };
      },
    }),
  };

  const { logAuditEvent } = loadTs({
    "@/lib/supabase/service": { getSupabaseServiceClient: () => mockDb },
  })("lib/audit/logger.ts");

  const ok = await logAuditEvent({
    category: "order_sync",
    action: "lazada_open_api_sync",
    actorType: "admin",
    actorId: "admin@dealhoan.com",
    targetType: "sync_batch",
    targetId: "Lazada",
    summary: "Đồng bộ Lazada thất bại",
    errorMessage: "Invalid Param:only support fetch single month data",
    metadata: {
      dateStart: "2026-10-31",
      apiKey: "secret-key-123",
      nested: { cookie: "abc", ok: true },
    },
  });

  assert.equal(ok, true);
  assert.equal(inserted.length, 1);
  assert.equal(inserted[0].table, "system_audit_logs");
  assert.equal(inserted[0].payload.level, "error");
  assert.equal(inserted[0].payload.status, "failed");
  assert.equal(inserted[0].payload.metadata.apiKey, "[REDACTED]");
  assert.equal(inserted[0].payload.metadata.nested.cookie, "[REDACTED]");
  assert.equal(inserted[0].payload.metadata.nested.ok, true);
});

test("logAuditEvent never throws when DB is missing or insert fails", async () => {
  const { logAuditEvent } = loadTs({
    "@/lib/supabase/service": {
      getSupabaseServiceClient: () => ({
        from: () => ({
          insert: async () => {
            throw new Error("DB connection timeout");
          },
        }),
      }),
    },
  })("lib/audit/logger.ts");

  const ok = await logAuditEvent({
    category: "system",
    action: "smoke_test",
    summary: "Kiểm tra fallback an toàn",
  });

  assert.equal(ok, false);
});

test("recordCashbackOrder forces cashback=0 on rejected orders and logs audit error on wallet underflow", async () => {
  const auditRows = [];
  const rpcCalls = [];
  const uid = "11111111-1111-4111-8111-111111111111";

  const mockDb = {
    from: (table) => ({
      insert: async (payload) => {
        auditRows.push({ table, payload });
        return { error: null };
      },
    }),
    rpc: async (_fn, { p_order }) => {
      rpcCalls.push(p_order);
      if (p_order.order_id === "ORD_UNDERFLOW") {
        return { data: null, error: { code: "P0001", message: "wallet_reconciliation_required" } };
      }
      return { data: { id: "uuid", ...p_order }, error: null };
    },
  };

  const { recordCashbackOrder } = loadTs({
    "@/lib/supabase/service": { getSupabaseServiceClient: () => mockDb },
    "@/lib/deals/cashback-booster": {
      getBoosterSettings: async () => ({ safetyMarginPercent: 12, userCashbackPercent: 88 }),
      getBoosterSettingsSync: () => ({ safetyMarginPercent: 12, userCashbackPercent: 88 }),
    },
  })("lib/deals/cashback.ts");

  // 1. Even if platform sends positive estimated commission on a cancelled order, cashback_amount MUST be 0
  const rejectedRes = await recordCashbackOrder({
    orderId: "ORD_CANCELLED_WITH_EST",
    userId: uid,
    platform: "TikTok Shop",
    commissionAmount: 29050,
    status: "rejected",
  });
  assert.equal(rejectedRes.success, true);
  assert.equal(rpcCalls[0].cashback_amount, 0);

  // 2. If user already withdrew before cancellation -> clear Vietnamese error + error audit log
  const underflowRes = await recordCashbackOrder({
    orderId: "ORD_UNDERFLOW",
    userId: uid,
    platform: "Shopee",
    commissionAmount: 0,
    status: "rejected",
    actorType: "admin",
    actorId: "admin@dealhoan.com",
  });
  assert.equal(underflowRes.success, false);
  assert.match(underflowRes.error, /không đủ số dư/);

  // Wait a microtask for fire-and-forget audit insert
  await new Promise((r) => setImmediate(r));
  assert.equal(auditRows.length, 1);
  assert.equal(auditRows[0].table, "system_audit_logs");
  assert.equal(auditRows[0].payload.action, "order_cancel_wallet_underflow");
  assert.equal(auditRows[0].payload.level, "error");
});
