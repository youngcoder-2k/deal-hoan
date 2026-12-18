"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import s from "./security-shield.module.css";

type LockReason =
  | null
  | "clone_domain_detected"
  | "iframe_embed_detected"
  | "automation_detected";

const CANONICAL_ORIGIN = "https://dealhoan.com";
const REPORT_ENDPOINT = "/api/security/report";
// Canary endpoint reference (UI thật không bao giờ gọi — chỉ dùng làm mồi phát hiện công cụ quét bundle như REA)
const DECOY_CONFIG_ENDPOINT = "/api/internal/affiliate-config";
const ALLOWED_ENCODED_HOSTS = [
  "ZGVhbGhvYW4uY29t", // dealhoan.com
  "d3d3LmRlYWxob2FuLmNvbQ==", // www.dealhoan.com
  "bG9jYWxob3N0", // localhost
  "MTI3LjAuMC4x", // 127.0.0.1
];

function decodeBase64(val: string): string {
  try {
    return typeof atob === "function" ? atob(val) : "";
  } catch {
    return "";
  }
}

function isAuthorizedHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (h.endsWith(".dealhoan.com") || h.endsWith(".vercel.app")) return true;
  return ALLOWED_ENCODED_HOSTS.some((enc) => decodeBase64(enc) === h);
}

function sendSecurityBeacon(
  eventType:
    | "clone_domain_detected"
    | "iframe_embed_detected"
    | "devtools_detected"
    | "devtools_shortcut"
    | "automation_detected",
  extra: Record<string, string | undefined>,
  crossOriginFallback = false
) {
  try {
    const url = crossOriginFallback ? `${CANONICAL_ORIGIN}${REPORT_ENDPOINT}` : REPORT_ENDPOINT;
    const payload = JSON.stringify({
      eventType,
      path: typeof window !== "undefined" ? window.location.pathname : "/",
      viewport:
        typeof window !== "undefined" ? `${window.innerWidth}x${window.innerHeight}` : undefined,
      ...extra,
    });
    if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
      const blob = new Blob([payload], { type: "application/json" });
      if (navigator.sendBeacon(url, blob)) return;
    }
    void fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: payload,
      keepalive: true,
      mode: crossOriginFallback ? "cors" : "same-origin",
    }).catch(() => {});
  } catch {}
}

function detectAutomationSignals(): string | null {
  if (typeof window === "undefined" || typeof navigator === "undefined") return null;
  const nav = navigator as Navigator & { webdriver?: boolean };
  const win = window as Window & {
    __playwright?: unknown;
    __pw_manual?: unknown;
    _phantom?: unknown;
    callPhantom?: unknown;
    __nightmare?: unknown;
    domAutomation?: unknown;
    domAutomationController?: unknown;
  };
  if (nav.webdriver === true) return "navigator.webdriver";
  if (win.__playwright || win.__pw_manual) return "playwright_global";
  if (win._phantom || win.callPhantom || win.__nightmare) return "headless_global";
  if (win.domAutomation || win.domAutomationController) return "cdp_dom_automation";
  if (document.documentElement?.getAttribute("webdriver")) return "dom_webdriver_attr";
  return null;
}

