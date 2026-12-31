const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const loadTs = require("./helpers/load-ts.cjs");

test("getVietnamReminderSlotKey yields distinct VN calendar date keys for Tue 20:00, Fri 20:00, and Sat 09:00 and cron SQL schedules all 3 slots", () => {
  const load = loadTs({
    "@supabase/supabase-js": { createClient: () => ({}) },
    nodemailer: { createTransport: () => ({ sendMail: async () => ({}) }) },
  });
  const { getVietnamWeekKey, getVietnamReminderSlotKey } = load("lib/email/weekly-balance-reminder.ts");

  // Backward-compatible weekly Saturday anchor
  assert.equal(getVietnamWeekKey(Date.parse("2026-12-12T02:00:00Z")), "2026-12-12");
  assert.equal(getVietnamWeekKey(Date.parse("2026-12-09T03:00:00Z")), "2026-12-12");
  assert.equal(getVietnamWeekKey(Date.parse("2026-12-13T01:00:00Z")), "2026-12-12");
  assert.equal(getVietnamWeekKey(Date.parse("2026-12-19T02:00:00Z")), "2026-12-19");

  // Per-day VN reminder slot keys: Tue 20:00, Fri 20:00, and Sat 09:00 in the same week are all distinct
  const tue20h = Date.parse("2026-12-08T13:00:00Z"); // Tue 20:00 VN
  const tue20hRetry = Date.parse("2026-12-08T13:15:00Z"); // Tue 20:15 VN (same slot -> deduped)
  const fri20h = Date.parse("2026-12-11T13:00:00Z"); // Fri 20:00 VN
  const sat09h = Date.parse("2026-12-12T02:00:00Z"); // Sat 09:00 VN
  assert.equal(getVietnamReminderSlotKey(tue20h), "2026-12-08");
  assert.equal(getVietnamReminderSlotKey(tue20hRetry), "2026-12-08");
  assert.equal(getVietnamReminderSlotKey(fri20h), "2026-12-11");
  assert.equal(getVietnamReminderSlotKey(sat09h), "2026-12-12");

  const sql = fs.readFileSync(
    path.join(process.cwd(), "supabase", "schema-weekly-balance-reminder.sql"),
    "utf-8"
  );
  assert.match(sql, /'0 2 \* \* 6'/, "pg_cron must schedule 02:00 UTC Saturday (= 09:00 VN Saturday)");
  assert.match(sql, /'0 13 \* \* 2,5'/, "pg_cron must schedule 13:00 UTC Tue & Fri (= 20:00 VN Tue & Fri)");
  assert.match(sql, /notify-withdrawable-balance/);
});

test("buildWeeklyBalanceReminderEmail escapes HTML, masks bank account, and links to /?open=withdraw", () => {
  const load = loadTs({
    "@supabase/supabase-js": { createClient: () => ({}) },
    nodemailer: { createTransport: () => ({ sendMail: async () => ({}) }) },
  });
  const { buildWeeklyBalanceReminderEmail, maskBankAccount } = load(
    "lib/email/weekly-balance-reminder.ts"
  );

  assert.equal(maskBankAccount("0123456789"), "******6789");
  assert.equal(maskBankAccount("1234"), "****");

  const mail = buildWeeklyBalanceReminderEmail(
    {
      userId: "u-1",
      email: "user@example.com",
      userName: "Huy <Admin>",
      balance: 45000,
      bankName: "MB Bank",
      bankAccountNo: "0123456789",
    },
    "https://www.dealhoan.com"
  );

  assert.match(mail.subject, /45\.000đ/);
  assert.match(mail.html, /Số dư có thể rút/);
  assert.match(mail.html, /Huy &lt;Admin&gt;/, "Must escape HTML in user name");
  assert.match(mail.html, /Ngân hàng nhận[\s\S]*MB Bank/, "Must render bank name row");
  assert.match(mail.html, /Số tài khoản[\s\S]*•••• 6789/, "Must render masked bank account row");
  assert.match(mail.html, /Rút tiền về ngân hàng/);
  assert.match(mail.html, /https:\/\/www\.dealhoan\.com\/\?open=withdraw/);
  assert.ok(!mail.html.includes("chờ duyệt"), "Must NOT display pending balance in HTML");
  assert.ok(!mail.text.includes("chờ duyệt"), "Must NOT display pending balance in plain text");
  assert.ok(!mail.html.includes("0123456789"), "Raw bank account number must never leak in HTML");
});

