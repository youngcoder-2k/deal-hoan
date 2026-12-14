#!/usr/bin/env node
/**
 * DealHoàn — Worker tự động đồng bộ báo cáo chuyển đổi Shopee Affiliate từ VPS Việt Nam (VD: Nhân Hòa)
 *
 * Cách hoạt động:
 * 1. Đọc cookie Shopee Affiliate do bạn xuất (J2TEAM Cookies / Cookie-Editor / Playwright storageState)
 *    lưu cục bộ trên VPS (KHÔNG gửi cookie cho bên thứ 3).
 * 2. Mở https://affiliate.shopee.vn/report/conversion bằng Chromium (Playwright).
 * 3. Nếu phiên hết hạn hoặc Shopee yêu cầu xác minh/CAPTCHA -> DỪNG AN TOÀN, chụp ảnh debug và gửi
 *    thông báo Telegram (nếu cấu hình) để bạn tự làm mới cookie.
 * 4. Bấm Xuất dữ liệu (Export CSV) tải báo cáo chuyển đổi Shopee sàn thường (tenant=0).
 * 5. Gọi trực tiếp API nội bộ `https://affiliate.shopee.vn/api/v3/report/list?version=1&tenant=2`
 *    ngay trong phiên trình duyệt đang đăng nhập để lấy đầy đủ đơn ShopeeFood (báo cáo web CSV mặc định KHÔNG có đơn ShopeeFood).
 * 6. Gửi CSV Shopee + JSON ShopeeFood lên DealHoàn (/api/admin/shopee/sync) bằng Authorization: Bearer <CRON_SECRET>.
 *
 * Các chế độ chạy:
 *   node scripts/vps-shopee-sync.mjs                  # Đồng bộ cả Shopee (CSV) + ShopeeFood (tenant=2)
 *   node scripts/vps-shopee-sync.mjs --food-only      # Chỉ đồng bộ đơn ShopeeFood (tenant=2)
 *   node scripts/vps-shopee-sync.mjs --check          # Chỉ kiểm tra cookie & trạng thái đăng nhập
 *   node scripts/vps-shopee-sync.mjs --csv file.csv   # Test đẩy thẳng 1 file CSV lên DealHoàn
 *   node scripts/vps-shopee-sync.mjs --json file.json # Test đẩy thẳng 1 file JSON ShopeeFood lên DealHoàn
 *   node scripts/vps-shopee-sync.mjs --debug          # Lưu thêm ảnh màn hình các bước vào output/
 *
 * Xem hướng dẫn cài đặt đầy đủ tại: docs/vps-shopee-sync.md
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildShopeeFoodReportApiUrl,
  detectShopeeAuthOrChallenge,
  extractShopeeFoodOrdersFromPayload,
  parseDotEnv,
  parseShopeeCookieJson,
  uploadShopeeCsvToDealHoan,
  uploadShopeeFoodReportToDealHoan,
} from "./vps-shopee-helpers.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");

// Nạp cấu hình từ .env.vps (ưu tiên) hoặc .env.local mà không ghi đè biến môi trường đang có
for (const envFile of [join(ROOT, ".env.vps"), join(ROOT, ".env.local")]) {
  if (existsSync(envFile)) {
    const parsed = parseDotEnv(readFileSync(envFile, "utf8"));
    for (const [k, v] of Object.entries(parsed)) {
      if (!process.env[k]) process.env[k] = v;
    }
  }
}

const args = process.argv.slice(2);
const flagValue = (name) => {
  const idx = args.indexOf(name);
  return idx !== -1 && idx + 1 < args.length ? args[idx + 1] : null;
};
const hasFlag = (name) => args.includes(name);

const CHECK_ONLY = hasFlag("--check");
const FOOD_ONLY = hasFlag("--food-only");
const SKIP_FOOD = hasFlag("--skip-food");
const DEBUG = hasFlag("--debug") || process.env.VPS_SYNC_DEBUG === "1";
const HEADFUL = hasFlag("--headful") || process.env.VPS_SYNC_HEADFUL === "1";
const DIRECT_CSV_PATH = flagValue("--csv");
const DIRECT_JSON_PATH = flagValue("--json");
const SAVE_CSV_PATH = flagValue("--save-csv") || process.env.SHOPEE_SAVE_CSV_PATH || "";
const SAVE_FOOD_JSON_PATH = flagValue("--save-food-json") || process.env.SHOPEEFOOD_SAVE_JSON_PATH || "";
const FOOD_SYNC_DAYS = Math.max(
  1,
  Math.min(90, Number(flagValue("--food-days") || process.env.SHOPEEFOOD_SYNC_DAYS || 60) || 60)
);

const DEALHOAN_URL = (
  process.env.DEALHOAN_URL ||
  process.env.NEXT_PUBLIC_SITE_URL ||
  "https://dealhoan.com"
).replace(/\/+$/, "");
const CRON_SECRET = (process.env.CRON_SECRET || "").trim();
const COOKIE_FILE = resolve(ROOT, process.env.SHOPEE_COOKIE_FILE || ".secrets/shopee-cookies.json");
const REPORT_URL =
  process.env.SHOPEE_REPORT_URL || "https://affiliate.shopee.vn/report/conversion_report";
const OUTPUT_DIR = resolve(ROOT, process.env.VPS_SYNC_OUTPUT_DIR || "output");
const SOURCE_NAME = (process.env.VPS_SYNC_SOURCE || "vps_shopee_sync").trim();

const TELEGRAM_BOT_TOKEN = (process.env.TELEGRAM_BOT_TOKEN || "").trim();
const TELEGRAM_CHAT_ID = (process.env.TELEGRAM_CHAT_ID || "").trim();
const TELEGRAM_NOTIFY_SUCCESS = process.env.TELEGRAM_NOTIFY_SUCCESS === "1";

function log(msg) {
  const ts = new Date().toISOString();
  console.log(`[${ts}] ${msg}`);
}

async function sendTelegram(text) {
  if (!TELEGRAM_BOT_TOKEN || !TELEGRAM_CHAT_ID) return;
  try {
    const res = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: TELEGRAM_CHAT_ID,
        text,
        disable_web_page_preview: true,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      log(`⚠️ Telegram alert failed: HTTP ${res.status}`);
    }
  } catch (err) {
    log(`⚠️ Telegram alert error: ${err instanceof Error ? err.message : String(err)}`);
  }
}

async function saveDebugScreenshot(page, filename) {
  try {
    mkdirSync(OUTPUT_DIR, { recursive: true });
    const full = join(OUTPUT_DIR, filename);
    await page.screenshot({ path: full, fullPage: false });
    log(`📸 Đã lưu ảnh debug: ${full}`);
  } catch {
    // ignore screenshot failure
  }
}

/**
 * Cố gắng chọn nút Xuất dữ liệu / Export trên trang Báo cáo chuyển đổi Shopee Affiliate
 * và bắt file CSV tải về (hỗ trợ cả tải trực tiếp lẫn modal/lịch sử xuất dữ liệu).
 */
