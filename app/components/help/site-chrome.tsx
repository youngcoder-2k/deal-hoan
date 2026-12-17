import Image from "next/image";
import Link from "next/link";
import { ListIcon } from "@phosphor-icons/react/dist/ssr/List";
import { ArrowRightIcon } from "@phosphor-icons/react/dist/ssr/ArrowRight";
import { PhoneCallIcon } from "@phosphor-icons/react/dist/ssr/PhoneCall";
import { FacebookLogoIcon } from "@phosphor-icons/react/dist/ssr/FacebookLogo";
import { HeaderLogo } from "@/app/components/header-logo";
import { helpArticles } from "@/lib/content/help";
import { SITE_CONTACT } from "@/lib/content/contact";
import s from "../home-support.module.css";

const FOOTER_PARTNERS: Array<{
  label: string;
  href: string;
  logo: string;
  tone: "light" | "dark" | "food";
  size: number;
}> = [
  { label: "Shopee", href: "https://shopee.vn", logo: "/brand/shopee.svg", tone: "light", size: 19 },
  // Tạm ẩn ShopeeFood khỏi danh sách đối tác công khai (vẫn hỗ trợ dán link test ngầm)
  { label: "Lazada", href: "https://www.lazada.vn", logo: "/brand/lazada-icon.png", tone: "light", size: 20 },
  { label: "TikTok Shop", href: "https://shop.tiktok.com", logo: "/brand/tiktok-white.svg", tone: "dark", size: 17 },
];

export function HelpHeader() {
  return <header className={s.docsHeader}><div className={s.docsNav}>
    <HeaderLogo />
    <nav aria-label="Điều hướng cẩm nang"><Link href="/san-deal">Săn Deal &amp; Mã</Link><Link href="/tro-ly-ai">Trợ lý AI</Link><Link href="/docs">Cẩm nang</Link><Link href="/how-to">Cách dùng</Link></nav>
    <details className={s.mobileNav}><summary aria-label="Mở menu cẩm nang"><ListIcon size={22} /></summary><div><Link href="/san-deal">Săn Deal &amp; Mã</Link><Link href="/tro-ly-ai">Trợ lý AI</Link><Link href="/docs">Cẩm nang</Link><Link href="/how-to">Cách dùng</Link><Link href="/help">Trợ giúp</Link></div></details>
    <Link href="/#cashback-empty-title" className={s.docsStart}>Nhận hoàn tiền <ArrowRightIcon size={16} aria-hidden="true" /></Link>
  </div></header>;
}

export function HelpFooter() {
  return <footer className={s.footer} id="contact"><div className={s.footerInner}>
    <div>
      <Link className={s.footerBrand} href="/"><Image src="/brand/deal-hoan-mark.png" width={40} height={40} alt="" />DealHoàn</Link>
      <p className={s.footerDescription}>Kiểm tra khoản hoàn trước khi mua. Theo dõi đơn và số dư trong cùng một tài khoản.</p>
      <div className={s.footerContact} aria-label="Kênh liên hệ DealHoàn">
        <a href={SITE_CONTACT.hotlineHref} className={s.footerContactLink}>
          <span className={`${s.footerContactIcon} ${s.footerContactHotline}`} aria-hidden="true">
            <PhoneCallIcon size={18} weight="fill" />
          </span>
          <span className={s.footerContactText}>
            <small>Hotline hỗ trợ</small>
            <strong>{SITE_CONTACT.hotlineDisplay}</strong>
          </span>
        </a>
        <a
          href={SITE_CONTACT.facebookUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={s.footerContactLink}
        >
          <span className={`${s.footerContactIcon} ${s.footerContactFacebook}`} aria-hidden="true">
            <FacebookLogoIcon size={18} weight="fill" />
          </span>
          <span className={s.footerContactText}>
            <small>Fanpage chính thức</small>
            <strong>{SITE_CONTACT.facebookHandle}</strong>
          </span>
        </a>
      </div>
      <div className={s.footerBadge}>
        <Image
          src="/brand/bo-cong-thuong.png"
          width={230}
          height={86}
          alt="Đã thông báo Bộ Công Thương"
          className={s.footerBadgeImg}
          unoptimized
        />
      </div>
    </div>
    <nav aria-label="Đối tác">
      <h3>Đối tác</h3>
      <ul className={s.partnerList}>
        {FOOTER_PARTNERS.map((partner) => (
          <li key={partner.label}>
            <a href={partner.href} target="_blank" rel="nofollow noopener noreferrer" className={s.partnerLink}>
              <span
                className={`${s.partnerLogo} ${
                  partner.tone === "food"
                    ? s.partnerLogoFood
                    : partner.tone === "dark"
                      ? s.partnerLogoDark
                      : s.partnerLogoLight
                }`}
                aria-hidden="true"
              >
                <Image src={partner.logo} width={partner.size} height={partner.size} alt="" unoptimized />
              </span>
              <span className={s.partnerName}>{partner.label}</span>
            </a>
          </li>
        ))}
      </ul>
    </nav>
    <nav aria-label="Cẩm nang DealHoàn"><h3>Cẩm nang</h3><ul>{helpArticles.filter(a=>a.category==="Cẩm nang" && !a.slug.includes("shopeefood")).map(a=><li key={a.slug}><Link href={`/${a.slug}`}>{a.title}</Link></li>)}<li><Link href="/san-deal">Săn Deal 1K hôm nay</Link></li><li><Link href="/ma-giam-gia">Mã giảm giá &amp; Mã back</Link></li></ul></nav>
    <nav aria-label="Hỗ trợ DealHoàn"><h3>Hỗ trợ</h3><ul><li><Link href="/tro-ly-ai">Trợ lý AI hỏi đáp 24/7</Link></li><li><Link href="/help">Trung tâm trợ giúp</Link></li><li><Link href="/how-to">Cách thức hoạt động</Link></li><li><Link href="/docs">Tất cả hướng dẫn</Link></li><li><Link href="/terms">Điều khoản sử dụng</Link></li><li><Link href="/privacy">Chính sách bảo mật</Link></li><li><Link href="/account-deletion">Xóa tài khoản</Link></li><li><Link href="/cach-rut-tien-hoan">Hướng dẫn rút tiền</Link></li><li><Link href="/app">Dùng trên điện thoại</Link></li></ul></nav>
  </div><div className={s.footerBottom}><p>© 2026 DealHoàn · Tất cả quyền được bảo lưu.</p></div></footer>;
}
