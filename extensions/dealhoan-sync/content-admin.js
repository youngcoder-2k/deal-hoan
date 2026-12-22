/**
 * Bridge nhẹ CHỈ chạy trên trang Admin DealHoàn (tuyệt đối KHÔNG chạy trên Shopee).
 * Giúp trang Admin nhận biết Extension đã cài và cho phép bấm "Đồng bộ ngay (1 Click)".
 */
(function () {
  const PAGE_SRC = "dealhoan-admin-page";
  const EXT_SRC = "dealhoan-sync-ext";

  function postToPage(payload) {
    window.postMessage({ source: EXT_SRC, ...payload }, window.location.origin);
  }

  function broadcastStatus() {
    try {
      chrome.runtime.sendMessage({ type: "DH_GET_STATUS" }, (res) => {
        if (chrome.runtime.lastError || !res) return;
        postToPage({ type: "DH_EXT_STATUS", data: res });
      });
    } catch {
      // extension reloaded
    }
  }

  window.addEventListener("message", (event) => {
    if (event.source !== window || event.origin !== window.location.origin) return;
    const msg = event.data;
    if (!msg || msg.source !== PAGE_SRC) return;

    if (msg.type === "DH_EXT_PING") {
      broadcastStatus();
      return;
    }

    if (msg.type === "DH_EXT_SYNC_NOW") {
      try {
        chrome.runtime.sendMessage({ type: "DH_RUN_SYNC", trigger: "admin_page" }, (res) => {
          if (chrome.runtime.lastError) {
            postToPage({
              type: "DH_EXT_SYNC_RESULT",
              requestId: msg.requestId,
              data: { ok: false, message: "Extension vừa cập nhật, hãy tải lại trang Admin (F5)." },
            });
            return;
          }
          postToPage({
            type: "DH_EXT_SYNC_RESULT",
            requestId: msg.requestId,
            data: res || { ok: false, message: "Không nhận được phản hồi từ Extension." },
          });
          broadcastStatus();
        });
      } catch {
        postToPage({
          type: "DH_EXT_SYNC_RESULT",
          requestId: msg.requestId,
          data: { ok: false, message: "Không kết nối được tới Extension." },
        });
      }
    }
  });

  // Tự báo danh khi trang Admin vừa mở
  broadcastStatus();
})();
