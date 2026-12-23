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

test("HMAC /go token signs, verifies, and rejects tampered or expired payloads", () => {
  const goToken = load("lib/security/go-token.ts");
  const token = goToken.signGoToken({
    url: "https://shopee.vn/product/12345/67890",
    subId: "dh1234567890abcdef",
    productName: "Tai nghe test",
    ttlSec: 3600,
  });

  const verified = goToken.verifyGoToken(token);
  assert.ok(verified);
  assert.equal(verified.u, "https://shopee.vn/product/12345/67890");
  assert.equal(verified.sub, "dh1234567890abcdef");
  assert.equal(verified.n, "Tai nghe test");

  // Tampering signature must fail
  const [payloadB64, sigB64] = token.split(".");
  const tamperedSig = `${payloadB64}.${sigB64.slice(0, -2)}AA`;
  assert.equal(goToken.verifyGoToken(tamperedSig), null);

  // Tampering payload to an evil host must fail
  const forgedPayload = Buffer.from(
    JSON.stringify({ u: "https://evil.example/phish", exp: Math.floor(Date.now() / 1000) + 3600 })
  ).toString("base64url");
  assert.equal(goToken.verifyGoToken(`${forgedPayload}.${sigB64}`), null);

  // Expired token must fail
  const expiredToken = goToken.signGoToken({
    url: "https://shopee.vn/product/12345/67890",
    ttlSec: 60,
  });
  assert.equal(goToken.verifyGoToken(expiredToken, Math.floor(Date.now() / 1000) + 9999), null);

  // buildSignedGoPath / buildSignedGoUrl produce valid /go?t=... links
  const path = goToken.buildSignedGoPath({ url: "https://shopee.vn/product/12345/67890" });
  assert.match(path, /^\/go\?t=/);
  const fullUrl = goToken.buildSignedGoUrl("https://www.dealhoan.com", {
    url: "https://shopee.vn/product/12345/67890",
    subId: "dh12345",
  });
  assert.match(fullUrl, /^https:\/\/www\.dealhoan\.com\/go\?t=/);
});

test("resolve-cache normalizes marketplace URLs across query spam and respects TTL", () => {
  const resolveCache = load("lib/deals/resolve-cache.ts");
  resolveCache.resetResolveCacheForTest();

  const k1 = resolveCache.extractResolveCacheKey(
    "https://shopee.vn/Ten-San-Pham-i.123456.78901234?sp_atk=aaa&xptdk=bbb&rand=1"
  );
  const k2 = resolveCache.extractResolveCacheKey(
    "https://shopee.vn/product/123456/78901234?utm_source=scraper&rand=999"
  );
  const k3 = resolveCache.extractResolveCacheKey(
    "https://shopee.vn/opaanlp/123456/78901234?foo=bar"
  );
  assert.equal(k1, "shopee:123456:78901234");
  assert.equal(k2, k1);
  assert.equal(k3, k1);

  assert.equal(
    resolveCache.extractResolveCacheKey("https://www.lazada.vn/products/abc-i99887766-s123.html?foo=1"),
    "lazada:99887766"
  );
  assert.equal(
    resolveCache.extractResolveCacheKey("https://shop.tiktok.com/view/product/1736270422342206747?utm=1"),
    "tiktok:1736270422342206747"
  );
  assert.equal(
    resolveCache.extractResolveCacheKey("https://shopeefood.vn/now-food/shop/1170300?utm=abc"),
    "shopeefood:r:1170300"
  );

  const now = 1_700_000_000_000;
  resolveCache.setCachedResolvedProduct(
    [k1],
    {
      name: "Sản phẩm cache",
      imageUrl: "https://example.com/a.jpg",
      price: 100000,
      originalPrice: 150000,
      rawCommission: 5000,
      rawCashbackRate: 5,
      hasRealCommission: true,
      platform: "Shopee",
      seller: "Shop A",
      isVerifiedPrice: true,
      priceType: "exact",
      isExactCashback: true,
      canonicalUrl: "https://shopee.vn/product/123456/78901234",
      isShopeeFood: false,
      isShopee: true,
      isTikTok: false,
    },
    120_000,
    now
  );

  assert.equal(resolveCache.getCachedResolvedProduct([k2], now + 30_000)?.name, "Sản phẩm cache");
  assert.equal(resolveCache.getCachedResolvedProduct([k2], now + 121_000), null);
});

test("client components and affiliate.ts never expose NEXT_PUBLIC_SHOPEE_AFFILIATE_ID or direct an_redir builders", () => {
  const fs = require("node:fs");
  const affiliateSrc = fs.readFileSync("lib/deals/affiliate.ts", "utf8");
  assert.ok(!affiliateSrc.includes("NEXT_PUBLIC_SHOPEE_AFFILIATE_ID"));

  for (const clientFile of [
    "app/home-client.tsx",
    "app/san-deal/san-deal-client.tsx",
    "app/ma-giam-gia/ma-giam-gia-client.tsx",
  ]) {
    const src = fs.readFileSync(clientFile, "utf8");
    assert.ok(!src.includes("17333200656"), `${clientFile} must not embed affiliate ID`);
    assert.ok(!src.includes("DEFAULT_SHOPEE_AFFILIATE_ID"), `${clientFile} must not import affiliate ID`);
    assert.ok(!src.includes("buildShopeeAffiliateUrl"), `${clientFile} must not build an_redir on client`);
  }
});

