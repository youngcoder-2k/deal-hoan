import { themedMetadata } from "@/lib/seo/themed-metadata";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getHelpArticle, helpArticles } from "@/lib/content/help";
import ArticlePage from "@/app/components/help/article-page";
import { buildPageMetadata } from "@/lib/seo/site";

type Props = { params: Promise<{ slug: string }> };

const CANONICAL_OVERRIDES: Record<string, string> = {
  "dieu-khoan": "/terms",
  "chinh-sach-bao-mat": "/privacy",
};

export function generateStaticParams() {
  return helpArticles.map(({ slug }) => ({ slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const article = getHelpArticle(slug);
  if (!article) {
    return themedMetadata(buildPageMetadata({
      title: "Không tìm thấy bài viết",
      description: "Trang hướng dẫn bạn tìm kiếm không tồn tại trên DealHoàn.",
      path: `/${slug}`,
      noIndex: true,
    }));
  }

  return themedMetadata(buildPageMetadata({
    title: article.title,
    description: article.description,
    path: CANONICAL_OVERRIDES[slug] ?? `/${slug}`,
    type: "article",
  }));
}

export default async function Page({ params }: Props) {
  const { slug } = await params;
  const article = getHelpArticle(slug);
  if (!article) notFound();
  return <ArticlePage key={article.slug} article={article} />;
}
