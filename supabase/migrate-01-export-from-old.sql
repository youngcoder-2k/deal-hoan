-- ============================================================================
-- BƯỚC 1: EXPORT TOÀN BỘ DỮ LIỆU TỪ SUPABASE CŨ (CHẠY TRONG SQL EDITOR CŨ)
-- Hướng dẫn:
--   1. Dán toàn bộ file này vào SQL Editor của project CŨ -> bấm Run.
--   2. Ở góc phải khung Results, bấm "Export" -> "Download JSON" (lưu tên: dealhoan-backup.json).
--   3. Kiểm tra cột "counts" để chắc chắn đủ 100% users, ví, đơn hàng, lệnh rút, sổ cái.
-- ============================================================================

with exported as (
  select jsonb_build_object(
    'exported_at', now(),
    'auth_users', coalesce((select jsonb_agg(to_jsonb(t)) from auth.users t), '[]'::jsonb),
    'auth_identities', coalesce((select jsonb_agg(to_jsonb(t)) from auth.identities t), '[]'::jsonb),
    'app_settings', case when to_regclass('public.app_settings') is not null
      then coalesce((select jsonb_agg(to_jsonb(t)) from public.app_settings t), '[]'::jsonb) else '[]'::jsonb end,
    'shopee_sync_settings', case when to_regclass('public.shopee_sync_settings') is not null
      then coalesce((select jsonb_agg(to_jsonb(t)) from public.shopee_sync_settings t), '[]'::jsonb) else '[]'::jsonb end,
    'user_wallets', case when to_regclass('public.user_wallets') is not null
      then coalesce((select jsonb_agg(to_jsonb(t)) from public.user_wallets t), '[]'::jsonb) else '[]'::jsonb end,
    'cashback_orders', case when to_regclass('public.cashback_orders') is not null
      then coalesce((select jsonb_agg(to_jsonb(t)) from public.cashback_orders t), '[]'::jsonb) else '[]'::jsonb end,
    'cashback_order_claims', case when to_regclass('public.cashback_order_claims') is not null
      then coalesce((select jsonb_agg(to_jsonb(t)) from public.cashback_order_claims t), '[]'::jsonb) else '[]'::jsonb end,
    'withdrawal_requests', case when to_regclass('public.withdrawal_requests') is not null
      then coalesce((select jsonb_agg(to_jsonb(t)) from public.withdrawal_requests t), '[]'::jsonb) else '[]'::jsonb end,
    'user_referrals', case when to_regclass('public.user_referrals') is not null
      then coalesce((select jsonb_agg(to_jsonb(t)) from public.user_referrals t), '[]'::jsonb) else '[]'::jsonb end,
    'referral_order_commissions', case when to_regclass('public.referral_order_commissions') is not null
      then coalesce((select jsonb_agg(to_jsonb(t)) from public.referral_order_commissions t), '[]'::jsonb) else '[]'::jsonb end,
    'wallet_ledger', case when to_regclass('public.wallet_ledger') is not null
      then coalesce((select jsonb_agg(to_jsonb(t) order by t.seq asc) from public.wallet_ledger t), '[]'::jsonb) else '[]'::jsonb end,
    'shopping_sessions', case when to_regclass('public.shopping_sessions') is not null
      then coalesce((select jsonb_agg(to_jsonb(t)) from public.shopping_sessions t), '[]'::jsonb) else '[]'::jsonb end,
    'user_device_signals', case when to_regclass('public.user_device_signals') is not null
      then coalesce((select jsonb_agg(to_jsonb(t)) from public.user_device_signals t), '[]'::jsonb) else '[]'::jsonb end,
    'weekly_balance_notifications', case when to_regclass('public.weekly_balance_notifications') is not null
      then coalesce((select jsonb_agg(to_jsonb(t)) from public.weekly_balance_notifications t), '[]'::jsonb) else '[]'::jsonb end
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
