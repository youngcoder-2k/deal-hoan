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
 * 4. Bấm Xuất dữ liệu (Export CSV) tải báo cáo chuyển đổi gốc của Shopee.
 * 5. Gửi CSV lên DealHoàn (/api/admin/shopee/sync) bằng Authorization: Bearer <CRON_SECRET>.
 *
 * Các chế độ chạy:
 *   node scripts/vps-shopee-sync.mjs                  # Chạy đồng bộ tự động đầy đủ
 *   node scripts/vps-shopee-sync.mjs --check          # Chỉ kiểm tra cookie & trạng thái đăng nhập
 *   node scripts/vps-shopee-sync.mjs --csv file.csv   # Test đẩy thẳng 1 file CSV lên DealHoàn
 *   node scripts/vps-shopee-sync.mjs --debug          # Lưu thêm ảnh màn hình các bước vào output/
 *
 * Xem hướng dẫn cài đặt đầy đủ tại: docs/vps-shopee-sync.md
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  detectShopeeAuthOrChallenge,
  parseDotEnv,
  parseShopeeCookieJson,
  uploadShopeeCsvToDealHoan,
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
const DEBUG = hasFlag("--debug") || process.env.VPS_SYNC_DEBUG === "1";
const HEADFUL = hasFlag("--headful") || process.env.VPS_SYNC_HEADFUL === "1";
const DIRECT_CSV_PATH = flagValue("--csv");
const SAVE_CSV_PATH = flagValue("--save-csv") || process.env.SHOPEE_SAVE_CSV_PATH || "";

const DEALHOAN_URL = (
  process.env.DEALHOAN_URL ||
  process.env.NEXT_PUBLIC_SITE_URL ||
  "https://dealhoan.com"
).replace(/\/+$/, "");
const CRON_SECRET = (process.env.CRON_SECRET || "").trim();
const COOKIE_FILE = resolve(ROOT, process.env.SHOPEE_COOKIE_FILE || ".secrets/shopee-cookies.json");
const REPORT_URL =
  process.env.SHOPEE_REPORT_URL || "https://affiliate.shopee.vn/report/conversion";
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

async function main() {
  // Chế độ 1: Đẩy thẳng file CSV có sẵn lên DealHoàn (tiện test token & mạng từ VPS)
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

    log(`📤 Đang gửi dữ liệu lên ${DEALHOAN_URL}/api/admin/shopee/sync...`);
    const result = await uploadShopeeCsvToDealHoan({
      siteUrl: DEALHOAN_URL,
      cronSecret: CRON_SECRET,
      csvContent,
      source: SOURCE_NAME,
    });

    const summary = `✅ [DealHoàn VPS] Đồng bộ Shopee thành công: ${result.importedCount}/${result.totalRows} đơn (${result.unmatchedCount} chưa khớp Sub_ID, ${result.failedCount} lỗi).`;
    log(summary);
    if (TELEGRAM_NOTIFY_SUCCESS || result.failedCount > 0) {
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
