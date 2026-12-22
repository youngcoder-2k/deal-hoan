/**
 * DealHoàn Sync — Manifest V3 Background Service Worker
 *
 * Bảo mật & ẩn danh phía Shopee:
 * - Không chèn bất kỳ script nào vào trang affiliate.shopee.vn.
 * - Quy tắc declarativeNetRequest (rules.json) đặt Referer thành đúng trang
 *   `https://affiliate.shopee.vn/report/conversion_report` và gỡ bỏ Origin,
 *   tuyệt đối không để lộ domain dealhoan.com sang máy chủ Shopee.
 * - Cookie Shopee nằm nguyên trong trình duyệt Chrome, không bao giờ gửi ra ngoài.
 * - Không lưu cache đơn hàng trên trình duyệt; máy chủ DealHoàn tự bỏ qua các đơn không đổi.
 */

const ALARM_NAME = "dealhoan-shopee-auto-sync";
const SHOPEE_REPORT_PAGE = "https://affiliate.shopee.vn/report/conversion_report";
const SHOPEE_API_BASE = "https://affiliate.shopee.vn/api/v3/report/list";

const DEFAULT_CONFIG = {
  intervalMinutes: 30, // 30 | 60 | 0 (tắt)
  siteUrl: "https://www.dealhoan.com",
  cronSecret: "",
  shopeeDays: 30,
  foodDays: 60,
};

const STORAGE_KEYS = {
  config: "dh_sync_config",
  state: "dh_sync_state",
};

let syncInProgress = false;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function randomJitter(minMs, maxMs) {
  return Math.floor(minMs + Math.random() * Math.max(0, maxMs - minMs));
}

function normalizeSiteUrl(raw) {
  const cleaned = String(raw || DEFAULT_CONFIG.siteUrl).trim().replace(/\/+$/, "");
  if (!cleaned) return DEFAULT_CONFIG.siteUrl;
  try {
    const u = new URL(cleaned);
    // Dùng canonical www.dealhoan.com để tránh redirect 307 khi POST
    if (u.hostname === "dealhoan.com") {
      u.hostname = "www.dealhoan.com";
    }
    return u.origin;
  } catch {
    return DEFAULT_CONFIG.siteUrl;
  }
}

async function getConfig() {
  const res = await chrome.storage.local.get(STORAGE_KEYS.config);
  const raw = res?.[STORAGE_KEYS.config] || {};
  const interval = Number(raw.intervalMinutes);
  return {
    intervalMinutes: [0, 30, 60].includes(interval) ? interval : DEFAULT_CONFIG.intervalMinutes,
    siteUrl: normalizeSiteUrl(raw.siteUrl || DEFAULT_CONFIG.siteUrl),
    cronSecret: String(raw.cronSecret || "").trim(),
    shopeeDays: Math.max(1, Math.min(90, Number(raw.shopeeDays) || DEFAULT_CONFIG.shopeeDays)),
    foodDays: Math.max(1, Math.min(90, Number(raw.foodDays) || DEFAULT_CONFIG.foodDays)),
  };
}

async function saveConfig(patch) {
  const current = await getConfig();
  const next = {
    ...current,
    ...patch,
    siteUrl: normalizeSiteUrl(patch.siteUrl !== undefined ? patch.siteUrl : current.siteUrl),
    cronSecret: patch.cronSecret !== undefined ? String(patch.cronSecret).trim() : current.cronSecret,
  };
  await chrome.storage.local.set({ [STORAGE_KEYS.config]: next });
  await scheduleAlarm(next.intervalMinutes);
  return next;
}

async function getState() {
  const res = await chrome.storage.local.get(STORAGE_KEYS.state);
  return (
    res?.[STORAGE_KEYS.state] || {
      status: "idle", // idle | syncing | ok | shopee_login_required | admin_login_required | error
      lastSyncAt: null,
      lastMessage: "Chưa đồng bộ lần nào",
      lastCounts: null,
      lastAlertAt: 0,
    }
  );
}

