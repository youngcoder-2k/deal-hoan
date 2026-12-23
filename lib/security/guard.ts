/**
 * Core edge/server security inspection helpers for DealHoàn:
 * - Anti-scraping & headless/CLI bot detection (including REA / Playwright / Puppeteer / curl / httrack)
 * - Foreign-origin & cross-site API call blocking + foreign referer tracking
 * - Source-map & recon probe blocking
 * - Lightweight sliding-window rate limiter per IP + route bucket
 */

export type SecurityEventAction =
  | "foreign_origin_blocked"
  | "foreign_referer_visit"
  | "scraper_blocked"
  | "rate_limit_exceeded"
  | "recon_probe_blocked"
  | "tripwire_triggered"
  | "invalid_go_token"
  | "shared_bank_account_detected"
  | "withdraw_limit_exceeded"
  | "clone_domain_detected"
  | "iframe_embed_detected"
  | "devtools_detected"
  | "devtools_shortcut"
  | "automation_detected";

export interface RequestSecurityContext {
  pathname: string;
  method: string;
  host: string;
  origin: string | null;
  referer: string | null;
  userAgent: string;
  secFetchSite: string | null;
  secFetchMode: string | null;
  secChUa: string | null;
  ip: string;
  country: string | null;
  city: string | null;
  authorization?: string | null;
  extensionSyncClient?: string | null;
}

export interface SecurityDecision {
  blocked: boolean;
  status?: number;
  retryAfterSec?: number;
  action?: SecurityEventAction;
  reason?: string;
  level?: "info" | "warn" | "error";
  foreignHost?: string | null;
}

const ALLOWED_FIRST_PARTY_HOSTS = new Set([
  "dealhoan.com",
  "www.dealhoan.com",
  "localhost",
  "127.0.0.1",
  "::1",
]);

/** Legitimate search engines, social link-preview crawlers, and platform verifiers. */
const ALLOWED_SEO_SOCIAL_BOT_RE =
  /(googlebot|adsbot-google|mediapartners-google|google-inspectiontool|bingbot|duckduckbot|applebot|slurp|yandexbot|baiduspider|facebookexternalhit|facebot|meta-externalagent|zalo|zalopc|twitterbot|telegrambot|whatsapp|linkedinbot|pinterestbot|discordbot|slackbot|vercel-screenshot|uptime|lighthouse)/i;

/** Known scrapers, site cloners, CLI HTTP tools, headless drivers, and security scanners. */
const BLOCKED_SCRAPER_UA_RE =
  /(curl\/|wget\/|httpie|python-requests|python-urllib|pycurl|aiohttp|httpx|scrapy|axios\/|node-fetch|undici|got\/|superagent|go-http-client|java\/|okhttp|apache-httpclient|libwww-perl|lwp-trivial|php\/|guzzlehttp|postmanruntime|insomnia|headlesschrome|phantomjs|slimerjs|playwright|puppeteer|selenium|webdriver|httrack|webcopier|sitesucker|cyotek|teleport|offline explorer|webripper|rea-agents|colly|mechanize|grabber|sqlmap|nikto|nuclei|nmap|masscan|zgrab|gobuster|dirbuster|ffuf|feroxbuster|wpscan|acunetix|nessus|burpsuite)/i;

/** Trusted referer domains that normally send real users to DealHoàn pages. */
const TRUSTED_REFERER_HOST_SUFFIXES = [
  "dealhoan.com",
  "google.com",
  "google.com.vn",
  "googleapis.com",
  "accounts.google.com",
  "facebook.com",
  "fb.com",
  "messenger.com",
  "instagram.com",
  "threads.net",
  "zalo.me",
  "zalo.vn",
  "zaloapp.com",
  "tiktok.com",
  "youtube.com",
  "youtu.be",
  "shopee.vn",
  "lazada.vn",
  "bing.com",
  "coccoc.com",
  "yahoo.com",
  "duckduckgo.com",
  "t.co",
  "x.com",
  "twitter.com",
  "t.me",
  "telegram.org",
  "vercel.app",
  "supabase.co",
];

