import { useId, useMemo, useState } from "react";
import { ArrowUpRightIcon } from "@phosphor-icons/react/dist/csr/ArrowUpRight";
import { BasketIcon } from "@phosphor-icons/react/dist/csr/Basket";
import { BowlFoodIcon } from "@phosphor-icons/react/dist/csr/BowlFood";
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { CopyIcon } from "@phosphor-icons/react/dist/csr/Copy";
import { HandbagSimpleIcon } from "@phosphor-icons/react/dist/csr/HandbagSimple";
import { HouseIcon } from "@phosphor-icons/react/dist/csr/House";
import { TagIcon } from "@phosphor-icons/react/dist/csr/Tag";
import { TShirtIcon } from "@phosphor-icons/react/dist/csr/TShirt";
import type { LiveVoucherLink, LiveVoucherPost } from "@/lib/deals/telegram-vouchers";
import { getVietnamNowParts } from "@/lib/deals/flash-deals-shared";
import { getVoucherDisplay } from "./voucher-display";
import s from "./ma-giam-gia.module.css";

const icons = {
  bag: HandbagSimpleIcon, home: HouseIcon, basket: BasketIcon,
  food: BowlFoodIcon, shirt: TShirtIcon, tag: TagIcon,
};

// Some alerts contain internal campaign IDs which cannot be entered at checkout.
function isBannerOnly(post: LiveVoucherPost) {
  return post.category === "back" &&
    post.links.some(({ cleanShopeeUrl }) => /shopee\.vn\/m\//i.test(cleanShopeeUrl)) &&
    !post.links.some(({ cleanShopeeUrl }) => /shopee\.vn\/user\/voucher-wallet/i.test(cleanShopeeUrl));
}

const SHOPEE_VOUCHER_WALLET_LINK: LiveVoucherLink = {
  label: "Mở Kho Voucher Shopee",
  cleanShopeeUrl: "https://shopee.vn/user/voucher-wallet",
  isProduct: false,
};

function actionLabel(link: LiveVoucherLink) {
  if (link.isProduct) return "Săn ngay";
  if (/list/i.test(link.label)) return "Xem món áp mã";
  if (/kho voucher/i.test(link.label)) return "Mở Kho Voucher";
  if (/nhập mã/i.test(link.label)) return "Nhập mã Shopee";
  return "Lưu trên Shopee";
}

type RowProps = {
  post: LiveVoucherPost;
  slotLabel?: string;
  expired: boolean;
  copiedKey: string | null;
  onCopy: (id: string, code: string, hasLink?: boolean) => Promise<void>;
  onOpen: (post: LiveVoucherPost, link: LiveVoucherLink) => void;
};

export function VoucherRow({ post, slotLabel, expired, copiedKey, onCopy, onOpen }: RowProps) {
  const [expanded, setExpanded] = useState(false);
  const detailsId = useId();
  const { title, subtitle, icon } = useMemo(() => getVoucherDisplay(post), [post]);
  const Icon = icons[icon];
  const codes = isBannerOnly(post) ? [] : post.codes;
  const code = codes[0];
  const primary = post.links[0];
  const targetShopeeLink = primary || SHOPEE_VOUCHER_WALLET_LINK;
  const copied = (value: string) => copiedKey === `${post.id}:${value}`;
  const isPrimaryCodeCopied = Boolean(code && copied(code));
  const posted = getVietnamNowParts(Date.parse(post.postedAt));
  const timestamp = [posted.hour, posted.minute].map(n => String(n).padStart(2, "0")).join(":");
  const toggle = () => setExpanded(!expanded);
  const multiLinksNoCode = !code && post.links.length > 1;
  const moreActions = post.links.length + codes.length > 1;
  const bodyDifferent = Boolean(post.body && post.body.trim() !== post.title.trim());

  return (
    <article className={s.item}>
      <div className={s.row}>
        <button type="button" className={s.summary} aria-expanded={expanded}
          aria-controls={detailsId} onClick={toggle} title={expanded ? "Thu gọn" : "Xem hướng dẫn & chi tiết"}>
          <span className={s.tile}><Icon weight="light" aria-hidden="true" /></span>
          <span className={s.copy}>
            <span className={s.titleLine}>
              <span className={s.title}>{title}</span>
              {(moreActions || bodyDifferent) && <CaretDownIcon size={14} aria-hidden="true" />}
            </span>
            <span className={s.terms}>
              {expired && <span className={s.expired}>Có thể đã hết · </span>}
              {code && <span className={s.codeTag}>{code}</span>}
              {subtitle || (post.usedPercent !== null ? `Đã dùng ${post.usedPercent}%` : `Đăng lúc ${timestamp}`)}
            </span>
          </span>
        </button>
        {code ? (
          <button type="button" className={s.action} data-copied={isPrimaryCodeCopied}
            onClick={() => {
              void onCopy(post.id, code, true);
              setExpanded(true);
            }}>
            {isPrimaryCodeCopied ? <><CheckIcon aria-hidden="true" />Đã chép</> : "Chép mã"}
          </button>
        ) : multiLinksNoCode ? (
          <button type="button" className={s.action} aria-expanded={expanded}
            aria-controls={detailsId} onClick={toggle}>
            {expanded ? "Thu gọn" : `Xem ${post.links.length} link`}
          </button>
        ) : primary ? (
          <button type="button" className={s.action} onClick={() => onOpen(post, primary)}>
            {actionLabel(primary)} <ArrowUpRightIcon aria-hidden="true" />
          </button>
        ) : (
          <button type="button" className={s.action} aria-expanded={expanded}
            aria-controls={detailsId} onClick={toggle}>{expanded ? "Thu gọn" : "Chi tiết"}</button>
        )}
      </div>
      <div id={detailsId} className={s.details} hidden={!expanded}>
        {expanded && (
          <>
            {code ? (
              <div className={s.useHint}>
                <span>
                  Dán mã <strong>{code}</strong> vào mục <strong>Shopee Voucher</strong> khi thanh toán hoặc trong Kho Voucher.
                </span>
              </div>
            ) : primary ? (
              <div className={s.useHint}>
                <span>
                  {primary.isProduct
                    ? "Bấm mở Shopee để xem & mua trực tiếp sản phẩm đang ưu đãi."
                    : "Bấm mở Shopee → nhấn nút Lưu trên trang ưu đãi để tự áp khi thanh toán."}
                </span>
              </div>
            ) : null}

            <div className={s.moreActions}>
              {code && (
                <button
                  type="button"
                  className={s.primaryFollowup}
                  onClick={() => onOpen(post, targetShopeeLink)}
                >
                  Mở Shopee dùng mã <ArrowUpRightIcon aria-hidden="true" />
                </button>
              )}
              {post.links.map((link, i) => (
                ((code && i > 0) || multiLinksNoCode) && (
                  <button
                    key={link.cleanShopeeUrl}
                    type="button"
                    className={multiLinksNoCode && i === 0 ? s.primaryFollowup : undefined}
                    onClick={() => onOpen(post, link)}
                  >
                    {link.label || actionLabel(link)} <ArrowUpRightIcon aria-hidden="true" />
                  </button>
                )
              ))}
              {codes.slice(1).map(value => (
                <button key={value} type="button" onClick={() => void onCopy(post.id, value, true)}>
                  Chép {value} {copied(value) ? <CheckIcon /> : <CopyIcon />}
                </button>
              ))}
            </div>

            <p className={s.meta}>
              <time dateTime={post.postedAt}>
                {slotLabel ? `Khung ${slotLabel} · ` : ""}
                {posted.dateStr} · {timestamp}
              </time>
              {post.usedPercent !== null && ` · Đã dùng ${post.usedPercent}%`}
            </p>
            {post.imageUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img className={s.thumb} alt="" src={post.imageUrl} loading="lazy"
                referrerPolicy="no-referrer" onError={e => { e.currentTarget.hidden = true; }} />
            )}
            {bodyDifferent ? <p>{post.body}</p> : <p>{post.title}</p>}
          </>
        )}
      </div>
    </article>
  );
}