export default function SecurityShield() {
  const pathname = usePathname();
  const [lockReason, setLockReason] = useState<LockReason>(null);
  const reportedRef = useRef<Record<string, number>>({});

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (pathname?.startsWith("/admin")) return;

    const hostname = window.location.hostname.toLowerCase();
    const params = new URLSearchParams(window.location.search);
    const forceTestShield = params.get("testShield") === "1";
    const isLocalHost = hostname === "localhost" || hostname === "127.0.0.1";

    const reportOnce = (
      eventType:
        | "clone_domain_detected"
        | "iframe_embed_detected"
        | "devtools_detected"
        | "devtools_shortcut"
        | "automation_detected",
      extra: Record<string, string | undefined>,
      crossOriginFallback = false
    ) => {
      const now = Date.now();
      const last = reportedRef.current[eventType] || 0;
      if (now - last < 45_000) return;
      reportedRef.current[eventType] = now;
      sendSecurityBeacon(eventType, extra, crossOriginFallback);
    };

    // 1. Khóa cứng bản clone chạy trên domain lạ hoặc mở từ file://
    if (!isAuthorizedHost(hostname) || window.location.protocol === "file:") {
      reportOnce(
        "clone_domain_detected",
        {
          clonedHost: hostname || "file",
          clonedHref: window.location.href,
          signal: "unauthorized_host",
        },
        true
      );
      queueMicrotask(() => setLockReason("clone_domain_detected"));
      const redirectTimer = window.setTimeout(() => {
        try {
          window.location.replace(CANONICAL_ORIGIN);
        } catch {}
      }, 900);
      return () => window.clearTimeout(redirectTimer);
    }

    // 2. Khóa cứng nếu bị domain lạ nhúng vào iframe
    let inForeignFrame = false;
    try {
      inForeignFrame = window.self !== window.top;
    } catch {
      inForeignFrame = true;
    }
    if (inForeignFrame) {
      reportOnce("iframe_embed_detected", {
        embedder: document.referrer || "unknown-frame",
        signal: "iframe_embedding",
      });
      queueMicrotask(() => setLockReason("iframe_embed_detected"));
      try {
        window.top?.location.replace(window.location.href);
      } catch {}
      return;
    }

    // Bỏ qua ở localhost dev (trừ khi bật ?testShield=1 để kiểm thử)
    if (isLocalHost && !forceTestShield) {
      return;
    }

    // Giữ tham chiếu mồi tĩnh để tool quét bundle (như REA) nhìn thấy, tuyệt đối không tự gọi
    void DECOY_CONFIG_ENDPOINT;

    // 3. Khóa cứng trình duyệt tự động / bot cào (Playwright, Puppeteer, Selenium, CDP)
    const automationSignal = detectAutomationSignals();
    if (automationSignal) {
      reportOnce("automation_detected", { signal: automationSignal });
      queueMicrotask(() => setLockReason("automation_detected"));
    }

    // 4. Chặn lưu trọn trang (Ctrl/Cmd+S) & ghi nhận âm thầm phím tắt DevTools/View Source (không khóa màn hình khách thật)
    const onKeyDown = (e: KeyboardEvent) => {
      const key = (e.key || "").toLowerCase();
      const ctrlOrMeta = e.ctrlKey || e.metaKey;

      if (ctrlOrMeta && key === "s") {
        e.preventDefault();
        e.stopPropagation();
        reportOnce("devtools_shortcut", { signal: "save_page_blocked" });
        return;
      }

      const isInspectKey =
        key === "f12" ||
        (ctrlOrMeta && e.shiftKey && (key === "i" || key === "j" || key === "c" || key === "k")) ||
        (e.metaKey && e.altKey && (key === "i" || key === "j" || key === "c" || key === "u")) ||
        (ctrlOrMeta && key === "u");

      if (isInspectKey) {
        reportOnce("devtools_shortcut", {
          signal: `${ctrlOrMeta ? "mod+" : ""}${e.shiftKey ? "shift+" : ""}${e.altKey ? "alt+" : ""}${key}`,
        });
      }
    };

    const onDragStart = (e: DragEvent) => {
      if (e.target instanceof HTMLImageElement) {
        e.preventDefault();
      }
    };

    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("dragstart", onDragStart, true);

    // 5. Theo dõi âm thầm khi có người mở Console inspect (không dùng vòng lặp debugger, không khóa màn hình gây phiền khách)
    const rawDebug = console.debug.bind(console);
    const origLog = console.log;
    const origInfo = console.info;
    const origTable = console.table;
    const origDir = console.dir;
    const noop = () => {};

    if (!isLocalHost) {
      console.log = noop;
      console.info = noop;
      console.table = noop;
      console.dir = noop;
    }

    const runSilentConsoleProbe = () => {
      try {
        let getterHit = false;
        const decoy = new Image();
        Object.defineProperty(decoy, "id", {
          get() {
            getterHit = true;
            return "";
          },
        });
        rawDebug("%c", decoy);
        if (getterHit) {
          reportOnce("devtools_detected", { signal: "console_inspector_probe" });
        }
      } catch {}
    };

    const intervalId = window.setInterval(runSilentConsoleProbe, 3000);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("dragstart", onDragStart, true);
      if (!isLocalHost) {
        console.log = origLog;
        console.info = origInfo;
        console.table = origTable;
        console.dir = origDir;
      }
    };
  }, [pathname]);

  if (!lockReason) return null;

  const title =
    lockReason === "clone_domain_detected"
      ? "Phát hiện trang web giả mạo / sao chép"
      : lockReason === "iframe_embed_detected"
        ? "Không cho phép nhúng DealHoàn"
        : "Phát hiện công cụ tự động / cào dữ liệu";

  const desc =
    lockReason === "clone_domain_detected"
      ? "Bạn đang truy cập bản sao không chính thức. Đang chuyển hướng về trang chính thức dealhoan.com…"
      : lockReason === "iframe_embed_detected"
        ? "Vì lý do bảo mật tài khoản và hoàn tiền, DealHoàn chỉ hoạt động trực tiếp tại dealhoan.com."
        : "Hệ thống bảo vệ DealHoàn đã tạm khóa hiển thị do phát hiện trình duyệt tự động. Vui lòng truy cập bằng trình duyệt thông thường.";

  return (
    <div className={s.overlay} role="alertdialog" aria-modal="true" aria-label={title}>
      <div className={s.card}>
        <div className={s.iconRing} aria-hidden="true">
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
            <line x1="12" y1="8" x2="12" y2="12" />
            <line x1="12" y1="16" x2="12.01" y2="16" />
          </svg>
        </div>
        <h2 className={s.title}>{title}</h2>
        <p className={s.desc}>{desc}</p>
        <button
          type="button"
          className={s.reloadBtn}
          onClick={() => {
            if (lockReason === "clone_domain_detected" || lockReason === "iframe_embed_detected") {
              window.location.href = CANONICAL_ORIGIN;
            } else {
              window.location.reload();
            }
          }}
        >
          {lockReason === "clone_domain_detected" || lockReason === "iframe_embed_detected"
            ? "Về DealHoàn chính thức"
            : "Tải lại trang"}
        </button>
      </div>
    </div>
  );
}
