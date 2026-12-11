const { test } = require("node:test");
const assert = require("node:assert/strict");
const loadTs = require("./helpers/load-ts.cjs");

const mod = loadTs({})("lib/deals/public-withdrawals.ts");

test("formatPublicMaskedName masks Vietnamese names and bank names cleanly without exposing PII", () => {
  assert.equal(mod.formatPublicMaskedName("Nguyễn Văn An", "NGUYEN VAN AN", "an@gmail.com"), "Nguyễn *** An");
  assert.equal(mod.formatPublicMaskedName("", "NGUYEN THI HUONG", "huong@gmail.com"), "Nguyen *** Huong");
  assert.equal(mod.formatPublicMaskedName("Trung Quân", "", ""), "Trung Q.");
  assert.equal(mod.formatPublicMaskedName("", "TRAN MAI", ""), "Tran M.");
  assert.equal(mod.formatPublicMaskedName("", "", "minhanh99@gmail.com"), "mi***9");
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
