"use client";

import Image from "next/image";
import Link from "next/link";
import { SantaHatMark } from "./christmas-accents";

export function HeaderLogo() {
  return (
    <Link href="/" className="header-logo" aria-label="Deal Hoàn – Trang chủ">
      <SantaHatMark />
      <Image
        src="/brand/deal-hoan-header.webp"
        alt="Deal Hoàn"
        width={930}
        height={200}
        sizes="(max-width: 374px) 144px, (max-width: 768px) 163px, 200px"
        loading="eager"
      />
    </Link>
  );
}
