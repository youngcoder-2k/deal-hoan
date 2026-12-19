-- DealHoàn: Giảm mạnh băng thông Egress trên Supabase (chạy 1 lần trong SQL Editor sau khi mở khóa project)
-- Mục đích: Tắt lịch burst 1 giây/lần gây đốt Egress, hạ tần suất cron hợp lý và dọn log cũ > 14 ngày.

begin;

-- 1. Hủy các lịch cron cũ tần suất quá dày
do $$
declare j record;
begin
  for j in select jobid from cron.job where jobname in (
    'dealhoan-sync-vouchers-burst',
    'dealhoan-sync-vouchers-idle',
    'dealhoan-sync-orders',
    'dealhoan-sync-deals',
    'dealhoan-prune-audit-logs'
  ) loop
    perform cron.unschedule(j.jobid);
  end loop;
end $$;

-- 2. Đồng bộ mã giảm giá tiết kiệm băng thông: 1 pass gọn vào phút 0 & 5 giờ cao điểm + 60 phút/lần giờ thường
select cron.schedule(
  'dealhoan-sync-vouchers-burst',
  '0,5 2,5,8,10,11,12,13,14,15,17,19 * * *',
  $job$select dealhoan_private.invoke_voucher_sync(0);$job$
);

select cron.schedule(
  'dealhoan-sync-vouchers-idle',
  '15 * * * *',
  $job$select dealhoan_private.invoke_voucher_sync(0);$job$
);

-- 3. Đồng bộ đơn hàng mỗi 30 phút & đồng bộ deal mỗi 6 tiếng
select cron.schedule(
  'dealhoan-sync-orders',
  '*/30 * * * *',
  $job$select dealhoan_private.invoke_sync('sync-orders');$job$
);

select cron.schedule(
  'dealhoan-sync-deals',
  '0 */6 * * *',
  $job$select dealhoan_private.invoke_sync('sync-deals');$job$
);

-- 4. Tự động dọn log audit cũ quá 14 ngày & lịch sử cron/pg_net cũ để tránh phình DB/egress
select cron.schedule(
  'dealhoan-prune-audit-logs',
  '30 20 * * *',
  $job$
    delete from public.system_audit_logs where created_at < now() - interval '14 days';
    delete from cron.job_run_details where end_time < now() - interval '7 days';
    do $prune$
    begin
      if to_regclass('net._http_response') is not null then
        execute 'delete from net._http_response where created < now() - interval ''3 days''';
      end if;
    exception when others then null;
    end $prune$;
  $job$
);

commit;
