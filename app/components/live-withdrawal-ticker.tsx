"use client";

import { useEffect, useState } from "react";
import type { PublicWithdrawalTickerItem } from "@/lib/deals/public-withdrawals";

const STEP_INTERVAL_MS = 4400;
const TRANSITION_MS = 480;

function formatVnd(amount: number): string {
  return `${Math.max(0, Math.round(amount)).toLocaleString("vi-VN")}đ`;
}

export default function LiveWithdrawalTicker({
  initialItems,
}: {
  initialItems: PublicWithdrawalTickerItem[];
}) {
  const [items, setItems] = useState<PublicWithdrawalTickerItem[]>(initialItems);
  const [index, setIndex] = useState(0);
  const [animate, setAnimate] = useState(true);
  const [paused, setPaused] = useState(false);

  // Chỉ tải bổ sung nếu SSR chưa có dữ liệu (tránh gọi API + Supabase thừa trên mỗi lượt mở trang chủ)
  useEffect(() => {
    if (initialItems.length > 0) return;
    let active = true;
    const controller = new AbortController();

    fetch("/api/withdrawals/recent", {
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { items?: PublicWithdrawalTickerItem[] } | null) => {
        if (!active || !data || !Array.isArray(data.items)) return;
        setItems((prev) => {
          const prevKey = prev.map((x) => `${x.id}:${x.amount}`).join("|");
          const nextKey = data.items!.map((x) => `${x.id}:${x.amount}`).join("|");
          if (prevKey === nextKey) return prev;
          setIndex(0);
          setAnimate(false);
          return data.items!;
        });
      })
      .catch(() => {
        // Keep SSR items silently on network error
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [initialItems.length]);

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