async function updateState(patch) {
  const current = await getState();
  const next = { ...current, ...patch };
  await chrome.storage.local.set({ [STORAGE_KEYS.state]: next });
  return next;
}

async function scheduleAlarm(intervalMinutes) {
  await chrome.alarms.clear(ALARM_NAME);
  const mins = Number(intervalMinutes) || 0;
  if (mins > 0) {
    // Thêm độ trễ tự nhiên 0.5–2.5 phút để nhịp gọi trông tự nhiên như người dùng thật
    const delayInMinutes = mins + Math.round((0.5 + Math.random() * 2) * 10) / 10;
    chrome.alarms.create(ALARM_NAME, {
      delayInMinutes,
      periodInMinutes: mins,
    });
  }
}

async function getNextAlarmTime() {
  const alarm = await chrome.alarms.get(ALARM_NAME);
  return alarm ? alarm.scheduledTime : null;
}

function setBadge(text, color) {
  try {
    chrome.action.setBadgeText({ text: text || "" });
    if (color) chrome.action.setBadgeBackgroundColor({ color });
  } catch {
    // ignore badge errors
  }
}

async function maybeNotifyAuthIssue(id, title, message) {
  const state = await getState();
  const now = Date.now();
  // Chỉ thông báo tối đa 1 lần mỗi 6 giờ để tránh làm phiền
  if (state.lastAlertAt && now - state.lastAlertAt < 6 * 60 * 60 * 1000) {
    return;
  }
  await updateState({ lastAlertAt: now });
  try {
    chrome.notifications.create(id, {
      type: "basic",
      iconUrl: "icons/icon-128.png",
      title,
      message,
      priority: 1,
    });
  } catch {
    // ignore notification errors
  }
}

/**
 * Gọi trực tiếp API nội bộ Shopee Affiliate bằng chính phiên Chrome đang đăng nhập.
 * Header Referer được rules.json chuẩn hóa về `https://affiliate.shopee.vn/report/conversion_report`
 * và gỡ bỏ Origin nên hoàn toàn giống 100% thao tác xem báo cáo trên trang Shopee.
 */
async function fetchShopeeTenantReport(tenant, daysBack) {
  const nowSec = Math.floor(Date.now() / 1000);
  const startSec = nowSec - daysBack * 86400;
  const pageSize = 100;
  const maxPages = 20;
  const allItems = [];
  let totalCount = null;

  for (let pageNum = 1; pageNum <= maxPages; pageNum++) {
    const url = new URL(SHOPEE_API_BASE);
    url.searchParams.set("version", "1");
    url.searchParams.set("tenant", String(tenant));
    url.searchParams.set("purchase_time_s", String(startSec));
    url.searchParams.set("purchase_time_e", String(nowSec));
    url.searchParams.set("page_num", String(pageNum));
    url.searchParams.set("page", String(pageNum));
    url.searchParams.set("page_size", String(pageSize));

    const resp = await fetch(url.toString(), {
      method: "GET",
      credentials: "include",
      headers: {
        Accept: "application/json, text/plain, */*",
      },
      cache: "no-store",
    });

    if (resp.status === 401 || resp.status === 403) {
      throw Object.assign(
        new Error("Phiên đăng nhập Shopee Affiliate đã hết hạn. Hãy mở affiliate.shopee.vn và đăng nhập lại."),
        { code: "SHOPEE_AUTH" }
      );
    }

    const rawText = await resp.text();
    if (!resp.ok) {
      throw new Error(`Shopee trả về HTTP ${resp.status} (tenant=${tenant}, trang ${pageNum}).`);
    }

    let json;
    try {
      json = JSON.parse(rawText);
    } catch {
      throw Object.assign(
        new Error("Shopee yêu cầu đăng nhập lại (phản hồi không phải JSON)."),
        { code: "SHOPEE_AUTH" }
      );
    }

    if (json?.code !== undefined && json.code !== 0) {
      const msg = String(json.msg || json.message || `code=${json.code}`);
      if (/login|auth|session|unauth|expired|cookie/i.test(msg) || json.code === 401 || json.code === 403 || json.code === 10002) {
        throw Object.assign(
          new Error(`Phiên Shopee Affiliate đã hết hạn (${msg}). Hãy đăng nhập lại.`),
          { code: "SHOPEE_AUTH" }
        );
      }
      throw new Error(`Shopee API (tenant=${tenant}) báo lỗi: ${msg}`);
    }

    const list = Array.isArray(json?.data?.list) ? json.data.list : [];
    const pageTotal = Number(json?.data?.total_count ?? json?.data?.total);
    if (Number.isFinite(pageTotal) && pageTotal >= 0) {
      totalCount = pageTotal;
    }

    allItems.push(...list);

    if (list.length < pageSize) break;
    if (totalCount !== null && pageNum * pageSize >= totalCount) break;
    await sleep(randomJitter(350, 750));
  }

  return { list: allItems, totalCount: totalCount ?? allItems.length };
}