/** Paths commonly probed by reverse engineers, cloners, and scanners. */
const RECON_PROBE_RE =
  /(\.map$|^\/\.env|^\/\.git|^\/\.svn|^\/\.hg|^\/\.DS_Store|^\/wp-admin|^\/wp-login|^\/wp-content|^\/wp-includes|^\/xmlrpc\.php|^\/phpinfo|^\/phpmyadmin|^\/adminer|^\/server-status|^\/actuator|^\/graphql$|^\/swagger|^\/api-docs|^\/config\.json$|^\/package\.json$|^\/next\.config)/i;

/** Decoy tripwire endpoints that real DealHoàn UI never calls; any hit indicates RE/probing. */
const TRIPWIRE_PATH_RE =
  /^\/api\/(internal\/|private\/|v1\/(export|commissions|affiliate-config)|debug\/)/i;

/** API paths exempt from strict browser origin checks (server-to-server webhooks, cron, security beacon). */
const SERVER_TO_SERVER_API_PREFIXES = [
  "/api/cron/",
  "/api/affiliate/webhook",
  "/api/webhooks/zalo-bot",
  "/api/security/report",
];

export function normalizeHostname(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    return new URL(withScheme).hostname.toLowerCase();
  } catch {
    return trimmed.split(":")[0]?.toLowerCase() || null;
  }
}

export function isFirstPartyHost(hostname: string | null | undefined, requestHost?: string): boolean {
  if (!hostname) return false;
  const h = hostname.toLowerCase();
  if (ALLOWED_FIRST_PARTY_HOSTS.has(h)) return true;
  if (h.endsWith(".dealhoan.com")) return true;
  if (h.endsWith(".vercel.app")) return true;
  const reqHost = normalizeHostname(requestHost);
  if (reqHost && h === reqHost) return true;
  return false;
}

export function isTrustedPageReferer(hostname: string | null | undefined, requestHost?: string): boolean {
  if (!hostname) return true;
  const h = hostname.toLowerCase();
  if (isFirstPartyHost(h, requestHost)) return true;
  return TRUSTED_REFERER_HOST_SUFFIXES.some((suffix) => h === suffix || h.endsWith(`.${suffix}`));
}

export function isReconProbePath(pathname: string): boolean {
  return RECON_PROBE_RE.test(pathname);
}

export function isTripwirePath(pathname: string): boolean {
  return TRIPWIRE_PATH_RE.test(pathname);
}

