-- Fix: Tránh chặn oan người dùng iPhone/iOS Safari trùng browser fingerprint khi khác Device ID và khác IP
-- Chạy file này trong Supabase Dashboard -> SQL Editor -> New query (idempotent, an toàn chạy nhiều lần).

begin;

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

commit;
