import crypto from "crypto";

export interface GoTokenPayload {
  /** Clean canonical marketplace product/voucher URL */
  u: string;
  /** Optional user-bound sub_id (omitted for cacheable public deal/voucher links; resolved from session cookie on click) */
  sub?: string;
  /** Optional short product title for click-tracking audit */
  n?: string;
  /** Expiry timestamp in Unix seconds */
  exp: number;
}

const DEFAULT_TTL_SEC = 7 * 24 * 60 * 60; // 7 days so copied links stay usable
const MAX_URL_LENGTH = 1800;

function getSigningSecret(): string {
  return (
    process.env.GO_LINK_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.ADMIN_SECRET_KEY ||
    "dealhoan-go-token-dev-fallback"
  ).trim();
}

function signPayloadEncoded(encodedPayload: string): string {
  return crypto
    .createHmac("sha256", getSigningSecret())
    .update(encodedPayload)
    .digest()
    .subarray(0, 16)
    .toString("base64url");
}

export function signGoToken(input: {
  url: string;
  subId?: string | null;
  productName?: string | null;
  ttlSec?: number;
}): string {
  const cleanUrl = String(input.url || "").trim().slice(0, MAX_URL_LENGTH);
  const ttl = Math.max(60, Math.min(30 * 24 * 60 * 60, input.ttlSec ?? DEFAULT_TTL_SEC));
  const payload: GoTokenPayload = {
    u: cleanUrl,
    exp: Math.floor(Date.now() / 1000) + ttl,
  };
  if (input.subId && input.subId !== "dealhoan") {
    payload.sub = String(input.subId).slice(0, 80);
  }
  if (input.productName) {
    payload.n = String(input.productName).trim().slice(0, 90);
  }
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = signPayloadEncoded(encoded);
  return `${encoded}.${sig}`;
}

export function verifyGoToken(
  token: string | null | undefined,
  nowSec = Math.floor(Date.now() / 1000)
): GoTokenPayload | null {
  if (!token || typeof token !== "string") return null;
  const dotIdx = token.lastIndexOf(".");
  if (dotIdx <= 0 || dotIdx === token.length - 1) return null;

  const encoded = token.slice(0, dotIdx);
  const providedSig = token.slice(dotIdx + 1);
  if (encoded.length > 4096 || providedSig.length < 16 || providedSig.length > 64) {
    return null;
  }

  const expectedSig = signPayloadEncoded(encoded);
  const a = Buffer.from(providedSig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as Partial<GoTokenPayload>;
    if (!parsed || typeof parsed.u !== "string" || typeof parsed.exp !== "number") {
      return null;
    }
    if (parsed.exp < nowSec) {
      return null;
    }
    return {
      u: parsed.u,
      sub: typeof parsed.sub === "string" ? parsed.sub : undefined,
      n: typeof parsed.n === "string" ? parsed.n : undefined,
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

export function buildSignedGoPath(input: {
  url: string;
  subId?: string | null;
  productName?: string | null;
  ttlSec?: number;
}): string {
  const token = signGoToken(input);
  return `/go?t=${encodeURIComponent(token)}`;
}

export function buildSignedGoUrl(
  baseUrl: string,
  input: {
    url: string;
    subId?: string | null;
    productName?: string | null;
    ttlSec?: number;
  }
): string {
  const cleanBase = (baseUrl || "https://dealhoan.com").trim().replace(/\/+$/, "");
  return `${cleanBase}${buildSignedGoPath(input)}`;
}
