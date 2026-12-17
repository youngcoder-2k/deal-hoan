"use client";

import { useRef, useState } from "react";
import { ArrowRightIcon } from "@phosphor-icons/react/dist/csr/ArrowRight";
import { useSiteTheme } from "./site-theme-provider";
import { ChristmasGuidePlayIcon } from "./christmas-accents";
import s from "./guide-video.module.css";

export default function GuideVideo({ className }: { className?: string }) {
  const { isChristmas } = useSiteTheme();
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  function close() {
    dialog.current?.close();
    setOpen(false);
  }
  return (
    <>
      <button type="button" className={`${className ?? ""} ${s.trigger}`} aria-haspopup="dialog" onClick={() => {
        setOpen(true);
        dialog.current?.showModal();
      }}>
        {isChristmas ? (
          <>
            <ChristmasGuidePlayIcon />
            <span>Cách lấy link sản phẩm</span>
          </>
        ) : (
          <>
            Cách lấy link sản phẩm <ArrowRightIcon size={22} aria-hidden="true" />
          </>
        )}
      </button>
      <dialog ref={dialog} className={s.dialog} aria-labelledby="guide-video-title"
        onClose={() => setOpen(false)}
        onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
        <div className={s.panel}>
          <header className={s.header}>
            <h2 id="guide-video-title">Hướng dẫn mua hàng Shopee</h2>
            <button type="button" autoFocus onClick={close} aria-label="Đóng video">×</button>
          </header>
          {open && <video className={s.player} controls playsInline preload="metadata" aria-label="Hướng dẫn lấy link và mua hàng Shopee qua DealHoàn">
            <source src="/videos/huong-dan-shopee-mobile.mp4" media="(max-width: 767px)" type="video/mp4" />
            <source src="/videos/huong-dan-shopee-hd.mp4" type="video/mp4" />
            <a href="/videos/huong-dan-shopee-mobile.mp4">Tải video hướng dẫn</a>
          </video>}
          <p className={s.note}>58 giây · Không âm thanh · Làm theo chỉ dẫn trong video</p>
        </div>
      </dialog>
    </>
  );
}
