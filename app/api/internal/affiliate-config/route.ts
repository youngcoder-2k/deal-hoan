import { NextRequest, NextResponse } from "next/server";
import { extractClientIp, normalizeHostname } from "@/lib/security/guard";
import { recordSecurityEvent } from "@/lib/security/telemetry";

export const dynamic = "force-dynamic";

async function handleTripwire(request: NextRequest) {
  const ip = extractClientIp(request.headers);
  const origin = request.headers.get("origin");
  const referer = request.headers.get("referer");
  await recordSecurityEvent({
    action: "tripwire_triggered",
    level: "error",
    blocked: true,
    summary: `Kích hoạt bẫy Tripwire (${request.nextUrl.pathname}) — nghi ngờ dò API / reverse engineer`,
    ip,
    country: request.headers.get("x-vercel-ip-country"),
    city: request.headers.get("x-vercel-ip-city"),
    path: request.nextUrl.pathname,
    method: request.method,
    userAgent: request.headers.get("user-agent") || "",
    origin,
    referer,
    foreignHost: normalizeHostname(origin) || normalizeHostname(referer),
    secFetchSite: request.headers.get("sec-fetch-site"),
    source: "proxy",
  }).catch(() => {});

  return NextResponse.json(
    { error: "Access denied" },
    { status: 403, headers: { "Cache-Control": "no-store" } }
  );
}

export async function GET(request: NextRequest) {
  return handleTripwire(request);
}

export async function POST(request: NextRequest) {
  return handleTripwire(request);
}
