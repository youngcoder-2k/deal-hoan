/**
 * Formats a user's referral code cleanly for display and URLs (e.g. "F773C1C7").
 * Legacy "u_f773c1c7" codes remain 100% supported on lookup and claim.
 */
export function formatReferralCode(userId: string): string {
  const clean = String(userId || "")
    .replace(/[^0-9a-f]/gi, "")
    .slice(0, 8)
    .toUpperCase();
  return clean || "DEALHOAN";
}

/**
 * Builds a clean, short, branded referral link:
 *   https://dealhoan.com/r/F773C1C7
 * Strips leading "www." on dealhoan.com for cleaner sharing while preserving localhost/preview origins.
 */
export function buildReferralLink(userIdOrCode: string, origin?: string): string {
  const rawCode = String(userIdOrCode || "").trim();
  const shortCode = /^(?:u_)?[0-9a-f]{8}$/i.test(rawCode)
    ? rawCode.replace(/^u_/i, "").toUpperCase()
    : formatReferralCode(rawCode);

  const fallbackOrigin =
    (typeof process !== "undefined" ? process.env?.NEXT_PUBLIC_SITE_URL : undefined) ||
    "https://dealhoan.com";

  let siteBase = (origin || fallbackOrigin).trim().replace(/\/+$/, "");
  siteBase = siteBase.replace(/^(https?:\/\/)www\.(dealhoan\.com)$/i, "$1$2");

  return `${siteBase}/r/${shortCode}`;
}

/**
 * Extracts a referral code from either a raw code ("F773C1C7", "u_f773c1c7", UUID)
 * or a pasted referral URL ("https://dealhoan.com/r/F773C1C7", "https://www.dealhoan.com/?ref=u_f773c1c7").
 */
export function extractReferralCodeFromInput(raw?: string | null): string {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return "";

  if (/^https?:\/\//i.test(trimmed) || /(?:^|\.)dealhoan\.com\//i.test(trimmed)) {
    try {
      const normalizedUrl = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
      const u = new URL(normalizedUrl);
      const pathMatch = u.pathname.match(/^\/(?:r|moi|invite)\/([^/?#]+)/i);
      if (pathMatch?.[1]) {
        return decodeURIComponent(pathMatch[1]).trim().replace(/^@+/, "").slice(0, 64);
      }
      const qp = u.searchParams.get("ref") || u.searchParams.get("invite");
      if (qp && qp.trim()) {
        return qp.trim().replace(/^@+/, "").slice(0, 64);
      }
    } catch {
      // Fall through to raw code handling
    }
  }

  return trimmed.replace(/^@+/, "").slice(0, 64);
}
