"use client";

import { useEffect } from "react";

export default function ServiceWorkerRegister() {
  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;

    const host = window.location.hostname;
    const isLocal =
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host.endsWith(".local");

    // Trên localhost: gỡ sạch Service Worker & cache cũ để dev/preview luôn tải đúng chunk mới nhất
    if (isLocal) {
      const hadController = Boolean(navigator.serviceWorker.controller);
      void (async () => {
        try {
          const regs = await navigator.serviceWorker.getRegistrations();
          const unregistered = await Promise.all(regs.map((r) => r.unregister()));
          if ("caches" in window) {
            const keys = await caches.keys();
            await Promise.all(keys.map((k) => caches.delete(k)));
          }
          if (hadController && unregistered.some(Boolean)) {
            const flag = "__dealhoan_local_sw_cleaned";
            if (!sessionStorage.getItem(flag)) {
              sessionStorage.setItem(flag, "1");
              window.location.reload();
            }
          }
        } catch {}
      })();
      return;
    }

    let refreshing = false;

    // Khi Service Worker mới kích hoạt, tự động làm mới để lấy giao diện mới nhất
    const onControllerChange = () => {
      if (!refreshing) {
        refreshing = true;
        window.location.reload();
      }
    };
    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);

    const register = async () => {
      try {
        const reg = await navigator.serviceWorker.register("/sw.js", {
          scope: "/",
        });

        // Check for waiting worker
        if (reg.waiting) {
          reg.waiting.postMessage({ type: "SKIP_WAITING" });
        }

        // Check for incoming updates
        reg.addEventListener("updatefound", () => {
          const newWorker = reg.installing;
          if (!newWorker) return;
          newWorker.addEventListener("statechange", () => {
            if (newWorker.state === "installed" && navigator.serviceWorker.controller) {
              newWorker.postMessage({ type: "SKIP_WAITING" });
            }
          });
        });

        // Chủ động kiểm tra cập nhật mỗi khi người dùng truy cập
        try {
          await reg.update();
        } catch {}
      } catch (error) {
        console.debug("[SW] Registration skipped or failed:", error);
      }
    };

    if (document.readyState === "complete") {
      void register();
      return () => {
        navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
      };
    }

    window.addEventListener("load", register);
    return () => {
      window.removeEventListener("load", register);
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
    };
  }, []);

  return null;
}
