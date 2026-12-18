const { test } = require("node:test");
const assert = require("node:assert/strict");
const loadTs = require("./helpers/load-ts.cjs");

const load = loadTs({});
const guard = load("lib/security/guard.ts");

const REAL_CHROME_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function makeCtx(overrides = {}) {
  return {
    pathname: "/",
    method: "GET",
    host: "dealhoan.com",
    origin: null,
    referer: null,
    userAgent: REAL_CHROME_UA,
    secFetchSite: "same-origin",
    secFetchMode: "navigate",
    secChUa: '"Google Chrome";v="131"',
    ip: "1.2.3.4",
    country: "VN",
    city: "Hanoi",
    ...overrides,
  };
}

test("blocks foreign Origin, cross-site Sec-Fetch-Site, and foreign Referer on API calls", () => {
  guard.resetRateLimitStoreForTest();

  const resOrigin = guard.evaluateRequestSecurity(
    makeCtx({
      pathname: "/api/flash-deals",
      origin: "https://clone-dealhoan.xyz",
      secFetchSite: "cross-site",
    })
  );
  assert.equal(resOrigin.blocked, true);
  assert.equal(resOrigin.status, 403);
  assert.equal(resOrigin.action, "foreign_origin_blocked");
  assert.equal(resOrigin.foreignHost, "clone-dealhoan.xyz");

  const resReferer = guard.evaluateRequestSecurity(
    makeCtx({
      pathname: "/api/deals/resolve",
      referer: "https://scraper-site.net/page",
      secFetchSite: null,
    })
  );
  assert.equal(resReferer.blocked, true);
  assert.equal(resReferer.status, 403);
  assert.equal(resReferer.action, "foreign_origin_blocked");
  assert.equal(resReferer.foreignHost, "scraper-site.net");

  const resFirstParty = guard.evaluateRequestSecurity(
    makeCtx({
      pathname: "/api/flash-deals",
      origin: "https://www.dealhoan.com",
      referer: "https://www.dealhoan.com/san-deal",
    })
  );
  assert.equal(resFirstParty.blocked, false);
});

test("blocks scrapers, headless drivers, REA CLI, curl, and empty UA while allowing real browsers and SEO bots", () => {
  guard.resetRateLimitStoreForTest();

  for (const badUa of [
    "curl/8.7.1",
    "python-requests/2.32.0",
    "Mozilla/5.0 HeadlessChrome/131.0.0.0",
    "HTTrack 3.49",
    "rea-agents/1.0",
    "",
  ]) {
    const res = guard.evaluateRequestSecurity(
      makeCtx({ pathname: "/api/live-vouchers", userAgent: badUa })
    );
    assert.equal(res.blocked, true, `Expected UA "${badUa}" to be blocked`);
    assert.equal(res.status, 403);
    assert.equal(res.action, "scraper_blocked");
  }

  for (const seoUa of [
    "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    "facebookexternalhit/1.1",
    "Zalo/24.10.01 (iPhone; iOS 18.0)",
  ]) {
    const res = guard.evaluateRequestSecurity(makeCtx({ pathname: "/", userAgent: seoUa }));
    assert.equal(res.blocked, false, `Expected SEO/social UA "${seoUa}" to be allowed on HTML`);
  }
});

test("blocks source-map and recon probe paths with 404 and triggers tripwire traps with 403", () => {
  for (const p of ["/_next/static/chunks/main.js.map", "/.env", "/.git/config", "/wp-login.php"]) {
    const res = guard.evaluateRequestSecurity(makeCtx({ pathname: p }));
    assert.equal(res.blocked, true, `Expected probe "${p}" to be blocked`);
    assert.equal(res.status, 404);
    assert.equal(res.action, "recon_probe_blocked");
  }

  for (const trap of [
    "/api/internal/affiliate-config",
    "/api/internal/export-commissions",
    "/api/private/secret",
    "/api/v1/commissions",
  ]) {
    const res = guard.evaluateRequestSecurity(
      makeCtx({ pathname: trap, origin: "https://probe-bot.xyz" })
    );
    assert.equal(res.blocked, true, `Expected tripwire "${trap}" to be blocked`);
    assert.equal(res.status, 403);
    assert.equal(res.action, "tripwire_triggered");
    assert.equal(res.level, "error");
    assert.equal(res.foreignHost, "probe-bot.xyz");
  }
});

test("enforces sliding-window rate limits per IP and route bucket", () => {
  guard.resetRateLimitStoreForTest();
  for (let i = 0; i < 15; i++) {
    const ok = guard.evaluateRequestSecurity(
      makeCtx({ pathname: "/api/support/chat", method: "POST", ip: "9.9.9.9" })
    );
    assert.equal(ok.blocked, false);
  }
  const blocked = guard.evaluateRequestSecurity(
    makeCtx({ pathname: "/api/support/chat", method: "POST", ip: "9.9.9.9" })
  );
  assert.equal(blocked.blocked, true);
  assert.equal(blocked.status, 429);
  assert.equal(blocked.action, "rate_limit_exceeded");
  assert.ok((blocked.retryAfterSec || 0) >= 1);
});

test("exempts cron, webhooks, security beacon, and auth redirects while logging unknown page referers", () => {
  guard.resetRateLimitStoreForTest();

  for (const p of [
    "/api/cron/sync-orders",
    "/api/affiliate/webhook",
    "/api/security/report",
    "/auth/callback",
  ]) {
    const res = guard.evaluateRequestSecurity(
      makeCtx({ pathname: p, userAgent: "vercel-cron/1.0", origin: "https://external.example" })
    );
    assert.equal(res.blocked, false, `Expected system route "${p}" to pass`);
  }

  const strangeRef = guard.evaluateRequestSecurity(
    makeCtx({ pathname: "/", referer: "https://suspicious-mirror.ru/deal" })
  );
  assert.equal(strangeRef.blocked, false);
  assert.equal(strangeRef.action, "foreign_referer_visit");
  assert.equal(strangeRef.foreignHost, "suspicious-mirror.ru");

  const googleRef = guard.evaluateRequestSecurity(
    makeCtx({ pathname: "/", referer: "https://www.google.com.vn/search?q=dealhoan" })
  );
  assert.equal(googleRef.blocked, false);
  assert.equal(googleRef.action, undefined);
});
