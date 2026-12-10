const { test } = require('node:test');
const assert = require('node:assert/strict');
const loadTs = require('./helpers/load-ts.cjs');

test('sanitizeBankNameForShare strips digits and account masks while keeping bank name', () => {
  const load = loadTs({});
  const { sanitizeBankNameForShare } = load('lib/share/share-card-content.ts');

  assert.equal(sanitizeBankNameForShare('Vietcombank (VCB)'), 'Vietcombank (VCB)');
  assert.equal(sanitizeBankNameForShare('MB Bank · •••• 6616'), 'MB Bank ·');
  assert.equal(sanitizeBankNameForShare('Techcombank 190384726101'), 'Techcombank');
  assert.equal(sanitizeBankNameForShare(''), 'Tài khoản ngân hàng');
});

test('buildShareTargetUrl attaches personal /r/CODE link for logged-in users and clean root for guests', () => {
  const load = loadTs({});
  const { buildShareTargetUrl } = load('lib/share/share-card-content.ts');

  const signedIn = buildShareTargetUrl({
    userId: 'f773c1c7-1111-2222-3333-444444444444',
    origin: 'https://www.dealhoan.com',
  });
  assert.equal(signedIn.url, 'https://dealhoan.com/r/F773C1C7');
  assert.equal(signedIn.displayUrl, 'dealhoan.com/r/F773C1C7');
  assert.equal(signedIn.refCode, 'F773C1C7');

  const guest = buildShareTargetUrl({
    userId: null,
    origin: 'https://www.dealhoan.com',
  });
  assert.equal(guest.url, 'https://dealhoan.com');
  assert.equal(guest.displayUrl, 'dealhoan.com');
  assert.equal(guest.refCode, null);
});

test('buildShareCaption creates natural Vietnamese copy with ref link and never exposes referrer 5% share', () => {
  const load = loadTs({});
  const { buildShareCaption } = load('lib/share/share-card-content.ts');

  const ctx = {
    userId: 'f773c1c7-1111-2222-3333-444444444444',
    origin: 'https://www.dealhoan.com',
    welcomeReward: 20000,
  };

  const cbCaption = buildShareCaption(
    {
      kind: 'cashback',
      platform: 'Shopee',
      productName: 'Tai nghe Bluetooth',
      orderValue: 500000,
      cashbackAmount: 42500,
      cashbackRate: 8.5,
      isEstimate: true,
    },
    ctx
  );
  assert.ok(cbCaption.includes('42.500đ'));
  assert.ok(cbCaption.includes('https://dealhoan.com/r/F773C1C7'));
  assert.ok(cbCaption.includes('20.000đ'));
  assert.ok(!cbCaption.includes('5%'), 'Public caption must never advertise sharer 5% commission');

  const wdCaption = buildShareCaption(
    {
      kind: 'withdrawal',
      amount: 150000,
      bankName: 'Vietcombank (VCB)',
      status: 'completed',
    },
    ctx
  );
  assert.ok(wdCaption.includes('150.000đ'));
  assert.ok(wdCaption.includes('https://dealhoan.com/r/F773C1C7'));

  const foodCaption = buildShareCaption(
    {
      kind: 'cashback',
      platform: 'ShopeeFood',
      productName: 'Trà Sữa Mixue',
      cashbackAmount: 0,
      cashbackRate: 6,
      isEstimate: true,
    },
    ctx
  );
  assert.ok(foodCaption.includes('ShopeeFood'));
  assert.ok(foodCaption.includes('6%'));
});

test('getSharerIncentiveNote hides 5% referrer share strictly for invited users', () => {
  const load = loadTs({});
  const { getSharerIncentiveNote } = load('lib/share/share-card-content.ts');

  const organic = getSharerIncentiveNote({
    userId: 'f773c1c7-1111-2222-3333-444444444444',
    isReferredUser: false,
    referrerSharePercent: 5,
  });
  assert.ok(organic.includes('5%'));

  const invited = getSharerIncentiveNote({
    userId: 'f773c1c7-1111-2222-3333-444444444444',
    isReferredUser: true,
    referrerSharePercent: 5,
  });
  assert.ok(!invited.includes('5%'), 'Invited users must not see referrer 5% commission text');
});
