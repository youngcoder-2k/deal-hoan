-- DealHoàn: Job tự động gửi email nhắc rút tiền theo giờ Việt Nam (UTC+7):
--   - 20:00 tối Thứ 3 & Thứ 6 hàng tuần
--   - 09:00 sáng Thứ 7 hàng tuần
-- cho tất cả người dùng có số dư khả dụng (balance) >= 10.000đ.
-- Chạy 1 lần tại: Supabase Dashboard -> SQL Editor -> New query -> Run

begin;

-- 1. Kích hoạt pg_cron & pg_net (nếu chưa bật)
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- 2. Bảng log chống gửi trùng trong cùng tuần (mỗi user chỉ nhận tối đa 1 email / tuần)
create table if not exists public.weekly_balance_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  week_key text not null,
  email text not null,
  balance_snapshot bigint not null,
  status text not null default 'sent' check (status in ('sent', 'failed')),
  message_id text,
  error_message text,
  sent_at timestamptz not null default now(),
  unique (user_id, week_key)
);

create index if not exists idx_weekly_balance_notifications_week_status
  on public.weekly_balance_notifications (week_key, status);

-- Chỉ cho phép server (service_role) đọc/ghi; chặn mọi truy cập từ client
alter table public.weekly_balance_notifications enable row level security;
revoke all on public.weekly_balance_notifications from public, anon, authenticated;
grant all on public.weekly_balance_notifications to service_role;

-- 3. Schema nội bộ & hàm gọi API cron sang DealHoàn (Vercel)
create schema if not exists dealhoan_private;
revoke all on schema dealhoan_private from public, anon, authenticated;

create table if not exists dealhoan_private.cron_config (
  id text primary key default 'current',
  secret text not null,
  updated_at timestamptz not null default now()
);

insert into dealhoan_private.cron_config (id, secret)
values ('current', 'dealhoan_cron_secret_auto_sync_32chars_key')
on conflict (id) do nothing;

create or replace function dealhoan_private.invoke_weekly_balance_reminder()
returns bigint
language plpgsql
security invoker
set search_path = pg_catalog
as $$
declare
  token text := null;
begin
  begin
    select decrypted_secret into token
    from vault.decrypted_secrets
    where name = 'dealhoan_cron_secret' and length(trim(decrypted_secret)) >= 8
    limit 1;
  exception when others then
    token := null;
  end;

  if token is null or length(trim(token)) = 0 then
    select secret into token from dealhoan_private.cron_config where id = 'current' limit 1;
  end if;

  if token is null or length(trim(token)) = 0 then
    token := 'dealhoan_cron_secret_auto_sync_32chars_key';
  end if;

  return net.http_post(
    url := 'https://www.dealhoan.com/api/cron/notify-withdrawable-balance',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || trim(token)
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
end;
$$;

revoke all on function dealhoan_private.invoke_weekly_balance_reminder() from public, anon, authenticated;

-- 4. Xóa lịch cũ nếu chạy lại migration
do $$
declare j record;
begin
  for j in select jobid from cron.job where jobname in (
    'dealhoan-weekly-balance-reminder',
    'dealhoan-balance-reminder-tue-fri-20h'
  ) loop
    perform cron.unschedule(j.jobid);
  end loop;
end $$;

-- 5. Lập lịch chạy cố định theo giờ Việt Nam (UTC+7):
-- 5a. 09:00 sáng Thứ 7 UTC+7 = 02:00 Thứ 7 UTC -> '0 2 * * 6' (6 = Thứ 7)
select cron.schedule(
  'dealhoan-weekly-balance-reminder',
  '0 2 * * 6',
  $job$select dealhoan_private.invoke_weekly_balance_reminder();$job$
);

-- 5b. 20:00 tối Thứ 3 & Thứ 6 UTC+7 = 13:00 Thứ 3 & Thứ 6 UTC -> '0 13 * * 2,5' (2 = Thứ 3, 5 = Thứ 6)
select cron.schedule(
  'dealhoan-balance-reminder-tue-fri-20h',
  '0 13 * * 2,5',
  $job$select dealhoan_private.invoke_weekly_balance_reminder();$job$
);

commit;
