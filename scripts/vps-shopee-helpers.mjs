/**
 * Pure helpers for the Nhân Hòa VPS Shopee CSV sync worker.
 * Kept dependency-free (Node built-ins only) so it is easy to test and run on any VPS.
 */

const SHOPEE_DOMAIN_RE = /(^|\.)shopee\.vn$/i;
const AUTH_COOKIE_NAMES = new Set(["SPC_EC", "SPC_ST", "SPC_SC_TK", "SPC_SC_SESSION", "SPC_U"]);

/**
 * Normalizes sameSite strings from J2TEAM Cookies / Cookie-Editor / Playwright into Playwright enum values.
 * @param {unknown} raw
 * @returns {"Strict" | "Lax" | "None"}
 */
export function normalizeSameSite(raw) {
  const val = String(raw ?? "").trim().toLowerCase();
  if (val === "strict") return "Strict";
  if (val === "none" || val === "no_restriction") return "None";
  return "Lax";
}

/**
 * Parses cookie JSON exported from:
 * - J2TEAM Cookies (`{ url, cookies: [...] }`)
 * - Playwright storageState (`{ cookies: [...], origins: [...] }`)
 * - Cookie-Editor / EditThisCookie (`[...]`)
 * Returns Playwright-compatible cookies scoped to Shopee domains plus expiry metadata.
 *
 * @param {string} rawJson
 * @param {number} [nowMs]
 */
export function parseShopeeCookieJson(rawJson, nowMs = Date.now()) {
  const clean = String(rawJson || "").replace(/^\uFEFF/, "").trim();
  if (!clean) {
    throw new Error("File cookie rỗng.");
  }

  let parsed;
  try {
    parsed = JSON.parse(clean);
  } catch (err) {
    throw new Error(`File cookie không phải JSON hợp lệ: ${err instanceof Error ? err.message : String(err)}`);
  }

  const rawList = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.cookies)
      ? parsed.cookies
      : null;

  if (!rawList) {
    throw new Error("Không tìm thấy mảng cookies trong file JSON (hỗ trợ J2TEAM Cookies, Cookie-Editor, Playwright storageState).");
  }

  const nowSec = Math.floor(nowMs / 1000);
  const cookies = [];
  let authCookieCount = 0;
  let expiredAuthCookies = 0;
  let earliestAuthExpirySec = null;

  for (const item of rawList) {
    if (!item || typeof item !== "object") continue;
    const name = String(item.name || "").trim();
    const value = item.value !== undefined && item.value !== null ? String(item.value) : "";
    const rawDomain = String(item.domain || "").trim();
    if (!name || !rawDomain) continue;
    if (!SHOPEE_DOMAIN_RE.test(rawDomain.replace(/^\./, ""))) continue;

    const rawExpires =
      typeof item.expires === "number"
        ? item.expires
        : typeof item.expirationDate === "number"
          ? item.expirationDate
          : null;

    const hasNumericExpiry = rawExpires !== null && Number.isFinite(rawExpires) && rawExpires > 0;
    const isExpired = hasNumericExpiry && rawExpires <= nowSec;
    const isAuthCookie = AUTH_COOKIE_NAMES.has(name);

    if (isAuthCookie) {
      authCookieCount++;
      if (isExpired) {
        expiredAuthCookies++;
      } else if (hasNumericExpiry) {
        if (earliestAuthExpirySec === null || rawExpires < earliestAuthExpirySec) {
          earliestAuthExpirySec = Math.floor(rawExpires);
        }
      }
    }

    if (isExpired) continue;

    const sameSite = normalizeSameSite(item.sameSite);
    // Chromium requires Secure=true whenever SameSite=None.
    const secure = sameSite === "None" ? true : Boolean(item.secure);
    const domain = item.hostOnly ? rawDomain.replace(/^\./, "") : rawDomain;

    /** @type {Record<string, unknown>} */
    const normalized = {
      name,
      value,
      domain,
      path: typeof item.path === "string" && item.path.startsWith("/") ? item.path : "/",
      httpOnly: Boolean(item.httpOnly),
      secure,
      sameSite,
    };

    if (hasNumericExpiry && !item.session) {
      normalized.expires = Math.floor(rawExpires);
    }

    cookies.push(normalized);
  }

  if (cookies.length === 0) {
    throw new Error("Không có cookie Shopee hợp lệ (hoặc tất cả cookie đã hết hạn).");
  }

  const hoursUntilAuthExpiry =
    earliestAuthExpirySec !== null
      ? Math.round(((earliestAuthExpirySec - nowSec) / 3600) * 10) / 10
      : null;

  return {
    cookies,
    authCookieCount,
    expiredAuthCookies,
    earliestAuthExpirySec,
    hoursUntilAuthExpiry,
  };
}

