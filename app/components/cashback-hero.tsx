"use client";

import { useState, type PointerEvent } from "react";
import Image from "next/image";
import GuideVideo from "./guide-video";
import shopeeFoodLogo from "@/public/brand/shopeefood-logo.png";
import { isInAppBrowserUserAgent } from "@/lib/deals/click-tracking";
import { ArrowClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowClockwise";
import { ArrowArcRightIcon } from "@phosphor-icons/react/dist/csr/ArrowArcRight";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { CopyIcon } from "@phosphor-icons/react/dist/csr/Copy";
import { CurrencyCircleDollarIcon } from "@phosphor-icons/react/dist/csr/CurrencyCircleDollar";
import { SparkleIcon } from "@phosphor-icons/react/dist/csr/Sparkle";
import { ShoppingCartIcon } from "@phosphor-icons/react/dist/csr/ShoppingCart";
import { LinkIcon } from "@phosphor-icons/react/dist/csr/Link";
import { PercentIcon } from "@phosphor-icons/react/dist/csr/Percent";
import { formatPrice } from "@/lib/deals/format";
import { useSiteTheme } from "./site-theme-provider";
import { ChristmasDottedArrow } from "./christmas-accents";
import CouponSheet from "./coupon-sheet";
import type { CalculatedProduct } from "@/lib/deals/resolve";
import styles from "../home-redesign.module.css";

export function MarketplaceBrand({ platform }: { platform: string }) {
  if (platform.toLowerCase().includes("lazada")) {
    return <Image src="/brand/lazada-logo.png" width={108} height={34} alt="Lazada" className={styles.lazadaBrand} />;
  }
  if (platform.toLowerCase().includes("food")) {
    return (
      <Image src={shopeeFoodLogo} alt="ShopeeFood" className={styles.shopeeFoodBrand} sizes="(max-width: 374px) 84px, (max-width: 600px) 92px, (max-width: 1200px) 108px, 124px" />
    );
  }
  const shopee = platform.toLowerCase().includes("shopee");
  return (
    <span className={`${styles.marketplaceBrand} ${shopee ? styles.shopeeBrand : ""}`}>
      <Image src={shopee ? "/brand/shopee.svg" : "/brand/tiktok.svg"} width={28} height={28} alt="" />
      {platform}
    </span>
  );
}

export function CashbackStory() {
  const { isChristmas } = useSiteTheme();

  return (
    <div className={styles.story}>
      <h1 className={styles.slogan} data-xmas-slogan="true">
        Mua sắm ngay,
        <span>Hoàn tiền<br className={styles.desktopBreak} /> liền tay</span>
      </h1>
      <p className={styles.storyDescription}>
        Dán link, xem tiền hoàn.<br />
        Mua món bạn thích, nhận lại một phần tiền.
      </p>
      <div className={styles.marketplaces} aria-label="Hỗ trợ Shopee, Lazada và TikTok Shop">
        <span>Hỗ trợ:</span>
        <MarketplaceBrand platform="Shopee" />
        {/* Tạm ẩn ShopeeFood trên giao diện chính (vẫn hỗ trợ dán link test ngầm) */}
        <MarketplaceBrand platform="Lazada" />
        <MarketplaceBrand platform="TikTok Shop" />
      </div>
      <div className={styles.heroIllustration} aria-hidden="true">
        <Image
          className={`${styles.shoppingBag} ${isChristmas ? "xmas-hero-bag-scene" : ""}`}
          src={isChristmas ? "/themes/christmas/hero-bag-scene.webp" : "/hero/deal-hoan-shopping-bag.webp"}
          width={isChristmas ? 752 : 640}
          height={isChristmas ? 587 : 520}
          alt=""
          preload={!isChristmas}
          sizes={isChristmas ? "(max-width: 600px) 150px, 240px" : "(max-width: 900px) 220px, 540px"}
        />
        <Image
          className={`${styles.floatingCoin} ${styles.coinOne}`}
          data-xmas-coin="1"
          src="/hero/cashback-coin.png"
          width={256}
          height={256}
          alt=""
          sizes="100px"
        />
        <Image
          className={`${styles.floatingCoin} ${styles.coinTwo}`}
          data-xmas-coin="2"
          src="/hero/cashback-coin.png"
          width={256}
          height={256}
          alt=""
          sizes="140px"
        />
        {!isChristmas && (
          <Image className={`${styles.floatingCoin} ${styles.coinThree}`} src="/hero/cashback-coin.png" width={256} height={256} alt="" sizes="84px" />
        )}
      </div>
    </div>
  );
}

const glassProperties = ["--glass-light-x", "--glass-light-y", "--glass-rotate-x", "--glass-rotate-y"];

function moveGlassLight(event: PointerEvent<HTMLDivElement>, surface?: HTMLDivElement) {
  // Touch scrolling and accessibility preferences never drive the optical tilt.
  if (event.pointerType !== "mouse" || window.matchMedia("(prefers-reduced-motion: reduce), (prefers-reduced-transparency: reduce), (forced-colors: active)").matches) return;
  const shell = surface ?? event.currentTarget.parentElement;
  if (!shell) return;
  const rect = shell.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const x = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
  const y = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
  shell.style.setProperty("--glass-light-x", `${(x * 100).toFixed(1)}%`);
  shell.style.setProperty("--glass-light-y", `${(y * 100).toFixed(1)}%`);
  shell.style.setProperty("--glass-rotate-x", `${((.5 - y) * 3).toFixed(2)}deg`);
  shell.style.setProperty("--glass-rotate-y", `${((x - .5) * 3).toFixed(2)}deg`);
}

function resetGlassLight(event: PointerEvent<HTMLDivElement>, surface?: HTMLDivElement) {
  const shell = surface ?? event.currentTarget.parentElement;
  glassProperties.forEach((property) => shell?.style.removeProperty(property));
}

export function CashbackEmpty({ busy }: { busy: boolean }) {
  const { isChristmas } = useSiteTheme();
  const steps = [
    {
      title: "Sao chép",
      detail: "link sản phẩm",
      xmasLabel: "Sao chép link",
      xmasImg: "/themes/christmas/home/step-1-copy.webp",
      Icon: CopyIcon,
    },
    {
      title: "Bấm nút dán",
      detail: "link vừa chép",
      xmasLabel: "Dán vào ô trên",
      xmasImg: "/themes/christmas/home/step-2-link.webp",
      Icon: LinkIcon,
    },
    {
      title: "Xem tiền",
      detail: "hoàn dự kiến",
      xmasLabel: "Xem tiền hoàn",
      xmasImg: "/themes/christmas/home/step-3-coin.webp",
      Icon: CurrencyCircleDollarIcon,
    },
  ];
  return (
    <div
      className={`${styles.emptyCard} ${busy ? styles.emptyBusy : ""}`}
      data-xmas-empty="true"
      aria-labelledby="cashback-empty-title"
      onPointerMove={(event) => moveGlassLight(event)}
      onPointerLeave={(event) => resetGlassLight(event)}
      onPointerCancel={(event) => resetGlassLight(event)}
    >
      <div className={styles.emptyIntro}>
        <p className={styles.emptyEyebrow}>
          {busy ? "ĐANG KIỂM TRA LINK" : "CHỈ 3 BƯỚC"}
          {!isChristmas && <SparkleIcon size={20} weight="fill" aria-hidden="true" />}
        </p>
        <div className={styles.emptyCoin} data-xmas-empty-coin="true" aria-hidden="true">
          <Image src="/hero/cashback-coin.png" width={256} height={256} alt="" sizes="(max-width: 600px) 54px, 72px" />
          <SparkleIcon className={styles.coinSparkle} size={19} weight="fill" />
          <SparkleIcon className={styles.coinSparkleSmall} size={12} weight="fill" />
        </div>
        <h2 id="cashback-empty-title">
          {busy ? (
            <>Đang tìm tiền hoàn<br />cho bạn…</>
          ) : isChristmas ? (
            <>Dán link, xem ngay tiền hoàn</>
          ) : (
            <>Dán link,<br />xem ngay tiền hoàn</>
          )}
        </h2>
        <p className={styles.emptyDescription}>
          {busy ? "Đang kiểm tra sản phẩm. Bạn chờ một chút nhé." : "Xem khoản hoàn trước khi mua."}
        </p>
      </div>
      <ol className={styles.steps} data-xmas-steps={isChristmas ? "true" : undefined} aria-label="Ba bước xem tiền hoàn">
        {steps.map(({ title, detail, xmasLabel, xmasImg, Icon }, index) => (
          <li key={title}>
            {isChristmas ? (
              <>
                <div className="xmas-step-art" aria-hidden="true">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={xmasImg} alt="" loading="eager" decoding="async" />
                </div>
                <span className="xmas-step-num" aria-hidden="true">{index + 1}</span>
                <span className={`${styles.stepLabel} xmas-step-label`}>{xmasLabel}</span>
                {index < 2 && <ChristmasDottedArrow />}
              </>
            ) : (
              <>
                <div className={styles.stepIcon} data-xmas-step-icon="true">
                  <span aria-hidden="true">{index + 1}</span>
                  <Icon size={42} weight="bold" aria-hidden="true" />
                </div>
                <span className={styles.stepLabel}>{title}<br />{detail}</span>
                {index < 2 && <ArrowArcRightIcon className={styles.stepArrow} size={36} weight="light" aria-hidden="true" />}
                {index === 2 && <SparkleIcon className={styles.stepSparkle} size={13} weight="fill" aria-hidden="true" />}
              </>
            )}
          </li>
        ))}
      </ol>
      {!isChristmas && (
        <p className={styles.emptySupport}>Hỗ trợ link từ Shopee, Lazada và TikTok Shop.</p>
      )}
      <div className={styles.guideFooter} data-xmas-guide-footer={isChristmas ? "true" : undefined}>
        <GuideVideo className={styles.guideLink} />
      </div>
    </div>
  );
}

export function CashbackReceipt({
  product,
  trackedLink,
  copied,
  onCopy,
  onLinkClick,
  onBuy,
  onClear,
  isLoggedIn = false,
  onRequireAuth,
}: {
  product: CalculatedProduct;
  trackedLink: string;
  copied: boolean;
  onCopy: () => void;
  onLinkClick?: () => boolean | void;
  onBuy?: () => boolean | void;
  onClear: () => void;
  isLoggedIn?: boolean;
  onRequireAuth?: (action?: "copy" | "link" | "buy") => void;
}) {
  const { price, cashback } = product;
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [inAppBrowserName] = useState<string | null>(() => {
    if (typeof navigator === "undefined") return null;
    const { isInApp, appName } = isInAppBrowserUserAgent(navigator.userAgent);
    return isInApp ? appName || "ứng dụng nhúng" : null;
  });

  const handleCopyVoucher = (code: string) => {
    try {
      navigator.clipboard.writeText(code);
      setCopiedCode(code);
      setTimeout(() => setCopiedCode(null), 2000);
    } catch {}
  };

  // Savings may include marketplace discounts, so it is not the cashback rate.
  const isFood = product.platform?.toLowerCase().includes("food");
  const isLazada = product.platform?.toLowerCase().includes("lazada");
  const isTikTok = product.platform?.toLowerCase().includes("tiktok");
  const cashbackRate = product.cashbackRate ?? (price > 0 ? Math.round(cashback / price * 1000) / 10 : (isFood ? 6.0 : 0));
  const hasPrice = price > 0;
  const hasRateOnly = !hasPrice && cashbackRate > 0;
  const showRewardBadge = hasPrice || isFood || hasRateOnly;
  const reward = hasPrice
    ? formatPrice(cashback).replace(/đ$/, "")
    : isFood
      ? `Hoàn đến ${cashbackRate}%`
      : hasRateOnly
        ? `Hoàn ${cashbackRate}%`
        : "Chưa xác định";
  const targetUrl =
    trackedLink ||
    product.trackedLink ||
    (isLazada
      ? "https://www.lazada.vn"
      : isTikTok
        ? "https://shop.tiktok.com"
        : product.platform?.toLowerCase().includes("shopee")
          ? "https://shopee.vn"
          : "https://dealhoan.com");
  const displayImageUrl =
    isFood && (!product.imageUrl || product.imageUrl === "/brand/shopeefood-logo.png" || product.imageUrl.includes("unsplash.com"))
      ? "/brand/shopeefood-icon.png"
      : (product.imageUrl || (isFood ? "/brand/shopeefood-icon.png" : isLazada ? "/brand/lazada-icon.png" : isTikTok ? "/brand/tiktok.svg" : undefined));
  return (
    <div className={styles.receipt} aria-labelledby="cashback-result-title">
      <div className={styles.receiptHeading}>
        <h2 id="cashback-result-title">Kết quả hoàn tiền</h2>
      </div>
      <div className={styles.product}>
        {displayImageUrl && (
          // Marketplace images stay direct: some CDNs reject image-optimizer requests.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            className={`${styles.productImage} ${isFood && displayImageUrl === "/brand/shopeefood-icon.png" ? styles.foodProductImage : ""}`}
            src={displayImageUrl}
            alt={product.name}
            width={64}
            height={64}
            onError={(e) => {
              if (isFood) {
                e.currentTarget.src = "/brand/shopeefood-icon.png";
              } else if (isLazada) {
                e.currentTarget.src = "/brand/lazada-icon.png";
              }
            }}
          />
        )}
        <div>
          <h3 title={product.name}>{product.name}</h3>
          <div className={styles.productPrice}>
            <strong>{hasPrice ? formatPrice(price) : (isFood ? "Đơn đặt món ShopeeFood" : isLazada ? "Sản phẩm Lazada" : "Chưa có giá")}</strong>
          </div>
        </div>
        <span className={styles.platformBadge}><MarketplaceBrand platform={product.platform} /></span>
      </div>
      <div
        className={styles.reward}
        onPointerMove={(event) => moveGlassLight(event, event.currentTarget)}
        onPointerLeave={(event) => resetGlassLight(event, event.currentTarget)}
        onPointerCancel={(event) => resetGlassLight(event, event.currentTarget)}
      >
        {showRewardBadge && <>
          <PercentIcon className={styles.rewardPercent} weight="bold" aria-hidden="true" />
          <PercentIcon className={`${styles.rewardPercent} ${styles.rewardPercentRight}`} weight="bold" aria-hidden="true" />
        </>}
        <div className={styles.rewardContent}>
          <p>Bạn được hoàn dự kiến</p>
          <div className={styles.rewardAmountRow}>
            {showRewardBadge && <Image className={styles.rewardCoin} src="/hero/cashback-coin-stack.webp" width={272} height={216} alt="" sizes="(max-width: 600px) 28px, 34px" />}
            <strong className={reward.length > 9 ? styles.longAmount : ""}>
              {reward}{hasPrice && <span className={styles.rewardCurrency}> đồng</span>}
            </strong>
          </div>
          {!showRewardBadge && (
            <span className={styles.rewardTiming}>Chưa có giá và tiền hoàn từ sàn cho sản phẩm này.</span>
          )}
        </div>
        {showRewardBadge && (
          <div className={styles.rewardRate}>
            <span className={styles.ratePill}>
              {isFood
                ? "Tùy quán tham gia ShopeeFood Affiliate"
                : `Hoàn ${cashbackRate.toLocaleString("vi-VN")}% giá trị đơn hàng`}
            </span>
          </div>
        )}
      </div>

      {/* Tạm thời ẩn phần voucher theo yêu cầu */}
      {/* {product.matchedVouchers && <CouponSheet key={product.matchedVouchers.map(v => v.coupon.code).join("|")} vouchers={product.matchedVouchers} copiedCode={copiedCode} onCopy={handleCopyVoucher} />} */}

      {trackedLink && (
        <div className={styles.linkSection}>
          <p>Link nhận hoàn</p>
          <div className={styles.linkRow}>
            {isLoggedIn ? (
              <a
                href={targetUrl}
                target="_blank"
                rel="noopener noreferrer nofollow"
                title={targetUrl}
                onClick={(event) => {
                  if (onLinkClick?.() === false) {
                    event.preventDefault();
                    return;
                  }
                  // ShopeeFood Universal Links (shopeefood.vn) MUST keep native <a> navigation on mobile
                  // so iOS AASA & Android App Links launch the standalone ShopeeFood app directly.
                  if (!isFood) {
                    const isMobile = typeof navigator !== "undefined" && /android|iphone|ipad|ipod/i.test(navigator.userAgent);
                    if (isMobile) {
                      event.preventDefault();
                      window.location.href = targetUrl;
                    }
                  }
                }}
              >
                {trackedLink}
              </a>
            ) : (
              <button
                type="button"
                className={styles.linkRowUnauth}
                title="Vui lòng đăng nhập để nhận hoàn tiền"
                onClick={() => onRequireAuth?.("link")}
              >
                {trackedLink}
              </button>
            )}
            <button
              type="button"
              className={copied ? styles.copied : ""}
              onClick={() => {
                if (!isLoggedIn) {
                  onRequireAuth?.("copy");
                  return;
                }
                onCopy();
              }}
            >
              {copied ? <CheckIcon size={19} weight="bold" aria-hidden="true" /> : <CopyIcon size={19} aria-hidden="true" />}
              <span aria-live="polite">{copied ? "Đã copy" : "Copy link"}</span>
            </button>
          </div>
        </div>
      )}

      {isLoggedIn ? (
        <a
          href={targetUrl}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className={styles.buyButton}
          onClick={(event) => {
            if (onBuy?.() === false) {
              event.preventDefault();
              return;
            }
            // ShopeeFood Universal Links (shopeefood.vn) MUST keep native <a> navigation on mobile
            // so iOS AASA & Android App Links launch the standalone ShopeeFood app directly.
            if (!isFood) {
              const isMobile = typeof navigator !== "undefined" && /android|iphone|ipad|ipod/i.test(navigator.userAgent);
              if (isMobile) {
                event.preventDefault();
                window.location.href = targetUrl;
              }
            }
          }}
        >
          <ShoppingCartIcon size={22} weight="duotone" aria-hidden="true" />
          {product.platform?.toLowerCase().includes("food") ? "Đặt món ngay" : "Mua ngay"}
        </a>
      ) : (
        <button
          type="button"
          className={styles.buyButton}
          onClick={() => {
            if (onRequireAuth) {
              onRequireAuth("buy");
            } else {
              onBuy?.();
            }
          }}
        >
          <ShoppingCartIcon size={22} weight="duotone" aria-hidden="true" />
          Đăng nhập để MUA NGAY
        </button>
      )}
      {inAppBrowserName && (
        <div className={styles.inAppWarning} role="alert">
          <strong>Đang mở trong {inAppBrowserName} — dễ mất hoàn tiền</strong>
          <p>
            Hãy bấm biểu tượng <strong>⋯</strong> góc trên → chọn <strong>Mở bằng Safari / Chrome</strong> trước khi bấm{" "}
            <strong>{isFood ? "Đặt món ngay" : "Mua ngay"}</strong> để mở đúng app và ghi nhận đơn.
          </p>
        </div>
      )}
      {isFood && (
        <div className={styles.foodAppNotice} role="note">
          <strong>Lưu ý: Chỉ hoàn tiền khi đặt trong app ShopeeFood</strong>
          <p>
            Đặt qua mục ShopeeFood trong app <strong>Shopee</strong> sẽ <strong>không</strong> được ghi nhận. Nếu chưa cài app ShopeeFood, hãy tải về trước rồi quay lại bấm <strong>Đặt món ngay</strong>.
          </p>
        </div>
      )}
      <div className={styles.receiptFooter}>
        <span>{isFood ? "Ghi nhận 24–48 giờ · áp dụng quán có Affiliate · " : "Ghi nhận trong 24 giờ · "}<a href="#how">điều kiện</a></span>
        <button type="button" onClick={onClear}>Tính link khác <ArrowClockwiseIcon size={21} aria-hidden="true" /></button>
      </div>
    </div>
  );
}
