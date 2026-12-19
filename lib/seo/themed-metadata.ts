import type { Metadata } from "next";
import { cache } from "react";
import {
  DEFAULT_SITE_THEME_SETTINGS,
  getSiteThemeSettings,
} from "@/lib/theme/site-theme";
import { SITE_URL } from "./site";

export const activeSiteThemeSettings = cache(async () =>
  getSiteThemeSettings().catch(() => DEFAULT_SITE_THEME_SETTINGS)
);

export const activeSiteTheme = cache(async () =>
  activeSiteThemeSettings().then((settings) => settings.activeTheme)
);

export async function themedMetadata(base: Metadata): Promise<Metadata> {
  if ((await activeSiteTheme()) !== "christmas") return base;
  const url = `${SITE_URL}/themes/christmas/og-dealhoan.jpg`;
  const image = {
    url,
    secureUrl: url,
    width: 1200,
    height: 630,
    alt: "DealHoàn mùa Giáng sinh — Mua sắm ngay, hoàn tiền liền tay",
  };
  return {
    ...base,
    openGraph: { ...base.openGraph, images: [image] },
    twitter: { ...base.twitter, images: [url] },
  };
}