/**
 * Detects whether the Shopee Affiliate page redirected to login or presented a
 * CAPTCHA / security verification screen.
 * Never attempts to bypass challenges — returns a clear status so the worker stops and notifies the owner.
 *
 * @param {string} currentUrl
 * @param {string} [visibleText]
 * @returns {{ blocked: boolean; reason: "login_required" | "verification_required" | null; detail: string }}
 */
export function detectShopeeAuthOrChallenge(currentUrl, visibleText = "") {
  const url = String(currentUrl || "").toLowerCase();
  const text = String(visibleText || "").toLowerCase();

  if (
    url.includes("/buyer/login") ||
    url.includes("/account/login") ||
    url.includes("/login?") ||
    url.endsWith("/login")
  ) {
    return {
      blocked: true,
      reason: "login_required",
      detail: `Shopee chuyển hướng sang trang đăng nhập (${currentUrl}). Cookie đã hết hạn, cần xuất lại cookie mới.`,
    };
  }

  if (
    url.includes("/verify") ||
    url.includes("captcha") ||
    url.includes("security/check") ||
    text.includes("xác minh bảo mật") ||
    text.includes("verify to continue") ||
    text.includes("slide to complete the puzzle") ||
    text.includes("kéo để hoàn thành câu đố")
  ) {
    return {
      blocked: true,
      reason: "verification_required",
      detail: `Shopee yêu cầu xác minh bảo mật / CAPTCHA (${currentUrl}). Vui lòng đăng nhập lại bằng tay và cập nhật cookie mới.`,
    };
  }

  return { blocked: false, reason: null, detail: "" };
}

/**
 * Splits a CSV string into RFC-4180 physical records while respecting quoted newlines.
 *
 * @param {string} csvText
 * @returns {string[]}
 */
export function splitCsvRecords(csvText) {
  const clean = String(csvText || "").replace(/^\uFEFF/, "");
  const records = [];
  let start = 0;
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (ch === '"') {
      if (inQuotes && clean[i + 1] === '"') {
        i++; // escaped quote
      } else {
        inQuotes = !inQuotes;
      }
    } else if (!inQuotes && (ch === "\n" || ch === "\r")) {
      const rec = clean.slice(start, i);
      if (rec.trim().length > 0) records.push(rec);
      if (ch === "\r" && clean[i + 1] === "\n") i++;
      start = i + 1;
    }
  }

  if (start < clean.length) {
    const tail = clean.slice(start);
    if (tail.trim().length > 0) records.push(tail);
  }

  return records;
}

/**
 * Extracts the first column (Order ID / Checkout ID) from an RFC-4180 CSV record.
 * @param {string} record
 */
function extractFirstCsvColumn(record) {
  if (!record) return "";
  if (record[0] === '"') {
    let out = "";
    for (let i = 1; i < record.length; i++) {
      if (record[i] === '"') {
        if (record[i + 1] === '"') {
          out += '"';
          i++;
        } else {
          break;
        }
      } else {
        out += record[i];
      }
    }
    return out.trim();
  }
  const idx = record.indexOf(",");
  return (idx === -1 ? record : record.slice(0, idx)).trim();
}

/**
 * Chunks a large Shopee CSV into safe payloads under `maxBytes` (default 2 MB)
 * while NEVER splitting rows with the same Order ID (first column) across chunks.
 *
 * @param {string} csvText
 * @param {number} [maxBytes]
 * @returns {string[]}
 */
