import { getSupabaseServiceClient } from "@/lib/supabase/service";

export type AuditCategory =
  | "order_sync"
  | "order_settlement"
  | "withdrawal"
  | "wallet_adjust"
  | "referral"
  | "settings"
  | "webhook"
  | "link_resolve"
  | "cron"
  | "security"
  | "system";

export type AuditLevel = "info" | "warn" | "error";
export type AuditStatus = "success" | "partial" | "failed";
export type AuditActorType = "admin" | "user" | "cron" | "webhook" | "system";

export interface AuditLogInput {
  category: AuditCategory;
  action: string;
  level?: AuditLevel;
  status?: AuditStatus;
  actorType?: AuditActorType;
  actorId?: string | null;
  targetType?: string | null;
  targetId?: string | null;
  summary: string;
  errorMessage?: string | null;
  metadata?: Record<string, unknown>;
}

export interface AuditLogEntry {
  id: string;
  created_at: string;
  category: AuditCategory | string;
  action: string;
  level: AuditLevel;
  status: AuditStatus;
  actor_type: AuditActorType | string;
  actor_id: string | null;
  target_type: string | null;
  target_id: string | null;
  summary: string;
  error_message: string | null;
  metadata: Record<string, unknown>;
}

export const AUDIT_CATEGORY_LABELS: Record<string, string> = {
  order_sync: "Đồng bộ đơn",
  order_settlement: "Duyệt / Hủy đơn",
  withdrawal: "Rút tiền",
  wallet_adjust: "Điều chỉnh ví",
  referral: "Giới thiệu",
  settings: "Cài đặt",
  webhook: "Webhook sàn",
  link_resolve: "Tạo link hoàn tiền",
  cron: "Tác vụ tự động",
  security: "Bảo mật & Chống cào",
  system: "Hệ thống",
};

const SENSITIVE_KEY_RE = /(secret|token|cookie|password|api_?key|authorization)/i;

function sanitizeMetadata(input?: Record<string, unknown>, depth = 0): Record<string, unknown> {
  if (!input || typeof input !== "object" || depth > 4) return {};
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(input)) {
    if (val === undefined) continue;
    if (SENSITIVE_KEY_RE.test(key)) {
      out[key] = "[REDACTED]";
      continue;
    }
    if (val === null || typeof val === "number" || typeof val === "boolean") {
      out[key] = val;
    } else if (typeof val === "string") {
      out[key] = val.length > 500 ? `${val.slice(0, 497)}...` : val;
    } else if (Array.isArray(val)) {
      out[key] = val.slice(0, 30).map((item) =>
        item && typeof item === "object"
          ? sanitizeMetadata(item as Record<string, unknown>, depth + 1)
          : typeof item === "string" && item.length > 200
            ? `${item.slice(0, 197)}...`
            : item
      );
    } else if (typeof val === "object") {
      out[key] = sanitizeMetadata(val as Record<string, unknown>, depth + 1);
    }
  }
  return out;
}

/**
 * Ghi Audit Log hệ thống vào bảng `public.system_audit_logs`.
 * Luôn an toàn (không bao giờ throw làm hỏng luồng nghiệp vụ chính).
 */
export async function logAuditEvent(
  input: AuditLogInput,
  dbOverride?: ReturnType<typeof getSupabaseServiceClient>
): Promise<boolean> {
  const status: AuditStatus = input.status ?? (input.errorMessage ? "failed" : "success");
  const level: AuditLevel =
    input.level ?? (status === "failed" ? "error" : status === "partial" ? "warn" : "info");

  const payload = {
    category: input.category,
    action: String(input.action || "unknown").slice(0, 100),
    level,
    status,
    actor_type: input.actorType ?? "system",
    actor_id: input.actorId ? String(input.actorId).slice(0, 160) : null,
    target_type: input.targetType ? String(input.targetType).slice(0, 80) : null,
    target_id: input.targetId ? String(input.targetId).slice(0, 160) : null,
    summary: String(input.summary || input.action).slice(0, 500),
    error_message: input.errorMessage ? String(input.errorMessage).slice(0, 1000) : null,
    metadata: sanitizeMetadata(input.metadata),
  };

  try {
    const db = dbOverride ?? getSupabaseServiceClient();
    if (!db || typeof db.from !== "function") {
      return false;
    }
    const { error } = await db.from("system_audit_logs").insert(payload);
    if (error) {
      console.warn("[audit] insert warning:", error.message);
      return false;
    }
    return true;
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn("[audit] log failed:", msg);
    return false;
  }
}
