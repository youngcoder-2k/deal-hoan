#!/usr/bin/env node
/**
 * Builds a single idempotent PostgreSQL restore SQL file from the JSON exported
 * by `supabase/migrate-01-export-from-old.sql` (Supabase SQL Editor -> Export -> Download JSON).
 *
 * Usage:
 *   node scripts/build-supabase-restore-sql.mjs <path-to-backup.json> [output.sql]
 *
 * The generated SQL dynamically intersects exported JSON columns against
 * `information_schema.columns WHERE is_generated = 'NEVER'` on the target Supabase DB,
 * so generated columns (`auth.users.confirmed_at`, `auth.identities.email`) and minor
 * GoTrue version column diffs never fail import.
 */
import fs from "node:fs";
import path from "node:path";

const inputPath = process.argv[2];
if (!inputPath) {
  console.error("Usage: node scripts/build-supabase-restore-sql.mjs <backup.json> [output.sql]");
  process.exit(1);
}

const resolvedInput = path.resolve(inputPath);
const outputPath = path.resolve(
  process.argv[3] || path.join(path.dirname(resolvedInput), "dealhoan-restore-data.sql")
);

const rawText = fs.readFileSync(resolvedInput, "utf8").trim();
let parsed = JSON.parse(rawText);

// Unwrap Supabase SQL Editor "Download JSON" format: [ { counts: ..., backup_json: { ... } } ]
if (Array.isArray(parsed)) {
  parsed = parsed[0] || {};
}
if (parsed && typeof parsed.backup_json === "string") {
  parsed = JSON.parse(parsed.backup_json);
} else if (parsed && typeof parsed.backup_json === "object" && parsed.backup_json !== null) {
  parsed = parsed.backup_json;
}

if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.auth_users)) {
  console.error("Invalid backup JSON: expected `auth_users` array (exported from migrate-01-export-from-old.sql).");
  process.exit(1);
}

// Pick a safe dollar-quote delimiter and escape non-ASCII chars as \uXXXX so the SQL is
// 100% pure 7-bit ASCII (immune to macOS pbcopy / browser clipboard UTF-8 corruption).
const jsonPayload = JSON.stringify(parsed).replace(
  /[\u007f-\uffff]/g,
  (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, "0")}`
);
let tag = "DEALHOAN_BACKUP_JSON";
let suffix = 0;
while (jsonPayload.includes(`$${tag}$`)) {
  suffix += 1;
  tag = `DEALHOAN_BACKUP_JSON_${suffix}`;
}

const sql = `-- ============================================================================
-- BƯỚC 3: RESTORE TOÀN BỘ DỮ LIỆU VÀO SUPABASE MỚI (CHẠY SAU BƯỚC 2 SCHEMA)
-- Tự động tạo từ: ${path.basename(resolvedInput)}
-- LƯU Ý BẢO MẬT: File này chứa dữ liệu khách hàng — KHÔNG commit lên Git!
-- ============================================================================

begin;

-- Tắt tạm trigger ghi audit rút tiền khi import dữ liệu lịch sử
do $$
begin
  if to_regclass('public.withdrawal_requests') is not null then
    execute 'alter table public.withdrawal_requests disable trigger trg_audit_withdrawal_requests';
  end if;
exception when undefined_object then
  null;
end $$;

create temp table _dealhoan_restore_payload (doc jsonb not null) on commit drop;
insert into _dealhoan_restore_payload (doc) values ($${tag}$${jsonPayload}$${tag}$::jsonb);

create or replace function pg_temp.import_json_table(
  p_schema text,
  p_table text,
  p_rows jsonb,
  p_overwrite_on_conflict_id boolean default false
) returns int
language plpgsql
as $fn$
declare
  v_row jsonb;
  v_cols text[];
  v_col_list text;
  v_val_list text;
  v_update_list text;
  v_col record;
  v_inserted int := 0;
  v_sql text;
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    return 0;
  end if;

  if to_regclass(format('%I.%I', p_schema, p_table)) is null then
    raise notice 'Skipping missing table %.%', p_schema, p_table;
    return 0;
  end if;

  for v_row in select value from jsonb_array_elements(p_rows)
  loop
    v_cols := array[]::text[];
    v_col_list := '';
    v_val_list := '';
    v_update_list := '';

    for v_col in
      select column_name, udt_schema, udt_name, data_type
      from information_schema.columns
      where table_schema = p_schema
        and table_name = p_table
        and is_generated = 'NEVER'
        and column_name in (select key from jsonb_object_keys(v_row) as key)
      order by ordinal_position
    loop
      v_cols := array_append(v_cols, v_col.column_name);
      if v_col_list <> '' then
        v_col_list := v_col_list || ', ';
        v_val_list := v_val_list || ', ';
      end if;
      v_col_list := v_col_list || quote_ident(v_col.column_name);

      if v_row->v_col.column_name is null or v_row->v_col.column_name = 'null'::jsonb then
        v_val_list := v_val_list || 'NULL';
      elsif v_col.data_type in ('json', 'jsonb') then
        v_val_list := v_val_list || format('%L::%s', (v_row->v_col.column_name)::text, v_col.data_type);
      elsif v_col.data_type = 'ARRAY' then
        v_val_list := v_val_list || format(
          '(select coalesce(array_agg(e), array[]::text[])::%s from jsonb_array_elements_text(%L::jsonb) e)',
          format('%I.%I', v_col.udt_schema, v_col.udt_name)::regtype::text,
          (v_row->v_col.column_name)::text
        );
      else
        v_val_list := v_val_list || format(
          '%L::%s',
          v_row->>v_col.column_name,
          format('%I.%I', v_col.udt_schema, v_col.udt_name)::regtype::text
        );
      end if;

      if p_overwrite_on_conflict_id and v_col.column_name <> 'id' then
        if v_update_list <> '' then
          v_update_list := v_update_list || ', ';
        end if;
        v_update_list := v_update_list || format('%I = excluded.%I', v_col.column_name, v_col.column_name);
      end if;
    end loop;

    if array_length(v_cols, 1) > 0 then
      if p_overwrite_on_conflict_id and v_update_list <> '' then
        v_sql := format(
          'insert into %I.%I (%s) values (%s) on conflict (id) do update set %s',
          p_schema, p_table, v_col_list, v_val_list, v_update_list
        );
      else
        v_sql := format(
          'insert into %I.%I (%s) values (%s) on conflict do nothing',
          p_schema, p_table, v_col_list, v_val_list
        );
      end if;
      execute v_sql;
      v_inserted := v_inserted + 1;
    end if;
  end loop;

  return v_inserted;