export function chunkShopeeCsvByOrder(csvText, maxBytes = 2 * 1024 * 1024) {
  const clean = String(csvText || "").replace(/^\uFEFF/, "").trim();
  if (!clean) return [];

  if (Buffer.byteLength(clean, "utf8") <= maxBytes) {
    return [clean];
  }

  const records = splitCsvRecords(clean);
  if (records.length <= 2) return [clean];

  const header = records[0];
  const headerBytes = Buffer.byteLength(header + "\n", "utf8");

  // Group records by first column (Order ID) while preserving encounter order.
  /** @type {Map<string, string[]>} */
  const groups = new Map();
  let anonymousIdx = 0;
  for (let i = 1; i < records.length; i++) {
    const rec = records[i];
    const orderKey = extractFirstCsvColumn(rec) || `__row_${anonymousIdx++}`;
    const list = groups.get(orderKey);
    if (list) list.push(rec);
    else groups.set(orderKey, [rec]);
  }

  const chunks = [];
  let currentRows = [];
  let currentBytes = headerBytes;

  for (const groupRows of groups.values()) {
    const groupText = groupRows.join("\n") + "\n";
    const groupBytes = Buffer.byteLength(groupText, "utf8");

    if (currentRows.length > 0 && currentBytes + groupBytes > maxBytes) {
      chunks.push([header, ...currentRows].join("\n"));
      currentRows = [];
      currentBytes = headerBytes;
    }

    currentRows.push(...groupRows);
    currentBytes += groupBytes;
  }

  if (currentRows.length > 0) {
    chunks.push([header, ...currentRows].join("\n"));
  }

  return chunks;
}

/**
 * Loads key=value pairs from a simple .env file into an object (does not overwrite existing process.env).
 * @param {string} content
 * @returns {Record<string, string>}
 */
export function parseDotEnv(content) {
  /** @type {Record<string, string>} */
  const out = {};
  for (const rawLine of String(content || "").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (key) out[key] = val;
  }
  return out;
}

/**
 * Uploads Shopee CSV content to DealHoàn's `/api/admin/shopee/sync` endpoint using Bearer CRON_SECRET,
 * automatically chunking large CSVs by Order ID and retrying transient failures.
 *
 * @param {{
 *   siteUrl: string;
 *   cronSecret: string;
 *   csvContent: string;
 *   source?: string;
 *   maxChunkBytes?: number;
 *   fetcher?: typeof fetch;
 * }} params
 */
