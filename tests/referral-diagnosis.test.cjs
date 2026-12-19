const { test } = require("node:test");
const assert = require("node:assert/strict");
const loadTs = require("./helpers/load-ts.cjs");

const diag = loadTs({})("lib/referral/diagnostics.ts");

test("isInAppBrowserUserAgent detects Zalo, Messenger, Facebook, TikTok WebViews vs real browsers", () => {
  assert.equal(
    diag.isInAppBrowserUserAgent(
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Zalo iOS/240201"
    ),
    true
  );
  assert.equal(
    diag.isInAppBrowserUserAgent(
      "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 [FBAN/MessengerForAndroid;FBAV/450.0]"
    ),
    true
  );
  assert.equal(
    diag.isInAppBrowserUserAgent(
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1"
    ),
    false
  );
  assert.equal(
    diag.isInAppBrowserUserAgent(
      "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Mobile Safari/537.36"
    ),
    false
  );
});

test("shouldStripRefFromUrl keeps ?ref= for guests and in-app WebViews so Safari/Chrome handoff preserves invite code", () => {
  // Guest inside Zalo WebView: MUST keep ?ref=
  assert.equal(
    diag.shouldStripRefFromUrl({
      isLoggedIn: false,
      isInAppBrowser: true,
      hasTerminalRefOutcome: false,
    }),
    false
  );

  // Guest in Safari before signing in: MUST keep ?ref=
  assert.equal(
    diag.shouldStripRefFromUrl({
      isLoggedIn: false,
      isInAppBrowser: false,
      hasTerminalRefOutcome: false,
    }),
    false
  );

  // Logged-in user in Safari with no pending ref: safe to tidy URL
  assert.equal(
    diag.shouldStripRefFromUrl({
      isLoggedIn: true,
      isInAppBrowser: false,
      hasTerminalRefOutcome: false,
    }),
    true
  );

  // Terminal outcome (ref_claimed=1 or ref_error=...): safe to tidy URL
  assert.equal(
    diag.shouldStripRefFromUrl({
      isLoggedIn: true,
      isInAppBrowser: true,
      hasTerminalRefOutcome: true,
    }),
    true
  );
});

test("buildUrlPreservingRef appends ?ref= cleanly without overwriting existing ref or breaking query params", () => {
  assert.equal(
    diag.buildUrlPreservingRef("https://www.dealhoan.com/", "F773C1C7"),
    "https://www.dealhoan.com/?ref=F773C1C7"
  );
  assert.equal(
    diag.buildUrlPreservingRef("https://www.dealhoan.com/san-deal?cat=tech", "F773C1C7"),
    "https://www.dealhoan.com/san-deal?cat=tech&ref=F773C1C7"
  );
  assert.equal(
    diag.buildUrlPreservingRef("https://www.dealhoan.com/?ref=EXISTING", "F773C1C7"),
    "https://www.dealhoan.com/?ref=EXISTING"
  );
  assert.equal(
    diag.buildUrlPreservingRef("https://www.dealhoan.com/", ""),
    "https://www.dealhoan.com/"
  );
});

test("buildReferralDiagnosis identifies locked 20k, iPhone fingerprint collision, old account, and Zalo WebView ref loss", () => {
  const now = new Date("2026-12-19T12:00:00Z");

  // Case 1: User already has 20k in locked_balance
  const alreadyHas = diag.buildReferralDiagnosis({
    userCreatedAt: "2026-12-19T10:00:00Z",
    maxAccountAgeDays: 1,
    refereeReward: 20000,
    wallet: { balance: 0, pending_balance: 0, locked_balance: 20000, total_withdrawn: 0 },
    ordersCount: 0,
    incomingReferral: {
      id: "ref-1",
      referrer_id: "u-a",
      referrerLabel: "Nguyễn A",
      ref_code: "u_aaaaaaaa",
      status: "locked",
      referee_reward: 20000,
      fraud_status: "clean",
      created_at: "2026-12-19T10:05:00Z",
    },
    deviceSignalsCount: 1,
    sameDeviceIdCollisions: [],
    sameFingerprintCollisions: [],
    recentClaimLogs: [],
    now,
  });
  assert.equal(alreadyHas[0].code, "already_credited_in_locked");
  assert.equal(alreadyHas[0].severity, "ok");

  // Case 2: iPhone fingerprint collision (different Device ID & different IP)
  const iphoneCollision = diag.buildReferralDiagnosis({
    userCreatedAt: "2026-12-19T10:00:00Z",
    maxAccountAgeDays: 1,
    refereeReward: 20000,
    wallet: { balance: 0, pending_balance: 0, locked_balance: 0, total_withdrawn: 0 },
    ordersCount: 0,
    incomingReferral: null,
    deviceSignalsCount: 1,
    sameDeviceIdCollisions: [],
    sameFingerprintCollisions: [
      { otherUserId: "u-other", otherLabel: "Thảo Hà", sameIp: false, source: "referral_history" },
    ],
    recentClaimLogs: [],
    now,
  });
  assert.equal(iphoneCollision[0].code, "iphone_fingerprint_collision");
  assert.equal(iphoneCollision[0].severity, "error");

  // Case 3: Account older than 1 day + had orders
  const oldAccount = diag.buildReferralDiagnosis({
    userCreatedAt: "2026-12-10T10:00:00Z",
    maxAccountAgeDays: 1,
    refereeReward: 20000,
    wallet: { balance: 0, pending_balance: 0, locked_balance: 0, total_withdrawn: 0 },
    ordersCount: 2,
    incomingReferral: null,
    deviceSignalsCount: 1,
    sameDeviceIdCollisions: [],
    sameFingerprintCollisions: [],
    recentClaimLogs: [],
    now,
  });
  assert.ok(oldAccount.some((x) => x.code === "account_too_old"));
  assert.ok(oldAccount.some((x) => x.code === "has_existing_orders"));

  // Case 4: Fresh account, 0 orders, 0 collisions, 0 referral -> Zalo/Messenger WebView ?ref= loss
  const webviewLoss = diag.buildReferralDiagnosis({
    userCreatedAt: "2026-12-19T11:30:00Z",
    maxAccountAgeDays: 1,
    refereeReward: 20000,
    wallet: { balance: 0, pending_balance: 0, locked_balance: 0, total_withdrawn: 0 },
    ordersCount: 0,
    incomingReferral: null,
    deviceSignalsCount: 1,
    sameDeviceIdCollisions: [],
    sameFingerprintCollisions: [],
    recentClaimLogs: [],
    now,
  });
  assert.equal(webviewLoss[0].code, "likely_webview_ref_lost");
});
