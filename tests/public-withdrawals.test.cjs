const { test } = require("node:test");
const assert = require("node:assert/strict");
const loadTs = require("./helpers/load-ts.cjs");

const mod = loadTs({})("lib/deals/public-withdrawals.ts");

test("formatPublicMaskedName formats full Vietnamese names cleanly", () => {
  assert.equal(mod.formatPublicMaskedName("Nguyễn Văn An", "NGUYEN VAN AN", "an@gmail.com"), "Nguyễn Văn An");
  assert.equal(mod.formatPublicMaskedName("", "NGUYEN THI HUONG", "huong@gmail.com"), "Nguyen Thi Huong");
  assert.equal(mod.formatPublicMaskedName("Trung Quân", "", ""), "Trung Quân");
  assert.equal(mod.formatPublicMaskedName("", "TRAN MAI", ""), "Tran Mai");
  assert.equal(mod.formatPublicMaskedName("", "", "minhanh99@gmail.com"), "minhanh99");
  assert.equal(mod.formatPublicMaskedName("", "", ""), "Thành viên DealHoàn");
});

test("formatShortBankName strips bank codes and prefixes cleanly", () => {
  assert.equal(mod.formatShortBankName("MB Bank (MBB)"), "MB Bank");
  assert.equal(mod.formatShortBankName("Ngân hàng TMCP Ngoại thương (VCB)"), "Ngoại thương");
  assert.equal(mod.formatShortBankName("Vietcombank (VCB)"), "Vietcombank");
  assert.equal(mod.formatShortBankName("Techcombank"), "Techcombank");
  assert.equal(mod.formatShortBankName(""), "ngân hàng");
});

test("formatWithdrawalDateShort formats dd/MM in Asia/Ho_Chi_Minh timezone", () => {
  assert.equal(mod.formatWithdrawalDateShort("2026-11-03T16:14:00Z"), "03/11");
  // 2026-11-03T17:30:00Z is 00:30 on 04/11 in GMT+7
  assert.equal(mod.formatWithdrawalDateShort("2026-11-03T17:30:00Z"), "04/11");
  assert.equal(mod.formatWithdrawalDateShort("invalid-date"), "");
  assert.equal(mod.formatWithdrawalDateShort(null), "");
});

test("sortPublicWithdrawalsNewestFirst places most recently completed withdrawal first", () => {
  const sorted = mod.sortPublicWithdrawalsNewestFirst([
    { id: "w-old", displayName: "Old User", amount: 14000, completedAt: "2026-12-20T08:00:00Z" },
    { id: "w-newest", displayName: "New User", amount: 55000, completedAt: "2026-12-23T10:05:00Z" },
    { id: "w-mid", displayName: "Mid User", amount: 25000, completedAt: "2026-12-22T12:00:00Z" },
  ]);
  assert.deepEqual(
    Array.from(sorted.map((x) => x.id)),
    ["w-newest", "w-mid", "w-old"]
  );
});

test("getPublicCompletedWithdrawals orders by updated_at DESC then created_at DESC so newly approved users appear first", async () => {
  const orderCalls = [];
  const fakeRows = [
    // Created earlier, but approved MOST recently -> MUST appear first
    {
      id: "w-approved-now",
      user_id: "u-new",
      amount: 88000,
      bank_name: "Vietcombank (VCB)",
      bank_account_name: "TRAN VAN MOI",
      bank_account_no: "0011223344",
      status: "completed",
      created_at: "2026-12-20T05:00:00Z",
      updated_at: "2026-12-23T10:08:00Z",
    },
    // Created later than above, but approved earlier -> appears second
    {
      id: "w-approved-yesterday",
      user_id: "u-old",
      amount: 14000,
      bank_name: "MB Bank (MBB)",
      bank_account_name: "NGOC MINH",
      bank_account_no: "9988776655",
      status: "completed",
      created_at: "2026-12-21T05:00:00Z",
      updated_at: "2026-12-22T09:00:00Z",
    },
  ];

  const mockDb = {
    from(table) {
      assert.equal(table, "withdrawal_requests");
      const chain = {
        select() { return chain; },
        eq() { return chain; },
        order(col, opts) {
          orderCalls.push({ col, opts });
          return chain;
        },
        async limit() {
          return { data: fakeRows.slice().reverse(), error: null };
        },
      };
      return chain;
    },
    auth: {
      admin: {
        async getUserById(uid) {
          if (uid === "u-new") {
            return { data: { user: { email: "moi@gmail.com", user_metadata: { full_name: "Trần Văn Mới" } } }, error: null };
          }
          return { data: { user: { email: "minh@gmail.com", user_metadata: { full_name: "Ngoc Minh" } } }, error: null };
        },
      },
    },
  };

  let revalidatedTag = null;
  let revalidatedPath = null;
  const modMock = loadTs({
    "next/cache": {
      unstable_cache: (fn) => fn,
      revalidateTag: (tag) => { revalidatedTag = tag; },
      revalidatePath: (path) => { revalidatedPath = path; },
    },
    "@/lib/supabase/service": { getSupabaseServiceClient: () => mockDb },
    "@/lib/auth/admin": { isHqvTestWithdrawal: () => false },
  })("lib/deals/public-withdrawals.ts");

  const items = await modMock.getPublicCompletedWithdrawals(50);
  assert.equal(orderCalls[0].col, "updated_at");
  assert.equal(orderCalls[0].opts.ascending, false);
  assert.equal(orderCalls[1].col, "created_at");
  assert.equal(items.length, 2);
  assert.equal(items[0].id, "w-approved-now");
  assert.equal(items[0].displayName, "Trần Văn Mới");
  assert.equal(items[1].id, "w-approved-yesterday");

  modMock.invalidatePublicWithdrawalsCache();
  assert.equal(revalidatedTag, "public-withdrawals");
  assert.equal(revalidatedPath, "/");
});
