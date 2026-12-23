"use client";

import { useEffect, useRef, useState } from "react";
import type { PublicWithdrawalTickerItem } from "@/lib/deals/public-withdrawals";

const STEP_INTERVAL_MS = 4400;
const TRANSITION_MS = 480;

function formatVnd(amount: number): string {
  return `${Math.max(0, Math.round(amount)).toLocaleString("vi-VN")}đ`;
}

function buildItemsKey(list: PublicWithdrawalTickerItem[]): string {
  return list.map((x) => `${x.id}:${x.completedAt}:${x.amount}`).join("|");
}

function sortNewestFirst(list: PublicWithdrawalTickerItem[]): PublicWithdrawalTickerItem[] {
  return [...list].sort((a, b) => {
    const ta = a.completedAt ? Date.parse(a.completedAt) : 0;
    const tb = b.completedAt ? Date.parse(b.completedAt) : 0;
    return (Number.isFinite(tb) ? tb : 0) - (Number.isFinite(ta) ? ta : 0);
  });
}

export default function LiveWithdrawalTicker({
  initialItems,
}: {
  initialItems: PublicWithdrawalTickerItem[];
}) {
  const [items, setItems] = useState<PublicWithdrawalTickerItem[]>(() =>
    sortNewestFirst(initialItems)
  );
  const itemsKeyRef = useRef<string>(buildItemsKey(items));
  const [index, setIndex] = useState(0);
  const [animate, setAnimate] = useState(true);
  const [paused, setPaused] = useState(false);

  // Luôn đồng bộ dữ liệu mới nhất khi mở trang hoặc quay lại tab (đảm bảo user rút tiền mới luôn hiển thị đầu tiên)
  useEffect(() => {
    const sorted = sortNewestFirst(initialItems);
    const nextKey = buildItemsKey(sorted);
    if (nextKey === itemsKeyRef.current) return;
    itemsKeyRef.current = nextKey;
    setItems(sorted);
    setIndex(0);
    setAnimate(false);
  }, [initialItems]);

  useEffect(() => {
    let active = true;
    let lastFetchAt = 0;
    let activeController: AbortController | null = null;

    const fetchLatest = () => {
      const now = Date.now();
      if (now - lastFetchAt < 25_000) return;
      lastFetchAt = now;
      activeController?.abort();
      const controller = new AbortController();
      activeController = controller;

      fetch("/api/withdrawals/recent", {
        cache: "no-store",
        signal: controller.signal,
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { items?: PublicWithdrawalTickerItem[] } | null) => {
          if (!active || !data || !Array.isArray(data.items) || data.items.length === 0) return;
          const sorted = sortNewestFirst(data.items);
          const nextKey = buildItemsKey(sorted);
          if (nextKey === itemsKeyRef.current) return;
          itemsKeyRef.current = nextKey;
          setItems(sorted);
          setIndex(0);
          setAnimate(false);
        })
        .catch(() => {
          // Keep SSR items silently on network error
        });
    };

    fetchLatest();

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        fetchLatest();
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      active = false;
      activeController?.abort();
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, []);

  // Re-enable smooth transition right after snapping back to index 0
  useEffect(() => {
    if (animate) return;
    const raf = window.requestAnimationFrame(() => {
      setAnimate(true);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [animate]);

  // Advance through every real withdrawal from first to last, then repeat seamlessly
  useEffect(() => {
    if (items.length <= 1 || paused) return;
    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reducedMotion) return;

    const timer = window.setInterval(() => {
      setAnimate(true);
      setIndex((prev) => (prev >= items.length ? 0 : prev + 1));
    }, STEP_INTERVAL_MS);

    return () => window.clearInterval(timer);
  }, [items.length, paused]);

  // Safety snap-back to 0 after sliding onto the cloned first row (handles background tabs too)
  useEffect(() => {
    if (items.length <= 1 || index !== items.length) return;
    const snapTimer = window.setTimeout(() => {
      setAnimate(false);
      setIndex(0);
    }, TRANSITION_MS + 40);
    return () => window.clearTimeout(snapTimer);
  }, [index, items.length]);

  const handleTransitionEnd = () => {
    if (items.length > 1 && index >= items.length) {
      setAnimate(false);
      setIndex(0);
    }
  };

  if (items.length === 0) {
    return (
      <div className="live" aria-label="Hoạt động hoàn tiền trực tiếp">
        <b>
          <i />
          LIVE
        </b>
        <div className="live-ticker">
          <div className="live-ticker-items">
            <span>
              Rút tiền hoàn miễn phí về ngân hàng từ <strong>10.000đ</strong>
            </span>
          </div>
        </div>
      </div>
    );
  }

  const trackItems = items.length > 1 ? [...items, items[0]] : items;

  return (
    <div
      className="live"
      aria-label="Hoạt động rút tiền trực tiếp"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      <b>
        <i />
        LIVE
      </b>
      <div className="live-ticker">
        <div
          className="live-ticker-items"
          onTransitionEnd={handleTransitionEnd}
          style={{
            transform: `translateY(${index * -22}px)`,
            transition: animate
              ? `transform ${TRANSITION_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`
              : "none",
          }}
        >
          {trackItems.map((item, i) => (
            <span key={`${item.id}-${i}`}>
              {item.displayName} vừa rút <strong>{formatVnd(item.amount)}</strong> về{" "}
              {item.bankShort}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
