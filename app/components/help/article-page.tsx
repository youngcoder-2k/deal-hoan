import Link from "next/link";
import { ArrowRightIcon } from "@phosphor-icons/react/dist/ssr/ArrowRight";
import { ClockCounterClockwiseIcon } from "@phosphor-icons/react/dist/ssr/ClockCounterClockwise";
import { CaretRightIcon } from "@phosphor-icons/react/dist/ssr/CaretRight";
import { PhoneCallIcon } from "@phosphor-icons/react/dist/ssr/PhoneCall";
import { FacebookLogoIcon } from "@phosphor-icons/react/dist/ssr/FacebookLogo";
import type { HelpArticle } from "@/lib/content/help";
import { helpArticles } from "@/lib/content/help";
import { SITE_CONTACT } from "@/lib/content/contact";
import { OG_IMAGE_URL, SITE_NAME, SITE_URL } from "@/lib/seo/site";
import { HelpHeader, HelpFooter } from "./site-chrome";
import ArticleToc from "./article-toc";
import s from "../home-support.module.css";
export default function ArticlePage({article}:{article:HelpArticle}){
 const related=helpArticles.filter(a=>a.slug!==article.slug&&a.category==="Cẩm nang").slice(0,4);
 const showContactBox=article.slug==="help"||article.slug==="account-deletion"||article.slug==="chinh-sach-bao-mat";
 const canonicalPath=article.slug==="dieu-khoan"?"/terms":article.slug==="chinh-sach-bao-mat"?"/privacy":`/${article.slug}`;
 const articleUrl=`${SITE_URL}${canonicalPath}`;
 const articleJsonLd={
  "@context":"https://schema.org",
  "@graph":[
   {
    "@type":"Article",
    headline:article.title,
    description:article.description,
    image:OG_IMAGE_URL,
    inLanguage:"vi-VN",
    mainEntityOfPage:articleUrl,
    author:{"@type":"Organization",name:SITE_NAME,url:SITE_URL},
    publisher:{"@type":"Organization",name:SITE_NAME,logo:{"@type":"ImageObject",url:`${SITE_URL}/brand/deal-hoan-mark.png`}},
    dateModified:"2026-12-09",
   },
   {
    "@type":"BreadcrumbList",
    itemListElement:[
     {"@type":"ListItem",position:1,name:"Trang chủ",item:`${SITE_URL}/`},
     {"@type":"ListItem",position:2,name:"Cẩm nang",item:`${SITE_URL}/docs`},
     {"@type":"ListItem",position:3,name:article.title,item:articleUrl},
    ],
   },
  ],
 };
 return <div className={s.docsPage}><script type="application/ld+json" dangerouslySetInnerHTML={{__html:JSON.stringify(articleJsonLd)}} /><HelpHeader /><main>
  <div className={s.articleHero}><div className={s.articleHeroInner}><nav className={s.breadcrumb} aria-label="Đường dẫn"><Link href="/">Trang chủ</Link><CaretRightIcon size={12} aria-hidden="true" /><Link href="/docs">Cẩm nang</Link><CaretRightIcon size={12} aria-hidden="true" /><span>{article.title}</span></nav><h1>{article.title}</h1><p className={s.articleDescription}>{article.description}</p><span className={s.articleMeta}><ClockCounterClockwiseIcon size={14} aria-hidden="true" /> Cập nhật: 17/10/2026</span></div></div>
  <div className={s.articleBody}><ArticleToc sections={article.sections} /><article className={s.articleContent}>{article.sections.map(section=><section key={section.id} id={section.id}><h2>{section.title}</h2>{section.paragraphs.map(p=><p key={p}>{p}</p>)}</section>)}{showContactBox&&<div className={s.articleContactBox} aria-label="Kênh liên hệ trực tiếp DealHoàn"><h2>Liên hệ hỗ trợ DealHoàn</h2><p>Cần kiểm tra đơn hàng, khoản hoàn hoặc hỗ trợ tài khoản? Liên hệ trực tiếp qua các kênh chính thức dưới đây.</p><div className={s.articleContactGrid}><a href={SITE_CONTACT.hotlineHref} className={s.articleContactCard}><span className={`${s.footerContactIcon} ${s.footerContactHotline}`} aria-hidden="true"><PhoneCallIcon size={18} weight="fill" /></span><span><small>Hotline hỗ trợ</small><strong>{SITE_CONTACT.hotlineDisplay}</strong></span></a><a href={SITE_CONTACT.facebookUrl} target="_blank" rel="noopener noreferrer" className={s.articleContactCard}><span className={`${s.footerContactIcon} ${s.footerContactFacebook}`} aria-hidden="true"><FacebookLogoIcon size={18} weight="fill" /></span><span><small>Fanpage chính thức</small><strong>{SITE_CONTACT.facebookHandle}</strong></span></a></div></div>}<div className={s.articleCta}><p>Kiểm tra khoản hoàn của sản phẩm bạn muốn mua.</p><Link href="/#cashback-empty-title" className={s.docsStart}>Dán link ngay <ArrowRightIcon size={17} aria-hidden="true" /></Link></div><section aria-labelledby="related-title"><h2 id="related-title">Bài viết liên quan</h2><div className={s.related}>{related.map(a=><Link href={`/${a.slug}`} key={a.slug}><strong>{a.title}</strong><span>{a.description}</span></Link>)}</div></section><Link className={s.textLink} href="/docs">Về trang cẩm nang <ArrowRightIcon size={17} aria-hidden="true" /></Link></article></div>
 </main><HelpFooter /></div>;
}
