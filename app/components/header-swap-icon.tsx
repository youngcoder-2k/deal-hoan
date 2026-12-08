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
 * Static circular orange Gift badge on the account wallet pill.
 */
export function WalletAvatarSwap({
  avatarUrl: _avatarUrl,
  fallbackInitial: _fallbackInitial,
}: {
  avatarUrl?: string | null;
  fallbackInitial?: string;
}) {
  void _avatarUrl;
  void _fallbackInitial;
  return (
    <span className={`account-avatar ${s.giftBadge}`} aria-hidden="true">
      <GiftIcon size={13} weight="fill" aria-hidden="true" />
    </span>
  );
}
