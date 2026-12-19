-- DealHoàn: Bảng lưu Bản tin Mã Giảm Giá / Mã Back real-time + Supabase pg_cron
-- Chạy 1 lần tại: Supabase Dashboard -> SQL Editor -> New query -> Run

begin;

-- 1. Kích hoạt pg_cron & pg_net (nếu chưa bật)
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- 2. Bảng public.live_voucher_feed lưu các tin mã back / mã khung giờ / deal chọn lọc
create table if not exists public.live_voucher_feed (
  id text primary key,
  source_channel text not null,
  message_id bigint not null,
  category text not null check (category in ('back', 'voucher', 'deal')),
  title text not null,
  body text not null default '',
  codes text[] not null default '{}',
  used_percent int,
  links jsonb not null default '[]'::jsonb,
  image_url text,
  posted_at timestamptz not null,
  synced_at timestamptz not null default now()
);

create index if not exists idx_live_voucher_feed_posted_at
  on public.live_voucher_feed (posted_at desc);

create index if not exists idx_live_voucher_feed_category_posted
  on public.live_voucher_feed (category, posted_at desc);

create index if not exists idx_live_voucher_feed_channel_msgid
  on public.live_voucher_feed (source_channel, message_id desc);

-- Bật RLS: khách vãng lai chỉ được ĐỌC, chỉ service_role (API server) mới được GHI
alter table public.live_voucher_feed enable row level security;
revoke all on public.live_voucher_feed from anon, authenticated;
grant select on public.live_voucher_feed to anon, authenticated;
grant all on public.live_voucher_feed to service_role;

drop policy if exists "live_voucher_feed_public_read" on public.live_voucher_feed;
create policy "live_voucher_feed_public_read"
  on public.live_voucher_feed
  for select
  using (true);

-- 3. Schema nội bộ & hàm gọi API đồng bộ mã sang DealHoàn (Vercel)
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

create or replace function dealhoan_private.invoke_voucher_sync(burst_seconds int default 0)
returns bigint
language plpgsql
security invoker
set search_path = pg_catalog
as $$
declare
  token text := null;
  safe_burst int := greatest(0, least(55, coalesce(burst_seconds, 0)));
  target_url text;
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

  target_url := 'https://www.dealhoan.com/api/cron/sync-vouchers'
    || case when safe_burst > 0 then '?burst=' || safe_burst::text else '' end;

  return net.http_post(
    url := target_url,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || trim(token)
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := case when safe_burst > 0 then 62000 else 25000 end
  );
end;
$$;

revoke all on function dealhoan_private.invoke_voucher_sync(int) from public, anon, authenticated;

-- 4. Xóa lịch cũ nếu chạy lại migration
do $$
declare j record;
begin
  for j in select jobid from cron.job where jobname in (
    'dealhoan-sync-vouchers-burst',
    'dealhoan-sync-vouchers-idle',
    'dealhoan-prune-vouchers'
  ) loop
    perform cron.unschedule(j.jobid);
  end loop;
end $$;

-- 5. Lập lịch tối ưu băng thông Supabase (tiết kiệm Egress Free Plan):
-- • Giờ săn sale cao điểm (00h, 02h, 09h, 12h, 15h, 17h, 18h, 19h, 20h, 21h, 22h giờ VN):
--   Chạy 1 lượt gọn (burst = 0) vào phút 0 và phút 5 thay vì burst 55s liên tục.
select cron.schedule(
  'dealhoan-sync-vouchers-burst',
  '0,5 2,5,8,10,11,12,13,14,15,17,19 * * *',
  $job$select dealhoan_private.invoke_voucher_sync(0);$job$
);

-- • Giờ thường còn lại: 60 phút quét 1 lần
select cron.schedule(
  'dealhoan-sync-vouchers-idle',
  '15 * * * *',
  $job$select dealhoan_private.invoke_voucher_sync(0);$job$
);

-- • Tự dọn tin cũ quá 7 ngày vào 03:15 sáng giờ VN (20:15 UTC) mỗi ngày
select cron.schedule(
  'dealhoan-prune-vouchers',
  '15 20 * * *',
  $job$delete from public.live_voucher_feed where posted_at < now() - interval '7 days';$job$
);

commit;
