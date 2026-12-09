const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const sharp = require("sharp");
const loadTs = require("./helpers/load-ts.cjs");

test("public/og-dealhoan.jpg is a lightweight 1200x630 JPEG suitable for Zalo and Facebook link previews", async () => {
  const ogPath = path.join(process.cwd(), "public", "og-dealhoan.jpg");
  assert.equal(fs.existsSync(ogPath), true, "public/og-dealhoan.jpg must exist");

  const stats = fs.statSync(ogPath);
  assert.ok(stats.size > 15_000, "OG image should not be empty");
  assert.ok(stats.size < 250_000, `OG image should stay under 250KB for instant Zalo fetch (got ${stats.size} bytes)`);

  const meta = await sharp(ogPath).metadata();
  assert.equal(meta.format, "jpeg");
  assert.equal(meta.width, 1200);
  assert.equal(meta.height, 630);
});

test("lib/seo/site normalizes apex dealhoan.com to canonical www.dealhoan.com and always includes OG image", () => {
  const prevUrl = process.env.NEXT_PUBLIC_SITE_URL;
  try {
    process.env.NEXT_PUBLIC_SITE_URL = "https://dealhoan.com";
    const load = loadTs({});
    const { getCanonicalSiteUrl, buildPageMetadata, OG_IMAGE_URL } = load("lib/seo/site.ts");

    assert.equal(getCanonicalSiteUrl(), "https://www.dealhoan.com");
    assert.equal(OG_IMAGE_URL, "https://www.dealhoan.com/og-dealhoan.jpg");

    const meta = buildPageMetadata({
      title: "Săn Deal 1K",
      description: "Test desc",
      path: "/san-deal",
    });

    assert.equal(meta.alternates.canonical, "/san-deal");
    assert.equal(meta.openGraph.url, "https://www.dealhoan.com/san-deal");
    assert.equal(meta.openGraph.images[0].url, "https://www.dealhoan.com/og-dealhoan.jpg");
    assert.equal(meta.openGraph.images[0].secureUrl, "https://www.dealhoan.com/og-dealhoan.jpg");
    assert.equal(meta.openGraph.images[0].type, "image/jpeg");
    assert.equal(meta.openGraph.images[0].width, 1200);
    assert.equal(meta.openGraph.images[0].height, 630);
    assert.equal(meta.twitter.images[0], "https://www.dealhoan.com/og-dealhoan.jpg");
  } finally {
    if (prevUrl === undefined) delete process.env.NEXT_PUBLIC_SITE_URL;
    else process.env.NEXT_PUBLIC_SITE_URL = prevUrl;
  }
});

test("sitemap.ts and robots.ts use canonical www.dealhoan.com, include core hubs, and avoid blocking _next", () => {
  const load = loadTs({});
  const sitemapMod = load("app/sitemap.ts");
  const robotsMod = load("app/robots.ts");

  const entries = sitemapMod.default();
  const urls = entries.map((e) => e.url);

  assert.ok(urls.includes("https://www.dealhoan.com/"));
  assert.ok(urls.includes("https://www.dealhoan.com/san-deal"));
  assert.ok(urls.includes("https://www.dealhoan.com/ma-giam-gia"));
  assert.ok(urls.includes("https://www.dealhoan.com/docs"));
  assert.ok(urls.includes("https://www.dealhoan.com/hoan-tien-shopee"));
  assert.ok(urls.includes("https://www.dealhoan.com/terms"));
  assert.ok(urls.includes("https://www.dealhoan.com/privacy"));
  assert.ok(!urls.includes("https://www.dealhoan.com/dieu-khoan"), "Duplicate legal slug must be excluded from sitemap");
  assert.ok(!urls.includes("https://www.dealhoan.com/chinh-sach-bao-mat"), "Duplicate legal slug must be excluded from sitemap");
  assert.ok(urls.every((u) => u.startsWith("https://www.dealhoan.com/")), "All sitemap URLs must use canonical www origin");

  const robots = robotsMod.default();
  assert.equal(robots.sitemap, "https://www.dealhoan.com/sitemap.xml");
  assert.equal(robots.host, "https://www.dealhoan.com");
  const disallow = robots.rules[0].disallow;
  assert.ok(!disallow.includes("/_next/"), "Must NOT disallow /_next/ so Googlebot renders CSS/JS cleanly");
  assert.ok(disallow.includes("/admin/"));
  assert.ok(disallow.includes("/api/"));
});