export function isServerToServerApi(pathname: string): boolean {
  return SERVER_TO_SERVER_API_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

const CHROME_EXTENSION_ORIGIN_RE = /^chrome-extension:\/\/[a-z]{32}$/i;

/**
 * Allows the private DealHoàn Chrome Extension (or Bearer-authenticated VPS worker)
 * to POST orders exclusively to `/api/admin/shopee/sync`.
 * Every foreign web origin (`http://` / `https://`) remains strictly blocked.
 */
export function isAllowedShopeeSyncIngestionRequest(ctx: RequestSecurityContext): boolean {
  if (ctx.pathname !== "/api/admin/shopee/sync" || ctx.method.toUpperCase() !== "POST") {
    return false;
  }
  const auth = (ctx.authorization || "").trim();
  if (/^Bearer\s+\S{8,}$/i.test(auth)) {
    return true;
  }
  const rawOrigin = (ctx.origin || "").trim();
  const extHeader = (ctx.extensionSyncClient || "").trim();
  if (extHeader === "chrome-ext-v1" && (!rawOrigin || CHROME_EXTENSION_ORIGIN_RE.test(rawOrigin))) {
    return true;
  }
  return false;
}

export function isAllowedSeoBot(userAgent: string): boolean {
  return ALLOWED_SEO_SOCIAL_BOT_RE.test(userAgent);
}

export function isBlockedScraperUserAgent(userAgent: string, secChUa?: string | null): boolean {
  const ua = (userAgent || "").trim();
  if (!ua) return true;
  if (isAllowedSeoBot(ua)) return false;
  if (BLOCKED_SCRAPER_UA_RE.test(ua)) return true;
  if (secChUa && /(headlesschrome|playwright|puppeteer)/i.test(secChUa)) return true;
  return false;
}

// ---------------------------------------------------------------------------
// Sliding-window in-memory rate limiter (edge/node safe, bounded memory)
// ---------------------------------------------------------------------------

interface RateBucket {
  count: number;
  resetAt: number;
}

const RATE_STORE_MAX_KEYS = 4000;
const rateStore = new Map<string, RateBucket>();

interface RateLimitRule {
  bucket: string;
  limit: number;
  windowMs: number;
}

export function getRateLimitRule(pathname: string): RateLimitRule | null {
  if (!pathname.startsWith("/api/")) return null;
  if (pathname.startsWith("/api/admin/")) return null;
  if (pathname.startsWith("/api/cron/")) return null;
  if (pathname.startsWith("/api/affiliate/webhook")) return null;

  if (pathname.startsWith("/api/security/report")) {
    return { bucket: "sec_report", limit: 20, windowMs: 60_000 };
  }
  if (pathname.startsWith("/api/support/chat")) {
    return { bucket: "ai_chat", limit: 15, windowMs: 60_000 };
  }
  if (pathname.startsWith("/api/deals/resolve") || pathname.startsWith("/api/affiliate/convert")) {
    return { bucket: "resolve", limit: 30, windowMs: 60_000 };
  }
  if (
    pathname.startsWith("/api/flash-deals") ||
    pathname.startsWith("/api/live-vouchers") ||
    pathname.startsWith("/api/deals") ||
    pathname.startsWith("/api/shopee/flash-sale")
  ) {
    return { bucket: "feeds", limit: 50, windowMs: 60_000 };
  }
  return { bucket: "api_default", limit: 70, windowMs: 60_000 };
}

export function checkRateLimit(
  ip: string,
  pathname: string,
  now = Date.now()
): { allowed: boolean; retryAfterSec: number; count: number; limit: number } {
  const rule = getRateLimitRule(pathname);
  if (!rule) return { allowed: true, retryAfterSec: 0, count: 0, limit: 0 };

  // Evict expired entries when map grows large
  if (rateStore.size >= RATE_STORE_MAX_KEYS) {
    for (const [k, v] of rateStore) {
      if (v.resetAt <= now) rateStore.delete(k);
    }
    if (rateStore.size >= RATE_STORE_MAX_KEYS) {
      rateStore.clear();
    }
  }

  const key = `${rule.bucket}:${ip || "unknown"}`;
  const existing = rateStore.get(key);
  if (!existing || existing.resetAt <= now) {
    rateStore.set(key, { count: 1, resetAt: now + rule.windowMs });
    return { allowed: true, retryAfterSec: 0, count: 1, limit: rule.limit };
  }

  existing.count += 1;
  if (existing.count > rule.limit) {
    const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
    return { allowed: false, retryAfterSec, count: existing.count, limit: rule.limit };
  }

  return { allowed: true, retryAfterSec: 0, count: existing.count, limit: rule.limit };
}

export function resetRateLimitStoreForTest() {
  rateStore.clear();
}

/**
 * Evaluates an incoming HTTP request against anti-scraping, anti-clone,
 * foreign-origin, recon-probe, and rate-limit policies.
 */
export function evaluateRequestSecurity(ctx: RequestSecurityContext): SecurityDecision {
  const { pathname, host, origin, referer, userAgent, secFetchSite, secChUa, ip } = ctx;

  // 0. Tripwire decoy endpoints — real UI never calls these; high-confidence RE/probing alert
  if (isTripwirePath(pathname)) {
    return {
      blocked: true,
      status: 403,
      action: "tripwire_triggered",
      reason: `Kích hoạt bẫy Tripwire (${pathname}) — nghi ngờ dò API / reverse engineer`,
      level: "error",
      foreignHost: normalizeHostname(origin) || normalizeHostname(referer),
    };
  }

  // 1. Source-map & sensitive recon probes (always 404 + log)
  if (isReconProbePath(pathname)) {
    return {
      blocked: true,
      status: 404,
      action: "recon_probe_blocked",
      reason: `Truy cập đường dẫn nhạy cảm / source-map (${pathname})`,
      level: "warn",
    };
  }

  // 2. Exempt server-to-server webhook, cron, and client security beacon endpoints from browser-only checks
  if (isServerToServerApi(pathname)) {
    if (pathname.startsWith("/api/security/report")) {
      const rl = checkRateLimit(ip, pathname);
      if (!rl.allowed) {
        return {
          blocked: true,
          status: 429,
          retryAfterSec: rl.retryAfterSec,
          action: "rate_limit_exceeded",
          reason: `Vượt giới hạn gửi telemetry (${rl.count}/${rl.limit} req/phút)`,
          level: "warn",
        };
      }
    }
    return { blocked: false };
  }

  // 3. OAuth callback & redirect routes must stay accessible from external auth/ad links
  if (pathname.startsWith("/auth/") || pathname.startsWith("/go") || pathname.startsWith("/r/")) {
    return { blocked: false };
  }

  const isApi = pathname.startsWith("/api/");
  const originHost = normalizeHostname(origin);
  const refererHost = normalizeHostname(referer);

  // 4. API-specific strict origin, cross-site, scraper, and rate-limit enforcement
  if (isApi) {
    if (isAllowedShopeeSyncIngestionRequest(ctx)) {
      // Still block explicit foreign http/https origins or referers even if headers are spoofed
      if (origin && /^https?:\/\//i.test(origin.trim()) && originHost && !isFirstPartyHost(originHost, host)) {
        return {
          blocked: true,
          status: 403,
          action: "foreign_origin_blocked",
          reason: `Domain lạ (${originHost}) gọi API ${pathname}`,
          level: "error",
          foreignHost: originHost,
        };
      }
      if (refererHost && !isFirstPartyHost(refererHost, host)) {
        return {
          blocked: true,
          status: 403,
          action: "foreign_origin_blocked",
          reason: `Referer lạ (${refererHost}) gọi API ${pathname}`,
          level: "error",
          foreignHost: refererHost,
        };
      }
      return { blocked: false };
    }

    if (originHost && !isFirstPartyHost(originHost, host)) {
      return {
        blocked: true,
        status: 403,
        action: "foreign_origin_blocked",
        reason: `Domain lạ (${originHost}) gọi API ${pathname}`,
        level: "error",
        foreignHost: originHost,
      };
    }

    if (secFetchSite && secFetchSite.toLowerCase() === "cross-site") {
      return {
        blocked: true,
        status: 403,
        action: "foreign_origin_blocked",
        reason: `Yêu cầu cross-site gọi API ${pathname}${refererHost ? ` từ ${refererHost}` : ""}`,
        level: "error",
        foreignHost: originHost || refererHost || "cross-site",
      };
    }

    if (refererHost && !isFirstPartyHost(refererHost, host)) {
      return {
        blocked: true,
        status: 403,
        action: "foreign_origin_blocked",
        reason: `Referer lạ (${refererHost}) gọi API ${pathname}`,
        level: "error",
        foreignHost: refererHost,
      };
    }

    if (isBlockedScraperUserAgent(userAgent, secChUa)) {
      return {
        blocked: true,
        status: 403,
        action: "scraper_blocked",
        reason: `Chặn công cụ cào dữ liệu / CLI gọi API ${pathname}`,
        level: "warn",
      };
    }

    const rl = checkRateLimit(ip, pathname);
    if (!rl.allowed) {
      return {
        blocked: true,
        status: 429,
        retryAfterSec: rl.retryAfterSec,
        action: "rate_limit_exceeded",
        reason: `Vượt ngưỡng tốc độ gọi ${pathname} (${rl.count}/${rl.limit} req/phút)`,
        level: "warn",
      };
    }

    return { blocked: false };
  }

  // 5. HTML page routes: block known scrapers/site-cloners while allowing real users & SEO/social crawlers
  if (isBlockedScraperUserAgent(userAgent, secChUa)) {
    return {
      blocked: true,
      status: 403,
      action: "scraper_blocked",
      reason: `Chặn công cụ cào dữ liệu / clone trang (${pathname})`,
      level: "warn",
    };
  }

  // 6. Track unknown foreign referer domains visiting HTML pages (non-blocking passive intelligence)
  if (refererHost && !isTrustedPageReferer(refererHost, host)) {
    return {
      blocked: false,
      action: "foreign_referer_visit",
      reason: `Lượt truy cập từ domain lạ (${refererHost}) tới ${pathname}`,
      level: "info",
      foreignHost: refererHost,
    };
  }

  return { blocked: false };
}

export function extractClientIp(headers: Headers): string {
  const candidates = [
    headers.get("x-vercel-forwarded-for"),
    headers.get("x-forwarded-for"),
    headers.get("x-real-ip"),
    headers.get("cf-connecting-ip"),
  ];
  for (const raw of candidates) {
    if (!raw) continue;
    const first = raw.split(",")[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  return "unknown";
}
