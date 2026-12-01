-- ============================================================================
-- DealHoàn System Audit Logs (Nhật ký hệ thống & Truy vết lỗi)
-- Lưu lịch sử thao tác, đồng bộ đơn, duyệt giải ngân, rút tiền, cài đặt và lỗi
-- để Admin kiểm tra nguyên nhân và fix lỗi nhanh chóng.
-- ============================================================================

create table if not exists public.system_audit_logs (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  category text not null,
  action text not null,
  level text not null default 'info' check (level in ('info', 'warn', 'error')),
  status text not null default 'success' check (status in ('success', 'partial', 'failed')),
  actor_type text not null default 'system' check (actor_type in ('admin', 'user', 'cron', 'webhook', 'system')),
  actor_id text,
  target_type text,
  target_id text,
  summary text not null,
  error_message text,
  metadata jsonb not null default '{}'::jsonb
);

create index if not exists idx_system_audit_logs_created_at
  on public.system_audit_logs (created_at desc);

create index if not exists idx_system_audit_logs_category_created
  on public.system_audit_logs (category, created_at desc);

create index if not exists idx_system_audit_logs_level_created
  on public.system_audit_logs (level, created_at desc);

create index if not exists idx_system_audit_logs_target
  on public.system_audit_logs (target_type, target_id);

alter table public.system_audit_logs enable row level security;

revoke all on table public.system_audit_logs from public, anon, authenticated;
grant select, insert, delete on table public.system_audit_logs to service_role;

-- Trigger tự động ghi audit log cho mọi thao tác yêu cầu / duyệt / từ chối / xóa rút tiền
create or replace function public.audit_withdrawal_requests_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_action text;
  v_level text := 'info';
  v_status text := 'success';
  v_actor_type text := 'system';
  v_actor_id text := null;
  v_summary text;
  v_meta jsonb;
begin
  if tg_op = 'INSERT' then
    v_action := 'withdrawal_requested';
    v_actor_type := 'user';
    v_actor_id := new.user_id::text;
    v_summary := 'Tạo lệnh rút ' || new.amount::text || 'đ về ' || coalesce(new.bank_name, '') || ' (' || coalesce(new.bank_account_no, '') || ')';
    v_meta := jsonb_build_object(
      'withdrawal_id', new.id,
      'user_id', new.user_id,
      'amount', new.amount,
      'bank_name', new.bank_name,
      'bank_account_no', new.bank_account_no,
      'status', new.status
    );
  elsif tg_op = 'UPDATE' then
    if new.status is distinct from old.status then
      v_actor_type := 'admin';
      if new.status = 'completed' then
        v_action := 'withdrawal_approved';
        v_summary := 'Duyệt chuyển khoản thành công lệnh rút ' || new.amount::text || 'đ';
      elsif new.status = 'rejected' then
        v_action := 'withdrawal_rejected';
        v_level := 'warn';
        v_summary := 'Từ chối lệnh rút ' || new.amount::text || 'đ & hoàn về ví' || case when coalesce(new.note, '') <> '' then ': ' || new.note else '' end;
      else
        v_action := 'withdrawal_status_changed';
        v_summary := 'Đổi trạng thái lệnh rút ' || new.amount::text || 'đ (' || coalesce(old.status, '') || ' → ' || coalesce(new.status, '') || ')';
      end if;
      v_meta := jsonb_build_object(
        'withdrawal_id', new.id,
        'user_id', new.user_id,
        'amount', new.amount,
        'old_status', old.status,
        'new_status', new.status,
        'bank_name', new.bank_name,
        'note', new.note
      );
    else
      return new;
    end if;
  elsif tg_op = 'DELETE' then
    v_action := 'withdrawal_deleted';
    v_level := 'warn';
    v_actor_type := 'admin';
    v_summary := 'Xóa lệnh rút ' || old.amount::text || 'đ (trạng thái cũ: ' || coalesce(old.status, '') || ')';
    v_meta := jsonb_build_object(
      'withdrawal_id', old.id,
      'user_id', old.user_id,
      'amount', old.amount,
      'status', old.status,
      'bank_name', old.bank_name
    );
  end if;

  insert into public.system_audit_logs (
    category, action, level, status, actor_type, actor_id,
    target_type, target_id, summary, metadata
  ) values (
    'withdrawal', v_action, v_level, v_status, v_actor_type, v_actor_id,
    'withdrawal', coalesce(new.id, old.id)::text, v_summary, v_meta
  );

  return coalesce(new, old);
exception when others then
  return coalesce(new, old);
end;
$$;

drop trigger if exists trg_audit_withdrawal_requests on public.withdrawal_requests;
create trigger trg_audit_withdrawal_requests
after insert or update or delete on public.withdrawal_requests
for each row execute function public.audit_withdrawal_requests_change();
