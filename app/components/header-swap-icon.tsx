"use client";

import { FlameIcon } from "@phosphor-icons/react/dist/csr/Flame";
import { TagIcon } from "@phosphor-icons/react/dist/csr/Tag";
import { GiftIcon } from "@phosphor-icons/react/dist/csr/Gift";
import s from "./header-swap-icon.module.css";

/**
 * Alternates Flame (Săn Deal) and Tag (Mã giảm giá) every 3s via pure CSS.
 */
export function DealHubSwapIcon({ size = 18 }: { size?: number }) {
  return (
    <span
      className={s.iconWrap}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <span className={s.iconLayer}>
        <FlameIcon size={size} weight="fill" aria-hidden="true" />
      </span>
      <span className={`${s.iconLayer} ${s.iconLayerSecond}`}>
        <TagIcon size={size} weight="fill" aria-hidden="true" />
      </span>
    </span>
  );
}

/**
 * Alternates user avatar/initial and Gift icon (Mời bạn / Quà tặng) every 3s
 * inside the circular account badge with zero layout shift.
 */
export function WalletAvatarSwap({
  avatarUrl,
  fallbackInitial,
}: {
  avatarUrl?: string | null;
  fallbackInitial: string;
}) {
  return (
    <span className={`account-avatar ${s.avatarWrap}`} aria-hidden="true">
      <span className={s.avatarLayer}>
        {avatarUrl ? (
          <img src={avatarUrl} alt="" />
        ) : (
          fallbackInitial
        )}
      </span>
      <span className={`${s.avatarLayer} ${s.giftLayer}`}>
        <GiftIcon size={13} weight="fill" aria-hidden="true" />
      </span>
    </span>
  );
}
