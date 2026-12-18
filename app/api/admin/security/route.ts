import { NextRequest, NextResponse } from "next/server";
import { checkAdminApiAuth } from "@/lib/auth/admin-server";
import { getSupabaseAdminClient } from "@/lib/auth/admin";

export const dynamic = "force-dynamic";

const FOREIGN_ACTIONS = new Set([
  "foreign_origin_blocked",
  "clone_domain_detected",
  "iframe_embed_detected",
  "foreign_referer_visit",
]);

const SCRAPER_ACTIONS = new Set([
  "scraper_blocked",
  "recon_probe_blocked",
  "tripwire_triggered",
  "automation_detected",
  "invalid_go_token",
  "shared_bank_account_detected",
]);

const RATE_LIMIT_ACTIONS = new Set([
  "rate_limit_exceeded",
  "withdraw_limit_exceeded",
]);

const DEVTOOLS_ACTIONS = new Set([
  "devtools_detected",
  "devtools_shortcut",
]);

interface SecurityRow {
  id: string;
  created_at: string;
  action: string;
  level: string;
  status: string;
  actor_id: string | null;
  target_id: string | null;
  summary: string;
  metadata: Record<string, unknown> | null;
}

export async function GET(request: NextRequest) {
  try {
    const auth = await checkAdminApiAuth(request);
    if (!auth.isAuthorized) {
      return NextResponse.json({ error: "Không có quyền truy cập giám sát bảo mật." }, { status: 403 });
    }

    const db = getSupabaseAdminClient();
    if (!db) {
      return NextResponse.json({
        success: true,
        summary: {
          total: 0,
          blocked: 0,
          foreignDomainEvents: 0,
          scraperEvents: 0,
          devtoolsEvents: 0,
          rateLimitEvents: 0,
          uniqueIps: 0,
          uniqueForeignDomains: 0,
        },
        topForeignDomains: [],
        topIps: [],
        events: [],
      });
    }

    const { searchParams } = new URL(request.url);
    const days = Math.max(1, Math.min(30, Number(searchParams.get("days") || 7) || 7));
    const type = (searchParams.get("type") || "all").trim();
    const q = (searchParams.get("q") || "").trim().toLowerCase();
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

    const { data, error } = await db
      .from("system_audit_logs")
      .select("id, created_at, action, level, status, actor_id, target_id, summary, metadata")
      .eq("category", "security")
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(400);

    if (error) {
      return NextResponse.json(
        { error: error.message || "Không thể tải dữ liệu bảo mật." },
        { status: 500 }
      );
    }

    const allRows = (Array.isArray(data) ? data : []) as SecurityRow[];

    const foreignDomainMap = new Map<
      string,
      { domain: string; count: number; blockedCount: number; lastSeen: string; actions: Set<string> }
    >();
    const ipMap = new Map<
      string,
      {
        ip: string;
        country: string | null;
        city: string | null;
        count: number;
        blockedCount: number;
        lastSeen: string;
        topAction: string;
        sampleUa: string;
      }
    >();

    let blocked = 0;
    let foreignDomainEvents = 0;
    let scraperEvents = 0;
    let devtoolsEvents = 0;
    let rateLimitEvents = 0;

    const normalized = allRows.map((row) => {
      const meta = (row.metadata && typeof row.metadata === "object" ? row.metadata : {}) as Record<
        string,
        unknown
      >;
      const ip = String(meta.ip || row.actor_id || "unknown");
      const country = typeof meta.country === "string" && meta.country ? meta.country : null;
      const city = typeof meta.city === "string" && meta.city ? meta.city : null;
      const path = String(meta.path || row.target_id || "/");
      const method = String(meta.method || "GET");
      const origin = typeof meta.origin === "string" ? meta.origin : null;
      const referer = typeof meta.referer === "string" ? meta.referer : null;
      const foreignHost =
        typeof meta.foreignHost === "string" && meta.foreignHost ? meta.foreignHost : null;
      const userAgent = typeof meta.userAgent === "string" ? meta.userAgent : "";
      const signal = typeof meta.signal === "string" ? meta.signal : null;
      const isBlocked = Boolean(meta.blocked ?? row.status === "failed");

      if (isBlocked) blocked += 1;
      if (FOREIGN_ACTIONS.has(row.action) || foreignHost) foreignDomainEvents += 1;
      if (SCRAPER_ACTIONS.has(row.action)) scraperEvents += 1;
      if (DEVTOOLS_ACTIONS.has(row.action)) devtoolsEvents += 1;
      if (RATE_LIMIT_ACTIONS.has(row.action)) rateLimitEvents += 1;

      if (foreignHost) {
        const cur = foreignDomainMap.get(foreignHost);
        if (cur) {
          cur.count += 1;
          if (isBlocked) cur.blockedCount += 1;
          cur.actions.add(row.action);
        } else {
          foreignDomainMap.set(foreignHost, {
            domain: foreignHost,
            count: 1,
            blockedCount: isBlocked ? 1 : 0,
            lastSeen: row.created_at,
            actions: new Set([row.action]),
          });
        }
      }

      if (ip && ip !== "unknown") {
        const curIp = ipMap.get(ip);
        if (curIp) {
          curIp.count += 1;
          if (isBlocked) curIp.blockedCount += 1;
        } else {
          ipMap.set(ip, {
            ip,
            country,
            city,
            count: 1,
            blockedCount: isBlocked ? 1 : 0,
            lastSeen: row.created_at,
            topAction: row.action,
            sampleUa: userAgent,
          });
        }
      }

      return {
        id: row.id,
        createdAt: row.created_at,
        action: row.action,
        level: row.level,
        blocked: isBlocked,
        summary: row.summary,
        ip,
        country,
        city,
        path,
        method,
        origin,
        referer,
        foreignHost,
        userAgent,
        signal,
        source: typeof meta.source === "string" ? meta.source : "proxy",
      };
    });

    let filtered = normalized;
    if (type === "foreign") {
      filtered = filtered.filter((e) => FOREIGN_ACTIONS.has(e.action) || Boolean(e.foreignHost));
    } else if (type === "scraper") {
      filtered = filtered.filter((e) => SCRAPER_ACTIONS.has(e.action));
    } else if (type === "devtools") {
      filtered = filtered.filter((e) => DEVTOOLS_ACTIONS.has(e.action));
    } else if (type === "rate_limit") {
      filtered = filtered.filter((e) => RATE_LIMIT_ACTIONS.has(e.action));
    }

    if (q) {
      filtered = filtered.filter((e) =>
        [
          e.action,
          e.summary,
          e.ip,
          e.country,
          e.city,
          e.foreignHost,
          e.origin,
          e.referer,
          e.path,
          e.userAgent,
          e.signal,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase()
          .includes(q)
      );
    }

    const topForeignDomains = Array.from(foreignDomainMap.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 12)
      .map((item) => ({
        domain: item.domain,
        count: item.count,
        blockedCount: item.blockedCount,
        lastSeen: item.lastSeen,
        actions: Array.from(item.actions),
      }));

    const topIps = Array.from(ipMap.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 12);

    return NextResponse.json({
      success: true,
      summary: {
        total: normalized.length,
        blocked,
        foreignDomainEvents,
        scraperEvents,
        devtoolsEvents,
        rateLimitEvents,
        uniqueIps: ipMap.size,
        uniqueForeignDomains: foreignDomainMap.size,
      },
      topForeignDomains,
      topIps,
      events: filtered.slice(0, 150),
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Internal error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