end;
$fn$;

do $$
declare
  v_doc jsonb;
  v_max_seq bigint;
begin
  select doc into v_doc from _dealhoan_restore_payload limit 1;

  -- 1. Tài khoản & liên kết Google OAuth (bắt buộc trước mọi bảng có khóa ngoại auth.users)
  perform pg_temp.import_json_table('auth', 'users', v_doc->'auth_users', false);
  perform pg_temp.import_json_table('auth', 'identities', v_doc->'auth_identities', false);

  -- 2. Cấu hình Admin (ghi đè seed mặc định bằng cấu hình thật)
  perform pg_temp.import_json_table('public', 'app_settings', v_doc->'app_settings', true);
  perform pg_temp.import_json_table('public', 'shopee_sync_settings', v_doc->'shopee_sync_settings', true);

  -- 3. Dữ liệu tài chính cốt lõi (Ví, Đơn hàng, Rút tiền, Giới thiệu, Sổ cái)
  perform pg_temp.import_json_table('public', 'user_wallets', v_doc->'user_wallets', false);
  perform pg_temp.import_json_table('public', 'cashback_orders', v_doc->'cashback_orders', false);
  perform pg_temp.import_json_table('public', 'cashback_order_claims', v_doc->'cashback_order_claims', false);
  perform pg_temp.import_json_table('public', 'withdrawal_requests', v_doc->'withdrawal_requests', false);
  perform pg_temp.import_json_table('public', 'user_referrals', v_doc->'user_referrals', false);
  perform pg_temp.import_json_table('public', 'referral_order_commissions', v_doc->'referral_order_commissions', false);
  perform pg_temp.import_json_table('public', 'wallet_ledger', v_doc->'wallet_ledger', false);
  perform pg_temp.import_json_table('public', 'shopping_sessions', v_doc->'shopping_sessions', false);
  perform pg_temp.import_json_table('public', 'user_device_signals', v_doc->'user_device_signals', false);
  perform pg_temp.import_json_table('public', 'weekly_balance_notifications', v_doc->'weekly_balance_notifications', false);

  -- 4. Đồng bộ lại sequence của wallet_ledger.seq
  if to_regclass('public.wallet_ledger') is not null then
    select coalesce(max(seq), 1) into v_max_seq from public.wallet_ledger;
    perform setval(pg_get_serial_sequence('public.wallet_ledger', 'seq'), v_max_seq, true);
  end if;
end $$;

-- Bật lại trigger audit rút tiền
do $$
begin
  if to_regclass('public.withdrawal_requests') is not null then
    execute 'alter table public.withdrawal_requests enable trigger trg_audit_withdrawal_requests';
  end if;
exception when undefined_object then
  null;
end $$;

commit;

-- KIỂM TRA ĐỐI CHIẾU SAU KHI RESTORE (phải khớp 100% với bước Export!)
select
  (select count(*) from auth.users) as auth_users,
  (select count(*) from auth.identities) as auth_identities,
  (select count(*) from public.user_wallets) as user_wallets,
  (select count(*) from public.cashback_orders) as cashback_orders,
  (select count(*) from public.withdrawal_requests) as withdrawal_requests,
  (select count(*) from public.user_referrals) as user_referrals,
  (select count(*) from public.wallet_ledger) as wallet_ledger,
  (select coalesce(sum(balance), 0) from public.user_wallets) as total_wallet_balance,
  (select coalesce(sum(pending_balance), 0) from public.user_wallets) as total_pending_balance,
  (select coalesce(sum(total_withdrawn), 0) from public.user_wallets) as total_withdrawn;
`;

fs.writeFileSync(outputPath, sql, "utf8");
console.log("Generated restore SQL:", outputPath);
console.log("Summary of exported records:", {
  auth_users: parsed.auth_users?.length ?? 0,
  auth_identities: parsed.auth_identities?.length ?? 0,
  app_settings: parsed.app_settings?.length ?? 0,
  user_wallets: parsed.user_wallets?.length ?? 0,
  cashback_orders: parsed.cashback_orders?.length ?? 0,
  withdrawal_requests: parsed.withdrawal_requests?.length ?? 0,
  user_referrals: parsed.user_referrals?.length ?? 0,
  referral_order_commissions: parsed.referral_order_commissions?.length ?? 0,
  wallet_ledger: parsed.wallet_ledger?.length ?? 0,
  shopping_sessions: parsed.shopping_sessions?.length ?? 0,
});