/**
 * Đẩy toàn bộ đơn Shopee (tenant=0) và ShopeeFood (tenant=2) lên DealHoàn theo từng lô an toàn.
 * Server DealHoàn tự bỏ qua các đơn không thay đổi để tối ưu tài nguyên Supabase.
 */
async function pushReportsToDealHoan(config, shopeeList, foodList, triggerSource) {
  const endpoint = `${config.siteUrl}/api/admin/shopee/sync`;
  const headers = {
    "Content-Type": "application/json",
    "X-DealHoan-Sync-Client": "chrome-ext-v1",
  };
  if (config.cronSecret) {
    headers.Authorization = `Bearer ${config.cronSecret}`;
  }

  const MAX_CHUNK = 80;
  const batches = [];

  // Nếu tổng <= 80 đơn (phần lớn các lần chạy) -> gộp đúng 1 request duy nhất!
  if (shopeeList.length + foodList.length <= MAX_CHUNK) {
    batches.push({
      shopeeList,
      foodList,
    });
  } else {
    for (let i = 0; i < shopeeList.length; i += MAX_CHUNK) {
      batches.push({ shopeeList: shopeeList.slice(i, i + MAX_CHUNK), foodList: [] });
    }
    for (let i = 0; i < foodList.length; i += MAX_CHUNK) {
      batches.push({ shopeeList: [], foodList: foodList.slice(i, i + MAX_CHUNK) });
    }
  }

  let totalImported = 0;
  let totalUnchanged = 0;
  let totalShopeeImported = 0;
  let totalFoodImported = 0;
  let totalRows = 0;
  let totalUnmatched = 0;
  let totalFailed = 0;
  let lastMessage = "";

  for (let i = 0; i < batches.length; i++) {
    const isLast = i === batches.length - 1;
    const batch = batches[i];
    const payload = {
      source: triggerSource,
      skipConfigUpdate: !isLast,
      ...(batch.shopeeList.length > 0 || (batches.length === 1 && batch.foodList.length === 0)
        ? { shopeeReport: { code: 0, data: { list: batch.shopeeList } } }
        : {}),
      ...(batch.foodList.length > 0
        ? { shopeeFoodReport: { code: 0, data: { list: batch.foodList } } }
        : {}),
      ...(isLast && batches.length > 1
        ? {
            summary: {
              importedCount: totalImported,
              unchangedCount: totalUnchanged,
              totalRows,
              unmatchedCount: totalUnmatched,
              failedCount: totalFailed,
            },
          }
        : {}),
    };

    const res = await fetch(endpoint, {
      method: "POST",
      credentials: "include",
      headers,
      body: JSON.stringify(payload),
    });

    if (res.status === 401 || res.status === 403) {
      throw Object.assign(
        new Error("Chưa đăng nhập Admin DealHoàn trên Chrome (hoặc mã CRON_SECRET chưa khớp)."),
        { code: "ADMIN_AUTH" }
      );
    }

    const rawText = await res.text();
    let data = {};
    try {
      data = rawText ? JSON.parse(rawText) : {};
    } catch {
      throw new Error(`DealHoàn phản hồi không hợp lệ (HTTP ${res.status}).`);
    }

    if (!res.ok || !data.success) {
      throw new Error(String(data.error || data.message || `DealHoàn lỗi HTTP ${res.status}`));
    }

    totalImported += Number(data.importedCount || 0);
    totalUnchanged += Number(data.unchangedCount || 0);
    totalShopeeImported += Number(data.shopeeImportedCount || 0);
    totalFoodImported += Number(data.foodImportedCount || 0);
    totalRows += Number(data.totalRows || 0);
    totalUnmatched += Array.isArray(data.unmatchedOrders) ? data.unmatchedOrders.length : 0;
    totalFailed += Array.isArray(data.failedOrders) ? data.failedOrders.length : 0;
    if (typeof data.message === "string") lastMessage = data.message;
  }

  return {
    importedCount: totalImported,
    unchangedCount: totalUnchanged,
    shopeeImportedCount: totalShopeeImported,
    foodImportedCount: totalFoodImported,
    shopeeScanned: shopeeList.length,
    foodScanned: foodList.length,
    totalRows,
    unmatchedCount: totalUnmatched,
    failedCount: totalFailed,
    message:
      totalImported > 0
        ? `Cập nhật ${totalImported} đơn (${totalShopeeImported} Shopee, ${totalFoodImported} ShopeeFood)${
            totalUnchanged > 0 ? ` · ${totalUnchanged} không đổi` : ""
          }`
        : lastMessage || `Không có đơn mới (${shopeeList.length} Shopee · ${foodList.length} ShopeeFood)`,
  };
}

