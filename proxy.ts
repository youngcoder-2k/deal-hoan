import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import { updateSupabaseSession } from "@/lib/supabase/proxy";
import {
  evaluateRequestSecurity,
  extractClientIp,
} from "@/lib/security/guard";
import { recordSecurityEvent } from "@/lib/security/telemetry";

const SUPABASE_SESSION_PREFIXES = [
  "/admin",
  "/auth/",
  "/api/admin/",
  "/api/wallet",
  "/api/referral",
  "/api/deals/resolve",
  "/api/affiliate/",
  "/api/support/",
];

function needsSupabaseSession(pathname: string): boolean {
  return SUPABASE_SESSION_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(prefix)
  );
}

function stripFingerprintHeaders(response: NextResponse): NextResponse {
  response.headers.delete("x-powered-by");
  response.headers.delete("x-nextjs-cache");
  response.headers.delete("x-nextjs-matched-path");
  response.headers.delete("x-nextjs-prerender");
  response.headers.delete("x-nextjs-stale-time");
  response.headers.delete("x-matched-path");
  response.headers.delete("x-middleware-rewrite");
  return response;
}

export async function proxy(request: NextRequest, event: NextFetchEvent) {
  const pathname = request.nextUrl.pathname;
  const host = request.headers.get("host") || request.nextUrl.host || "";
  const origin = request.headers.get("origin");
  const referer = request.headers.get("referer");
  const userAgent = request.headers.get("user-agent") || "";
  const secFetchSite = request.headers.get("sec-fetch-site");
  const secFetchMode = request.headers.get("sec-fetch-mode");
  const secChUa = request.headers.get("sec-ch-ua");
  const ip = extractClientIp(request.headers);
  const country = request.headers.get("x-vercel-ip-country");
  const city = request.headers.get("x-vercel-ip-city");

  const decision = evaluateRequestSecurity({
    pathname,
    method: request.method,
    host,
    origin,
    referer,
    userAgent,
    secFetchSite,
    secFetchMode,
    secChUa,
    ip,
    country,
    city,
    authorization: request.headers.get("authorization"),
    extensionSyncClient: request.headers.get("x-dealhoan-sync-client"),
  });

  if (decision.action) {
    event.waitUntil(
      recordSecurityEvent({
        action: decision.action,
        level: decision.level,
        blocked: decision.blocked,
        summary: decision.reason || decision.action,
        ip,
        country,
        city,
        path: pathname,
        method: request.method,
        userAgent,
        origin,
        referer,
        foreignHost: decision.foreignHost,
        secFetchSite,
        source: "proxy",
      }).catch(() => {})
    );
  }

  if (decision.blocked) {
    const status = decision.status ?? 403;
    const headers: Record<string, string> = {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
    };
    if (decision.retryAfterSec) {
      headers["Retry-After"] = String(decision.retryAfterSec);
    }

    if (pathname.startsWith("/api/")) {
      const msg =
        status === 429
          ? "Quá nhiều yêu cầu, vui lòng thử lại sau ít phút."
          : status === 404
            ? "Not found"
            : "Access denied";
      return stripFingerprintHeaders(NextResponse.json({ error: msg }, { status, headers }));
    }

    return stripFingerprintHeaders(
      new NextResponse(status === 404 ? "Not Found" : "Forbidden", {
        status,
        headers: {
          ...headers,
          "Content-Type": "text/plain; charset=utf-8",
        },
      })
    );
  }

  const response = needsSupabaseSession(pathname)
    ? await updateSupabaseSession(request)
    : NextResponse.next({ request });

  return stripFingerprintHeaders(response);
}

export const config = {
  matcher: [
    "/_next/static/:path*.map",
    "/((?!_next/static|_next/image|favicon\\.ico|robots\\.txt|sitemap\\.xml|manifest\\.webmanifest|manifest\\.json|sw\\.js|icons/|brand/|hero/|home-art/|themes/|audio/|videos/|email/|demo/|og-dealhoan\\.jpg|apple-icon\\.png|icon\\.png|.*\\.(?:png|jpg|jpeg|webp|gif|svg|ico|mp3|mp4|woff2|woff|ttf|css)$).*)",
  ],
};
