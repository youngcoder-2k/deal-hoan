"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import s from "./security-shield.module.css";

type LockReason =
  | null
  | "clone_domain_detected"
  | "iframe_embed_detected"
  | "devtools_detected"
  | "automation_detected";

const CANONICAL_ORIGIN = "https://dealhoan.com";
const REPORT_ENDPOINT = "/api/security/report";
// Tạm thời mở lại DevTools / F12 để kiểm tra web — đổi về `true` khi muốn khóa lại
const BLOCK_DEVTOOLS = false;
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

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA") return true;
  return target.isContentEditable;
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
    const rawFetch = (window as Window & { __dhOrigFetch?: typeof window.fetch }).__dhOrigFetch || window.fetch;
    void rawFetch(url, {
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

function triggerHardWipe(targetUrl: string) {
  try {
    document.documentElement.innerHTML = "";
  } catch {}
  try {
    window.location.replace(targetUrl);
  } catch {}
}

export default function SecurityShield() {
  const pathname = usePathname();
  const [lockReason, setLockReason] = useState<LockReason>(null);
  const lockedRef = useRef<LockReason>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const reportedRef = useRef<Record<string, number>>({});

  // Đồng bộ khóa toàn bộ nội dung trang & chống xóa/ẩn lớp phủ bằng tab Elements
  useEffect(() => {
    lockedRef.current = lockReason;
    if (typeof document === "undefined") return;

    if (!lockReason) {
      document.documentElement.removeAttribute("data-shield-locked");
      return;
    }

    document.documentElement.setAttribute("data-shield-locked", "1");

    const observer = new MutationObserver(() => {
      if (!lockedRef.current) return;
      const overlayEl = overlayRef.current;
      const attrMissing = document.documentElement.getAttribute("data-shield-locked") !== "1";
      const overlayDetached = !overlayEl || !document.body.contains(overlayEl);
      let overlayHidden = false;
      if (overlayEl) {
        const cs = window.getComputedStyle(overlayEl);
        overlayHidden =
          cs.display === "none" ||
          cs.visibility === "hidden" ||
          parseFloat(cs.opacity || "1") < 0.5;
      }

      if (attrMissing || overlayDetached || overlayHidden) {
        triggerHardWipe(
          lockedRef.current === "clone_domain_detected" ||
            lockedRef.current === "iframe_embed_detected"
            ? CANONICAL_ORIGIN
            : "about:blank"
        );
      }
    });

    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-shield-locked", "style", "class"],
      childList: true,
      subtree: true,
    });

    return () => {
      lockedRef.current = null;
      observer.disconnect();
      document.documentElement.removeAttribute("data-shield-locked");
    };
  }, [lockReason]);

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
      if (now - last < 30_000) return;
      reportedRef.current[eventType] = now;
      sendSecurityBeacon(eventType, extra, crossOriginFallback);
    };

    const activateLock = (reason: Exclude<LockReason, null>) => {
      lockedRef.current = reason;
      document.documentElement.setAttribute("data-shield-locked", "1");
      queueMicrotask(() => setLockReason(reason));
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
      activateLock("clone_domain_detected");
      const redirectTimer = window.setTimeout(() => {
        triggerHardWipe(CANONICAL_ORIGIN);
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
      activateLock("iframe_embed_detected");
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
      activateLock("automation_detected");
    }

    // 4. Chặn gọi API mới khi đang trong trạng thái khóa DevTools (ngăn quay lại luồng Network)
    const winWithFetch = window as Window & { __dhOrigFetch?: typeof window.fetch };
    const origFetch = window.fetch.bind(window);
    winWithFetch.__dhOrigFetch = origFetch;
    window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      if (lockedRef.current) {
        const urlStr =
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.href
              : input.url;
        if (!urlStr.includes(REPORT_ENDPOINT)) {
          return Promise.reject(new Error("Blocked by security shield"));
        }
      }
      return origFetch(input, init);
    }) as typeof window.fetch;

    const origXhrOpen = XMLHttpRequest.prototype.open;
    const origXhrSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function (
      method: string,
      url: string | URL,
      async?: boolean,
      username?: string | null,
      password?: string | null
    ) {
      (this as XMLHttpRequest & { __dhUrl?: string }).__dhUrl = String(url);
      return origXhrOpen.call(this, method, url, async ?? true, username ?? null, password ?? null);
    };
    XMLHttpRequest.prototype.send = function (body?: Document | XMLHttpRequestBodyInit | null) {
      const targetUrl = (this as XMLHttpRequest & { __dhUrl?: string }).__dhUrl || "";
      if (lockedRef.current && !targetUrl.includes(REPORT_ENDPOINT)) {
        try {
          this.abort();
        } catch {}
        return;
      }
      return origXhrSend.call(this, body);
    };

    // 5. Ghi đè & xóa sạch console trên production để ngăn đọc dữ liệu qua Console
    const rawDebug = console.debug.bind(console);
    const rawClear = console.clear.bind(console);
    const origLog = console.log;
    const origInfo = console.info;
    const origWarn = console.warn;
    const origTable = console.table;
    const origDir = console.dir;
    const origTrace = console.trace;
    const noop = () => {};

    if (!BLOCK_DEVTOOLS && !forceTestShield) {
      return () => {
        window.fetch = origFetch;
        delete winWithFetch.__dhOrigFetch;
        XMLHttpRequest.prototype.open = origXhrOpen;
        XMLHttpRequest.prototype.send = origXhrSend;
      };
    }

    if (!isLocalHost) {
      console.log = noop;
      console.info = noop;
      console.warn = noop;
      console.table = noop;
      console.dir = noop;
      console.trace = noop;
    }

    // 6. Bộ dò DevTools đa tầng (chạy ngay khi vào trang + lặp mỗi 650ms)
    const runDevtoolsProbe = () => {
      let detectedSignal: string | null = null;

      // Tầng A: Console Image getter probe (phát hiện kể cả khi đã bấm "Deactivate breakpoints")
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
          detectedSignal = "console_inspector_probe";
        }
      } catch {}

      // Tầng B: Error stack getter probe (phát hiện mở Console/Network trên Chromium & Safari)
      if (!detectedSignal) {
        try {
          let stackHit = false;
          const errProbe = new Error();
          Object.defineProperty(errProbe, "stack", {
            get() {
              stackHit = true;
              return "";
            },
          });
          rawDebug(errProbe);
          if (stackHit) {
            detectedSignal = "error_stack_probe";
          }
        } catch {}
      }

      // Tầng C: Bẫy timing `debugger` — làm đóng băng thực thi & bắt dính DevTools ở mọi tab (Elements, Network, Sources, undocked)
      if (!detectedSignal) {
        try {
          const start = performance.now();
          (function () {}).constructor("debugger")();
          const elapsed = performance.now() - start;
          if (elapsed > 85) {
            detectedSignal = `debugger_trap_${Math.round(elapsed)}ms`;
          }
        } catch {}
      }

      if (detectedSignal) {
        try {
          rawClear();
        } catch {}
        reportOnce("devtools_detected", { signal: detectedSignal });
        activateLock("devtools_detected");
      }
    };

    // 7. Chặn chuột phải (trừ ô input/textarea để khách vẫn dán link sản phẩm), chặn mọi phím tắt mở DevTools / Network / Source / Save / Print
    const onContextMenu = (e: MouseEvent) => {
      if (isEditableElement(e.target)) return;
      e.preventDefault();
      e.stopPropagation();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const key = (e.key || "").toLowerCase();
      const ctrlOrMeta = e.ctrlKey || e.metaKey;

      const isDevtoolsOrNetworkShortcut =
        key === "f12" ||
        (ctrlOrMeta &&
          e.shiftKey &&
          (key === "i" || key === "j" || key === "c" || key === "k" || key === "e" || key === "m")) ||
        (e.metaKey &&
          e.altKey &&
          (key === "i" || key === "j" || key === "c" || key === "u" || key === "e" || key === "k")) ||
        (ctrlOrMeta && (key === "u" || key === "s" || key === "p"));

      if (isDevtoolsOrNetworkShortcut) {
        e.preventDefault();
        e.stopPropagation();
        const combo = `${ctrlOrMeta ? "mod+" : ""}${e.shiftKey ? "shift+" : ""}${e.altKey ? "alt+" : ""}${key}`;
        reportOnce("devtools_shortcut", { signal: combo });

        // Nếu bấm phím tắt mở DevTools / Network / Source -> khóa ngay để chặn kịp trước khi panel kịp ghi nhận
        if (key !== "p") {
          activateLock("devtools_detected");
        }
        window.setTimeout(runDevtoolsProbe, 90);
        window.setTimeout(runDevtoolsProbe, 350);
      }
    };

    const onDragStart = (e: DragEvent) => {
      if (e.target instanceof HTMLImageElement) {
        e.preventDefault();
      }
    };

    const onResize = () => {
      window.setTimeout(runDevtoolsProbe, 120);
    };

    window.addEventListener("contextmenu", onContextMenu, true);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("dragstart", onDragStart, true);
    window.addEventListener("resize", onResize, { passive: true });

    // Chạy kiểm tra ngay lập tức (bắt dính trường hợp mở sẵn DevTools/Network trước khi gõ URL) + lặp định kỳ
    runDevtoolsProbe();
    const intervalId = window.setInterval(runDevtoolsProbe, 650);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener("contextmenu", onContextMenu, true);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("dragstart", onDragStart, true);
      window.removeEventListener("resize", onResize);
      window.fetch = origFetch;
      delete winWithFetch.__dhOrigFetch;
      XMLHttpRequest.prototype.open = origXhrOpen;
      XMLHttpRequest.prototype.send = origXhrSend;
      if (!isLocalHost) {
        console.log = origLog;
        console.info = origInfo;
        console.warn = origWarn;
        console.table = origTable;
        console.dir = origDir;
        console.trace = origTrace;
      }
    };
  }, [pathname]);

  if (!lockReason || typeof document === "undefined") return null;

  const title =
    lockReason === "clone_domain_detected"
      ? "Phát hiện trang web giả mạo / sao chép"
      : lockReason === "iframe_embed_detected"
        ? "Không cho phép nhúng DealHoàn"
        : lockReason === "automation_detected"
          ? "Phát hiện công cụ tự động / cào dữ liệu"
          : "Không cho phép mở DevTools / Kiểm tra mạng";

  const desc =
    lockReason === "clone_domain_detected"
      ? "Bạn đang truy cập bản sao không chính thức. Đang chuyển hướng về trang chính thức dealhoan.com…"
      : lockReason === "iframe_embed_detected"
        ? "Vì lý do bảo mật tài khoản và hoàn tiền, DealHoàn chỉ hoạt động trực tiếp tại dealhoan.com."
        : "Hệ thống bảo vệ DealHoàn đã tạm ngưng hiển thị và chặn kết nối mạng do phát hiện thao tác kiểm tra mã nguồn / DevTools. Vui lòng đóng hoàn toàn DevTools rồi tải lại trang.";

  return createPortal(
    <div
      ref={overlayRef}
      data-security-overlay="true"
      className={s.overlay}
      role="alertdialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className={s.card}>
        <div className={s.iconRing} aria-hidden="true">
          <svg
            width="28"
            height="28"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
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
            : "Tôi đã đóng DevTools — Tải lại trang"}
        </button>
      </div>
    </div>,
    document.body
  );
}
