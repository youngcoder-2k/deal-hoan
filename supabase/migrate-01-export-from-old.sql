-- ============================================================================
-- BƯỚC 1: EXPORT TOÀN BỘ DỮ LIỆU TỪ SUPABASE CŨ (CHẠY TRONG SQL EDITOR CŨ)
-- Dùng dynamic SQL để tự bỏ qua mọi bảng không tồn tại, không bao giờ lỗi 42P01.
-- Sau khi bấm Run -> ở góc phải khung Results bấm "Export" -> "Download JSON".
-- ============================================================================

create or replace function pg_temp.dump_table_json(
  p_schema text,
  p_table text,
  p_order_by text default null
) returns jsonb
language plpgsql
as $$
declare
  v_res jsonb;
  v_sql text;
begin
  if to_regclass(format('%I.%I', p_schema, p_table)) is null then
    return '[]'::jsonb;
  end if;

  if p_order_by is not null and p_order_by <> '' then
    v_sql := format('select coalesce(jsonb_agg(to_jsonb(t) order by %s), ''[]''::jsonb) from %I.%I t', p_order_by, p_schema, p_table);
  else
    v_sql := format('select coalesce(jsonb_agg(to_jsonb(t)), ''[]''::jsonb) from %I.%I t', p_schema, p_table);
  end if;

  execute v_sql into v_res;
  return coalesce(v_res, '[]'::jsonb);
end;
$$;

with exported as (
  select jsonb_build_object(
    'exported_at', now(),
    'auth_users', pg_temp.dump_table_json('auth', 'users'),
    'auth_identities', pg_temp.dump_table_json('auth', 'identities'),
    'app_settings', pg_temp.dump_table_json('public', 'app_settings'),
    'shopee_sync_settings', pg_temp.dump_table_json('public', 'shopee_sync_settings'),
    'user_wallets', pg_temp.dump_table_json('public', 'user_wallets'),
    'cashback_orders', pg_temp.dump_table_json('public', 'cashback_orders'),
    'cashback_order_claims', pg_temp.dump_table_json('public', 'cashback_order_claims'),
    'withdrawal_requests', pg_temp.dump_table_json('public', 'withdrawal_requests'),
    'user_referrals', pg_temp.dump_table_json('public', 'user_referrals'),
    'referral_order_commissions', pg_temp.dump_table_json('public', 'referral_order_commissions'),
    'wallet_ledger', pg_temp.dump_table_json('public', 'wallet_ledger', 't.seq asc'),
    'shopping_sessions', pg_temp.dump_table_json('public', 'shopping_sessions'),
    'user_device_signals', pg_temp.dump_table_json('public', 'user_device_signals'),
    'weekly_balance_notifications', pg_temp.dump_table_json('public', 'weekly_balance_notifications')
  ) as backup_json
)
select
  jsonb_build_object(
    'auth_users', jsonb_array_length(backup_json->'auth_users'),
    'auth_identities', jsonb_array_length(backup_json->'auth_identities'),
    'app_settings', jsonb_array_length(backup_json->'app_settings'),
    'user_wallets', jsonb_array_length(backup_json->'user_wallets'),
    'cashback_orders', jsonb_array_length(backup_json->'cashback_orders'),
    'withdrawal_requests', jsonb_array_length(backup_json->'withdrawal_requests'),
    'user_referrals', jsonb_array_length(backup_json->'user_referrals'),
    'referral_order_commissions', jsonb_array_length(backup_json->'referral_order_commissions'),
    'wallet_ledger', jsonb_array_length(backup_json->'wallet_ledger'),
    'shopping_sessions', jsonb_array_length(backup_json->'shopping_sessions'),
    'total_wallet_balance', coalesce((select sum((x->>'balance')::bigint) from jsonb_array_elements(backup_json->'user_wallets') x), 0),
    'total_pending_balance', coalesce((select sum((x->>'pending_balance')::bigint) from jsonb_array_elements(backup_json->'user_wallets') x), 0),
    'total_withdrawn', coalesce((select sum((x->>'total_withdrawn')::bigint) from jsonb_array_elements(backup_json->'user_wallets') x), 0)
  ) as counts,
  backup_json
from exported;