async function runSync(trigger = "auto") {
  if (syncInProgress) {
    return { ok: false, busy: true, message: "Đang có lượt đồng bộ khác chạy..." };
  }

  syncInProgress = true;
  setBadge("...", "#ea580c");
  await updateState({ status: "syncing" });

  try {
    const config = await getConfig();

    // 1. Lấy đơn Shopee (tenant=0)
    const shopeeData = await fetchShopeeTenantReport(0, config.shopeeDays);

    // Nghỉ tự nhiên 0.5–1.1s giữa 2 truy vấn Shopee và ShopeeFood
    await sleep(randomJitter(500, 1100));

    // 2. Lấy đơn ShopeeFood (tenant=2)
    const foodData = await fetchShopeeTenantReport(2, config.foodDays);

    // 3. Đẩy lên DealHoàn (chỉ khi có ít nhất 1 đơn để tiết kiệm tối đa request khi chưa phát sinh đơn)
    const triggerSource =
      trigger === "manual"
        ? "chrome_ext_manual_sync"
        : trigger === "admin_page"
          ? "chrome_ext_admin_sync"
          : "chrome_ext_auto_sync";

    let summary;
    if (shopeeData.list.length === 0 && foodData.list.length === 0) {
      summary = {
        importedCount: 0,
        unchangedCount: 0,
        shopeeImportedCount: 0,
        foodImportedCount: 0,
        shopeeScanned: 0,
        foodScanned: 0,
        totalRows: 0,
        unmatchedCount: 0,
        failedCount: 0,
        message: "Chưa có đơn Shopee & ShopeeFood nào trong 30 ngày qua.",
      };
    } else {
      summary = await pushReportsToDealHoan(config, shopeeData.list, foodData.list, triggerSource);
    }

    const nowIso = new Date().toISOString();
    await updateState({
      status: "ok",
      lastSyncAt: nowIso,
      lastMessage: summary.message,
      lastCounts: summary,
      lastAlertAt: 0,
    });

    if (summary.importedCount > 0) {
      setBadge(`+${Math.min(99, summary.importedCount)}`, "#16a34a");
      setTimeout(() => setBadge("", "#16a34a"), 15_000);
    } else {
      setBadge("", "#16a34a");
    }

    return { ok: true, ...summary, lastSyncAt: nowIso };
  } catch (err) {
    const code = err && typeof err === "object" && "code" in err ? err.code : "";
    const message = err instanceof Error ? err.message : String(err);

    if (code === "SHOPEE_AUTH") {
      setBadge("!", "#dc2626");
      await updateState({
        status: "shopee_login_required",
        lastMessage: message,
      });
      if (trigger === "auto") {
        await maybeNotifyAuthIssue(
          "dh-shopee-auth",
          "DealHoàn Sync: Phiên Shopee đã hết hạn",
          "Bấm vào đây để mở affiliate.shopee.vn và đăng nhập lại."
        );
      }
    } else if (code === "ADMIN_AUTH") {
      setBadge("!", "#d97706");
      await updateState({
        status: "admin_login_required",
        lastMessage: message,
      });
      if (trigger === "auto") {
        await maybeNotifyAuthIssue(
          "dh-admin-auth",
          "DealHoàn Sync: Chưa đăng nhập Admin",
          "Hãy đăng nhập trang Admin DealHoàn trên Chrome hoặc điền mã kết nối trong Cài đặt."
        );
      }
    } else {
      setBadge("!", "#dc2626");
      await updateState({
        status: "error",
        lastMessage: message,
      });
    }

    return { ok: false, code, message };
  } finally {
    syncInProgress = false;
  }
}

