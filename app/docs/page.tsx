import { themedMetadata } from "@/lib/seo/themed-metadata";
import type { Metadata } from "next";
import Link from "next/link";
import { BookOpenTextIcon } from "@phosphor-icons/react/dist/ssr/BookOpenText";
import { helpArticles } from "@/lib/content/help";
import { buildPageMetadata, SITE_URL } from "@/lib/seo/site";
import { HelpHeader, HelpFooter } from "../components/help/site-chrome";
import s from "../components/home-support.module.css";

export function generateMetadata() {
  return themedMetadata(baseMetadata);
}

const baseMetadata: Metadata = buildPageMetadata({
  title: "Cẩm nang hoàn tiền Shopee & Trợ giúp",
  description:
    "Tổng hợp hướng dẫn cách dán link hoàn tiền Shopee, ShopeeFood, Lazada, TikTok Shop, mẹo săn sale và cách rút tiền về ngân hàng trên DealHoàn.",
  path: "/docs",
});

const docsBreadcrumbJsonLd = {
  "@context": "https://schema.org",
  "@type": "BreadcrumbList",
  itemListElement: [
    { "@type": "ListItem", position: 1, name: "Trang chủ", item: `${SITE_URL}/` },
    { "@type": "ListItem", position: 2, name: "Cẩm nang", item: `${SITE_URL}/docs` },
  ],
};

export default function DocsPage() {
  return (
    <div className={s.docsPage}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(docsBreadcrumbJsonLd) }}
      />
      <HelpHeader />
      <main>
        <div className={s.articleHero}>
          <div className={s.articleHeroInner}>
            <nav className={s.breadcrumb} aria-label="Đường dẫn">
              <Link href="/">Trang chủ</Link>
              <span>/</span>
              <span>Cẩm nang</span>
            </nav>
            <h1>Cẩm nang &amp; trợ giúp</h1>
            <p className={s.articleDescription}>
              Hiểu cách mua qua link, theo dõi đơn và sử dụng tiền hoàn.
            </p>
          </div>
        </div>
        <div className={s.hub}>
          {["Cẩm nang", "Hỗ trợ", "Chính sách"].map((category) => (
            <section className={s.hubSection} key={category}>
              <h2>{category}</h2>
              <div className={s.grid}>
                {helpArticles
                  .filter((a) => a.category === category)
                  .map((a) => (
                    <Link href={`/${a.slug}`} className={s.card} key={a.slug}>
                      <span className={s.icon}>
                        <BookOpenTextIcon size={26} weight="fill" aria-hidden="true" />
                      </span>
                      <h3>{a.title}</h3>
                      <p>{a.description}</p>
                    </Link>
                  ))}
              </div>
            </section>
          ))}
        </div>
      </main>
      <HelpFooter />
    </div>
  );
}
