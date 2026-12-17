import type { MetadataRoute } from "next";
import { helpArticles } from "@/lib/content/help";
import { SITE_URL } from "@/lib/seo/site";

const DUPLICATE_LEGAL_SLUGS = new Set(["dieu-khoan", "chinh-sach-bao-mat"]);

export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();

  const coreRoutes: MetadataRoute.Sitemap = [
    {
      url: `${SITE_URL}/`,
      lastModified: now,
      changeFrequency: "daily",
      priority: 1.0,
    },
    {
      url: `${SITE_URL}/san-deal`,
      lastModified: now,
      changeFrequency: "hourly",
      priority: 0.95,
    },
    {
      url: `${SITE_URL}/ma-giam-gia`,
      lastModified: now,
      changeFrequency: "hourly",
      priority: 0.95,
    },
    {
      url: `${SITE_URL}/tro-ly-ai`,
      lastModified: now,
      changeFrequency: "weekly",
      priority: 0.85,
    },
    {
      url: `${SITE_URL}/docs`,
      lastModified: now,
      changeFrequency: "weekly",
      priority: 0.85,
    },
    {
      url: `${SITE_URL}/terms`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.4,
    },
    {
      url: `${SITE_URL}/privacy`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.4,
    },
  ];

  const guideRoutes: MetadataRoute.Sitemap = helpArticles
    .filter((article) => !DUPLICATE_LEGAL_SLUGS.has(article.slug))
    .map((article) => ({
      url: `${SITE_URL}/${article.slug}`,
      lastModified: now,
      changeFrequency: article.category === "Cẩm nang" ? "weekly" : "monthly",
      priority: article.category === "Cẩm nang" ? 0.8 : 0.6,
    }));

  return [...coreRoutes, ...guideRoutes];
}
