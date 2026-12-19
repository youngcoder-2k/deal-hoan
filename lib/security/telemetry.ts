import { logAuditEvent } from "@/lib/audit/logger";
import type { SecurityEventAction } from "./guard";

export interface SecurityEventPayload {
  action: SecurityEventAction;
  level?: "info" | "warn" | "error";
  blocked?: boolean;
  summary: string;
  ip: string;
  country?: string | null;
  city?: string | null;
  path: string;
  method?: string;
  userAgent?: string;
  origin?: string | null;
  referer?: string | null;
  foreignHost?: string | null;
  secFetchSite?: string | null;
  source: "proxy" | "client";
  details?: Record<string, unknown>;
}

const DEDUP_WINDOW_MS = 60_000;
const NOISY_BOT_DEDUP_MS = 10 * 60_000;
const FOREIGN_REFERER_DEDUP_MS = 10 * 60_000;
const DEDUP_MAX_KEYS = 2000;
const recentEvents = new Map<string, number>();

const NOISY_BOT_ACTIONS = new Set<SecurityEventAction>([
  "scraper_blocked",
  "recon_probe_blocked",
  "rate_limit_exceeded",
  "tripwire_triggered",
]);

function shouldRecordEvent(key: string, windowMs: number): boolean {
  const now = Date.now();
  if (recentEvents.size >= DEDUP_MAX_KEYS) {
    for (const [k, exp] of recentEvents) {
      if (exp <= now) recentEvents.delete(k);
    }
    if (recentEvents.size >= DEDUP_MAX_KEYS) {
      recentEvents.clear();
    }
  }
  const exp = recentEvents.get(key);
  if (exp && exp > now) return false;
  recentEvents.set(key, now + windowMs);
  return true;
}

/**
 * Records a deduplicated security anomaly into `public.system_audit_logs`
 * with `category = "security"` so Admin can inspect threats and foreign domains in real time.
 */
export async function recordSecurityEvent(payload: SecurityEventPayload): Promise<boolean> {
  const isNoisyBot = NOISY_BOT_ACTIONS.has(payload.action);
  const windowMs =
    payload.action === "foreign_referer_visit"
      ? FOREIGN_REFERER_DEDUP_MS
      : isNoisyBot
        ? NOISY_BOT_DEDUP_MS
        : DEDUP_WINDOW_MS;
  // Collapse multi-path vulnerability scans from the same IP into 1 log per 10 minutes
  const dedupKey = isNoisyBot
    ? `${payload.action}:${payload.ip}`
    : `${payload.action}:${payload.ip}:${payload.foreignHost || payload.path}`;
  if (!shouldRecordEvent(dedupKey, windowMs)) {
    return false;
  }

  return logAuditEvent({
    category: "security",
    action: payload.action,
    level: payload.level ?? (payload.blocked ? "warn" : "info"),
    status: payload.blocked ? "failed" : "partial",
    actorType: "system",
    actorId: payload.ip || "unknown",
    targetType: payload.foreignHost ? "foreign_domain" : "route",
    targetId: payload.foreignHost || payload.path,
    summary: payload.summary,
    metadata: {
      ip: payload.ip,
      country: payload.country || null,
      city: payload.city || null,
      path: payload.path,
      method: payload.method || "GET",
      origin: payload.origin || null,
      referer: payload.referer || null,
      foreignHost: payload.foreignHost || null,
      secFetchSite: payload.secFetchSite || null,
      userAgent: (payload.userAgent || "").slice(0, 260),
      blocked: Boolean(payload.blocked),
      source: payload.source,
      ...(payload.details || {}),
    },
  });
}
