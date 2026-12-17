import type { Metadata } from "next";
import { cache } from "react";
import { getSiteThemeSettings } from "@/lib/theme/site-theme";
import { DEFAULT_OG_IMAGE, SITE_URL } from "./site";

export const activeSiteTheme = cache(async () =>
  getSiteThemeSettings().then(settings => settings.activeTheme).catch(() => "christmas" as const)
);

export async function themedMetadata(base: Metadata): Promise<Metadata> {
  if (await activeSiteTheme() !== "christmas") return base;
  const url = `${SITE_URL}/themes/christmas/og-dealhoan.jpg`;
  const image = { ...DEFAULT_OG_IMAGE, url, secureUrl: url,
    alt: "DealHoàn mùa Giáng sinh — Mua sắm ngay, hoàn tiền liền tay" };
  return {
    ...base,
    openGraph: { ...base.openGraph, images: [image] },
    twitter: { ...base.twitter, images: [url] },
  };
}
