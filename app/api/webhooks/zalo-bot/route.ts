import { NextRequest, NextResponse } from "next/server";
import { processZaloWebhookPayload } from "@/lib/social/zalo-bot";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const secretHeader =
      request.headers.get("x-bot-api-secret-token") ||
      request.headers.get("X-Bot-Api-Secret-Token");

    const payload = await request.json().catch(() => null);
    if (!payload) {
      return NextResponse.json({ ok: false, error: "Invalid JSON body" }, { status: 400 });
    }

    const res = await processZaloWebhookPayload({
      payload,
      secretHeader,
    });

    if (!res.ok) {
      return NextResponse.json(
        { ok: false, error: res.error || "Unauthorized" },
        { status: res.status, headers: { "Cache-Control": "no-store" } }
      );
    }

    return NextResponse.json(
      {
        ok: true,
        capturedChats: res.capturedChats,
        autoBoundChatId: res.autoBoundChatId || null,
        replied: Boolean(res.replied),
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[zalo-bot webhook] error:", err);
    return NextResponse.json(
      { ok: false, error: "Webhook processing failed" },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}

export async function GET() {
  return NextResponse.json(
    { ok: true, service: "dealhoan-zalo-bot-webhook" },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
