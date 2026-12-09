import type { Metadata } from "next";
import ArticlePage from "@/app/components/help/article-page";
import { getHelpArticle } from "@/lib/content/help";
import { buildPageMetadata } from "@/lib/seo/site";

const article = getHelpArticle("dieu-khoan")!;

export const metadata: Metadata = buildPageMetadata({
  title: article.title,
  description: article.description,
  path: "/terms",
});

export default function Page() {
  return <ArticlePage article={article} />;
}