test("POST /api/wallet/withdraw enforces bank destination lock, rapid duplicate guard, daily limit, and shared-bank guard", async () => {
  function makeWithdrawRoute({
    wallet,
    recentWithdrawals = [],
    sharedWalletUserIds = [],
    sharedWithdrawalUserIds = [],
  }) {
    const recordedEvents = [];
    const makeQueryChain = (tableName) => {
      const filters = {};
      const chain = {
        select: () => chain,
        eq: (k, v) => {
          filters[k] = v;
          return chain;
        },
        neq: (k, v) => {
          filters[`neq_${k}`] = v;
          return chain;
        },
        gte: () => chain,
        order: () => chain,
        limit: () => chain,
        maybeSingle: async () => {
          if (tableName === "user_wallets") return { data: wallet, error: null };
          return { data: null, error: null };
        },
        then: (resolve) => {
          if (tableName === "withdrawal_requests") {
            if (filters.bank_account_no) {
              return resolve({
                data: sharedWithdrawalUserIds.map((u) => ({ user_id: u })),
                error: null,
              });
            }
            return resolve({ data: recentWithdrawals, error: null });
          }
          if (tableName === "user_wallets" && filters.bank_account_no) {
            return resolve({
              data: sharedWalletUserIds.map((u) => ({ user_id: u })),
              error: null,
            });
          }
          return resolve({ data: [], error: null });
        },
      };
      return chain;
    };

    const fakeDb = {
      from: (table) => makeQueryChain(table),
      rpc: async () => ({
        data: { success: true, request: { id: "w_ok", created_at: new Date().toISOString() }, new_balance: 50000 },
        error: null,
      }),
    };

    const mod = loadTs({
      "@/lib/supabase/server": {
        createSupabaseServerClient: async () => ({
          auth: {
            getUser: async () => ({
              data: { user: { id: "user-1111-2222", email: "user@test.local", user_metadata: {} } },
              error: null,
            }),
          },
          ...fakeDb,
        }),
      },
      "@/lib/auth/admin": {
        getSupabaseAdminClient: () => fakeDb,
      },
      "@/lib/security/telemetry": {
        recordSecurityEvent: async (ev) => {
          recordedEvents.push(ev);
          return true;
        },
      },
      "@/lib/email/withdrawal-notification": {
        sendWithdrawalAlertToAdmins: async () => null,
        awaitEmailWithinBudget: async () => null,
      },
      "@/lib/referral/service": {
        appendWalletLedgerFallback: async () => {},
      },
    })("app/api/wallet/withdraw/route.ts");

    return { POST: mod.POST, recordedEvents };
  }

  const baseWallet = {
    user_id: "user-1111-2222",
    balance: 200000,
    bank_name: "Vietcombank",
    bank_account_no: "0011223344",
    bank_account_name: "NGUYEN VAN A",
  };

  const makeReq = (body) =>
    new Request("https://www.dealhoan.com/api/wallet/withdraw", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "5.6.7.8" },
      body: JSON.stringify(body),
    });

  // 1. Bank override attempt rejected (400)
  const overrideCtx = makeWithdrawRoute({ wallet: baseWallet });
  const overrideRes = await overrideCtx.POST(
    makeReq({ amount: 50000, bank_account_no: "9999888877" })
  );
  assert.equal(overrideRes.status, 400);
  assert.equal(overrideCtx.recordedEvents[0]?.details?.signal, "bank_account_override_attempt");

  // 2. Rapid duplicate within 15s rejected (409)
  const dupCtx = makeWithdrawRoute({
    wallet: baseWallet,
    recentWithdrawals: [
      { id: "w_dup", amount: 50000, status: "pending", created_at: new Date().toISOString() },
    ],
  });
  const dupRes = await dupCtx.POST(makeReq({ amount: 50000 }));
  assert.equal(dupRes.status, 409);

  // 3. Daily count limit (3 requests / 24h) rejected (429)
  const oldIso = new Date(Date.now() - 60_000).toISOString();
  const limitCtx = makeWithdrawRoute({
    wallet: baseWallet,
    recentWithdrawals: [
      { id: "w1", amount: 20000, status: "approved", created_at: oldIso },
      { id: "w2", amount: 20000, status: "approved", created_at: oldIso },
      { id: "w3", amount: 20000, status: "pending", created_at: oldIso },
    ],
  });
  const limitRes = await limitCtx.POST(makeReq({ amount: 50000 }));
  assert.equal(limitRes.status, 429);
  assert.equal(limitCtx.recordedEvents[0]?.action, "withdraw_limit_exceeded");

  // 4. Shared bank account across >= 3 accounts blocked (403)
  const sharedCtx = makeWithdrawRoute({
    wallet: baseWallet,
    sharedWalletUserIds: ["other-u-1", "other-u-2"],
  });
  const sharedRes = await sharedCtx.POST(makeReq({ amount: 50000 }));
  assert.equal(sharedRes.status, 403);
  assert.equal(sharedCtx.recordedEvents[0]?.action, "shared_bank_account_detected");
  assert.equal(sharedCtx.recordedEvents[0]?.blocked, true);
});

test("allows server-to-server Zalo Bot webhook calls without browser origin or UA", () => {
  const res = guard.evaluateRequestSecurity(
    makeCtx({
      pathname: "/api/webhooks/zalo-bot",
      method: "POST",
      origin: null,
      referer: null,
      userAgent: "Go-http-client/1.1",
      secFetchSite: null,
    })
  );
  assert.equal(res.blocked, false);
});