// Khởi tạo lịch tự động 30 phút ngay khi cài đặt / cập nhật / mở lại Chrome
chrome.runtime.onInstalled.addListener(async () => {
  const cfg = await getConfig();
  await scheduleAlarm(cfg.intervalMinutes);
});

chrome.runtime.onStartup.addListener(async () => {
  const cfg = await getConfig();
  await scheduleAlarm(cfg.intervalMinutes);
  if (cfg.intervalMinutes > 0) {
    const state = await getState();
    const lastMs = state.lastSyncAt ? Date.parse(state.lastSyncAt) : 0;
    const staleMs = Math.max(15, cfg.intervalMinutes - 5) * 60 * 1000;
    if (!lastMs || Date.now() - lastMs >= staleMs) {
      setTimeout(() => {
        void runSync("auto");
      }, 15_000);
    }
  }
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_NAME) {
    void runSync("auto");
  }
});

chrome.notifications.onClicked.addListener(async (notificationId) => {
  if (notificationId === "dh-shopee-auth") {
    chrome.tabs.create({ url: SHOPEE_REPORT_PAGE });
  } else if (notificationId === "dh-admin-auth") {
    const cfg = await getConfig();
    chrome.tabs.create({ url: `${cfg.siteUrl}/admin` });
  }
  chrome.notifications.clear(notificationId);
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    if (!msg || typeof msg !== "object") {
      sendResponse({ ok: false, message: "Invalid message" });
      return;
    }

    if (msg.type === "DH_GET_STATUS") {
      const [config, state, nextAlarmAt] = await Promise.all([
        getConfig(),
        getState(),
        getNextAlarmTime(),
      ]);
      sendResponse({
        ok: true,
        version: chrome.runtime.getManifest().version,
        syncing: syncInProgress,
        config: {
          intervalMinutes: config.intervalMinutes,
          siteUrl: config.siteUrl,
          hasCronSecret: Boolean(config.cronSecret),
          shopeeDays: config.shopeeDays,
          foodDays: config.foodDays,
        },
        state,
        nextAlarmAt,
      });
      return;
    }

    if (msg.type === "DH_SAVE_CONFIG") {
      const updated = await saveConfig(msg.payload || {});
      const nextAlarmAt = await getNextAlarmTime();
      sendResponse({
        ok: true,
        config: {
          intervalMinutes: updated.intervalMinutes,
          siteUrl: updated.siteUrl,
          hasCronSecret: Boolean(updated.cronSecret),
          shopeeDays: updated.shopeeDays,
          foodDays: updated.foodDays,
        },
        nextAlarmAt,
      });
      return;
    }

    if (msg.type === "DH_RUN_SYNC") {
      const trigger = msg.trigger || "manual";
      const result = await runSync(trigger);
      sendResponse(result);
      return;
    }

    sendResponse({ ok: false, message: "Unknown action" });
  })();

  return true; // keep async sendResponse channel open
});
