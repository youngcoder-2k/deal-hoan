const statusPill = document.getElementById("status-pill");
const lastMessageEl = document.getElementById("last-message");
const lastSyncTimeEl = document.getElementById("last-sync-time");
const nextSyncTimeEl = document.getElementById("next-sync-time");
const btnSyncNow = document.getElementById("btn-sync-now");
const segButtons = Array.from(document.querySelectorAll(".seg-btn"));
const linkAdmin = document.getElementById("link-admin");
const inputSiteUrl = document.getElementById("input-site-url");
const inputCronSecret = document.getElementById("input-cron-secret");
const btnSaveAdv = document.getElementById("btn-save-adv");
const advFeedback = document.getElementById("adv-feedback");

function formatClock(isoOrMs) {
  if (!isoOrMs) return "—";
  const d = new Date(isoOrMs);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function formatRelative(isoOrMs) {
  if (!isoOrMs) return "—";
  const ms = typeof isoOrMs === "number" ? isoOrMs : Date.parse(isoOrMs);
  if (!Number.isFinite(ms)) return "—";
  const diffMin = Math.round((Date.now() - ms) / 60000);
  if (diffMin <= 0) return "Vừa xong";
  if (diffMin < 60) return `${diffMin}p trước`;
  return formatClock(ms);
}

function renderStatus(res) {
  if (!res || !res.ok) return;
  const { syncing, config, state, nextAlarmAt } = res;

  // Status pill
  statusPill.className = "pill";
  if (syncing || state.status === "syncing") {
    statusPill.classList.add("pill-syncing");
    statusPill.textContent = "Đang đồng bộ...";
  } else if (state.status === "shopee_login_required") {
    statusPill.classList.add("pill-error");
    statusPill.textContent = "Hết phiên Shopee";
  } else if (state.status === "admin_login_required") {
    statusPill.classList.add("pill-warn");
    statusPill.textContent = "Cần đăng nhập Admin";
  } else if (state.status === "error") {
    statusPill.classList.add("pill-error");
    statusPill.textContent = "Có lỗi";
  } else if (config.intervalMinutes > 0) {
    statusPill.classList.add("pill-ok");
    statusPill.textContent = `Tự động · ${config.intervalMinutes}p`;
  } else {
    statusPill.classList.add("pill-idle");
    statusPill.textContent = "Thủ công";
  }

  lastMessageEl.textContent = state.lastMessage || "Sẵn sàng đồng bộ Shopee + ShopeeFood";
  lastSyncTimeEl.textContent = formatRelative(state.lastSyncAt);
  nextSyncTimeEl.textContent = config.intervalMinutes > 0 && nextAlarmAt ? formatClock(nextAlarmAt) : "Đã tắt";

  btnSyncNow.disabled = Boolean(syncing);
  btnSyncNow.textContent = syncing ? "Đang đồng bộ Shopee + ShopeeFood..." : "Đồng bộ Shopee + ShopeeFood ngay";

  for (const btn of segButtons) {
    const val = Number(btn.dataset.interval);
    btn.classList.toggle("active", val === Number(config.intervalMinutes));
  }

  if (document.activeElement !== inputSiteUrl) {
    inputSiteUrl.value = config.siteUrl || "https://www.dealhoan.com";
  }
  inputCronSecret.placeholder = config.hasCronSecret
    ? "Đã lưu mã (nhập mới để thay đổi)"
    : "Để trống = dùng phiên Admin Chrome";
  linkAdmin.href = `${(config.siteUrl || "https://www.dealhoan.com").replace(/\/+$/, "")}/admin`;
}

function refreshStatus() {
  chrome.runtime.sendMessage({ type: "DH_GET_STATUS" }, (res) => {
    if (chrome.runtime.lastError) return;
    renderStatus(res);
  });
}

btnSyncNow.addEventListener("click", () => {
  btnSyncNow.disabled = true;
  btnSyncNow.textContent = "Đang đồng bộ Shopee + ShopeeFood...";
  statusPill.className = "pill pill-syncing";
  statusPill.textContent = "Đang đồng bộ...";

  chrome.runtime.sendMessage({ type: "DH_RUN_SYNC", trigger: "manual" }, () => {
    refreshStatus();
  });
});

for (const btn of segButtons) {
  btn.addEventListener("click", () => {
    const intervalMinutes = Number(btn.dataset.interval);
    chrome.runtime.sendMessage(
      { type: "DH_SAVE_CONFIG", payload: { intervalMinutes } },
      () => refreshStatus()
    );
  });
}

btnSaveAdv.addEventListener("click", () => {
  const payload = {
    siteUrl: inputSiteUrl.value.trim() || "https://www.dealhoan.com",
  };
  if (inputCronSecret.value.trim()) {
    payload.cronSecret = inputCronSecret.value.trim();
  }
  chrome.runtime.sendMessage({ type: "DH_SAVE_CONFIG", payload }, (res) => {
    if (res?.ok) {
      inputCronSecret.value = "";
      advFeedback.textContent = "✓ Đã lưu cài đặt";
      setTimeout(() => {
        advFeedback.textContent = "";
      }, 2500);
      refreshStatus();
    }
  });
});

refreshStatus();
