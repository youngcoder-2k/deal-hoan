-- ============================================================================
-- DealHoàn Referral v2 Migration (hoanngay.vn model):
-- 1. User A receives 5% lifetime commission deducted from User B's order cashback pool
--    (e.g. after 11% tax/fee & 88% user pool -> A gets 5% of pool, B gets 95% of pool; DealHoàn keeps 12% intact).
-- 2. User B receives 20,000đ locked welcome bonus, unlocked automatically when B alone reaches 100,000đ
--    qualifying cashback (available + withdrawn from real shopping orders) within 90 days.
-- 3. Idempotently upgrades existing active locked referrals & app_settings with full balanced ledger audit.
-- ============================================================================

-- 1. Table tracking lifetime referrer commission split per referee order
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
  using ((select auth.uid()) = referrer_id or (select auth.uid()) = referee_id);

-- 2. Expand wallet_ledger entry_type constraint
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

-- 3. Update compute_user_qualifying_cashback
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

-- 4. Update reconcile_wallet_pending_balance to include pending referral commissions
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

-- 5. Update register_user_referral defaults to v2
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

  if exists (select 1 from public.user_referrals where referee_id = v_referee_id) then
    return jsonb_build_object('success', false, 'code', 'already_referred', 'error', 'Tài khoản này đã được gắn mã giới thiệu trước đó.');
  end if;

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
      if v_ip_hash <> '' and exists (
        select 1 from public.user_device_signals
        where user_id = v_referrer_id
          and fingerprint_hash = v_fp_hash
          and ip_hash = v_ip_hash
      ) then
        return jsonb_build_object('success', false, 'code', 'same_device_fingerprint_detected', 'error', 'Phát hiện cùng trình duyệt/thiết bị với người giới thiệu — không thể nhận thưởng tự giới thiệu.');
      end if;

      if v_ip_hash <> '' and exists (
        select 1 from public.user_referrals
        where referee_fingerprint_hash = v_fp_hash
          and signup_ip_hash = v_ip_hash
          and referee_id <> v_referee_id
      ) then
        return jsonb_build_object('success', false, 'code', 'fingerprint_already_claimed_referral', 'error', 'Thiết bị này đã từng nhận thưởng giới thiệu trước đó.');
      end if;

      if exists (
        select 1 from public.user_device_signals
        where user_id = v_referrer_id
          and fingerprint_hash = v_fp_hash
      ) or exists (
        select 1 from public.user_referrals
        where referee_fingerprint_hash = v_fp_hash
          and referee_id <> v_referee_id
      ) then
        v_fraud_status := 'flagged';
        if not (v_fraud_reasons ? 'same_browser_fingerprint') then
          v_fraud_reasons := v_fraud_reasons || jsonb_build_array('same_browser_fingerprint');
        end if;
      end if;
    end if;

    if exists (
      select 1
      from public.user_device_signals sb
      join public.user_device_signals sa
        on (
          sb.device_id = sa.device_id
          or (
            sb.fingerprint_hash is not null and sb.fingerprint_hash <> ''
            and sb.fingerprint_hash = sa.fingerprint_hash
            and sb.ip_hash is not null and sb.ip_hash <> ''
            and sb.ip_hash = sa.ip_hash
          )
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
          or (
            r_prev.referee_fingerprint_hash is not null and sb.fingerprint_hash is not null and sb.fingerprint_hash <> ''
            and r_prev.referee_fingerprint_hash = sb.fingerprint_hash
            and r_prev.signup_ip_hash is not null and sb.ip_hash is not null and sb.ip_hash <> ''
            and r_prev.signup_ip_hash = sb.ip_hash
          )
        )
      where sb.user_id = v_referee_id
        and r_prev.referee_id <> v_referee_id
    ) then
      return jsonb_build_object('success', false, 'code', 'device_already_claimed_referral', 'error', 'Thiết bị này đã từng nhận thưởng giới thiệu cho một tài khoản khác.');
    end if;

    if exists (
      select 1
      from public.user_device_signals sx
      where sx.user_id <> v_referee_id
        and sx.user_id <> v_referrer_id
        and (
          (v_device_id <> '' and sx.device_id = v_device_id)
          or (v_fp_hash <> '' and v_ip_hash <> '' and sx.fingerprint_hash = v_fp_hash and sx.ip_hash = v_ip_hash)
        )
    ) then
      v_fraud_status := 'flagged';
      if not (v_fraud_reasons ? 'device_used_by_other_account') then
        v_fraud_reasons := v_fraud_reasons || jsonb_build_array('device_used_by_other_account');
      end if;
    end if;
  end if;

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