async function exportShopeeConversionCsv(page) {
  const exportBtnSelectors = [
    'button:has-text("Xuất dữ liệu")',
    'button:has-text("Xuất báo cáo")',
    'button:has-text("Export Data")',
    'button:has-text("Export")',
    '[role="button"]:has-text("Xuất dữ liệu")',
    '[role="button"]:has-text("Export")',
  ];

  // Đóng popup/modal giới thiệu nếu Shopee vừa hiển thị
  const dismissSelectors = [
    'button[aria-label="Close"]',
    'button:has-text("Đã hiểu")',
    'button:has-text("Got it")',
    'button:has-text("Đóng")',
  ];
  for (const sel of dismissSelectors) {
    const btn = page.locator(sel).first();
    if (await btn.isVisible({ timeout: 500 }).catch(() => false)) {
      await btn.click().catch(() => {});
      await page.waitForTimeout(400);
    }
  }

  let exportBtn = null;
  for (const sel of exportBtnSelectors) {
    const loc = page.locator(sel).first();
    if (await loc.isVisible({ timeout: 2500 }).catch(() => false)) {
      exportBtn = loc;
      log(`🔎 Tìm thấy nút xuất CSV bằng selector: ${sel}`);
      break;
    }
  }

  if (!exportBtn) {
    await saveDebugScreenshot(page, "vps-shopee-no-export-button.png");
    throw new Error(
      "Không tìm thấy nút 'Xuất dữ liệu' / 'Export' trên trang báo cáo. Xem ảnh output/vps-shopee-no-export-button.png để kiểm tra giao diện."
    );
  }

  // Luồng 1: Click trực tiếp có thể tải file CSV ngay lập tức
  const directDownloadPromise = page.waitForEvent("download", { timeout: 12_000 }).catch(() => null);
  await exportBtn.click();
  if (DEBUG) await saveDebugScreenshot(page, "vps-shopee-after-export-click.png");

  const directDownload = await directDownloadPromise;
  if (directDownload) {
    return directDownload;
  }

  // Luồng 2: Shopee mở hộp thoại xác nhận hoặc danh sách Export History (chờ xuất xong rồi bấm Tải xuống)
  const confirmSelectors = [
    '.ant-modal button:has-text("Xuất")',
    '.ant-modal button:has-text("Xác nhận")',
    '.ant-modal button:has-text("Export")',
    '.ant-modal button:has-text("Confirm")',
    '[role="dialog"] button:has-text("Xuất")',
    '[role="dialog"] button:has-text("Export")',
    '[role="dialog"] button:has-text("Xác nhận")',
  ];

  for (const sel of confirmSelectors) {
    const confirmBtn = page.locator(sel).first();
    if (await confirmBtn.isVisible({ timeout: 1500 }).catch(() => false)) {
      log(`🔎 Xác nhận xuất trong hộp thoại: ${sel}`);
      const dlAfterConfirm = page.waitForEvent("download", { timeout: 12_000 }).catch(() => null);
      await confirmBtn.click();
      const dl = await dlAfterConfirm;
      if (dl) return dl;
      break;
    }
  }

  // Luồng 3: Chờ nút "Tải xuống" / "Download" xuất hiện (Shopee tạo file bất đồng bộ mất 5–45 giây)
  log("⏳ Chờ Shopee tạo file báo cáo CSV...");
  const downloadBtnSelectors = [
    'button:has-text("Tải xuống")',
    'a:has-text("Tải xuống")',
    'button:has-text("Download")',
    'a:has-text("Download")',
  ];

  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    for (const sel of downloadBtnSelectors) {
      const dlBtn = page.locator(sel).first();
      if (await dlBtn.isVisible({ timeout: 600 }).catch(() => false)) {
        const disabled = await dlBtn.isDisabled().catch(() => false);
        if (!disabled) {
          log(`📥 Thấy nút tải xuống (${sel}), đang tải CSV...`);
          const dlPromise = page.waitForEvent("download", { timeout: 20_000 });
          await dlBtn.click();
          return await dlPromise;
        }
      }
    }
    await page.waitForTimeout(2000);
  }

  await saveDebugScreenshot(page, "vps-shopee-download-timeout.png");
  throw new Error(
    "Hết thời gian chờ file CSV từ Shopee (60 giây). Xem ảnh output/vps-shopee-download-timeout.png để kiểm tra."
  );
}