export async function uploadShopeeCsvToDealHoan({
  siteUrl,
  cronSecret,
  csvContent,
  source = "vps_shopee_sync",
  maxChunkBytes = 2 * 1024 * 1024,
  fetcher = fetch,
}) {
  const base = String(siteUrl || "").replace(/\/+$/, "");
  if (!base) throw new Error("Thiếu DEALHOAN_URL.");
  if (!cronSecret) throw new Error("Thiếu CRON_SECRET.");

  const chunks = chunkShopeeCsvByOrder(csvContent, maxChunkBytes);
  if (chunks.length === 0) {
    throw new Error("Nội dung CSV trống, không có dữ liệu để gửi.");
  }

  const endpoint = `${base}/api/admin/shopee/sync`;
  let totalImported = 0;
  let totalRows = 0;
  let totalUnmatched = 0;
  let totalFailed = 0;
  const warnings = [];

  for (let i = 0; i < chunks.length; i++) {
    const isLast = i === chunks.length - 1;
    const payload = {
      csvContent: chunks[i],
      source,
      skipConfigUpdate: !isLast,
      ...(isLast && chunks.length > 1
        ? {
            summary: {
              importedCount: totalImported,
              totalRows,
              unmatchedCount: totalUnmatched,
              failedCount: totalFailed,
            },
          }
        : {}),
    };

    let lastErr = null;
    let body = null;

    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const res = await fetcher(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${cronSecret}`,
          },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(90_000),
        });

        const rawText = await res.text();
        try {
          body = JSON.parse(rawText);
        } catch {
          throw new Error(`HTTP ${res.status}: Phản hồi không phải JSON (${rawText.slice(0, 180)})`);
        }

        if (!res.ok || !body?.success) {
          const msg = body?.error || body?.message || `HTTP ${res.status}`;
          // Auth/validation errors should not retry
          if (res.status === 401 || res.status === 403 || res.status === 400) {
            throw Object.assign(new Error(msg), { noRetry: true });
          }
          throw new Error(msg);
        }

        lastErr = null;
        break;
      } catch (err) {
        lastErr = err;
        if (err && typeof err === "object" && "noRetry" in err && err.noRetry) {
          throw err;
        }
        if (attempt < 3) {
          await new Promise((r) => setTimeout(r, attempt * 2000));
        }
      }
    }

    if (lastErr) {
      throw new Error(
        `Upload chunk ${i + 1}/${chunks.length} thất bại sau 3 lần thử: ${
          lastErr instanceof Error ? lastErr.message : String(lastErr)
        }`
      );
    }

    totalImported += Number(body?.importedCount || 0);
    totalRows += Number(body?.totalRows || 0);
    totalUnmatched += Array.isArray(body?.unmatchedOrders) ? body.unmatchedOrders.length : 0;
    totalFailed += Array.isArray(body?.failedOrders) ? body.failedOrders.length : 0;
    if (Array.isArray(body?.warnings)) warnings.push(...body.warnings);
  }

  return {
    success: true,
    chunks: chunks.length,
    importedCount: totalImported,
    totalRows,
    unmatchedCount: totalUnmatched,
    failedCount: totalFailed,
    warnings,
  };
}

/**
 * Builds Shopee Affiliate's live `/api/v3/report/list` URL for ShopeeFood (`tenant=2`).
 * Shopee's web UI (`/report/conversion_report`) and its Export CSV only return `tenant=0`
 * (marketplace e-commerce), so ShopeeFood orders MUST be queried with `tenant=2`.
 *
 * @param {{
 *   startTimeSec: number;
 *   endTimeSec: number;
 *   page?: number;
 *   pageSize?: number;
 *   tenant?: number;
 * }} params
 */
export function buildShopeeFoodReportApiUrl({
  startTimeSec,
  endTimeSec,
  page = 1,
  pageSize = 100,
  tenant = 2,
}) {
  const safePage = Math.max(1, Math.trunc(Number(page) || 1));
  const safeSize = Math.max(1, Math.min(100, Math.trunc(Number(pageSize) || 100)));
  const url = new URL("https://affiliate.shopee.vn/api/v3/report/list");
  url.searchParams.set("version", "1");
  url.searchParams.set("tenant", String(tenant));
  url.searchParams.set("purchase_time_s", String(Math.trunc(startTimeSec)));
  url.searchParams.set("purchase_time_e", String(Math.trunc(endTimeSec)));
  url.searchParams.set("page_num", String(safePage));
  url.searchParams.set("page_size", String(safeSize));
  return url.toString();
}

/**
 * Normalizes a raw ShopeeFood JSON string or API response object into a checkout array.
 * Supports `{ code, data: { list: [...] } }`, `{ list: [...] }`, or `[...]`.
 *
 * @param {string | Record<string, unknown> | unknown[]} raw
 * @returns {unknown[]}
 */
export function extractShopeeFoodOrdersFromPayload(raw) {
  let parsed = raw;
  if (typeof raw === "string") {
    const clean = raw.replace(/^\uFEFF/, "").trim();
    if (!clean) return [];
    parsed = JSON.parse(clean);
  }
  if (Array.isArray(parsed)) return parsed;
  if (parsed && typeof parsed === "object") {
    const obj = /** @type {Record<string, unknown>} */ (parsed);
    if (obj.data && typeof obj.data === "object" && Array.isArray(/** @type {Record<string, unknown>} */ (obj.data).list)) {
      return /** @type {unknown[]} */ (/** @type {Record<string, unknown>} */ (obj.data).list);
    }
    if (Array.isArray(obj.list)) return obj.list;
  }
  return [];
}

/**
 * Uploads ShopeeFood `tenant=2` checkout objects to DealHoàn's `/api/admin/shopee/sync` endpoint
 * in safe chunks with Bearer CRON_SECRET and transient retry.
 *
 * @param {{
 *   siteUrl: string;
 *   cronSecret: string;
 *   list: unknown[];
 *   source?: string;
 *   maxChunkItems?: number;
 *   fetcher?: typeof fetch;
 * }} params
 */
export async function uploadShopeeFoodReportToDealHoan({
  siteUrl,
  cronSecret,
  list,
  source = "vps_shopee_sync",
  maxChunkItems = 50,
  fetcher = fetch,
}) {
  const base = String(siteUrl || "").replace(/\/+$/, "");
  if (!base) throw new Error("Thiếu DEALHOAN_URL.");
  if (!cronSecret) throw new Error("Thiếu CRON_SECRET.");

  const items = Array.isArray(list) ? list : [];
  if (items.length === 0) {
    return {
      success: true,
      chunks: 0,
      importedCount: 0,
      totalRows: 0,
      unmatchedCount: 0,
      failedCount: 0,
      warnings: [],
    };
  }

  const chunkSize = Math.max(1, Math.min(200, Math.trunc(maxChunkItems) || 50));
  const chunks = [];
  for (let i = 0; i < items.length; i += chunkSize) {
    chunks.push(items.slice(i, i + chunkSize));
  }

  const endpoint = `${base}/api/admin/shopee/sync`;
  let totalImported = 0;
  let totalRows = 0;
  let totalUnmatched = 0;
  let totalFailed = 0;
  const warnings = [];

  for (let i = 0; i < chunks.length; i++) {
    const isLast = i === chunks.length - 1;
    const payload = {
      shopeeFoodReport: { data: { list: chunks[i] } },
      source,
      skipConfigUpdate: !isLast,
      ...(isLast && chunks.length > 1
        ? {
            summary: {
              importedCount: totalImported,
              totalRows,
              unmatchedCount: totalUnmatched,
              failedCount: totalFailed,
            },
          }
        : {}),
    };

    let lastErr = null;
    let body = null;

    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const res = await fetcher(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${cronSecret}`,
          },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(90_000),
        });

        const rawText = await res.text();
        try {
          body = JSON.parse(rawText);
        } catch {
          throw new Error(`HTTP ${res.status}: Phản hồi không phải JSON (${rawText.slice(0, 180)})`);
        }

        if (!res.ok || !body?.success) {
          const msg = body?.error || body?.message || `HTTP ${res.status}`;
          if (res.status === 401 || res.status === 403 || res.status === 400) {
            throw Object.assign(new Error(msg), { noRetry: true });
          }
          throw new Error(msg);
        }

        lastErr = null;
        break;
      } catch (err) {
        lastErr = err;
        if (err && typeof err === "object" && "noRetry" in err && err.noRetry) {
          throw err;
        }
        if (attempt < 3) {
          await new Promise((r) => setTimeout(r, attempt * 2000));
        }
      }
    }

    if (lastErr) {
      throw new Error(
        `Upload ShopeeFood chunk ${i + 1}/${chunks.length} thất bại sau 3 lần thử: ${
          lastErr instanceof Error ? lastErr.message : String(lastErr)
        }`
      );
    }

    totalImported += Number(body?.importedCount || 0);
    totalRows += Number(body?.totalRows || 0);
    totalUnmatched += Array.isArray(body?.unmatchedOrders) ? body.unmatchedOrders.length : 0;
    totalFailed += Array.isArray(body?.failedOrders) ? body.failedOrders.length : 0;
    if (Array.isArray(body?.warnings)) warnings.push(...body.warnings);
  }

  return {
    success: true,
    chunks: chunks.length,
    importedCount: totalImported,
    totalRows,
    unmatchedCount: totalUnmatched,
    failedCount: totalFailed,
    warnings,
  };
}
