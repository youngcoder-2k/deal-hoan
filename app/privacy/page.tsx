import { themedMetadata } from "@/lib/seo/themed-metadata";
import type { Metadata } from "next";
import ArticlePage from "@/app/components/help/article-page";
import { getHelpArticle } from "@/lib/content/help";
import { buildPageMetadata } from "@/lib/seo/site";

const article = getHelpArticle("chinh-sach-bao-mat")!;

export function generateMetadata() {
  return themedMetadata(baseMetadata);
}

const baseMetadata: Metadata = buildPageMetadata({
  title: article.title,
  description: article.description,
  path: "/privacy",
});

export default function Page() {
  return <ArticlePage article={article} />;
}