test("runWeeklyBalanceReminderJob sends only to >=10,000 VND users not yet notified this week, retries 465->587, and supports dryRun", async () => {
  const prevPass = process.env.SMTP_PASS;
  const prevEnabled = process.env.EMAIL_NOTIFICATIONS_ENABLED;
  const prevPort = process.env.SMTP_PORT;

  try {
    process.env.SMTP_PASS = "testpass12345678";
    process.env.SMTP_PORT = "465";
    delete process.env.EMAIL_NOTIFICATIONS_ENABLED;

    const load = loadTs({
      "@supabase/supabase-js": { createClient: () => ({}) },
      nodemailer: { createTransport: () => ({ sendMail: async () => ({}) }) },
    });
    const { runWeeklyBalanceReminderJob } = load("lib/email/weekly-balance-reminder.ts");

    const upsertedLogs = [];
    const mockDb = {
      from: (table) => {
        if (table === "user_wallets") {
          return {
            select: () => ({
              gte: (_col, minVal) => ({
                order: async () => ({
                  data: [
                    { user_id: "u-eligible-1", balance: 45000, pending_balance: 5000, bank_name: "MB", bank_account_no: "0011223344" },
                    { user_id: "u-eligible-2", balance: 10000, pending_balance: 0, bank_name: null, bank_account_no: null },
                    { user_id: "u-already-sent", balance: 80000, pending_balance: 0, bank_name: "VCB", bank_account_no: "99887766" },
                    { user_id: "u-no-email", balance: 25000, pending_balance: 0, bank_name: null, bank_account_no: null },
                    { user_id: "u-too-low", balance: 9500, pending_balance: 0, bank_name: null, bank_account_no: null },
                  ].filter((r) => r.balance >= minVal),
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === "weekly_balance_notifications") {
          return {
            select: () => ({
              eq: () => ({
                eq: async () => ({
                  data: [{ user_id: "u-already-sent" }],
                  error: null,
                }),
              }),
            }),
            upsert: async (row) => {
              upsertedLogs.push(row);
              return { error: null };
            },
          };
        }
        throw new Error(`Unexpected table ${table}`);
      },
      auth: {
        admin: {
          listUsers: async () => ({
            data: {
              users: [
                { id: "u-eligible-1", email: "alice@gmail.com", user_metadata: { full_name: "Alice" } },
                { id: "u-eligible-2", email: "bob@gmail.com", user_metadata: { full_name: "Bob" } },
                { id: "u-already-sent", email: "sent@gmail.com", user_metadata: { full_name: "Sent" } },
                { id: "u-no-email", email: "", user_metadata: {} },
              ],
            },
            error: null,
          }),
        },
      },
    };

    const saturdayMs = Date.parse("2026-12-12T02:00:00Z");

    // 1. Dry run sends 0 emails and previews 2 recipients
    let dryRunTransportCalled = false;
    const dryRes = await runWeeklyBalanceReminderJob({
      dryRun: true,
      nowMs: saturdayMs,
      delayMs: 0,
      dbClient: mockDb,
      transporterFactory: () => {
        dryRunTransportCalled = true;
        return { sendMail: async () => ({ messageId: "never" }) };
      },
    });
    assert.equal(dryRunTransportCalled, false, "dryRun must not create SMTP transporter");
    assert.equal(dryRes.success, true);
    assert.equal(dryRes.weekKey, "2026-12-12");
    assert.equal(dryRes.totalEligibleWallets, 4);
    assert.equal(dryRes.alreadySentCount, 1);
    assert.equal(dryRes.skippedNoEmailCount, 1);
    assert.equal(dryRes.attemptedCount, 2);
    assert.equal(dryRes.sentCount, 0);

    // 2. Live send falls back from port 465 timeout to 587 STARTTLS, sends to both eligible users, logs both, and closes transporters
    const sentTo = [];
    const createdPorts = [];
    const closedPorts = [];

    const liveRes = await runWeeklyBalanceReminderJob({
      dryRun: false,
      nowMs: saturdayMs,
      delayMs: 0,
      dbClient: mockDb,
      transporterFactory: (settings, portOverride) => {
        const port = portOverride ?? settings.smtpPort;
        createdPorts.push(port);
        return {
          sendMail: async (opts) => {
            if (port === 465) {
              const err = new Error("Connection timeout");
              err.code = "ETIMEDOUT";
              throw err;
            }
            sentTo.push({ to: opts.to, port });
            return { messageId: `msg-${sentTo.length}` };
          },
          close: () => closedPorts.push(port),
        };
      },
    });

    assert.equal(liveRes.success, true);
    assert.equal(liveRes.sentCount, 2);
    assert.equal(liveRes.failedCount, 0);
    assert.equal(liveRes.alreadySentCount, 1);
    assert.equal(liveRes.skippedNoEmailCount, 1);
    assert.deepEqual(
      sentTo.map((s) => s.to),
      ["alice@gmail.com", "bob@gmail.com"]
    );
    assert.deepEqual(createdPorts, [465, 587], "Must reuse single fallback 587 transporter across batch");
    assert.deepEqual(closedPorts, [465, 587], "All created transporters must be closed cleanly");
    assert.equal(upsertedLogs.length, 2);
    assert.equal(upsertedLogs[0].week_key, "2026-12-12");
    assert.equal(upsertedLogs[0].status, "sent");
  } finally {
    if (prevPass === undefined) delete process.env.SMTP_PASS;
    else process.env.SMTP_PASS = prevPass;
    if (prevEnabled === undefined) delete process.env.EMAIL_NOTIFICATIONS_ENABLED;
    else process.env.EMAIL_NOTIFICATIONS_ENABLED = prevEnabled;
    if (prevPort === undefined) delete process.env.SMTP_PORT;
    else process.env.SMTP_PORT = prevPort;
  }
});
