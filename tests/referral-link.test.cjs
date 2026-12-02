const { test } = require("node:test");
const assert = require("node:assert/strict");
const loadTs = require("./helpers/load-ts.cjs");

const links = loadTs({})("lib/referral/links.ts");
const antiFraud = loadTs({})("lib/referral/anti-fraud.ts");
const refRoute = loadTs({})("app/r/[code]/route.ts");

test("formatReferralCode and buildReferralLink generate clean short /r/CODE URLs", () => {
  const uid = "f773c1c7-1234-4abc-8def-0123456789ab";
  assert.equal(links.formatReferralCode(uid), "F773C1C7");
  assert.equal(
    links.buildReferralLink(uid, "https://www.dealhoan.com"),
    "https://dealhoan.com/r/F773C1C7"
  );
  assert.equal(
    links.buildReferralLink("u_f773c1c7", "https://www.dealhoan.com/"),
    "https://dealhoan.com/r/F773C1C7"
  );
  assert.equal(
    links.buildReferralLink(uid, "http://localhost:3000"),
    "http://localhost:3000/r/F773C1C7"
  );
});

test("normalizeRefCode extracts codes from clean codes, legacy codes, and full referral URLs", () => {
  assert.equal(antiFraud.normalizeRefCode("F773C1C7"), "F773C1C7");
  assert.equal(antiFraud.normalizeRefCode("u_f773c1c7"), "u_f773c1c7");
  assert.equal(
    antiFraud.normalizeRefCode("https://dealhoan.com/r/F773C1C7"),
    "F773C1C7"
  );
  assert.equal(
    antiFraud.normalizeRefCode("https://www.dealhoan.com/?ref=u_f773c1c7"),
    "u_f773c1c7"
  );
  assert.equal(
    antiFraud.normalizeRefCode("dealhoan.com/r/F773C1C7"),
    "F773C1C7"
  );
});

test("GET /r/[code] sets dh_ref cookie and redirects cleanly to /?ref=CODE", async () => {
  const req = {
    url: "https://www.dealhoan.com/r/F773C1C7",
    nextUrl: new URL("https://www.dealhoan.com/r/F773C1C7"),
    headers: new Headers({ "x-forwarded-proto": "https" }),
  };

  const res = await refRoute.GET(req, { params: Promise.resolve({ code: "F773C1C7" }) });
  assert.equal(res.status, 307);
  assert.equal(res.headers.get("location"), "https://www.dealhoan.com/?ref=F773C1C7");
  const setCookie = res.headers.get("set-cookie") || "";
  assert.match(setCookie, /dh_ref=F773C1C7/);
  assert.match(setCookie, /SameSite=lax/i);

  // Legacy u_xxxxxxxx format on /r/ also works
  const legacyRes = await refRoute.GET(req, { params: Promise.resolve({ code: "u_f773c1c7" }) });
  assert.equal(legacyRes.status, 307);
  assert.equal(legacyRes.headers.get("location"), "https://www.dealhoan.com/?ref=u_f773c1c7");

  // Invalid code redirects to homepage without setting a bogus cookie
  const badRes = await refRoute.GET(req, { params: Promise.resolve({ code: "not-a-code!!" }) });
  assert.equal(badRes.status, 307);
  assert.equal(badRes.headers.get("location"), "https://www.dealhoan.com/");
  assert.equal(badRes.headers.get("set-cookie"), null);
});