-- 6. Atomic record_cashback_order with lifetime 5% split from B's pool to A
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
        'total_order_cashback', v_total_pool,
        'referral_commission_amount', v_new_ref_comm,
        'cashback_rate', saved.cashback_rate
      )
    );
  end if;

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

  if state = 'completed' and d_balance > 0 then
    perform public.evaluate_referral_unlocks_for_user(uid);
  end if;

  return to_jsonb(saved);
end $$;

revoke all on function public.record_cashback_order(jsonb) from public, anon, authenticated;
grant execute on function public.record_cashback_order(jsonb) to service_role;

-- 7. Update referral_program app_settings to v2 model (preserving anti-fraud flags)
insert into public.app_settings (id, settings, updated_by, updated_at)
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
  'referral_v2_migration',
  now()
)
on conflict (id) do update set
  settings = coalesce(public.app_settings.settings, '{}'::jsonb) || jsonb_build_object(
    'referrerCommissionSharePercent', 5,
    'referrerReward', 0,
    'refereeReward', 20000,
    'referrerMinQualifyingCashback', 0,
    'refereeMinQualifyingCashback', 100000,
    'expiryDays', 90
  ),
  updated_by = 'referral_v2_migration',
  updated_at = now();

-- 8. Idempotently migrate existing active locked referrals from old (10k/10k, 50k/50k) to v2 (0/20k, 0/100k)
do $$
declare
  v_ref public.user_referrals%rowtype;
  v_first_uid uuid;
  v_second_uid uuid;
  v_a_locked bigint;
  v_a_deduct bigint;
  v_b_delta bigint;
begin
  for v_ref in
    select *
    from public.user_referrals
    where status in ('locked', 'review_pending')
      and (
        referrer_reward > 0
        or referee_reward <> 20000
        or referrer_min_qualifying <> 0
        or referee_min_qualifying <> 100000
      )
    for update
  loop
    v_first_uid := least(v_ref.referrer_id, v_ref.referee_id);
    v_second_uid := greatest(v_ref.referrer_id, v_ref.referee_id);
    insert into public.user_wallets(user_id) values(v_first_uid) on conflict(user_id) do nothing;
    insert into public.user_wallets(user_id) values(v_second_uid) on conflict(user_id) do nothing;
    perform 1 from public.user_wallets where user_id = v_first_uid for update;
    perform 1 from public.user_wallets where user_id = v_second_uid for update;

    -- Remove legacy fixed locked reward from referrer A (A now earns 5% lifetime on B's orders)
    if v_ref.referrer_reward > 0 then
      select coalesce(locked_balance, 0) into v_a_locked
      from public.user_wallets
      where user_id = v_ref.referrer_id;

      v_a_deduct := least(v_a_locked, v_ref.referrer_reward);
      if v_a_deduct > 0 then
        update public.user_wallets
        set locked_balance = locked_balance - v_a_deduct, updated_at = now()
        where user_id = v_ref.referrer_id;

        perform public.append_wallet_ledger(
          v_ref.referrer_id, 'admin_adjustment',
          0, 0, -v_a_deduct, 0,
          'referral', v_ref.id::text, 'ref_v2_migrate:' || v_ref.id::text || ':referrer',
          'system', 'referral_v2_migration',
          'Chuyển đổi cơ chế giới thiệu mới (A nhận 5% trọn đời tiền hoàn đơn bạn bè)',
          jsonb_build_object(
            'role', 'referrer',
            'old_referrer_reward', v_ref.referrer_reward,
            'new_referrer_reward', 0,
            'new_share_percent', 5
          )
        );
      end if;
    end if;

    -- Top up referee B's locked welcome bonus to 20,000đ
    v_b_delta := 20000 - coalesce(v_ref.referee_reward, 0);
    if v_b_delta <> 0 then
      update public.user_wallets
      set locked_balance = greatest(0, locked_balance + v_b_delta), updated_at = now()
      where user_id = v_ref.referee_id;

      perform public.append_wallet_ledger(
        v_ref.referee_id,
        case when v_b_delta > 0 then 'referral_locked' else 'admin_adjustment' end,
        0, 0, v_b_delta, 0,
        'referral', v_ref.id::text, 'ref_v2_migrate:' || v_ref.id::text || ':referee',
        'system', 'referral_v2_migration',
        'Nâng thưởng chào mừng giới thiệu lên 20.000đ (mở khóa khi tích lũy đủ 100.000đ)',
        jsonb_build_object(
          'role', 'referee',
          'old_referee_reward', v_ref.referee_reward,
          'new_referee_reward', 20000,
          'new_min_qualifying', 100000
        )
      );
    end if;

    update public.user_referrals
    set
      referrer_reward = 0,
      referee_reward = 20000,
      referrer_min_qualifying = 0,
      referee_min_qualifying = 100000,
      updated_at = now()
    where id = v_ref.id;
  end loop;
end $$;
