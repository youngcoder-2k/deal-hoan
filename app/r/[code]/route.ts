import { NextRequest, NextResponse } from "next/server";
import { normalizeRefCode } from "@/lib/referral/anti-fraud";

export const dynamic = "force-dynamic";

const VALID_REF_CODE_RE =
  /^(?:dh|u_?)?[0-9a-f]{8,32}$|^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ code: string }> }
) {
  const { code: rawCode } = await context.params;
  let decoded = rawCode || "";
  try {
    decoded = decodeURIComponent(decoded);
  } catch {
    // Keep raw segment if malformed percent-encoding
  }

  const cleanCode = normalizeRefCode(decoded);
  const target = new URL("/", request.url);

  if (cleanCode && VALID_REF_CODE_RE.test(cleanCode)) {
    target.searchParams.set("ref", cleanCode);
    const response = NextResponse.redirect(target, 307);
    const isHttps =
      request.headers.get("x-forwarded-proto") === "https" ||
      request.nextUrl.protocol === "https:";
    response.cookies.set("dh_ref", cleanCode, {
      path: "/",
      maxAge: 7 * 24 * 60 * 60,
      sameSite: "lax",
      secure: isHttps,
      httpOnly: false,
    });
    return response;
  }

  return NextResponse.redirect(target, 307);
}
