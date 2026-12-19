-- ============================================================================
-- BƯỚC 2: KHỞI TẠO TOÀN BỘ SCHEMA + RPC + CRON TIẾT KIỆM EGRESS CHO SUPABASE MỚI
-- Chạy 1 lần duy nhất trong SQL Editor của project Supabase MỚI trước khi Restore dữ liệu.
-- ============================================================================

-- >>> SOURCE: supabase/schema-wallet.sql
-- DealHoàn Wallet & Withdrawal Schema for Supabase
-- Run this in Supabase SQL Editor: Dashboard -> SQL Editor -> New query

-- 1. Bảng lưu trữ ví của từng người dùng
create table if not exists public.user_wallets (
  user_id uuid primary key references auth.users(id) on delete cascade,
  balance bigint not null default 0,          -- Số dư khả dụng có thể rút (VNĐ)
  pending_balance bigint not null default 0,  -- Tiền chờ duyệt đơn hàng (VNĐ)
  total_withdrawn bigint not null default 0,  -- Tổng tiền đã rút thành công (VNĐ)
  bank_name text,                             -- Tên ngân hàng (VD: MB Bank, Vietcombank)
  bank_account_no text,                       -- Số tài khoản ngân hàng
  bank_account_name text,                     -- Tên chủ tài khoản (IN HOA)
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Bảng lưu trữ các lệnh rút tiền
create table if not exists public.withdrawal_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  amount bigint not null check (amount >= 10000), -- Số tiền rút tối thiểu 10.000đ
  bank_name text not null,
  bank_account_no text not null,
  bank_account_name text not null,
  status text not null default 'pending' check (status in ('pending', 'completed', 'rejected')),
  note text,                                     -- Ghi chú của admin hoặc lý do từ chối
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 3. Chỉ mục tối ưu truy vấn
create index if not exists idx_withdrawal_requests_user_id on public.withdrawal_requests(user_id, created_at desc);

-- 4. Bật Row Level Security (RLS) để đảm bảo bảo mật dữ liệu
alter table public.user_wallets enable row level security;
alter table public.withdrawal_requests enable row level security;

-- Policies cho user_wallets: Người dùng chỉ có thể xem và sửa thông tin ngân hàng của chính mình
drop policy if exists "Users can view own wallet" on public.user_wallets;
create policy "Users can view own wallet"
  on public.user_wallets for select
  using (auth.uid() = user_id);

drop policy if exists "Users can update own bank details" on public.user_wallets;
create policy "Users can update own bank details"
  on public.user_wallets for update
  using (auth.uid() = user_id);

-- Bảo mật nghiêm ngặt: Thu hồi quyền update số dư, người dùng chỉ được sửa thông tin ngân hàng
revoke update on public.user_wallets from authenticated;
grant update (bank_name, bank_account_no, bank_account_name, updated_at)
  on public.user_wallets to authenticated;

drop policy if exists "Users can insert own wallet" on public.user_wallets;
create policy "Users can insert own wallet"
  on public.user_wallets for insert
  with check (auth.uid() = user_id);

-- Policies cho withdrawal_requests: Người dùng chỉ có thể xem và tạo lệnh rút của chính mình
drop policy if exists "Users can view own withdrawals" on public.withdrawal_requests;
create policy "Users can view own withdrawals"
  on public.withdrawal_requests for select
  using (auth.uid() = user_id);

drop policy if exists "Users can create own withdrawal" on public.withdrawal_requests;
create policy "Users can create own withdrawal"
  on public.withdrawal_requests for insert
  with check (auth.uid() = user_id);

-- >>> SOURCE: supabase/schema-admin.sql
-- DealHoàn Admin RLS Policies & Views for Supabase
-- Run this in Supabase SQL Editor if you want to enforce Admin RLS policies directly

-- 1. Helper Function: Kiểm tra người dùng hiện tại có phải là Admin hay không
-- Dựa trên email hoặc metadata trong auth.jwt()
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
as $$
  select exists (
    select 1
    from auth.users
    where id = auth.uid()
      and (
        email in (
          'quangvh.technical@gmail.com',
          'trungquan2000bg@gmail.com'
        )
        or (raw_app_meta_data->>'role') = 'admin'
      )
  );
$$;

-- 2. Cấp quyền Admin cho bảng user_wallets
drop policy if exists "Admins can view all wallets" on public.user_wallets;
create policy "Admins can view all wallets"
  on public.user_wallets for select
  using (public.is_admin());

drop policy if exists "Admins can update all wallets" on public.user_wallets;
create policy "Admins can update all wallets"
  on public.user_wallets for update
  using (public.is_admin());

-- 3. Cấp quyền Admin cho bảng withdrawal_requests
drop policy if exists "Admins can view all withdrawals" on public.withdrawal_requests;
create policy "Admins can view all withdrawals"
  on public.withdrawal_requests for select
  using (public.is_admin());

drop policy if exists "Admins can update all withdrawals" on public.withdrawal_requests;
create policy "Admins can update all withdrawals"
  on public.withdrawal_requests for update
  using (public.is_admin());

drop policy if exists "Admins can insert all withdrawals" on public.withdrawal_requests;
create policy "Admins can insert all withdrawals"
  on public.withdrawal_requests for insert
  with check (public.is_admin());

drop policy if exists "Users can create own withdrawal requests" on public.withdrawal_requests;
create policy "Users can create own withdrawal requests"
  on public.withdrawal_requests for insert
  with check (auth.uid() = user_id);

-- 4. View tổng hợp thông tin User + Wallet + Lệnh rút tiền (Tiện lợi cho Admin truy vấn SQL)
create or replace view public.admin_user_overview as
select
  u.id as user_id,
  u.email,
  coalesce(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name', split_part(u.email, '@', 1)) as full_name,
  u.created_at as user_created_at,
  u.last_sign_in_at,
  coalesce(w.balance, 0) as balance,
  coalesce(w.pending_balance, 0) as pending_balance,
  coalesce(w.total_withdrawn, 0) as total_withdrawn,
  coalesce(w.bank_name, u.raw_user_meta_data->>'bank_name', '') as bank_name,
  coalesce(w.bank_account_no, u.raw_user_meta_data->>'bank_account_no', '') as bank_account_no,
  coalesce(w.bank_account_name, u.raw_user_meta_data->>'bank_account_name', '') as bank_account_name,
  (case
    when coalesce(w.bank_account_no, u.raw_user_meta_data->>'bank_account_no', '') <> '' then true
    else false
  end) as is_bank_configured,
  count(wr.id) as total_withdrawal_requests,
  count(case when wr.status = 'pending' then 1 end) as pending_withdrawal_requests
from auth.users u
left join public.user_wallets w on w.user_id = u.id
left join public.withdrawal_requests wr on wr.user_id = u.id
group by u.id, u.email, u.raw_user_meta_data, u.created_at, u.last_sign_in_at, w.balance, w.pending_balance, w.total_withdrawn, w.bank_name, w.bank_account_no, w.bank_account_name;

-- 5. View tổng hợp chi tiết tất cả lệnh rút tiền (đầy đủ thông tin người nhận và tài khoản)
create or replace view public.admin_withdrawals_overview as
select
  wr.id,
  wr.user_id,
  wr.amount,
  wr.bank_name,
  wr.bank_account_no,
  wr.bank_account_name,
  wr.status,
  wr.note,
  wr.created_at,
  wr.updated_at,
  u.email as user_email,
  coalesce(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name', split_part(u.email, '@', 1)) as user_name
from public.withdrawal_requests wr
left join auth.users u on u.id = wr.user_id
order by wr.created_at desc;

-- >>> SOURCE: supabase/schema-security-patches.sql
-- DealHoàn Critical Security Patches
-- Chạy script này trong Supabase SQL Editor: Dashboard -> SQL Editor -> New query

begin;

-- ============================================================================
-- 1. Vá lỗ hổng leo quyền Admin qua raw_user_meta_data
-- Chỉ cho phép Email Whitelist hoặc Service-Role gán raw_app_meta_data->>'role' = 'admin'
-- ============================================================================
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
as $$
  select exists (
    select 1
    from auth.users
    where id = auth.uid()
      and (
        email in (
          'quangvh.technical@gmail.com',
          'trungquan2000bg@gmail.com'
        )
        or (raw_app_meta_data->>'role') = 'admin'
      )
  );
$$;

-- ============================================================================
-- 2. Ngăn chặn người dùng tự sửa số dư ví qua RLS UPDATE
-- Chỉ cấp quyền cập nhật các trường tài khoản ngân hàng, khóa chặt số dư
-- ============================================================================
revoke update on public.user_wallets from authenticated;
grant update (bank_name, bank_account_no, bank_account_name, updated_at)
  on public.user_wallets to authenticated;

-- ============================================================================
-- 3. Hàm tạo lệnh rút tiền nguyên tử (Atomic Withdrawal)
-- Khóa hàng ví (FOR UPDATE) để triệt tiêu hoàn toàn lỗi Race Condition (Double Spending)
-- ============================================================================
create or replace function public.create_withdrawal_request(
  p_user_id uuid,
  p_amount bigint,
  p_bank_name text,
  p_bank_account_no text,
  p_bank_account_name text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_wallet public.user_wallets%rowtype;
  v_new_req public.withdrawal_requests%rowtype;
  v_req_id uuid := gen_random_uuid();
begin
  -- Validate đầu vào
  if p_user_id is null or p_amount is null or p_amount < 10000 or p_amount > 50000000 or (p_amount % 1000 <> 0) then
    raise exception 'invalid_withdrawal_amount';
  end if;

  if p_bank_name is null or p_bank_account_no is null or p_bank_account_name is null then
    raise exception 'missing_bank_info';
  end if;

  -- 1. Khóa hàng ví của user để xử lý tuần tự (loại trừ race condition)
  select * into v_wallet
  from public.user_wallets
  where user_id = p_user_id
  for update;

  if v_wallet.user_id is null then
    raise exception 'wallet_not_found';
  end if;

  if v_wallet.balance < p_amount then
    raise exception 'insufficient_balance';
  end if;

  -- 2. Tạo bản ghi lệnh rút tiền
  insert into public.withdrawal_requests (
    id,
    user_id,
    amount,
    bank_name,
    bank_account_no,
    bank_account_name,
    status,
    note,
    created_at,
    updated_at
  ) values (
    v_req_id,
    p_user_id,
    p_amount,
    p_bank_name,
    p_bank_account_no,
    upper(p_bank_account_name),
    'pending',
    'Đang chờ đối soát & chuyển khoản qua Napas247',
    now(),
    now()
  )
  returning * into v_new_req;

  -- 3. Trừ số dư ví nguyên tử trong cùng 1 transaction
  update public.user_wallets
  set
    balance = balance - p_amount,
    total_withdrawn = total_withdrawn + p_amount,
    updated_at = now()
  where user_id = p_user_id;

  return jsonb_build_object(
    'success', true,
    'request', row_to_json(v_new_req),
    'new_balance', v_wallet.balance - p_amount
  );
end;
$$;

-- Cấp quyền gọi hàm cho client đã đăng nhập
grant execute on function public.create_withdrawal_request to authenticated, service_role;

-- ============================================================================
-- 4. Hàm xử lý duyệt / từ chối lệnh rút tiền (Atomic Admin Decision)
-- Ngăn chặn hoàn tiền lặp lại (Replay refund) nếu admin từ chối nhiều lần
-- ============================================================================
create or replace function public.process_withdrawal_decision(
  p_withdrawal_id uuid,
  p_status text,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_req public.withdrawal_requests%rowtype;
  v_note text;
begin
  if p_withdrawal_id is null or p_status not in ('completed', 'rejected') then
    raise exception 'invalid_decision_parameters';
  end if;

  -- Khóa hàng lệnh rút
  select * into v_req
  from public.withdrawal_requests
  where id = p_withdrawal_id
  for update;

  if v_req.id is null then
    raise exception 'withdrawal_not_found';
  end if;

  -- Nếu trạng thái đã là completed hoặc rejected thì không xử lý lại
  if v_req.status <> 'pending' then
    raise exception 'withdrawal_already_processed';
  end if;

  v_note := coalesce(p_note, case when p_status = 'completed' then 'Đã chuyển khoản Napas247 thành công' else 'Thông tin tài khoản ngân hàng chưa chính xác' end);

  -- Cập nhật trạng thái lệnh rút
  update public.withdrawal_requests
  set
    status = p_status,
    note = v_note,
    updated_at = now()
  where id = p_withdrawal_id;

  -- Nếu từ chối, hoàn tiền nguyên tử vào ví người dùng (chỉ hoàn 1 lần duy nhất)
  if p_status = 'rejected' and v_req.amount > 0 then
    update public.user_wallets
    set
      balance = balance + v_req.amount,
      total_withdrawn = greatest(0, total_withdrawn - v_req.amount),
      updated_at = now()
    where user_id = v_req.user_id;
  end if;

  return jsonb_build_object(
    'success', true,
    'withdrawal_id', p_withdrawal_id,
    'status', p_status,
    'note', v_note
  );
end;
$$;

grant execute on function public.process_withdrawal_decision to service_role;

commit;

-- >>> SOURCE: supabase/schema-cashback-recording.sql
-- Atomic cashback recording. No existing balance is recalculated or backfilled.
begin;
create table if not exists public.cashback_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  order_id text not null,
  platform text not null default 'Shopee' check (platform in ('Shopee','ShopeeFood','TikTok Shop','Lazada')),
  product_name text, product_image text,
  order_value bigint not null default 0 check (order_value >= 0),
  commission_amount bigint not null default 0 check (commission_amount >= 0),
  cashback_amount bigint not null default 0 check (cashback_amount >= 0 and cashback_amount <= commission_amount),
  cashback_rate numeric(5,2) default 100,
  status text not null default 'pending' check (status in ('pending','completed','rejected')),
  sub_id text, note text,
  ordered_at timestamptz not null default now(), confirmed_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  constraint uq_order_platform unique(order_id,platform)
);
create index if not exists idx_cashback_orders_user_id on public.cashback_orders(user_id,ordered_at desc);
alter table public.cashback_orders enable row level security;
revoke all on public.cashback_orders from anon, authenticated;
grant select on public.cashback_orders to authenticated;
grant all on public.cashback_orders to service_role;
drop policy if exists "Users can view own orders" on public.cashback_orders;
create policy "Users can view own orders" on public.cashback_orders for select to authenticated using (auth.uid()=user_id);

-- A customer's missing-order report is evidence to review, never a credited conversion.
create table if not exists public.cashback_order_claims (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
  order_id text not null check(length(order_id) between 1 and 128),
  platform text not null check(platform in ('Shopee','ShopeeFood','TikTok Shop','Lazada')),
  product_name text, order_value bigint not null default 0 check(order_value >= 0),
  created_at timestamptz not null default now(), unique(user_id,order_id,platform)
);
alter table public.cashback_order_claims enable row level security;
revoke all on public.cashback_order_claims from anon, authenticated;
grant select,insert on public.cashback_order_claims to authenticated;
grant all on public.cashback_order_claims to service_role;
drop policy if exists "Customers read own claims" on public.cashback_order_claims;
create policy "Customers read own claims" on public.cashback_order_claims for select to authenticated using(auth.uid()=user_id);
drop policy if exists "Customers submit own claims" on public.cashback_order_claims;
create policy "Customers submit own claims" on public.cashback_order_claims for insert to authenticated with check(auth.uid()=user_id);

-- Credential-bearing configuration is server-only, never exposed to browser roles.
create table if not exists public.shopee_sync_settings (
  id text primary key check(id='current'), settings jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.shopee_sync_settings enable row level security;
revoke all on public.shopee_sync_settings from public,anon,authenticated;
grant select,insert,update on public.shopee_sync_settings to service_role;

create or replace function public.record_cashback_order(p_order jsonb)
returns jsonb language plpgsql security invoker set search_path=pg_catalog as $$
declare
  previous public.cashback_orders%rowtype; saved public.cashback_orders%rowtype;
  uid uuid := (p_order->>'user_id')::uuid;
  oid text := trim(p_order->>'order_id'); market text := p_order->>'platform';
  state text := p_order->>'status'; commission bigint; cashback bigint;
  old_pending bigint := 0; old_balance bigint := 0; new_pending bigint := 0; new_balance bigint := 0;
begin
  if oid is null or length(oid) not between 1 and 128 or uid is null
     or market is null or market not in ('Shopee','ShopeeFood','TikTok Shop','Lazada')
     or state is null or state not in ('pending','completed','rejected') then raise exception 'invalid_order'; end if;
  -- Serializes the absent-row case too, unlike SELECT FOR UPDATE alone.
  perform pg_advisory_xact_lock(hashtextextended(market||':'||oid,0));
  select * into previous from public.cashback_orders where order_id=oid and platform=market for update;
  if previous.id is not null and previous.user_id <> uid then raise exception 'order_owner_mismatch'; end if;
  if previous.id is null and p_order->>'commission_amount' is null then raise exception 'missing_commission'; end if;
  commission := coalesce((p_order->>'commission_amount')::bigint,previous.commission_amount,0);
  cashback := coalesce((p_order->>'cashback_amount')::bigint,previous.cashback_amount,0);
  if commission<0 or cashback<0 or cashback>commission or coalesce((p_order->>'order_value')::bigint,0)<0 then raise exception 'invalid_amount'; end if;
  if previous.status='pending' then old_pending:=previous.cashback_amount;
  elsif previous.status='completed' then old_balance:=previous.cashback_amount; end if;
  if state='pending' then new_pending:=cashback;
  elsif state='completed' then new_balance:=cashback; end if;

  insert into public.user_wallets(user_id) values(uid) on conflict(user_id) do nothing;
  perform 1 from public.user_wallets where user_id=uid for update;
  -- A post-withdrawal reversal needs an explicit reconciliation, not a hidden clamp.
  if exists(select 1 from public.user_wallets where user_id=uid and
    (balance+new_balance-old_balance<0 or pending_balance+new_pending-old_pending<0)) then raise exception 'wallet_reconciliation_required'; end if;
  update public.user_wallets set balance=balance+new_balance-old_balance,
    pending_balance=pending_balance+new_pending-old_pending, updated_at=now() where user_id=uid;

  insert into public.cashback_orders(user_id,order_id,platform,product_name,product_image,order_value,
    commission_amount,cashback_amount,cashback_rate,status,sub_id,note,ordered_at,confirmed_at)
  values(uid,oid,market,coalesce(nullif(p_order->>'product_name',''),previous.product_name,'Sản phẩm mua qua DealHoàn'),
    coalesce(p_order->>'product_image',previous.product_image),coalesce((p_order->>'order_value')::bigint,previous.order_value,0),
    commission,cashback,case when commission>0 then round(cashback::numeric/commission*100,2) else 0 end,state,
    coalesce(p_order->>'sub_id',previous.sub_id),coalesce(p_order->>'note',previous.note),
    coalesce((p_order->>'ordered_at')::timestamptz,previous.ordered_at,now()),
    case when state='completed' then coalesce(previous.confirmed_at,now()) else null end)
  on conflict(order_id,platform) do update set product_name=excluded.product_name,product_image=excluded.product_image,
    order_value=excluded.order_value,commission_amount=excluded.commission_amount,cashback_amount=excluded.cashback_amount,
    cashback_rate=excluded.cashback_rate,status=excluded.status,sub_id=excluded.sub_id,note=excluded.note,
    ordered_at=excluded.ordered_at,confirmed_at=excluded.confirmed_at,updated_at=now()
  returning * into saved;
  return to_jsonb(saved);
end $$;
revoke all on function public.record_cashback_order(jsonb) from public,anon,authenticated;
grant execute on function public.record_cashback_order(jsonb) to service_role;
notify pgrst,'reload schema';
commit;

-- >>> SOURCE: supabase/schema-shopping-sessions.sql
-- Migration: Lưu trữ phiên mua sắm tracking của người dùng trên máy chủ Supabase
-- Đảm bảo dữ liệu đơn hàng và trạng thái hoàn tiền được quản lý tập trung trên Server Database,
-- không bị mất khi khách hàng đổi trình duyệt (Messenger -> Safari) hay xoá bộ nhớ tạm.

create table if not exists public.shopping_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  order_id text not null default 'ĐANG-CHỜ-SÀN',
  platform text not null default 'Shopee',
  product_name text not null default 'Sản phẩm mua qua DealHoàn',
  product_image text,
  order_value bigint not null default 0 check (order_value >= 0),
  cashback_amount bigint not null default 0 check (cashback_amount >= 0),
  sub_id text,
  status text not null default 'tracking' check (status in ('tracking', 'pending', 'completed', 'rejected')),
  note text default 'Đã chuyển sang sàn mua hàng · Đang chờ sàn đối soát và gửi đơn (15–45 phút).',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Chỉ mục hỗ trợ truy vấn nhanh theo user và thời gian
create index if not exists idx_shopping_sessions_user_id on public.shopping_sessions(user_id, created_at desc);
create index if not exists idx_shopping_sessions_sub_id on public.shopping_sessions(sub_id);

-- Bật Row Level Security (RLS) bảo vệ dữ liệu người dùng
alter table public.shopping_sessions enable row level security;
revoke all on public.shopping_sessions from anon;
grant select, insert, update on public.shopping_sessions to authenticated;
grant all on public.shopping_sessions to service_role;

-- Chính sách: Người dùng chỉ được xem và ghi phiên mua của chính tài khoản mình
drop policy if exists "Users can view own shopping sessions" on public.shopping_sessions;
create policy "Users can view own shopping sessions"
  on public.shopping_sessions for select to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can insert own shopping sessions" on public.shopping_sessions;
create policy "Users can insert own shopping sessions"
  on public.shopping_sessions for insert to authenticated
  with check (auth.uid() = user_id);

notify pgrst, 'reload schema';

-- >>> SOURCE: supabase/schema-audit-logs.sql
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

-- >>> SOURCE: supabase/schema-xtra.sql
-- Apply schema first. This does NOT activate any scheduled job.
begin;
create table if not exists public.xtra_feed (
  id text primary key check (id = 'current'),
  deals jsonb not null check (jsonb_typeof(deals) = 'array' and jsonb_array_length(deals) between 1 and 500),
  checked_at timestamptz not null,
  expires_at timestamptz not null check (expires_at > checked_at)
);
alter table public.xtra_feed enable row level security;
revoke all on public.xtra_feed from public, anon, authenticated;
grant select, insert, update on public.xtra_feed to service_role;

create table if not exists public.xtra_import_lock (
  id boolean primary key default true check (id), token uuid, lease_until timestamptz
);
insert into public.xtra_import_lock(id) values(true) on conflict do nothing;
alter table public.xtra_import_lock enable row level security;
revoke all on public.xtra_import_lock from public, anon, authenticated;
grant select, update on public.xtra_import_lock to service_role;

create or replace function public.claim_xtra_import() returns uuid
language plpgsql security invoker set search_path = pg_catalog as $$
declare result uuid;
begin
  update public.xtra_import_lock set token = gen_random_uuid(), lease_until = now() + interval '3 minutes'
    where id and (lease_until is null or lease_until < now()) returning token into result;
  return result;
end $$;
create or replace function public.release_xtra_import(token uuid) returns void
language sql security invoker set search_path = pg_catalog as $$
  update public.xtra_import_lock set lease_until = null, token = null where id and token = $1;
$$;
create or replace function public.publish_xtra_import(token uuid, products jsonb, checked timestamptz, expiry timestamptz)
returns void language plpgsql security invoker set search_path = pg_catalog as $$
begin
  perform 1 from public.xtra_import_lock l where l.id and l.token = $1 and l.lease_until > now() for update;
  if not found then raise exception 'Import lease expired'; end if;
  if jsonb_typeof(products) <> 'array' or jsonb_array_length(products) not between 1 and 500
    or checked > now() + interval '1 minute' or checked < now() - interval '5 minutes'
    or expiry <= checked or expiry > checked + interval '9 hours 15 minutes' then
    raise exception 'Invalid feed';
  end if;
  insert into public.xtra_feed(id,deals,checked_at,expires_at) values('current',products,checked,expiry)
    on conflict(id) do update set deals=excluded.deals,checked_at=excluded.checked_at,expires_at=excluded.expires_at;
end $$;
revoke all on function public.claim_xtra_import() from public, anon, authenticated;
revoke all on function public.release_xtra_import(uuid) from public, anon, authenticated;
revoke all on function public.publish_xtra_import(uuid,jsonb,timestamptz,timestamptz) from public, anon, authenticated;
grant execute on function public.claim_xtra_import() to service_role;
grant execute on function public.release_xtra_import(uuid) to service_role;
grant execute on function public.publish_xtra_import(uuid,jsonb,timestamptz,timestamptz) to service_role;
commit;

-- >>> SOURCE: supabase/schema-referral-ledger.sql
-- DealHoàn Referral Program + Immutable Financial Ledger (Sổ cái) Schema
-- Run this in Supabase SQL Editor: Dashboard -> SQL Editor -> New query
-- Safe to run multiple times (idempotent).

begin;

-- ============================================================================
-- 1. Mở rộng bảng user_wallets: thêm cột locked_balance (Đang khóa - thưởng giới thiệu)
-- ============================================================================
alter table public.user_wallets
  add column if not exists locked_balance bigint not null default 0;

alter table public.user_wallets
  add column if not exists total_withdrawn bigint not null default 0;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'chk_user_wallets_locked_non_negative'
      and conrelid = 'public.user_wallets'::regclass
  ) then
    alter table public.user_wallets
      add constraint chk_user_wallets_locked_non_negative check (locked_balance >= 0);
  end if;
end $$;

-- Bảo mật nghiêm ngặt: người dùng chỉ được sửa thông tin ngân hàng, tuyệt đối không sửa số dư
revoke update on public.user_wallets from authenticated;
grant update (bank_name, bank_account_no, bank_account_name, updated_at)
  on public.user_wallets to authenticated;

-- ============================================================================
-- 2. Bảng app_settings: lưu cấu hình động của Admin trên DB (bền vững trên Vercel)
-- ============================================================================
create table if not exists public.app_settings (
  id text primary key,
  settings jsonb not null default '{}'::jsonb,
  updated_by text,
  updated_at timestamptz not null default now()
);

alter table public.app_settings enable row level security;
revoke all on public.app_settings from public, anon, authenticated;
grant select, insert, update on public.app_settings to service_role;

insert into public.app_settings (id, settings, updated_by)
values (
  'referral_program',
  jsonb_build_object(
    'enabled', true,
    'referrerCommissionSharePercent', 5,
    'referrerReward', 0,
    'refereeReward', 20000,
    'referrerMinQualifyingCashback', 0,
    'refereeMinQualifyingCashback', 100000,
    'expiryDays', 90,
    'blockSameDevice', true,
    'blockSameBankAccount', true,
    'flagSameIpHours', 24,
    'maxReferralsPerIp7d', 3,
    'maxAccountAgeDays', 1
  ),
  'system'
)
on conflict (id) do nothing;

insert into public.app_settings (id, settings, updated_by)
values (
  'cashback_booster',
  jsonb_build_object(
    'userCashbackPercent', 88.0,
    'safetyMarginPercent', 12.0,
    'boostFactor', 1.0,
    'maxBonusRate', 1.0,
    'minBonusRate', 0.3,
    'autoScaleWithUsers', false
  ),
  'system'
)
on conflict (id) do nothing;

-- ============================================================================
-- 3. Bảng wallet_ledger: Sổ cái tài chính bất biến (Append-Only Financial Ledger)
-- Ghi nhận 100% biến động tiền của toàn hệ thống để đối soát và kiểm toán
-- ============================================================================
create table if not exists public.wallet_ledger (
  id uuid primary key default gen_random_uuid(),
  seq bigserial unique,
  user_id uuid not null references auth.users(id) on delete cascade,
  entry_type text not null check (entry_type in (
    'cashback_pending',
    'cashback_settled',
    'cashback_reverted',
    'cashback_rejected',
    'cashback_adjusted',
    'referral_locked',
    'referral_unlocked',
    'referral_expired',
    'referral_revoked',
    'referral_commission_pending',
    'referral_commission_settled',
    'referral_commission_reverted',
    'referral_commission_rejected',
    'referral_commission_adjusted',
    'withdrawal_requested',
    'withdrawal_completed',
    'withdrawal_rejected',
    'admin_adjustment',
    'reconciliation_sync'
  )),
  bucket text not null check (bucket in ('balance','pending_balance','locked_balance','total_withdrawn','multi')),
  delta_balance bigint not null default 0,
  delta_pending bigint not null default 0,
  delta_locked bigint not null default 0,
  delta_withdrawn bigint not null default 0,
  balance_after bigint not null,
  pending_after bigint not null,
  locked_after bigint not null,
  withdrawn_after bigint not null,
  reference_type text,
  reference_id text,
  idempotency_key text unique,
  actor_type text not null default 'system' check (actor_type in ('system','user','admin','cron','webhook')),
  actor_id text,
  note text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.wallet_ledger
  drop constraint if exists wallet_ledger_entry_type_check;

alter table public.wallet_ledger
  add constraint wallet_ledger_entry_type_check
  check (entry_type in (
    'cashback_pending',
    'cashback_settled',
    'cashback_reverted',
    'cashback_rejected',
    'cashback_adjusted',
    'referral_locked',
    'referral_unlocked',
    'referral_expired',
    'referral_revoked',
    'referral_commission_pending',
    'referral_commission_settled',
    'referral_commission_reverted',
    'referral_commission_rejected',
    'referral_commission_adjusted',
    'withdrawal_requested',
    'withdrawal_completed',
    'withdrawal_rejected',
    'admin_adjustment',
    'reconciliation_sync'
  ));

create index if not exists idx_wallet_ledger_user_seq on public.wallet_ledger(user_id, seq desc);
create index if not exists idx_wallet_ledger_created_at on public.wallet_ledger(created_at desc);
create index if not exists idx_wallet_ledger_entry_type on public.wallet_ledger(entry_type, created_at desc);
create index if not exists idx_wallet_ledger_reference on public.wallet_ledger(reference_type, reference_id);

-- Khóa tuyệt đối UPDATE / DELETE trên sổ cái (bắt buộc chỉ ghi thêm / bút toán đảo)
create or replace function public.prevent_wallet_ledger_mutation()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  raise exception 'wallet_ledger_is_immutable';
end;
$$;

drop trigger if exists trg_wallet_ledger_immutable on public.wallet_ledger;
create trigger trg_wallet_ledger_immutable
  before update or delete on public.wallet_ledger
  for each row execute function public.prevent_wallet_ledger_mutation();

alter table public.wallet_ledger enable row level security;
revoke all on public.wallet_ledger from public, anon, authenticated;
grant select on public.wallet_ledger to authenticated;
grant select, insert on public.wallet_ledger to service_role;
grant usage, select on sequence public.wallet_ledger_seq_seq to service_role;

drop policy if exists "Users can view own wallet ledger" on public.wallet_ledger;
create policy "Users can view own wallet ledger"
  on public.wallet_ledger for select to authenticated
  using ((select auth.uid()) = user_id);

-- ============================================================================
-- 4. Bảng user_device_signals: Lưu dấu vân tay thiết bị / trình duyệt / IP chống spam
-- ============================================================================
create table if not exists public.user_device_signals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  device_id text not null,
  fingerprint_hash text,
  ip_hash text,
  user_agent text,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  unique(user_id, device_id)
);

create index if not exists idx_user_device_signals_device on public.user_device_signals(device_id);
create index if not exists idx_user_device_signals_fp on public.user_device_signals(fingerprint_hash);
create index if not exists idx_user_device_signals_ip on public.user_device_signals(ip_hash, last_seen_at desc);
create index if not exists idx_user_device_signals_user on public.user_device_signals(user_id, last_seen_at desc);

alter table public.user_device_signals enable row level security;
revoke all on public.user_device_signals from public, anon, authenticated;
grant all on public.user_device_signals to service_role;

-- ============================================================================
-- 5. Bảng user_referrals: Lưu quan hệ giới thiệu A -> B, trạng thái khóa & mở khóa
-- ============================================================================
create table if not exists public.user_referrals (
  id uuid primary key default gen_random_uuid(),
  referrer_id uuid not null references auth.users(id) on delete cascade,
  referee_id uuid not null references auth.users(id) on delete cascade,
  ref_code text not null,
  status text not null default 'locked' check (status in ('locked','review_pending','unlocked','expired','revoked')),
  referrer_reward bigint not null default 0 check (referrer_reward >= 0),
  referee_reward bigint not null default 20000 check (referee_reward >= 0),
  referrer_min_qualifying bigint not null default 0 check (referrer_min_qualifying >= 0),
  referee_min_qualifying bigint not null default 100000 check (referee_min_qualifying >= 0),
  fraud_status text not null default 'clean' check (fraud_status in ('clean','flagged','blocked')),
  fraud_reasons jsonb not null default '[]'::jsonb,
  referee_email_normalized text,
  referee_device_id text,
  referee_fingerprint_hash text,
  signup_ip_hash text,
  expires_at timestamptz not null,
  unlocked_at timestamptz,
  expired_at timestamptz,
  revoked_at timestamptz,
  decided_by text,
  decision_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_user_referrals_referee unique (referee_id),
  constraint chk_user_referrals_not_self check (referrer_id <> referee_id)
);

create index if not exists idx_user_referrals_referrer on public.user_referrals(referrer_id, created_at desc);
create index if not exists idx_user_referrals_status on public.user_referrals(status, expires_at);
create index if not exists idx_user_referrals_device on public.user_referrals(referee_device_id);
create index if not exists idx_user_referrals_fp on public.user_referrals(referee_fingerprint_hash);
create index if not exists idx_user_referrals_email on public.user_referrals(referee_email_normalized);
create index if not exists idx_user_referrals_ip on public.user_referrals(signup_ip_hash, created_at desc);

alter table public.user_referrals enable row level security;
revoke all on public.user_referrals from public, anon, authenticated;
grant select on public.user_referrals to authenticated;
grant all on public.user_referrals to service_role;

drop policy if exists "Users can view own referrals" on public.user_referrals;
create policy "Users can view own referrals"
  on public.user_referrals for select to authenticated
  using ((select auth.uid()) = referrer_id or (select auth.uid()) = referee_id);

-- ============================================================================
-- 5B. Bảng referral_order_commissions: Theo dõi hoa hồng 5% trọn đời của A theo từng đơn của B
-- ============================================================================
create table if not exists public.referral_order_commissions (
  id uuid primary key default gen_random_uuid(),
  referral_id uuid not null references public.user_referrals(id) on delete cascade,
  cashback_order_id uuid not null references public.cashback_orders(id) on delete cascade,
  order_id text not null,
  platform text not null check (platform in ('Shopee', 'ShopeeFood', 'TikTok Shop', 'Lazada')),
  referrer_id uuid not null references auth.users(id) on delete cascade,
  referee_id uuid not null references auth.users(id) on delete cascade,
  share_percent numeric(5,2) not null default 5 check (share_percent >= 0 and share_percent <= 50),
  total_order_cashback bigint not null default 0 check (total_order_cashback >= 0),
  commission_amount bigint not null default 0 check (commission_amount >= 0),
  status text not null check (status in ('pending', 'completed', 'rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_referral_order_commissions_order unique (order_id, platform)
);

create index if not exists idx_ref_order_comm_referrer_status
  on public.referral_order_commissions(referrer_id, status, created_at desc);
create index if not exists idx_ref_order_comm_referee_status
  on public.referral_order_commissions(referee_id, status, created_at desc);
create index if not exists idx_ref_order_comm_referral_id
  on public.referral_order_commissions(referral_id);

alter table public.referral_order_commissions enable row level security;
revoke all on public.referral_order_commissions from public, anon, authenticated;
grant select on public.referral_order_commissions to authenticated;
grant all on public.referral_order_commissions to service_role;

drop policy if exists "Users can view own referral commissions" on public.referral_order_commissions;
create policy "Users can view own referral commissions"
  on public.referral_order_commissions for select to authenticated
  using ((select auth.uid()) = referrer_id);

-- ============================================================================
-- 6. Hàm nội bộ ghi 1 dòng vào Sổ cái (append_wallet_ledger)
-- ============================================================================
create or replace function public.append_wallet_ledger(
  p_user_id uuid,
  p_entry_type text,
  p_delta_balance bigint default 0,
  p_delta_pending bigint default 0,
  p_delta_locked bigint default 0,
  p_delta_withdrawn bigint default 0,
  p_reference_type text default null,
  p_reference_id text default null,
  p_idempotency_key text default null,
  p_actor_type text default 'system',
  p_actor_id text default null,
  p_note text default null,
  p_metadata jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_w public.user_wallets%rowtype;
  v_nonzero int := 0;
  v_bucket text := 'balance';
  v_id uuid;
begin
  select * into v_w from public.user_wallets where user_id = p_user_id;
  if v_w.user_id is null then
    raise exception 'wallet_not_found_for_ledger';
  end if;

  if coalesce(p_delta_balance, 0) <> 0 then v_nonzero := v_nonzero + 1; v_bucket := 'balance'; end if;
  if coalesce(p_delta_pending, 0) <> 0 then v_nonzero := v_nonzero + 1; v_bucket := 'pending_balance'; end if;
  if coalesce(p_delta_locked, 0) <> 0 then v_nonzero := v_nonzero + 1; v_bucket := 'locked_balance'; end if;
  if coalesce(p_delta_withdrawn, 0) <> 0 then v_nonzero := v_nonzero + 1; v_bucket := 'total_withdrawn'; end if;
  if v_nonzero > 1 then
    v_bucket := 'multi';
  elsif v_nonzero = 0 then
    if p_entry_type = 'withdrawal_completed' then
      v_bucket := 'total_withdrawn';
    else
      v_bucket := 'balance';
    end if;
  end if;

  insert into public.wallet_ledger (
    user_id, entry_type, bucket,
    delta_balance, delta_pending, delta_locked, delta_withdrawn,
    balance_after, pending_after, locked_after, withdrawn_after,
    reference_type, reference_id, idempotency_key,
    actor_type, actor_id, note, metadata
  ) values (
    p_user_id, p_entry_type, v_bucket,
    coalesce(p_delta_balance, 0), coalesce(p_delta_pending, 0),
    coalesce(p_delta_locked, 0), coalesce(p_delta_withdrawn, 0),
    coalesce(v_w.balance, 0), coalesce(v_w.pending_balance, 0),
    coalesce(v_w.locked_balance, 0), coalesce(v_w.total_withdrawn, 0),
    p_reference_type, p_reference_id, nullif(trim(coalesce(p_idempotency_key, '')), ''),
    coalesce(p_actor_type, 'system'), p_actor_id, p_note, coalesce(p_metadata, '{}'::jsonb)
  )
  on conflict (idempotency_key) do nothing
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.append_wallet_ledger(uuid,text,bigint,bigint,bigint,bigint,text,text,text,text,text,text,jsonb) from public, anon, authenticated;
grant execute on function public.append_wallet_ledger(uuid,text,bigint,bigint,bigint,bigint,text,text,text,text,text,text,jsonb) to service_role;

-- ============================================================================
-- 7. Hàm tính số tiền tích lũy đủ điều kiện mở khóa thưởng giới thiệu của 1 user
-- Công thức: max(tổng đơn completed, (khả dụng + đã rút) - tổng thưởng giới thiệu đã mở khóa)
-- -> Đảm bảo đúng tổng (khả dụng + đã rút) từ mua hàng thật, KHÔNG lấy thưởng mở thưởng.
-- ============================================================================
create or replace function public.compute_user_qualifying_cashback(p_user_id uuid)
returns bigint
language plpgsql
stable
security definer
set search_path = public, pg_catalog
as $$
declare
  v_orders_completed bigint := 0;
  v_wallet_balance bigint := 0;
  v_wallet_withdrawn bigint := 0;
  v_unlocked_bonuses bigint := 0;
  v_settled_ref_comm bigint := 0;
  v_wallet_non_bonus bigint := 0;
begin
  select coalesce(sum(cashback_amount), 0)
    into v_orders_completed
  from public.cashback_orders
  where user_id = p_user_id and status = 'completed';

  select coalesce(balance, 0), coalesce(total_withdrawn, 0)
    into v_wallet_balance, v_wallet_withdrawn
  from public.user_wallets
  where user_id = p_user_id;

  select coalesce(sum(
    case
      when referrer_id = p_user_id then referrer_reward
      when referee_id = p_user_id then referee_reward
      else 0
    end
  ), 0)
    into v_unlocked_bonuses
  from public.user_referrals
  where status = 'unlocked'
    and (referrer_id = p_user_id or referee_id = p_user_id);

  select coalesce(sum(commission_amount), 0)
    into v_settled_ref_comm
  from public.referral_order_commissions
  where referrer_id = p_user_id
    and status = 'completed';

  v_wallet_non_bonus := greatest(
    0,
    (coalesce(v_wallet_balance, 0) + coalesce(v_wallet_withdrawn, 0))
      - coalesce(v_unlocked_bonuses, 0)
      - coalesce(v_settled_ref_comm, 0)
  );

  return greatest(coalesce(v_orders_completed, 0), v_wallet_non_bonus);
end;
$$;

revoke all on function public.compute_user_qualifying_cashback(uuid) from public, anon, authenticated;
grant execute on function public.compute_user_qualifying_cashback(uuid) to service_role;

-- ============================================================================
-- 8. Hàm tự động kiểm tra mở khóa & hết hạn thưởng giới thiệu cho 1 user
-- ============================================================================
create or replace function public.evaluate_referral_unlocks_for_user(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_ref public.user_referrals%rowtype;
  v_cfg jsonb := '{}'::jsonb;
  v_block_same_device boolean := true;
  v_block_same_bank boolean := true;
  v_a_qual bigint;
  v_b_qual bigint;
  v_a_bank text;
  v_b_bank text;
  v_reasons jsonb;
  v_fraud_status text;
  v_bank_used_elsewhere boolean;
  v_shared_device boolean;
  v_a_locked_cur bigint;
  v_b_locked_cur bigint;
  v_a_deduct bigint;
  v_b_deduct bigint;
  v_unlocked int := 0;
  v_review int := 0;
  v_expired int := 0;
  v_first_uid uuid;
  v_second_uid uuid;
begin
  if p_user_id is null then
    return jsonb_build_object('unlocked', 0, 'review_pending', 0, 'expired', 0);
  end if;

  select settings into v_cfg from public.app_settings where id = 'referral_program';
  v_block_same_device := coalesce((v_cfg->>'blockSameDevice')::boolean, true);
  v_block_same_bank := coalesce((v_cfg->>'blockSameBankAccount')::boolean, true);

  for v_ref in
    select *
    from public.user_referrals
    where status in ('locked', 'review_pending')
      and (referrer_id = p_user_id or referee_id = p_user_id)
    order by created_at asc
    for update skip locked
  loop
    v_first_uid := least(v_ref.referrer_id, v_ref.referee_id);
    v_second_uid := greatest(v_ref.referrer_id, v_ref.referee_id);

    -- Đảm bảo 2 ví tồn tại
    insert into public.user_wallets(user_id) values(v_first_uid) on conflict(user_id) do nothing;
    insert into public.user_wallets(user_id) values(v_second_uid) on conflict(user_id) do nothing;

    -- Khóa 2 ví theo thứ tự UUID tăng dần, tránh tuyệt đối deadlock (NOWAIT nếu đang bận trong tx đồng thời)
    begin
      perform 1 from public.user_wallets where user_id = v_first_uid for update nowait;
      perform 1 from public.user_wallets where user_id = v_second_uid for update nowait;
    exception when lock_not_available then
      continue;
    end;

    -- Case A: Hết hạn mở khóa (quá hạn áp dụng cho cả locked và review_pending)
    if now() >= v_ref.expires_at then
      select locked_balance into v_a_locked_cur from public.user_wallets where user_id = v_ref.referrer_id;
      select locked_balance into v_b_locked_cur from public.user_wallets where user_id = v_ref.referee_id;
      v_a_deduct := least(coalesce(v_a_locked_cur, 0), v_ref.referrer_reward);
      v_b_deduct := least(coalesce(v_b_locked_cur, 0), v_ref.referee_reward);

      update public.user_referrals
      set status = 'expired', expired_at = now(), updated_at = now()
      where id = v_ref.id;

      if v_a_deduct > 0 then
        update public.user_wallets
        set locked_balance = locked_balance - v_a_deduct, updated_at = now()
        where user_id = v_ref.referrer_id;

        perform public.append_wallet_ledger(
          v_ref.referrer_id, 'referral_expired',
          0, 0, -v_a_deduct, 0,
          'referral', v_ref.id::text, 'ref_exp:' || v_ref.id::text || ':referrer',
          'system', 'referral_engine',
          'Hết hạn mở khóa thưởng giới thiệu (người giới thiệu)',
          jsonb_build_object('role', 'referrer', 'referee_id', v_ref.referee_id, 'expires_at', v_ref.expires_at)
        );
      end if;

      if v_b_deduct > 0 then
        update public.user_wallets
        set locked_balance = locked_balance - v_b_deduct, updated_at = now()
        where user_id = v_ref.referee_id;

        perform public.append_wallet_ledger(
          v_ref.referee_id, 'referral_expired',
          0, 0, -v_b_deduct, 0,
          'referral', v_ref.id::text, 'ref_exp:' || v_ref.id::text || ':referee',
          'system', 'referral_engine',
          'Hết hạn mở khóa thưởng chào mừng giới thiệu (người được mời)',
          jsonb_build_object('role', 'referee', 'referrer_id', v_ref.referrer_id, 'expires_at', v_ref.expires_at)
        );
      end if;

      v_expired := v_expired + 1;
      continue;
    end if;

    -- Đang chờ Admin duyệt tay và chưa hết hạn -> giữ nguyên để Admin quyết định
    if v_ref.status = 'review_pending' then
      continue;
    end if;

    -- Case B: Kiểm tra đồng thời cả A >= mốc A và B >= mốc B
    v_a_qual := public.compute_user_qualifying_cashback(v_ref.referrer_id);
    v_b_qual := public.compute_user_qualifying_cashback(v_ref.referee_id);

    if v_a_qual < v_ref.referrer_min_qualifying or v_b_qual < v_ref.referee_min_qualifying then
      continue;
    end if;

    -- Case C: Kiểm tra lại chống gian lận (trùng STK ngân hàng hiện tại/lịch sử rút + trùng thiết bị sau đăng ký)
    v_reasons := coalesce(v_ref.fraud_reasons, '[]'::jsonb);
    v_fraud_status := coalesce(v_ref.fraud_status, 'clean');

    select regexp_replace(coalesce(bank_account_no, ''), '\D', '', 'g')
      into v_a_bank
    from public.user_wallets where user_id = v_ref.referrer_id;

    select regexp_replace(coalesce(bank_account_no, ''), '\D', '', 'g')
      into v_b_bank
    from public.user_wallets where user_id = v_ref.referee_id;

    if v_block_same_bank then
      -- Kiểm tra trùng STK giữa A và B (kể cả STK đã từng dùng trong lịch sử rút tiền để chống đổi STK sau khi rút)
      if (
        (length(coalesce(v_a_bank, '')) >= 6 and length(coalesce(v_b_bank, '')) >= 6 and v_a_bank = v_b_bank)
        or exists (
          select 1
          from (
            select regexp_replace(coalesce(bank_account_no, ''), '\D', '', 'g') as acc
            from public.user_wallets where user_id = v_ref.referrer_id
            union
            select regexp_replace(coalesce(bank_account_no, ''), '\D', '', 'g') as acc
            from public.withdrawal_requests where user_id = v_ref.referrer_id
          ) ba
          join (
            select regexp_replace(coalesce(bank_account_no, ''), '\D', '', 'g') as acc
            from public.user_wallets where user_id = v_ref.referee_id
            union
            select regexp_replace(coalesce(bank_account_no, ''), '\D', '', 'g') as acc
            from public.withdrawal_requests where user_id = v_ref.referee_id
          ) bb on ba.acc = bb.acc
          where length(ba.acc) >= 6
        )
      ) then
        v_fraud_status := 'flagged';
        if not (v_reasons ? 'same_bank_account') then
          v_reasons := v_reasons || jsonb_build_array('same_bank_account');
        end if;
      end if;

      -- Kiểm tra STK của B (hiện tại hoặc lịch sử rút) đã từng xuất hiện ở tài khoản được mời khác chưa
      select exists (
        select 1
        from (
          select regexp_replace(coalesce(bank_account_no, ''), '\D', '', 'g') as acc
          from public.user_wallets where user_id = v_ref.referee_id
          union
          select regexp_replace(coalesce(bank_account_no, ''), '\D', '', 'g') as acc
          from public.withdrawal_requests where user_id = v_ref.referee_id
        ) b_accs
        where length(b_accs.acc) >= 6
          and (
            exists (
              select 1
              from public.user_referrals r2
              join public.user_wallets w2 on w2.user_id = r2.referee_id
              where r2.id <> v_ref.id
                and r2.referee_id <> v_ref.referee_id
                and r2.status in ('locked', 'unlocked', 'review_pending')
                and regexp_replace(coalesce(w2.bank_account_no, ''), '\D', '', 'g') = b_accs.acc
            )
            or exists (
              select 1
              from public.user_referrals r2
              join public.withdrawal_requests wr2 on wr2.user_id = r2.referee_id
              where r2.id <> v_ref.id
                and r2.referee_id <> v_ref.referee_id
                and r2.status in ('locked', 'unlocked', 'review_pending')
                and regexp_replace(coalesce(wr2.bank_account_no, ''), '\D', '', 'g') = b_accs.acc
            )
          )
      ) into v_bank_used_elsewhere;

      if v_bank_used_elsewhere then
        v_fraud_status := 'flagged';
        if not (v_reasons ? 'bank_account_already_claimed') then
          v_reasons := v_reasons || jsonb_build_array('bank_account_already_claimed');
        end if;
      end if;
    end if;

    if v_block_same_device then
      select exists (
        select 1
        from public.user_device_signals sa
        join public.user_device_signals sb
          on (
            sa.device_id = sb.device_id
            or (sa.fingerprint_hash is not null and sa.fingerprint_hash <> '' and sa.fingerprint_hash = sb.fingerprint_hash)
          )
        where sa.user_id = v_ref.referrer_id
          and sb.user_id = v_ref.referee_id
      ) into v_shared_device;

      if v_shared_device then
        v_fraud_status := 'flagged';
        if not (v_reasons ? 'shared_device_detected') then
          v_reasons := v_reasons || jsonb_build_array('shared_device_detected');
        end if;
      end if;
    end if;

    -- Nếu có cờ cảnh báo gian lận -> chuyển sang review_pending để Admin duyệt tay
    if v_fraud_status <> 'clean' then
      update public.user_referrals
      set
        status = 'review_pending',
        fraud_status = 'flagged',
        fraud_reasons = v_reasons,
        updated_at = now()
      where id = v_ref.id;
      v_review := v_review + 1;
      continue;
    end if;

    -- Case D: Hợp lệ hoàn toàn -> Mở khóa nguyên tử cho CẢ A và B (Đang khóa -> Khả dụng)
    select locked_balance into v_a_locked_cur from public.user_wallets where user_id = v_ref.referrer_id;
    select locked_balance into v_b_locked_cur from public.user_wallets where user_id = v_ref.referee_id;
    v_a_deduct := least(coalesce(v_a_locked_cur, 0), v_ref.referrer_reward);
    v_b_deduct := least(coalesce(v_b_locked_cur, 0), v_ref.referee_reward);

    update public.user_referrals
    set
      status = 'unlocked',
      unlocked_at = now(),
      updated_at = now()
    where id = v_ref.id;

    if v_ref.referrer_reward > 0 then
      update public.user_wallets
      set
        locked_balance = locked_balance - v_a_deduct,
        balance = balance + v_ref.referrer_reward,
        updated_at = now()
      where user_id = v_ref.referrer_id;

      perform public.append_wallet_ledger(
        v_ref.referrer_id, 'referral_unlocked',
        v_ref.referrer_reward, 0, -v_a_deduct, 0,
        'referral', v_ref.id::text, 'ref_unlock:' || v_ref.id::text || ':referrer',
        'system', 'referral_engine',
        'Mở khóa thưởng giới thiệu bạn bè sang số dư khả dụng',
        jsonb_build_object(
          'role', 'referrer',
          'referee_id', v_ref.referee_id,
          'referrer_qualifying', v_a_qual,
          'referee_qualifying', v_b_qual
        )
      );
    end if;

    if v_ref.referee_reward > 0 then
      update public.user_wallets
      set
        locked_balance = locked_balance - v_b_deduct,
        balance = balance + v_ref.referee_reward,
        updated_at = now()
      where user_id = v_ref.referee_id;

      perform public.append_wallet_ledger(
        v_ref.referee_id, 'referral_unlocked',
        v_ref.referee_reward, 0, -v_b_deduct, 0,
        'referral', v_ref.id::text, 'ref_unlock:' || v_ref.id::text || ':referee',
        'system', 'referral_engine',
        'Mở khóa thưởng chào mừng người được mời sang số dư khả dụng',
        jsonb_build_object(
          'role', 'referee',
          'referrer_id', v_ref.referrer_id,
          'referrer_qualifying', v_a_qual,
          'referee_qualifying', v_b_qual
        )
      );
    end if;

    v_unlocked := v_unlocked + 1;
  end loop;

  return jsonb_build_object('unlocked', v_unlocked, 'review_pending', v_review, 'expired', v_expired);
end;
$$;

revoke all on function public.evaluate_referral_unlocks_for_user(uuid) from public, anon, authenticated;
grant execute on function public.evaluate_referral_unlocks_for_user(uuid) to service_role;

-- ============================================================================
-- 9. Hàm đăng ký lượt giới thiệu mới + chống spam Device ID / Fingerprint / Email / IP
-- ============================================================================
create or replace function public.register_user_referral(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_referrer_id uuid := (p_payload->>'referrer_id')::uuid;
  v_referee_id uuid := (p_payload->>'referee_id')::uuid;
  v_ref_code text := trim(coalesce(p_payload->>'ref_code', ''));
  v_referee_email text := lower(trim(coalesce(p_payload->>'referee_email_normalized', '')));
  v_referrer_email text := lower(trim(coalesce(p_payload->>'referrer_email_normalized', '')));
  v_device_id text := trim(coalesce(p_payload->>'device_id', ''));
  v_fp_hash text := trim(coalesce(p_payload->>'fingerprint_hash', ''));
  v_ip_hash text := trim(coalesce(p_payload->>'ip_hash', ''));
  v_cfg jsonb := '{}'::jsonb;
  v_enabled boolean := true;
  v_referrer_reward bigint := 0;
  v_referee_reward bigint := 20000;
  v_referrer_min bigint := 0;
  v_referee_min bigint := 100000;
  v_expiry_days int := 90;
  v_block_same_device boolean := true;
  v_flag_ip_hours int := 24;
  v_max_ip_7d int := 3;
  v_max_account_age_days int := 1;
  v_referee_created_at timestamptz;
  v_fraud_status text := 'clean';
  v_fraud_reasons jsonb := '[]'::jsonb;
  v_ip_count int := 0;
  v_first_uid uuid;
  v_second_uid uuid;
  v_saved public.user_referrals%rowtype;
begin
  if v_referrer_id is null or v_referee_id is null then
    return jsonb_build_object('success', false, 'code', 'invalid_users', 'error', 'Thiếu thông tin tài khoản giới thiệu.');
  end if;

  if v_referrer_id = v_referee_id then
    return jsonb_build_object('success', false, 'code', 'self_referral_not_allowed', 'error', 'Bạn không thể tự giới thiệu chính mình.');
  end if;

  -- Khóa tuần tự theo referee để chống đăng ký lặp
  perform pg_advisory_xact_lock(hashtextextended('ref_claim:' || v_referee_id::text, 0));

  select settings into v_cfg from public.app_settings where id = 'referral_program';
  v_enabled := coalesce((v_cfg->>'enabled')::boolean, true);
  v_referrer_reward := greatest(0, coalesce((v_cfg->>'referrerReward')::bigint, 0));
  v_referee_reward := greatest(0, coalesce((v_cfg->>'refereeReward')::bigint, 20000));
  v_referrer_min := greatest(0, coalesce((v_cfg->>'referrerMinQualifyingCashback')::bigint, 0));
  v_referee_min := greatest(0, coalesce((v_cfg->>'refereeMinQualifyingCashback')::bigint, 100000));
  v_expiry_days := greatest(1, least(365, coalesce((v_cfg->>'expiryDays')::int, 90)));
  v_block_same_device := coalesce((v_cfg->>'blockSameDevice')::boolean, true);
  v_flag_ip_hours := greatest(1, coalesce((v_cfg->>'flagSameIpHours')::int, 24));
  v_max_ip_7d := greatest(1, coalesce((v_cfg->>'maxReferralsPerIp7d')::int, 3));
  v_max_account_age_days := greatest(0, least(3650, coalesce((v_cfg->>'maxAccountAgeDays')::int, 1)));

  if not v_enabled then
    return jsonb_build_object('success', false, 'code', 'referral_disabled', 'error', 'Chương trình giới thiệu hiện đang tạm dừng.');
  end if;

  -- 1. Kiểm tra B đã có người giới thiệu trước đó chưa
  if exists (select 1 from public.user_referrals where referee_id = v_referee_id) then
    return jsonb_build_object('success', false, 'code', 'already_referred', 'error', 'Tài khoản này đã được gắn mã giới thiệu trước đó.');
  end if;

  -- 1B. Chặn giới thiệu chéo hoặc vòng tròn (A -> B -> ... -> A)
  if exists (
    with recursive chain as (
      select r.referrer_id, r.referee_id, 1 as depth
      from public.user_referrals r
      where r.referee_id = v_referrer_id
        and r.status <> 'revoked'
      union all
      select r.referrer_id, r.referee_id, c.depth + 1
      from public.user_referrals r
      join chain c on r.referee_id = c.referrer_id
      where r.status <> 'revoked'
        and c.depth < 10
    )
    select 1 from chain where referrer_id = v_referee_id
  ) then
    return jsonb_build_object('success', false, 'code', 'reciprocal_referral_not_allowed', 'error', 'Không thể giới thiệu chéo hoặc theo vòng tròn giữa các tài khoản.');
  end if;

  -- 2. Kiểm tra B chưa có đơn hàng trước đó và chưa có hoạt động ví (chỉ áp dụng tài khoản mới)
  if exists (select 1 from public.cashback_orders where user_id = v_referee_id) then
    return jsonb_build_object('success', false, 'code', 'existing_orders_not_eligible', 'error', 'Chỉ tài khoản mới chưa phát sinh đơn hàng mới được áp dụng mã giới thiệu.');
  end if;

  if exists (
    select 1 from public.user_wallets
    where user_id = v_referee_id
      and (balance > 0 or pending_balance > 0 or total_withdrawn > 0)
  ) then
    return jsonb_build_object('success', false, 'code', 'existing_wallet_activity_not_eligible', 'error', 'Tài khoản đã có lịch sử giao dịch ví nên không đủ điều kiện áp dụng mã giới thiệu.');
  end if;

  -- 2B. Kiểm tra tuổi tài khoản tối đa (chống tài khoản cũ tạo từ nhiều tháng trước nhập mã mời)
  if v_max_account_age_days > 0 then
    select created_at into v_referee_created_at from auth.users where id = v_referee_id;
    if v_referee_created_at is not null
       and v_referee_created_at < now() - make_interval(days => v_max_account_age_days) then
      return jsonb_build_object(
        'success', false,
        'code', 'account_too_old_for_referral',
        'error', 'Chỉ tài khoản đăng ký mới trong vòng ' || v_max_account_age_days::text || ' ngày mới được nhập mã giới thiệu.'
      );
    end if;
  end if;

  -- 3. Chống trùng email chuẩn hóa (Gmail dot / plus alias)
  if v_referee_email <> '' then
    if v_referrer_email <> '' and v_referee_email = v_referrer_email then
      return jsonb_build_object('success', false, 'code', 'duplicate_email_self', 'error', 'Email tài khoản được mời trùng với người giới thiệu.');
    end if;
    if exists (
      select 1 from public.user_referrals
      where referee_email_normalized = v_referee_email
        and status <> 'revoked'
    ) then
      return jsonb_build_object('success', false, 'code', 'duplicate_email_already_claimed', 'error', 'Email này đã từng nhận ưu đãi giới thiệu trước đó.');
    end if;
  end if;

  -- 4. Chặn cứng trùng thiết bị (Device ID / Browser Fingerprint) & chống bypass gọi API trống tín hiệu
  if v_block_same_device then
    if v_device_id = '' and v_fp_hash = '' then
      return jsonb_build_object(
        'success', false,
        'code', 'missing_device_signal',
        'error', 'Không xác minh được thiết bị trình duyệt. Vui lòng bật Cookie/JavaScript và thử lại trên trình duyệt.'
      );
    end if;

    if v_device_id = '' then
      v_fraud_status := 'flagged';
      if not (v_fraud_reasons ? 'missing_device_id_signal') then
        v_fraud_reasons := v_fraud_reasons || jsonb_build_array('missing_device_id_signal');
      end if;
    end if;

    if v_fp_hash = '' then
      v_fraud_status := 'flagged';
      if not (v_fraud_reasons ? 'missing_fingerprint_signal') then
        v_fraud_reasons := v_fraud_reasons || jsonb_build_array('missing_fingerprint_signal');
      end if;
    end if;

    if v_device_id <> '' then
      if exists (
        select 1 from public.user_device_signals
        where user_id = v_referrer_id and device_id = v_device_id
      ) then
        return jsonb_build_object('success', false, 'code', 'same_device_detected', 'error', 'Phát hiện cùng thiết bị với người giới thiệu — không thể nhận thưởng tự giới thiệu.');
      end if;

      if exists (
        select 1 from public.user_referrals
        where referee_device_id = v_device_id
          and referee_id <> v_referee_id
      ) then
        return jsonb_build_object('success', false, 'code', 'device_already_claimed_referral', 'error', 'Thiết bị này đã từng nhận thưởng giới thiệu cho một tài khoản khác.');
      end if;
    end if;

    if v_fp_hash <> '' then
      if exists (
        select 1 from public.user_device_signals
        where user_id = v_referrer_id and fingerprint_hash = v_fp_hash
      ) then
        return jsonb_build_object('success', false, 'code', 'same_device_fingerprint_detected', 'error', 'Phát hiện cùng trình duyệt/thiết bị với người giới thiệu — không thể nhận thưởng tự giới thiệu.');
      end if;

      if exists (
        select 1 from public.user_referrals
        where referee_fingerprint_hash = v_fp_hash
          and referee_id <> v_referee_id
      ) then
        return jsonb_build_object('success', false, 'code', 'fingerprint_already_claimed_referral', 'error', 'Thiết bị này đã từng nhận thưởng giới thiệu trước đó.');
      end if;
    end if;

    -- Đối chiếu chéo lịch sử user_device_signals của B (chống trường hợp gửi payload device_id giả sau khi đã đăng nhập chung máy với A)
    if exists (
      select 1
      from public.user_device_signals sb
      join public.user_device_signals sa
        on (
          sb.device_id = sa.device_id
          or (sb.fingerprint_hash is not null and sb.fingerprint_hash <> '' and sb.fingerprint_hash = sa.fingerprint_hash)
        )
      where sb.user_id = v_referee_id
        and sa.user_id = v_referrer_id
    ) then
      return jsonb_build_object('success', false, 'code', 'same_device_detected', 'error', 'Phát hiện lịch sử đăng nhập cùng thiết bị với người giới thiệu — không thể nhận thưởng.');
    end if;

    if exists (
      select 1
      from public.user_device_signals sb
      join public.user_referrals r_prev
        on (
          (r_prev.referee_device_id is not null and r_prev.referee_device_id = sb.device_id)
          or (r_prev.referee_fingerprint_hash is not null and sb.fingerprint_hash is not null and sb.fingerprint_hash <> '' and r_prev.referee_fingerprint_hash = sb.fingerprint_hash)
        )
      where sb.user_id = v_referee_id
        and r_prev.referee_id <> v_referee_id
    ) then
      return jsonb_build_object('success', false, 'code', 'device_already_claimed_referral', 'error', 'Thiết bị này đã từng nhận thưởng giới thiệu cho một tài khoản khác.');
    end if;

    -- Gắn cờ duyệt tay nếu thiết bị/fingerprint này từng đăng nhập 1 tài khoản DealHoàn khác (không phải A, không phải B)
    if exists (
      select 1
      from public.user_device_signals sx
      where sx.user_id <> v_referee_id
        and sx.user_id <> v_referrer_id
        and (
          (v_device_id <> '' and sx.device_id = v_device_id)
          or (v_fp_hash <> '' and sx.fingerprint_hash = v_fp_hash)
        )
    ) then
      v_fraud_status := 'flagged';
      if not (v_fraud_reasons ? 'device_used_by_other_account') then
        v_fraud_reasons := v_fraud_reasons || jsonb_build_array('device_used_by_other_account');
      end if;
    end if;
  end if;

  -- 5. Lớp 2: Kiểm tra trùng IP -> gắn cờ cảnh báo để Admin duyệt (không chặn oan bạn bè chung Wi-Fi)
  if v_ip_hash <> '' then
    if exists (
      select 1 from public.user_device_signals
      where user_id = v_referrer_id
        and ip_hash = v_ip_hash
        and last_seen_at >= now() - make_interval(hours => v_flag_ip_hours)
    ) then
      v_fraud_status := 'flagged';
      if not (v_fraud_reasons ? 'same_ip_within_24h') then
        v_fraud_reasons := v_fraud_reasons || jsonb_build_array('same_ip_within_24h');
      end if;
    end if;

    select count(*)::int into v_ip_count
    from public.user_referrals
    where signup_ip_hash = v_ip_hash
      and created_at >= now() - interval '7 days';

    if v_ip_count >= v_max_ip_7d then
      v_fraud_status := 'flagged';
      if not (v_fraud_reasons ? 'ip_velocity_exceeded') then
        v_fraud_reasons := v_fraud_reasons || jsonb_build_array('ip_velocity_exceeded');
      end if;
    end if;
  end if;

  -- 6. Khóa 2 ví theo thứ tự UUID tăng dần & cộng +10.000đ Đang khóa nguyên tử + ghi Sổ cái
  v_first_uid := least(v_referrer_id, v_referee_id);
  v_second_uid := greatest(v_referrer_id, v_referee_id);
  insert into public.user_wallets(user_id) values(v_first_uid) on conflict(user_id) do nothing;
  insert into public.user_wallets(user_id) values(v_second_uid) on conflict(user_id) do nothing;
  perform 1 from public.user_wallets where user_id = v_first_uid for update;
  perform 1 from public.user_wallets where user_id = v_second_uid for update;

  insert into public.user_referrals (
    referrer_id, referee_id, ref_code, status,
    referrer_reward, referee_reward,
    referrer_min_qualifying, referee_min_qualifying,
    fraud_status, fraud_reasons,
    referee_email_normalized, referee_device_id, referee_fingerprint_hash, signup_ip_hash,
    expires_at
  ) values (
    v_referrer_id, v_referee_id,
    coalesce(nullif(v_ref_code, ''), 'u_' || left(v_referrer_id::text, 8)),
    'locked',
    v_referrer_reward, v_referee_reward,
    v_referrer_min, v_referee_min,
    v_fraud_status, v_fraud_reasons,
    nullif(v_referee_email, ''), nullif(v_device_id, ''), nullif(v_fp_hash, ''), nullif(v_ip_hash, ''),
    now() + make_interval(days => v_expiry_days)
  )
  returning * into v_saved;

  if v_referrer_reward > 0 then
    update public.user_wallets
    set locked_balance = locked_balance + v_referrer_reward, updated_at = now()
    where user_id = v_referrer_id;

    perform public.append_wallet_ledger(
      v_referrer_id, 'referral_locked',
      0, 0, v_referrer_reward, 0,
      'referral', v_saved.id::text, 'ref_lock:' || v_saved.id::text || ':referrer',
      'system', 'referral_engine',
      'Cộng thưởng giới thiệu bạn mới vào số dư đang khóa',
      jsonb_build_object(
        'role', 'referrer',
        'referee_id', v_referee_id,
        'ref_code', v_saved.ref_code,
        'min_qualifying_referrer', v_referrer_min,
        'min_qualifying_referee', v_referee_min,
        'expires_at', v_saved.expires_at,
        'fraud_status', v_fraud_status
      )
    );
  end if;

  if v_referee_reward > 0 then
    update public.user_wallets
    set locked_balance = locked_balance + v_referee_reward, updated_at = now()
    where user_id = v_referee_id;

    perform public.append_wallet_ledger(
      v_referee_id, 'referral_locked',
      0, 0, v_referee_reward, 0,
      'referral', v_saved.id::text, 'ref_lock:' || v_saved.id::text || ':referee',
      'system', 'referral_engine',
      'Cộng thưởng chào mừng đăng ký qua mã giới thiệu vào số dư đang khóa',
      jsonb_build_object(
        'role', 'referee',
        'referrer_id', v_referrer_id,
        'ref_code', v_saved.ref_code,
        'min_qualifying_referrer', v_referrer_min,
        'min_qualifying_referee', v_referee_min,
        'expires_at', v_saved.expires_at,
        'fraud_status', v_fraud_status
      )
    );
  end if;

  return jsonb_build_object('success', true, 'referral', to_jsonb(v_saved));
end;
$$;

revoke all on function public.register_user_referral(jsonb) from public, anon, authenticated;
grant execute on function public.register_user_referral(jsonb) to service_role;

-- ============================================================================
-- 10. Hàm quét hết hạn hàng loạt cho cron / admin (expire_overdue_referrals)
-- ============================================================================
create or replace function public.expire_overdue_referrals()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_ref public.user_referrals%rowtype;
  v_first_uid uuid;
  v_second_uid uuid;
  v_a_locked bigint;
  v_b_locked bigint;
  v_a_deduct bigint;
  v_b_deduct bigint;
  v_count int := 0;
begin
  for v_ref in
    select *
    from public.user_referrals
    where status in ('locked', 'review_pending')
      and now() >= expires_at
    order by expires_at asc
    limit 200
    for update skip locked
  loop
    v_first_uid := least(v_ref.referrer_id, v_ref.referee_id);
    v_second_uid := greatest(v_ref.referrer_id, v_ref.referee_id);
    insert into public.user_wallets(user_id) values(v_first_uid) on conflict(user_id) do nothing;
    insert into public.user_wallets(user_id) values(v_second_uid) on conflict(user_id) do nothing;
    perform 1 from public.user_wallets where user_id = v_first_uid for update;
    perform 1 from public.user_wallets where user_id = v_second_uid for update;

    select locked_balance into v_a_locked from public.user_wallets where user_id = v_ref.referrer_id;
    select locked_balance into v_b_locked from public.user_wallets where user_id = v_ref.referee_id;
    v_a_deduct := least(coalesce(v_a_locked, 0), v_ref.referrer_reward);
    v_b_deduct := least(coalesce(v_b_locked, 0), v_ref.referee_reward);

    update public.user_referrals
    set status = 'expired', expired_at = now(), updated_at = now()
    where id = v_ref.id;

    if v_a_deduct > 0 then
      update public.user_wallets
      set locked_balance = locked_balance - v_a_deduct, updated_at = now()
      where user_id = v_ref.referrer_id;

      perform public.append_wallet_ledger(
        v_ref.referrer_id, 'referral_expired',
        0, 0, -v_a_deduct, 0,
        'referral', v_ref.id::text, 'ref_exp:' || v_ref.id::text || ':referrer',
        'cron', 'expire_overdue_referrals',
        'Hết hạn mở khóa thưởng giới thiệu (người giới thiệu)',
        jsonb_build_object('role', 'referrer', 'referee_id', v_ref.referee_id)
      );
    end if;

    if v_b_deduct > 0 then
      update public.user_wallets
      set locked_balance = locked_balance - v_b_deduct, updated_at = now()
      where user_id = v_ref.referee_id;

      perform public.append_wallet_ledger(
        v_ref.referee_id, 'referral_expired',
        0, 0, -v_b_deduct, 0,
        'referral', v_ref.id::text, 'ref_exp:' || v_ref.id::text || ':referee',
        'cron', 'expire_overdue_referrals',
        'Hết hạn mở khóa thưởng chào mừng giới thiệu (người được mời)',
        jsonb_build_object('role', 'referee', 'referrer_id', v_ref.referrer_id)
      );
    end if;

    v_count := v_count + 1;
  end loop;

  return jsonb_build_object('expired_count', v_count);
end;
$$;

revoke all on function public.expire_overdue_referrals() from public, anon, authenticated;
grant execute on function public.expire_overdue_referrals() to service_role;

-- ============================================================================
-- 11. Hàm Admin duyệt hoặc thu hồi thưởng giới thiệu (admin_decide_referral)
-- ============================================================================
create or replace function public.admin_decide_referral(
  p_referral_id uuid,
  p_action text,
  p_admin_email text default 'admin',
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_ref public.user_referrals%rowtype;
  v_first_uid uuid;
  v_second_uid uuid;
  v_a_locked bigint;
  v_b_locked bigint;
  v_a_deduct bigint;
  v_b_deduct bigint;
  v_note text;
begin
  if p_referral_id is null or p_action not in ('approve', 'revoke') then
    raise exception 'invalid_referral_decision';
  end if;

  select * into v_ref from public.user_referrals where id = p_referral_id for update;
  if v_ref.id is null then
    raise exception 'referral_not_found';
  end if;
  if v_ref.status not in ('locked', 'review_pending') then
    raise exception 'referral_already_finalized';
  end if;

  v_first_uid := least(v_ref.referrer_id, v_ref.referee_id);
  v_second_uid := greatest(v_ref.referrer_id, v_ref.referee_id);
  insert into public.user_wallets(user_id) values(v_first_uid) on conflict(user_id) do nothing;
  insert into public.user_wallets(user_id) values(v_second_uid) on conflict(user_id) do nothing;
  perform 1 from public.user_wallets where user_id = v_first_uid for update;
  perform 1 from public.user_wallets where user_id = v_second_uid for update;

  select locked_balance into v_a_locked from public.user_wallets where user_id = v_ref.referrer_id;
  select locked_balance into v_b_locked from public.user_wallets where user_id = v_ref.referee_id;
  v_a_deduct := least(coalesce(v_a_locked, 0), v_ref.referrer_reward);
  v_b_deduct := least(coalesce(v_b_locked, 0), v_ref.referee_reward);

  if p_action = 'approve' then
    v_note := coalesce(nullif(trim(coalesce(p_note, '')), ''), 'Admin duyệt mở khóa thưởng giới thiệu');

    update public.user_referrals
    set
      status = 'unlocked',
      fraud_status = 'clean',
      unlocked_at = now(),
      decided_by = coalesce(p_admin_email, 'admin'),
      decision_note = v_note,
      updated_at = now()
    where id = v_ref.id
    returning * into v_ref;

    if v_ref.referrer_reward > 0 then
      update public.user_wallets
      set locked_balance = locked_balance - v_a_deduct, balance = balance + v_ref.referrer_reward, updated_at = now()
      where user_id = v_ref.referrer_id;

      perform public.append_wallet_ledger(
        v_ref.referrer_id, 'referral_unlocked',
        v_ref.referrer_reward, 0, -v_a_deduct, 0,
        'referral', v_ref.id::text, 'ref_unlock:' || v_ref.id::text || ':referrer',
        'admin', coalesce(p_admin_email, 'admin'), v_note,
        jsonb_build_object('role', 'referrer', 'referee_id', v_ref.referee_id, 'manual_approve', true)
      );
    end if;

    if v_ref.referee_reward > 0 then
      update public.user_wallets
      set locked_balance = locked_balance - v_b_deduct, balance = balance + v_ref.referee_reward, updated_at = now()
      where user_id = v_ref.referee_id;

      perform public.append_wallet_ledger(
        v_ref.referee_id, 'referral_unlocked',
        v_ref.referee_reward, 0, -v_b_deduct, 0,
        'referral', v_ref.id::text, 'ref_unlock:' || v_ref.id::text || ':referee',
        'admin', coalesce(p_admin_email, 'admin'), v_note,
        jsonb_build_object('role', 'referee', 'referrer_id', v_ref.referrer_id, 'manual_approve', true)
      );
    end if;
  else
    v_note := coalesce(nullif(trim(coalesce(p_note, '')), ''), 'Admin thu hồi thưởng giới thiệu do vi phạm chính sách');

    update public.user_referrals
    set
      status = 'revoked',
      fraud_status = 'blocked',
      revoked_at = now(),
      decided_by = coalesce(p_admin_email, 'admin'),
      decision_note = v_note,
      updated_at = now()
    where id = v_ref.id
    returning * into v_ref;

    if v_a_deduct > 0 then
      update public.user_wallets
      set locked_balance = locked_balance - v_a_deduct, updated_at = now()
      where user_id = v_ref.referrer_id;

      perform public.append_wallet_ledger(
        v_ref.referrer_id, 'referral_revoked',
        0, 0, -v_a_deduct, 0,
        'referral', v_ref.id::text, 'ref_revoke:' || v_ref.id::text || ':referrer',
        'admin', coalesce(p_admin_email, 'admin'), v_note,
        jsonb_build_object('role', 'referrer', 'referee_id', v_ref.referee_id)
      );
    end if;

    if v_b_deduct > 0 then
      update public.user_wallets
      set locked_balance = locked_balance - v_b_deduct, updated_at = now()
      where user_id = v_ref.referee_id;

      perform public.append_wallet_ledger(
        v_ref.referee_id, 'referral_revoked',
        0, 0, -v_b_deduct, 0,
        'referral', v_ref.id::text, 'ref_revoke:' || v_ref.id::text || ':referee',
        'admin', coalesce(p_admin_email, 'admin'), v_note,
        jsonb_build_object('role', 'referee', 'referrer_id', v_ref.referrer_id)
      );
    end if;
  end if;

  return jsonb_build_object('success', true, 'referral', to_jsonb(v_ref));
end;
$$;

revoke all on function public.admin_decide_referral(uuid,text,text,text) from public, anon, authenticated;
grant execute on function public.admin_decide_referral(uuid,text,text,text) to service_role;

-- ============================================================================
-- 12. Hàm Admin chỉnh sửa số dư ví thủ công có ghi Sổ cái (admin_adjust_wallet)
-- ============================================================================
create or replace function public.admin_adjust_wallet(
  p_user_id uuid,
  p_new_balance bigint default null,
  p_new_pending bigint default null,
  p_new_locked bigint default null,
  p_admin_email text default 'admin',
  p_note text default 'Admin điều chỉnh số dư ví'
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_w public.user_wallets%rowtype;
  v_d_bal bigint := 0;
  v_d_pen bigint := 0;
  v_d_loc bigint := 0;
begin
  if p_user_id is null then
    raise exception 'invalid_user_id';
  end if;

  insert into public.user_wallets(user_id) values(p_user_id) on conflict(user_id) do nothing;
  select * into v_w from public.user_wallets where user_id = p_user_id for update;

  if p_new_balance is not null then
    if p_new_balance < 0 then raise exception 'negative_balance_not_allowed'; end if;
    v_d_bal := p_new_balance - coalesce(v_w.balance, 0);
  end if;
  if p_new_pending is not null then
    if p_new_pending < 0 then raise exception 'negative_pending_not_allowed'; end if;
    v_d_pen := p_new_pending - coalesce(v_w.pending_balance, 0);
  end if;
  if p_new_locked is not null then
    if p_new_locked < 0 then raise exception 'negative_locked_not_allowed'; end if;
    v_d_loc := p_new_locked - coalesce(v_w.locked_balance, 0);
  end if;

  if v_d_bal <> 0 or v_d_pen <> 0 or v_d_loc <> 0 then
    update public.user_wallets
    set
      balance = balance + v_d_bal,
      pending_balance = pending_balance + v_d_pen,
      locked_balance = locked_balance + v_d_loc,
      updated_at = now()
    where user_id = p_user_id
    returning * into v_w;

    perform public.append_wallet_ledger(
      p_user_id, 'admin_adjustment',
      v_d_bal, v_d_pen, v_d_loc, 0,
      'admin_user_edit', p_user_id::text, null,
      'admin', coalesce(p_admin_email, 'admin'),
      coalesce(nullif(trim(coalesce(p_note, '')), ''), 'Admin điều chỉnh số dư ví'),
      jsonb_build_object(
        'previous_balance', v_w.balance - v_d_bal,
        'previous_pending', v_w.pending_balance - v_d_pen,
        'previous_locked', v_w.locked_balance - v_d_loc
      )
    );

    -- Nếu Admin tăng số dư khả dụng, tự động kiểm tra mở khóa thưởng giới thiệu
    if v_d_bal > 0 then
      perform public.evaluate_referral_unlocks_for_user(p_user_id);
      select * into v_w from public.user_wallets where user_id = p_user_id;
    end if;
  end if;

  return jsonb_build_object('success', true, 'wallet', to_jsonb(v_w));
end;
$$;

revoke all on function public.admin_adjust_wallet(uuid,bigint,bigint,bigint,text,text) from public, anon, authenticated;
grant execute on function public.admin_adjust_wallet(uuid,bigint,bigint,bigint,text,text) to service_role;

-- ============================================================================
-- 12B. Hàm đồng bộ pending_balance nguyên tử + ghi Sổ cái (reconcile_wallet_pending_balance)
-- Dùng khi /api/wallet phát hiện tổng đơn pending lớn hơn user_wallets.pending_balance
-- ============================================================================
create or replace function public.reconcile_wallet_pending_balance(
  p_user_id uuid,
  p_actor_id text default 'wallet_sync'
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_w public.user_wallets%rowtype;
  v_orders_pending bigint := 0;
  v_ref_pending bigint := 0;
  v_computed_pending bigint := 0;
  v_delta bigint := 0;
begin
  if p_user_id is null then
    raise exception 'invalid_user_id';
  end if;

  insert into public.user_wallets(user_id) values(p_user_id) on conflict(user_id) do nothing;
  select * into v_w from public.user_wallets where user_id = p_user_id for update;

  select coalesce(sum(cashback_amount), 0)
    into v_orders_pending
  from public.cashback_orders
  where user_id = p_user_id
    and status = 'pending';

  select coalesce(sum(commission_amount), 0)
    into v_ref_pending
  from public.referral_order_commissions
  where referrer_id = p_user_id
    and status = 'pending';

  v_computed_pending := coalesce(v_orders_pending, 0) + coalesce(v_ref_pending, 0);

  if v_computed_pending > coalesce(v_w.pending_balance, 0) then
    v_delta := v_computed_pending - coalesce(v_w.pending_balance, 0);

    update public.user_wallets
    set pending_balance = v_computed_pending, updated_at = now()
    where user_id = p_user_id
    returning * into v_w;

    perform public.append_wallet_ledger(
      p_user_id, 'reconciliation_sync',
      0, v_delta, 0, 0,
      'wallet_pending_sync', p_user_id::text, null,
      'system', coalesce(nullif(trim(coalesce(p_actor_id, '')), ''), 'wallet_sync'),
      'Đồng bộ số dư chờ duyệt từ đơn hàng & hoa hồng giới thiệu đang có',
      jsonb_build_object(
        'previous_pending', v_w.pending_balance - v_delta,
        'synced_pending', v_w.pending_balance,
        'orders_pending', v_orders_pending,
        'referral_pending', v_ref_pending
      )
    );

    return jsonb_build_object(
      'synced', true,
      'pending_balance', v_w.pending_balance,
      'delta_pending', v_delta
    );
  end if;

  return jsonb_build_object(
    'synced', false,
    'pending_balance', coalesce(v_w.pending_balance, 0),
    'delta_pending', 0
  );
end;
$$;

revoke all on function public.reconcile_wallet_pending_balance(uuid,text) from public, anon, authenticated;
grant execute on function public.reconcile_wallet_pending_balance(uuid,text) to service_role;

-- ============================================================================
-- 13. Nâng cấp các RPC tiền tệ hiện có để GHI SỔ CÁI NGUYÊN TỬ + TỰ MỞ KHÓA REFERRAL
-- ============================================================================

-- 13A. record_cashback_order: ghi nhận đơn + chia hoa hồng giới thiệu 5% trọn đời (từ quỹ hoàn của B) + ghi Sổ cái + kích hoạt mở khóa giới thiệu
create or replace function public.record_cashback_order(p_order jsonb)
returns jsonb language plpgsql security invoker set search_path=public, pg_catalog as $$
declare
  previous public.cashback_orders%rowtype;
  saved public.cashback_orders%rowtype;
  prev_ref_comm public.referral_order_commissions%rowtype;
  v_ref public.user_referrals%rowtype;
  v_cfg jsonb := '{}'::jsonb;
  uid uuid := (p_order->>'user_id')::uuid;
  oid text := trim(p_order->>'order_id');
  market text := p_order->>'platform';
  state text := p_order->>'status';
  commission bigint;
  v_has_explicit_cashback boolean := (p_order ? 'cashback_amount') and (p_order->>'cashback_amount' is not null);
  v_passed_cashback bigint;
  v_total_pool bigint := 0;
  v_share_pct numeric(5,2) := 5;
  v_ref_id uuid := null;
  v_referrer_id uuid := null;
  v_new_ref_comm bigint := 0;
  cashback bigint := 0;
  old_pending bigint := 0;
  old_balance bigint := 0;
  new_pending bigint := 0;
  new_balance bigint := 0;
  d_balance bigint := 0;
  d_pending bigint := 0;
  old_ref_pending bigint := 0;
  old_ref_balance bigint := 0;
  new_ref_pending bigint := 0;
  new_ref_balance bigint := 0;
  d_ref_balance bigint := 0;
  d_ref_pending bigint := 0;
  v_first_uid uuid;
  v_second_uid uuid;
  v_entry_type text;
  v_ref_entry_type text;
begin
  if oid is null or length(oid) not between 1 and 128 or uid is null
     or market is null or market not in ('Shopee','ShopeeFood','TikTok Shop','Lazada')
     or state is null or state not in ('pending','completed','rejected') then
    raise exception 'invalid_order';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(market||':'||oid,0));
  select * into previous from public.cashback_orders where order_id=oid and platform=market for update;
  if previous.id is not null and previous.user_id <> uid then raise exception 'order_owner_mismatch'; end if;
  if previous.id is null and p_order->>'commission_amount' is null then raise exception 'missing_commission'; end if;

  select * into prev_ref_comm
  from public.referral_order_commissions
  where order_id = oid and platform = market
  for update;

  commission := coalesce((p_order->>'commission_amount')::bigint, previous.commission_amount, 0);
  if commission < 0 or coalesce((p_order->>'order_value')::bigint, 0) < 0 then
    raise exception 'invalid_amount';
  end if;

  -- Tra cứu người giới thiệu A (trọn đời mọi đơn của B, trừ lượt bị thu hồi gian lận)
  if prev_ref_comm.id is not null then
    v_ref_id := prev_ref_comm.referral_id;
    v_referrer_id := prev_ref_comm.referrer_id;
    v_share_pct := prev_ref_comm.share_percent;
  else
    select * into v_ref
    from public.user_referrals
    where referee_id = uid
      and status <> 'revoked'
    limit 1;

    if v_ref.id is not null and v_ref.referrer_id <> uid then
      select settings into v_cfg from public.app_settings where id = 'referral_program';
      v_share_pct := greatest(0, least(50, coalesce((v_cfg->>'referrerCommissionSharePercent')::numeric, 5)));
      if v_share_pct > 0 then
        v_ref_id := v_ref.id;
        v_referrer_id := v_ref.referrer_id;
      end if;
    end if;
  end if;

  -- Tách quỹ hoàn của đơn giữa B (100% - share%) và A (share%)
  if state = 'rejected' then
    v_total_pool := 0;
    v_new_ref_comm := 0;
    cashback := 0;
  elsif not v_has_explicit_cashback then
    cashback := coalesce(previous.cashback_amount, 0);
    v_new_ref_comm := coalesce(prev_ref_comm.commission_amount, 0);
    v_total_pool := cashback + v_new_ref_comm;
  else
    v_passed_cashback := (p_order->>'cashback_amount')::bigint;
    if v_passed_cashback < 0 or v_passed_cashback > commission then
      raise exception 'invalid_amount';
    end if;

    -- Chống tách lặp nếu caller truyền lại đúng cashback_amount đã tách trước đó với hoa hồng không đổi
    if prev_ref_comm.id is not null
       and previous.id is not null
       and commission = previous.commission_amount
       and v_passed_cashback = previous.cashback_amount
       and prev_ref_comm.commission_amount > 0
       and prev_ref_comm.total_order_cashback = previous.cashback_amount + prev_ref_comm.commission_amount then
      cashback := previous.cashback_amount;
      v_new_ref_comm := prev_ref_comm.commission_amount;
      v_total_pool := prev_ref_comm.total_order_cashback;
    elsif v_referrer_id is not null and v_referrer_id <> uid and v_share_pct > 0 and v_passed_cashback > 0 then
      v_total_pool := v_passed_cashback;
      v_new_ref_comm := greatest(0, least(v_total_pool, round(v_total_pool::numeric * v_share_pct / 100.0)::bigint));
      cashback := v_total_pool - v_new_ref_comm;
    else
      v_total_pool := v_passed_cashback;
      v_new_ref_comm := 0;
      cashback := v_passed_cashback;
    end if;
  end if;

  if cashback < 0 or cashback > commission or v_new_ref_comm < 0 or (cashback + v_new_ref_comm) > commission then
    raise exception 'invalid_amount';
  end if;

  if previous.status='pending' then old_pending:=previous.cashback_amount;
  elsif previous.status='completed' then old_balance:=previous.cashback_amount; end if;
  if state='pending' then new_pending:=cashback;
  elsif state='completed' then new_balance:=cashback; end if;

  d_balance := new_balance - old_balance;
  d_pending := new_pending - old_pending;

  if prev_ref_comm.status='pending' then old_ref_pending:=prev_ref_comm.commission_amount;
  elsif prev_ref_comm.status='completed' then old_ref_balance:=prev_ref_comm.commission_amount; end if;
  if state='pending' then new_ref_pending:=v_new_ref_comm;
  elsif state='completed' then new_ref_balance:=v_new_ref_comm; end if;

  d_ref_balance := new_ref_balance - old_ref_balance;
  d_ref_pending := new_ref_pending - old_ref_pending;

  -- Khóa ví theo thứ tự UUID cố định để chống deadlock khi cập nhật đồng thời A và B
  if v_referrer_id is not null and (d_ref_balance <> 0 or d_ref_pending <> 0) then
    v_first_uid := least(uid, v_referrer_id);
    v_second_uid := greatest(uid, v_referrer_id);
    insert into public.user_wallets(user_id) values(v_first_uid) on conflict(user_id) do nothing;
    insert into public.user_wallets(user_id) values(v_second_uid) on conflict(user_id) do nothing;
    perform 1 from public.user_wallets where user_id = v_first_uid for update;
    perform 1 from public.user_wallets where user_id = v_second_uid for update;

    if exists(select 1 from public.user_wallets where user_id=uid and
      (balance+d_balance<0 or pending_balance+d_pending<0)) then
      raise exception 'wallet_reconciliation_required';
    end if;
    if exists(select 1 from public.user_wallets where user_id=v_referrer_id and
      (balance+d_ref_balance<0 or pending_balance+d_ref_pending<0)) then
      raise exception 'wallet_reconciliation_required';
    end if;

    update public.user_wallets
    set balance=balance+d_balance,
        pending_balance=pending_balance+d_pending,
        updated_at=now()
    where user_id=uid;

    update public.user_wallets
    set balance=balance+d_ref_balance,
        pending_balance=pending_balance+d_ref_pending,
        updated_at=now()
    where user_id=v_referrer_id;
  else
    insert into public.user_wallets(user_id) values(uid) on conflict(user_id) do nothing;
    perform 1 from public.user_wallets where user_id=uid for update;
    if exists(select 1 from public.user_wallets where user_id=uid and
      (balance+d_balance<0 or pending_balance+d_pending<0)) then
      raise exception 'wallet_reconciliation_required';
    end if;

    update public.user_wallets
    set balance=balance+d_balance,
        pending_balance=pending_balance+d_pending,
        updated_at=now()
    where user_id=uid;
  end if;

  insert into public.cashback_orders(user_id,order_id,platform,product_name,product_image,order_value,
    commission_amount,cashback_amount,cashback_rate,status,sub_id,note,ordered_at,confirmed_at)
  values(uid,oid,market,coalesce(nullif(p_order->>'product_name',''),previous.product_name,'Sản phẩm mua qua DealHoàn'),
    coalesce(p_order->>'product_image',previous.product_image),coalesce((p_order->>'order_value')::bigint,previous.order_value,0),
    commission,cashback,case when commission>0 then round(cashback::numeric/commission*100,2) else 0 end,state,
    coalesce(p_order->>'sub_id',previous.sub_id),coalesce(p_order->>'note',previous.note),
    coalesce((p_order->>'ordered_at')::timestamptz,previous.ordered_at,now()),
    case when state='completed' then coalesce(previous.confirmed_at,now()) else null end)
  on conflict(order_id,platform) do update set product_name=excluded.product_name,product_image=excluded.product_image,
    order_value=excluded.order_value,commission_amount=excluded.commission_amount,cashback_amount=excluded.cashback_amount,
    cashback_rate=excluded.cashback_rate,status=excluded.status,sub_id=excluded.sub_id,note=excluded.note,
    ordered_at=excluded.ordered_at,confirmed_at=excluded.confirmed_at,updated_at=now()
  returning * into saved;

  if v_referrer_id is not null and v_ref_id is not null and (prev_ref_comm.id is not null or v_new_ref_comm > 0) then
    insert into public.referral_order_commissions (
      referral_id, cashback_order_id, order_id, platform,
      referrer_id, referee_id, share_percent,
      total_order_cashback, commission_amount, status
    ) values (
      v_ref_id, saved.id, oid, market,
      v_referrer_id, uid, v_share_pct,
      v_total_pool, v_new_ref_comm, state
    )
    on conflict (order_id, platform) do update set
      cashback_order_id = excluded.cashback_order_id,
      total_order_cashback = excluded.total_order_cashback,
      commission_amount = excluded.commission_amount,
      status = excluded.status,
      updated_at = now();
  end if;

  -- Chỉ ghi Sổ cái khi có biến động số tiền thực sự (retry y nguyên sẽ không tạo dòng trùng)
  if d_balance <> 0 or d_pending <> 0 then
    if state = 'rejected' then
      v_entry_type := 'cashback_rejected';
    elsif previous.id is null and state = 'pending' then
      v_entry_type := 'cashback_pending';
    elsif (previous.id is null or previous.status <> 'completed') and state = 'completed' then
      v_entry_type := 'cashback_settled';
    elsif previous.status = 'completed' and state = 'pending' then
      v_entry_type := 'cashback_reverted';
    else
      v_entry_type := 'cashback_adjusted';
    end if;

    perform public.append_wallet_ledger(
      uid,
      v_entry_type,
      d_balance,
      d_pending,
      0,
      0,
      'cashback_order',
      market || ':' || oid,
      null,
      coalesce(nullif(p_order->>'actor_type', ''), 'system'),
      nullif(p_order->>'actor_id', ''),
      coalesce(saved.note, 'Cập nhật tiền hoàn đơn hàng ' || oid),
      jsonb_build_object(
        'order_id', oid,
        'platform', market,
        'previous_status', previous.status,
        'new_status', state,
        'order_value', saved.order_value,
        'commission_amount', commission,
        'cashback_amount', cashback,
        'cashback_rate', saved.cashback_rate
      )
    );
  end if;

  -- Ghi Sổ cái cho hoa hồng giới thiệu của User A
  if v_referrer_id is not null and (d_ref_balance <> 0 or d_ref_pending <> 0) then
    if state = 'rejected' then
      v_ref_entry_type := 'referral_commission_rejected';
    elsif prev_ref_comm.id is null and state = 'pending' then
      v_ref_entry_type := 'referral_commission_pending';
    elsif (prev_ref_comm.id is null or prev_ref_comm.status <> 'completed') and state = 'completed' then
      v_ref_entry_type := 'referral_commission_settled';
    elsif prev_ref_comm.status = 'completed' and state = 'pending' then
      v_ref_entry_type := 'referral_commission_reverted';
    else
      v_ref_entry_type := 'referral_commission_adjusted';
    end if;

    perform public.append_wallet_ledger(
      v_referrer_id,
      v_ref_entry_type,
      d_ref_balance,
      d_ref_pending,
      0,
      0,
      'referral_commission',
      market || ':' || oid,
      null,
      coalesce(nullif(p_order->>'actor_type', ''), 'system'),
      nullif(p_order->>'actor_id', ''),
      'Hoa hồng giới thiệu ' || trim(to_char(v_share_pct, 'FM990.##')) || '% từ đơn hàng ' || oid,
      jsonb_build_object(
        'referral_id', v_ref_id,
        'referee_id', uid,
        'order_id', oid,
        'platform', market,
        'previous_status', prev_ref_comm.status,
        'new_status', state,
        'share_percent', v_share_pct,
        'total_order_cashback', v_total_pool,
        'referral_commission_amount', v_new_ref_comm
      )
    );
  end if;

  -- Nếu đơn vừa hoàn tất (vào số dư khả dụng), kiểm tra tự động mở khóa thưởng giới thiệu của User B
  if state = 'completed' and d_balance > 0 then
    perform public.evaluate_referral_unlocks_for_user(uid);
  end if;

  return to_jsonb(saved);
end $$;

revoke all on function public.record_cashback_order(jsonb) from public, anon, authenticated;
grant execute on function public.record_cashback_order(jsonb) to service_role;

-- 13B. create_withdrawal_request: trừ ví + tạo lệnh rút + ghi Sổ cái nguyên tử
create or replace function public.create_withdrawal_request(
  p_user_id uuid,
  p_amount bigint,
  p_bank_name text,
  p_bank_account_no text,
  p_bank_account_name text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_wallet public.user_wallets%rowtype;
  v_new_req public.withdrawal_requests%rowtype;
  v_req_id uuid := gen_random_uuid();
begin
  if p_user_id is null or p_amount is null or p_amount < 10000 or p_amount > 50000000 or (p_amount % 1000 <> 0) then
    raise exception 'invalid_withdrawal_amount';
  end if;

  if p_bank_name is null or p_bank_account_no is null or p_bank_account_name is null then
    raise exception 'missing_bank_info';
  end if;

  if auth.uid() is not null and auth.uid() <> p_user_id then
    raise exception 'unauthorized_withdrawal_user';
  end if;

  select * into v_wallet
  from public.user_wallets
  where user_id = p_user_id
  for update;

  if v_wallet.user_id is null then
    raise exception 'wallet_not_found';
  end if;

  if v_wallet.balance < p_amount then
    raise exception 'insufficient_balance';
  end if;

  insert into public.withdrawal_requests (
    id, user_id, amount, bank_name, bank_account_no, bank_account_name,
    status, note, created_at, updated_at
  ) values (
    v_req_id, p_user_id, p_amount, p_bank_name, p_bank_account_no, upper(p_bank_account_name),
    'pending', 'Đang chờ đối soát & chuyển khoản qua Napas247', now(), now()
  )
  returning * into v_new_req;

  update public.user_wallets
  set
    balance = balance - p_amount,
    total_withdrawn = total_withdrawn + p_amount,
    updated_at = now()
  where user_id = p_user_id;

  perform public.append_wallet_ledger(
    p_user_id, 'withdrawal_requested',
    -p_amount, 0, 0, p_amount,
    'withdrawal_request', v_req_id::text, 'wd_req:' || v_req_id::text,
    'user', p_user_id::text,
    'Yêu cầu rút ' || p_amount::text || 'đ về ' || p_bank_name || ' (' || p_bank_account_no || ')',
    jsonb_build_object(
      'withdrawal_id', v_req_id,
      'amount', p_amount,
      'bank_name', p_bank_name,
      'bank_account_no', p_bank_account_no,
      'bank_account_name', upper(p_bank_account_name)
    )
  );

  return jsonb_build_object(
    'success', true,
    'request', row_to_json(v_new_req),
    'new_balance', v_wallet.balance - p_amount
  );
end;
$$;

revoke all on function public.create_withdrawal_request(uuid,bigint,text,text,text) from public, anon, authenticated;
grant execute on function public.create_withdrawal_request(uuid,bigint,text,text,text) to service_role;

-- 13C. process_withdrawal_decision: duyệt / từ chối lệnh rút + ghi Sổ cái nguyên tử (ghi rõ actor_id thật của Admin)
drop function if exists public.process_withdrawal_decision(uuid,text,text);
create or replace function public.process_withdrawal_decision(
  p_withdrawal_id uuid,
  p_status text,
  p_note text default null,
  p_actor_id text default 'admin'
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_req public.withdrawal_requests%rowtype;
  v_wallet public.user_wallets%rowtype;
  v_note text;
  v_actor text;
  v_withdrawn_deduct bigint := 0;
begin
  if p_withdrawal_id is null or p_status not in ('completed', 'rejected') then
    raise exception 'invalid_decision_parameters';
  end if;

  select * into v_req
  from public.withdrawal_requests
  where id = p_withdrawal_id
  for update;

  if v_req.id is null then
    raise exception 'withdrawal_not_found';
  end if;

  if v_req.status <> 'pending' then
    raise exception 'withdrawal_already_processed';
  end if;

  v_note := coalesce(
    nullif(trim(coalesce(p_note, '')), ''),
    case when p_status = 'completed' then 'Đã chuyển khoản Napas247 thành công' else 'Thông tin tài khoản ngân hàng chưa chính xác' end
  );
  v_actor := coalesce(nullif(trim(coalesce(p_actor_id, '')), ''), 'admin');

  -- Khóa ví trước khi cập nhật & ghi sổ cái
  select * into v_wallet from public.user_wallets where user_id = v_req.user_id for update;
  if v_wallet.user_id is null then
    insert into public.user_wallets(user_id) values(v_req.user_id) on conflict(user_id) do nothing;
    select * into v_wallet from public.user_wallets where user_id = v_req.user_id for update;
  end if;

  update public.withdrawal_requests
  set status = p_status, note = v_note, updated_at = now()
  where id = p_withdrawal_id;

  if p_status = 'rejected' and v_req.amount > 0 then
    -- Luôn trừ đúng số thực trừ để delta_withdrawn khớp 100% với user_wallets.total_withdrawn
    v_withdrawn_deduct := least(coalesce(v_wallet.total_withdrawn, 0), v_req.amount);

    update public.user_wallets
    set
      balance = balance + v_req.amount,
      total_withdrawn = total_withdrawn - v_withdrawn_deduct,
      updated_at = now()
    where user_id = v_req.user_id;

    perform public.append_wallet_ledger(
      v_req.user_id, 'withdrawal_rejected',
      v_req.amount, 0, 0, -v_withdrawn_deduct,
      'withdrawal_request', p_withdrawal_id::text, 'wd_dec:' || p_withdrawal_id::text,
      'admin', v_actor,
      'Từ chối lệnh rút & hoàn tiền về ví: ' || v_note,
      jsonb_build_object(
        'withdrawal_id', p_withdrawal_id,
        'amount', v_req.amount,
        'bank_name', v_req.bank_name,
        'bank_account_no', v_req.bank_account_no
      )
    );
  elsif p_status = 'completed' then
    perform public.append_wallet_ledger(
      v_req.user_id, 'withdrawal_completed',
      0, 0, 0, 0,
      'withdrawal_request', p_withdrawal_id::text, 'wd_dec:' || p_withdrawal_id::text,
      'admin', v_actor,
      case
        when nullif(trim(coalesce(p_note, '')), '') is not null
          and trim(p_note) <> 'Đã chuyển khoản Napas247 thành công'
        then 'Xác nhận đã chuyển khoản thành công ' || v_req.amount::text || 'đ (' || trim(p_note) || ')'
        else 'Xác nhận đã chuyển khoản thành công ' || v_req.amount::text || 'đ'
      end,
      jsonb_build_object(
        'withdrawal_id', p_withdrawal_id,
        'amount', v_req.amount,
        'bank_name', v_req.bank_name,
        'bank_account_no', v_req.bank_account_no
      )
    );
  end if;

  return jsonb_build_object(
    'success', true,
    'withdrawal_id', p_withdrawal_id,
    'status', p_status,
    'note', v_note
  );
end;
$$;

revoke all on function public.process_withdrawal_decision(uuid,text,text,text) from public, anon, authenticated;
grant execute on function public.process_withdrawal_decision(uuid,text,text,text) to service_role;

-- ============================================================================
-- 14. View đối soát Sổ cái vs Ví hiện tại (wallet_ledger_reconciliation)
-- ============================================================================
create or replace view public.wallet_ledger_reconciliation
with (security_invoker = true) as
select
  w.user_id,
  w.balance as wallet_balance,
  w.pending_balance as wallet_pending,
  w.locked_balance as wallet_locked,
  w.total_withdrawn as wallet_withdrawn,
  coalesce(l.sum_balance, 0)::bigint as ledger_balance,
  coalesce(l.sum_pending, 0)::bigint as ledger_pending,
  coalesce(l.sum_locked, 0)::bigint as ledger_locked,
  coalesce(l.sum_withdrawn, 0)::bigint as ledger_withdrawn,
  (w.balance - coalesce(l.sum_balance, 0))::bigint as diff_balance,
  (w.pending_balance - coalesce(l.sum_pending, 0))::bigint as diff_pending,
  (w.locked_balance - coalesce(l.sum_locked, 0))::bigint as diff_locked,
  (w.total_withdrawn - coalesce(l.sum_withdrawn, 0))::bigint as diff_withdrawn,
  coalesce(l.entry_count, 0)::bigint as ledger_entries,
  l.last_entry_at
from public.user_wallets w
left join (
  select
    user_id,
    sum(delta_balance) as sum_balance,
    sum(delta_pending) as sum_pending,
    sum(delta_locked) as sum_locked,
    sum(delta_withdrawn) as sum_withdrawn,
    count(*) as entry_count,
    max(created_at) as last_entry_at
  from public.wallet_ledger
  group by user_id
) l on l.user_id = w.user_id;

revoke all on public.wallet_ledger_reconciliation from public, anon, authenticated;
grant select on public.wallet_ledger_reconciliation to service_role;

notify pgrst, 'reload schema';

commit;

-- >>> SOURCE: supabase/schema-live-vouchers.sql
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

-- >>> SOURCE: supabase/schema-weekly-balance-reminder.sql
-- DealHoàn: Job tự động gửi email nhắc rút tiền lúc 09:00 sáng Thứ 7 hàng tuần (giờ VN)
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
    'dealhoan-weekly-balance-reminder'
  ) loop
    perform cron.unschedule(j.jobid);
  end loop;
end $$;

-- 5. Lập lịch chạy cố định 09:00 sáng Thứ 7 hàng tuần theo giờ Việt Nam (UTC+7)
-- 09:00 Thứ 7 UTC+7 = 02:00 Thứ 7 UTC -> biểu thức cron UTC: '0 2 * * 6' (6 = Thứ 7)
select cron.schedule(
  'dealhoan-weekly-balance-reminder',
  '0 2 * * 6',
  $job$select dealhoan_private.invoke_weekly_balance_reminder();$job$
);

commit;

-- >>> SOURCE: supabase/schema-cron.sql
-- DealHoàn: Cấu hình tự động đồng bộ đơn hàng (Cron Job) trên Supabase Database
-- Chạy migration này tại: Supabase Dashboard -> SQL Editor -> New query -> Run

begin;

-- 1. Kích hoạt tiện ích mở rộng pg_cron và pg_net
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- 2. Tạo schema riêng tư lưu cấu hình cron nội bộ
create schema if not exists dealhoan_private;
revoke all on schema dealhoan_private from public, anon, authenticated;

-- Bảng lưu secret dự phòng khi môi trường chưa cấu hình Supabase Vault
create table if not exists dealhoan_private.cron_config (
  id text primary key default 'current',
  secret text not null,
  updated_at timestamptz not null default now()
);

-- Khởi tạo secret mặc định nếu chưa có
insert into dealhoan_private.cron_config(id, secret)
values('current', 'dealhoan_cron_secret_auto_sync_32chars_key')
on conflict(id) do nothing;

-- 3. Hàm kích hoạt API đồng bộ sang máy chủ DealHoàn Vercel
create or replace function dealhoan_private.invoke_sync(endpoint text)
returns bigint language plpgsql security invoker
set search_path = pg_catalog
as $$
declare
  token text := null;
begin
  if endpoint not in ('sync-deals', 'sync-orders') or endpoint is null then
    raise exception 'Unsupported sync endpoint';
  end if;

  -- Thử lấy secret bảo mật từ Supabase Vault nếu đã cấu hình
  begin
    select decrypted_secret into token from vault.decrypted_secrets
    where name = 'dealhoan_cron_secret' and length(trim(decrypted_secret)) >= 8
    limit 1;
  exception when others then
    token := null;
  end;

  -- Dự phòng lấy từ bảng dealhoan_private.cron_config
  if token is null or length(trim(token)) = 0 then
    select secret into token from dealhoan_private.cron_config where id = 'current' limit 1;
  end if;

  if token is null or length(trim(token)) = 0 then
    token := 'dealhoan_cron_secret_auto_sync_32chars_key';
  end if;

  -- Thực hiện HTTP POST sang Vercel handler
  return net.http_post(
    url := 'https://www.dealhoan.com/api/cron/' || endpoint,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || trim(token)
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
end;
$$;
revoke all on function dealhoan_private.invoke_sync(text) from public, anon, authenticated;

-- 4. Hủy các cron job cũ nếu đã tồn tại để tránh xung đột
do $$
declare j record;
begin
  for j in select jobid from cron.job where jobname in (
    'sync-shopee-orders-every-15-mins',
    'dealhoan-sync-deals',
    'dealhoan-sync-orders'
  ) loop
    perform cron.unschedule(j.jobid);
  end loop;
end $$;

-- 5. Lập lịch tự động chạy ngầm (tối ưu băng thông Supabase):
-- • dealhoan-sync-orders: Mỗi 30 phút chạy 1 lần
-- • dealhoan-sync-deals: Mỗi 6 tiếng chạy 1 lần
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

commit;

-- >>> SOURCE: flash_sale_cache (auto-added)
begin;
create table if not exists public.flash_sale_cache (
  id text primary key,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.flash_sale_cache enable row level security;
drop policy if exists "flash_sale_cache_public_read" on public.flash_sale_cache;
create policy "flash_sale_cache_public_read" on public.flash_sale_cache for select using (true);
grant select on public.flash_sale_cache to anon, authenticated;
grant all on public.flash_sale_cache to service_role;

-- Explicit grants for service_role & authenticated on all public tables/views/sequences
grant usage on schema public to anon, authenticated, service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant all on all functions in schema public to service_role;

revoke all on public.user_wallets from anon, authenticated;
grant select, insert on public.user_wallets to authenticated;
grant update (bank_name, bank_account_no, bank_account_name, updated_at)
  on public.user_wallets to authenticated;
grant all on public.user_wallets to service_role;

revoke all on public.withdrawal_requests from anon, authenticated;
grant select, insert on public.withdrawal_requests to authenticated;
grant all on public.withdrawal_requests to service_role;

revoke all on public.live_voucher_feed from anon, authenticated;
grant select on public.live_voucher_feed to anon, authenticated;
grant all on public.live_voucher_feed to service_role;

revoke all on public.weekly_balance_notifications from public, anon, authenticated;
grant all on public.weekly_balance_notifications to service_role;

notify pgrst, 'reload schema';
commit;
