-- DealHoàn: Lập lịch tự động đăng bài săn mã lên Facebook Page bằng Supabase pg_cron
-- Chạy 1 lần tại: Supabase Dashboard -> SQL Editor -> New query -> Run
-- Ưu điểm:
--   1. Chạy chính xác phút :20 mỗi giờ (không bị trễ/bỏ khung như GitHub Actions free)
--   2. Dùng chung CRON_SECRET nội bộ (Vault / dealhoan_private.cron_config) với sync-orders & sync-vouchers

begin;

create extension if not exists pg_cron;
create extension if not exists pg_net;

create or replace function dealhoan_private.invoke_facebook_auto_post()
returns bigint
language plpgsql
security invoker
set search_path = pg_catalog
as $$
declare
  token text := null;
begin
  -- Ưu tiên secret trong Supabase Vault (phải trùng CRON_SECRET trên Vercel)
  begin
    select decrypted_secret into token
    from vault.decrypted_secrets
    where name = 'dealhoan_cron_secret' and length(trim(decrypted_secret)) >= 8
    limit 1;
  exception when others then
    token := null;
  end;

  -- Dự phòng lấy từ bảng nội bộ dealhoan_private.cron_config
  if token is null or length(trim(token)) = 0 then
    select secret into token from dealhoan_private.cron_config where id = 'current' limit 1;
  end if;

  if token is null or length(trim(token)) = 0 then
    token := 'dealhoan_cron_secret_auto_sync_32chars_key';
  end if;

  return net.http_post(
    url := 'https://www.dealhoan.com/api/cron/facebook-auto-post',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || trim(token)
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
end;
$$;

revoke all on function dealhoan_private.invoke_facebook_auto_post() from public, anon, authenticated;

do $$
declare j record;
begin
  for j in select jobid from cron.job where jobname = 'dealhoan-facebook-auto-post' loop
    perform cron.unschedule(j.jobid);
  end loop;
end $$;

-- Chạy mỗi giờ vào phút :20 UTC (server tự kiểm tra khung giờ VN cấu hình trong /admin)
select cron.schedule(
  'dealhoan-facebook-auto-post',
  '20 * * * *',
  $job$select dealhoan_private.invoke_facebook_auto_post();$job$
);

commit;
