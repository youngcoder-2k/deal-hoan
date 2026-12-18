import { NextRequest, NextResponse } from "next/server";
import {
  extractClientIp,
  normalizeHostname,
  type SecurityEventAction,
} from "@/lib/security/guard";
import { recordSecurityEvent } from "@/lib/security/telemetry";

export const dynamic = "force-dynamic";

const ALLOWED_CLIENT_EVENTS = new Set<SecurityEventAction>([
  "clone_domain_detected",
  "iframe_embed_detected",
  "devtools_detected",
  "devtools_shortcut",
  "automation_detected",
]);

const EVENT_SUMMARIES: Record<string, string> = {
  clone_domain_detected: "Phát hiện trang web bị clone chạy trên domain lạ",
  iframe_embed_detected: "Phát hiện domain lạ nhúng DealHoàn qua iframe",
  devtools_detected: "Phát hiện mở DevTools / CDP Debug trên trình duyệt",
  devtools_shortcut: "Phát hiện bấm phím tắt mở DevTools / Xem mã nguồn",
  automation_detected: "Phát hiện trình duyệt tự động (Playwright/Puppeteer/WebDriver)",
};

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function POST(request: NextRequest) {
  try {
    const raw = await request.text();
    if (!raw || raw.length > 4096) {
      return NextResponse.json({ ok: false }, { status: 400, headers: CORS_HEADERS });
    }

    let body: Record<string, unknown>;
    try {
      body = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return NextResponse.json({ ok: false }, { status: 400, headers: CORS_HEADERS });
    }

    const eventType = String(body.eventType || "").trim() as SecurityEventAction;
    if (!ALLOWED_CLIENT_EVENTS.has(eventType)) {
      return NextResponse.json({ ok: false }, { status: 400, headers: CORS_HEADERS });
    }

    const ip = extractClientIp(request.headers);
    const country = request.headers.get("x-vercel-ip-country");
    const city = request.headers.get("x-vercel-ip-city");
    const origin = request.headers.get("origin");
    const referer = request.headers.get("referer");
    const userAgent = request.headers.get("user-agent") || "";
    const path = String(body.path || "/").slice(0, 200);
    const signal = String(body.signal || "").slice(0, 120);
    const clonedHost = normalizeHostname(
      typeof body.clonedHost === "string" ? body.clonedHost : origin
    );
    const embedderHost = normalizeHostname(
      typeof body.embedder === "string" ? body.embedder : referer
    );

    const foreignHost =
      eventType === "clone_domain_detected"
        ? clonedHost
        : eventType === "iframe_embed_detected"
          ? embedderHost
          : null;

    const baseSummary = EVENT_SUMMARIES[eventType] || "Cảnh báo bảo mật phía client";
    const summary = foreignHost
      ? `${baseSummary}: ${foreignHost}`
      : signal
        ? `${baseSummary} (${signal})`
        : baseSummary;

    const level =
      eventType === "clone_domain_detected" || eventType === "iframe_embed_detected"
        ? "error"
        : "warn";

    await recordSecurityEvent({
      action: eventType,
      level,
      blocked: eventType !== "devtools_shortcut" && eventType !== "devtools_detected",
      summary,
      ip,
      country,
      city,
      path,
      method: "POST",
      userAgent,
      origin,
      referer,
      foreignHost,
      secFetchSite: request.headers.get("sec-fetch-site"),
      source: "client",
      details: {
        signal: signal || undefined,
        clonedHref:
          typeof body.clonedHref === "string" ? body.clonedHref.slice(0, 300) : undefined,
        viewport: typeof body.viewport === "string" ? body.viewport.slice(0, 40) : undefined,
      },
    });

    return NextResponse.json({ ok: true }, { status: 202, headers: CORS_HEADERS });
  } catch {
    return NextResponse.json({ ok: false }, { status: 200, headers: CORS_HEADERS });
  }
}