/**
 * Truy vấn trực tiếp API báo cáo đơn ShopeeFood (`tenant=2`) ngay trong phiên trình duyệt
 * đang đăng nhập `affiliate.shopee.vn` (cookie ở lại hoàn toàn trên VPS, không gửi bên thứ 3).
 *
 * Lưu ý: Nút "Xuất dữ liệu" trên giao diện web `affiliate.shopee.vn/report/conversion_report`
 * chỉ xuất đơn Shopee sàn thường (`tenant=0`), KHÔNG bao gồm đơn ShopeeFood (`tenant=2`).
 */
async function fetchShopeeFoodOrdersInPage(page, daysBack = 60) {
  const nowSec = Math.floor(Date.now() / 1000);
  const startSec = nowSec - daysBack * 86400;
  const pageSize = 100;
  const maxPages = 20;
  const allItems = [];
  let totalCount = null;

  for (let pageNum = 1; pageNum <= maxPages; pageNum++) {
    const apiUrl = buildShopeeFoodReportApiUrl({
      startTimeSec: startSec,
      endTimeSec: nowSec,
      page: pageNum,
      pageSize,
      tenant: 2,
    });

    const resp = await page.evaluate(async (url) => {
      try {
        const r = await fetch(url, {
          method: "GET",
          credentials: "include",
          headers: {
            Accept: "application/json, text/plain, */*",
          },
        });
        const text = await r.text();
        return { ok: r.ok, status: r.status, text };
      } catch (err) {
        return { ok: false, status: 0, text: "", error: err instanceof Error ? err.message : String(err) };
      }
    }, apiUrl);

    if (!resp.ok) {
      throw new Error(
        `Không gọi được API ShopeeFood (tenant=2) trang ${pageNum}: HTTP ${resp.status}${resp.error ? ` (${resp.error})` : ""}`
      );
    }

    let json;
    try {
      json = JSON.parse(resp.text);
    } catch {
      throw new Error(
        `API ShopeeFood (tenant=2) trả về không phải JSON (có thể phiên cookie đã hết hạn): ${resp.text.slice(0, 160)}`
      );
    }

    if (json?.code !== undefined && json.code !== 0) {
      throw new Error(
        `API ShopeeFood (tenant=2) báo lỗi code=${json.code}: ${json.msg || json.message || "unknown"}`
      );
    }

    const list = Array.isArray(json?.data?.list) ? json.data.list : [];
    const pageTotal = Number(json?.data?.total_count ?? json?.data?.total);
    if (Number.isFinite(pageTotal) && pageTotal >= 0) {
      totalCount = pageTotal;
    }

    allItems.push(...list);
    log(`🍜 Đã tải trang ${pageNum} ShopeeFood (tenant=2): +${list.length} đơn (tổng đã gom: ${allItems.length}${totalCount !== null ? `/${totalCount}` : ""}).`);

    if (list.length < pageSize) break;
    if (totalCount !== null && pageNum * pageSize >= totalCount) break;
    await page.waitForTimeout(300);
  }

  return { list: allItems, totalCount: totalCount ?? allItems.length };
}

async function main() {
  // Chế độ 1A: Đẩy thẳng file CSV có sẵn lên DealHoàn (tiện test token & mạng từ VPS)
  if (DIRECT_CSV_PATH) {
    const resolvedCsv = resolve(process.cwd(), DIRECT_CSV_PATH);
    if (!existsSync(resolvedCsv)) {
      throw new Error(`Không tìm thấy file CSV: ${resolvedCsv}`);
    }
    log(`📤 Đang đẩy file CSV trực tiếp lên ${DEALHOAN_URL}...`);
    const csvContent = readFileSync(resolvedCsv, "utf8");
    const result = await uploadShopeeCsvToDealHoan({
      siteUrl: DEALHOAN_URL,
      cronSecret: CRON_SECRET,
      csvContent,
      source: SOURCE_NAME,
    });
    log(
      `✅ Hoàn tất! Đã nạp ${result.importedCount}/${result.totalRows} đơn (${result.chunks} gói, ${result.unmatchedCount} chưa khớp Sub_ID, ${result.failedCount} lỗi).`
    );
    return;
  }

  // Chế độ 1B: Đẩy thẳng file JSON ShopeeFood (tenant=2) có sẵn lên DealHoàn
  if (DIRECT_JSON_PATH) {
    const resolvedJson = resolve(process.cwd(), DIRECT_JSON_PATH);
    if (!existsSync(resolvedJson)) {
      throw new Error(`Không tìm thấy file JSON: ${resolvedJson}`);
    }
    log(`📤 Đang đẩy file JSON ShopeeFood trực tiếp lên ${DEALHOAN_URL}...`);
    const rawJson = readFileSync(resolvedJson, "utf8");
    const list = extractShopeeFoodOrdersFromPayload(rawJson);
    const result = await uploadShopeeFoodReportToDealHoan({
      siteUrl: DEALHOAN_URL,
      cronSecret: CRON_SECRET,
      list,
      source: SOURCE_NAME,
    });
    log(
      `✅ Hoàn tất ShopeeFood! Đã nạp ${result.importedCount}/${result.totalRows} đơn (${result.chunks} gói, ${result.unmatchedCount} chưa khớp Sub_ID, ${result.failedCount} lỗi).`
    );
    return;
  }

  if (!CHECK_ONLY && !CRON_SECRET) {
    throw new Error("Thiếu biến môi trường CRON_SECRET trong .env.vps.");
  }

  if (!existsSync(COOKIE_FILE)) {
    throw new Error(
      `Chưa có file cookie tại ${COOKIE_FILE}. Hãy xuất JSON từ J2TEAM Cookies rồi lưu vào đường dẫn này.`
    );
  }

  const cookieInfo = parseShopeeCookieJson(readFileSync(COOKIE_FILE, "utf8"));
  log(
    `🍪 Đã nạp ${cookieInfo.cookies.length} cookie Shopee (${cookieInfo.authCookieCount} cookie xác thực${
      cookieInfo.hoursUntilAuthExpiry !== null
        ? `, còn ~${cookieInfo.hoursUntilAuthExpiry} giờ`
        : ""
    }).`
  );

  if (cookieInfo.hoursUntilAuthExpiry !== null && cookieInfo.hoursUntilAuthExpiry < 24) {
    log(`⚠️ Cookie sắp hết hạn (còn ~${cookieInfo.hoursUntilAuthExpiry} giờ). Hãy sớm xuất lại cookie mới!`);
    await sendTelegram(
      `⚠️ [DealHoàn VPS] Cookie Shopee Affiliate sắp hết hạn (còn ~${cookieInfo.hoursUntilAuthExpiry} giờ). Bạn nhớ xuất lại file cookie mới sớm nhé.`
    );
  }

  // Nạp Playwright động để chế độ --csv không cần cài Playwright
  const { chromium } = await import("playwright");

  const browser = await chromium.launch({
    headless: !HEADFUL,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"],
  });

  try {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      locale: "vi-VN",
      timezoneId: "Asia/Ho_Chi_Minh",
      acceptDownloads: true,
    });

    await context.addCookies(cookieInfo.cookies);
    const page = await context.newPage();

    log(`🌐 Đang mở ${REPORT_URL}...`);
    await page.goto(REPORT_URL, { waitUntil: "domcontentloaded", timeout: 45_000 });
    await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => {});
    await page.waitForTimeout(2000);

    const visibleText = await page
      .evaluate(() => (document.body?.innerText || "").slice(0, 1500))
      .catch(() => "");

    const check = detectShopeeAuthOrChallenge(page.url(), visibleText);
    if (check.blocked) {
      await saveDebugScreenshot(page, "vps-shopee-auth-blocked.png");
      log(`❌ ${check.detail}`);
      await sendTelegram(`❌ [DealHoàn VPS] ${check.detail}`);
      process.exitCode = 2;
      return;
    }

    if (DEBUG || CHECK_ONLY) {
      await saveDebugScreenshot(page, "vps-shopee-report-loaded.png");
    }

    if (CHECK_ONLY) {
      log(`✅ Phiên Shopee Affiliate đang hoạt động bình thường tại: ${page.url()}`);
      return;
    }

    let shopeeResult = null;
    if (!FOOD_ONLY) {
      const download = await exportShopeeConversionCsv(page);
      const downloadPath = await download.path();
      if (!downloadPath) {
        throw new Error("Playwright không lấy được đường dẫn file CSV vừa tải.");
      }

      const csvContent = readFileSync(downloadPath, "utf8");
      const suggestedName = download.suggestedFilename() || "shopee-conversion.csv";
      log(`📄 Đã tải ${suggestedName} (${Buffer.byteLength(csvContent, "utf8")} bytes).`);

      if (SAVE_CSV_PATH) {
        const target = resolve(ROOT, SAVE_CSV_PATH);
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, csvContent, "utf8");
        log(`💾 Đã lưu bản sao CSV tại: ${target}`);
      }

      log(`📤 Đang gửi CSV Shopee lên ${DEALHOAN_URL}/api/admin/shopee/sync...`);
      shopeeResult = await uploadShopeeCsvToDealHoan({
        siteUrl: DEALHOAN_URL,
        cronSecret: CRON_SECRET,
        csvContent,
        source: SOURCE_NAME,
      });
    }

    let foodResult = null;
    let foodError = null;
    if (!SKIP_FOOD) {
      try {
        log(`🍜 Đang đồng bộ đơn ShopeeFood (tenant=2, ${FOOD_SYNC_DAYS} ngày gần nhất)...`);
        const foodData = await fetchShopeeFoodOrdersInPage(page, FOOD_SYNC_DAYS);
        if (SAVE_FOOD_JSON_PATH) {
          const target = resolve(ROOT, SAVE_FOOD_JSON_PATH);
          mkdirSync(dirname(target), { recursive: true });
          writeFileSync(
            target,
            JSON.stringify({ code: 0, data: { total_count: foodData.totalCount, list: foodData.list } }, null, 2),
            "utf8"
          );
          log(`💾 Đã lưu bản sao JSON ShopeeFood tại: ${target}`);
        }
        if (foodData.list.length > 0) {
          log(`📤 Đang gửi ${foodData.list.length} đơn ShopeeFood lên ${DEALHOAN_URL}/api/admin/shopee/sync...`);
          foodResult = await uploadShopeeFoodReportToDealHoan({
            siteUrl: DEALHOAN_URL,
            cronSecret: CRON_SECRET,
            list: foodData.list,
            source: SOURCE_NAME,
          });
        } else {
          foodResult = { success: true, chunks: 0, importedCount: 0, totalRows: 0, unmatchedCount: 0, failedCount: 0, warnings: [] };
          log("🍜 Không có đơn ShopeeFood (tenant=2) nào trong khoảng thời gian đã chọn.");
        }
      } catch (err) {
        foodError = err instanceof Error ? err.message : String(err);
        log(`⚠️ Lỗi đồng bộ ShopeeFood (tenant=2): ${foodError}`);
        if (FOOD_ONLY) throw err;
      }
    }

    const parts = [];
    if (shopeeResult) {
      parts.push(
        `Shopee: ${shopeeResult.importedCount}/${shopeeResult.totalRows} đơn (${shopeeResult.unmatchedCount} thiếu Sub_ID, ${shopeeResult.failedCount} lỗi)`
      );
    }
    if (foodResult) {
      parts.push(
        `ShopeeFood: ${foodResult.importedCount}/${foodResult.totalRows} đơn (${foodResult.unmatchedCount} thiếu Sub_ID, ${foodResult.failedCount} lỗi)`
      );
    } else if (foodError) {
      parts.push(`ShopeeFood lỗi: ${foodError}`);
    }

    const hasFailures =
      Boolean(foodError) ||
      (shopeeResult?.failedCount || 0) > 0 ||
      (foodResult?.failedCount || 0) > 0;
    const summary = `${hasFailures ? "⚠️" : "✅"} [DealHoàn VPS] Đồng bộ hoàn tất — ${parts.join(" | ")}`;
    log(summary);
    if (TELEGRAM_NOTIFY_SUCCESS || hasFailures) {
      await sendTelegram(summary);
    }
  } finally {
    await browser.close();
  }
}

main().catch(async (err) => {
  const message = err instanceof Error ? err.message : String(err);
  log(`❌ Lỗi đồng bộ VPS Shopee: ${message}`);
  await sendTelegram(`❌ [DealHoàn VPS] Lỗi đồng bộ Shopee: ${message}`);
  process.exit(1);
});
