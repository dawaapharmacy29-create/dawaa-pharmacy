-- «رجع للشغل»: bring back someone who left, in one tap from بصمات د وائل, and let the general manager approve
-- his own lifecycle requests (he is the only top manager now).
--
-- Root cause (د احمد حافظ, 1/12/2026): he was marked active again by hand while an approved «ترك عمل» (30/10) was
-- still the latest lifecycle change, so hr_apply_due_staff_lifecycle_v2 archived him again; his punches since were
-- dropped because dawaa_promote_biometric_attendance_v1 only links punches to active staff.
--
-- 1) hr_staff_lifecycle_change_v2: the general manager may approve a request he made himself.
-- 2) dawaa_promote_biometric_log_v1(log): the body of the insert trigger, callable for a punch that was dropped.
--    The trigger now calls it, so there is one copy of the linking rules.
-- 3) dr_wael_return_to_work_v1(staff, from, open_login, note): an approved «active» change from that day (so the
--    hourly lifecycle job keeps him active), pending requests cancelled, dropped punches from that day linked,
--    days from that day that «ترك عمل» closed handed back to the attendance engine, and login opened if asked.
-- 4) dr_wael_recent_end_employments_v1: a decision someone came back from leaves the list; each row says whether
--    «رجع للشغل» is available.

-- 1) -------------------------------------------------------------------------------------------------------------
create or replace function public.hr_staff_lifecycle_change_v2(p_action text, p_staff_id uuid DEFAULT NULL::uuid, p_change_id uuid DEFAULT NULL::uuid, p_payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  v_actor public.staff_accounts%rowtype;
  v_staff public.staff%rowtype;
  v_row public.hr_staff_lifecycle_changes_v2%rowtype;
  v_action text:=lower(trim(coalesce(p_action,'')));
  v_effective date;
  v_last date;
  v_target text;
  v_kind text;
  v_reason text;
  v_note text;
  v_id uuid;
begin
  select * into v_actor
  from public.staff_accounts
  where id=public.dawaa_current_staff_account_id_strict()
    and coalesce(active,false)=true
    and coalesce(can_login,false)=true;

  if not found or coalesce(v_actor.role,'') not in ('general_manager','admin','executive_manager','branches_manager') then
    raise exception 'not_authorized_for_staff_lifecycle_change' using errcode='42501';
  end if;

  if v_action='list_pending' then
    return coalesce((
      select jsonb_agg(to_jsonb(x) order by x.requested_at)
      from (
        select c.id,c.staff_id,s.name staff_name,s.branch,s.role,c.effective_from,c.target_state,c.last_working_date,
          c.separation_kind,c.reason,c.state,c.requested_at,coalesce(req.name,req.username) requested_by_name
        from public.hr_staff_lifecycle_changes_v2 c
        join public.staff s on s.id=c.staff_id
        left join public.staff_accounts req on req.id=c.requested_by
        where c.state='pending'
        order by c.requested_at
        limit 200
      ) x
    ),'[]'::jsonb);
  end if;

  if v_action='request' then
    select * into v_staff from public.staff where id=p_staff_id;
    if not found then raise exception 'staff_not_found' using errcode='22023'; end if;

    v_effective:=nullif(p_payload->>'effective_from','')::date;
    v_target:=lower(trim(coalesce(p_payload->>'target_state','')));
    v_last:=nullif(p_payload->>'last_working_date','')::date;
    v_kind:=nullif(lower(trim(coalesce(p_payload->>'separation_kind',''))),'');
    v_reason:=nullif(trim(coalesce(p_payload->>'reason','')),'');

    if v_effective is null or v_target not in ('active','leaving','archived') or length(coalesce(v_reason,''))<3 then
      raise exception 'invalid_staff_lifecycle_request' using errcode='22023';
    end if;
    if v_target='leaving' and (v_last is null or v_last<v_effective) then
      raise exception 'leaving_requires_valid_last_working_date' using errcode='22023';
    end if;
    if v_target in ('leaving','archived') and v_kind is null then
      raise exception 'separation_kind_required' using errcode='22023';
    end if;
    if v_kind is not null and v_kind not in ('resignation','termination','contract_end','retirement','transfer_out','other') then
      raise exception 'invalid_separation_kind' using errcode='22023';
    end if;
    if exists(select 1 from public.hr_staff_lifecycle_changes_v2 c where c.staff_id=p_staff_id and c.state='pending') then
      raise exception 'pending_staff_lifecycle_change_already_exists' using errcode='23505';
    end if;

    insert into public.hr_staff_lifecycle_changes_v2(
      staff_id,effective_from,target_state,last_working_date,separation_kind,reason,state,requested_by,
      previous_staff_status,previous_active,previous_is_active,previous_visible_in_schedule
    )
    values(
      p_staff_id,v_effective,v_target,v_last,v_kind,v_reason,'pending',v_actor.id,
      v_staff.status,v_staff.active,v_staff.is_active,v_staff.visible_in_schedule
    )
    returning id into v_id;

    return jsonb_build_object('success',true,'id',v_id,'state','pending');
  end if;

  if v_action='cancel' then
    select * into v_row from public.hr_staff_lifecycle_changes_v2 where id=p_change_id for update;
    if not found or v_row.state<>'pending' then
      raise exception 'staff_lifecycle_change_not_found_or_closed' using errcode='22023';
    end if;
    if v_row.requested_by<>v_actor.id and coalesce(v_actor.role,'') not in ('general_manager','executive_manager') then
      raise exception 'not_authorized_to_cancel_staff_lifecycle_change' using errcode='42501';
    end if;
    update public.hr_staff_lifecycle_changes_v2
    set state='cancelled',decided_by=v_actor.id,decided_at=now(),
        decision_note=nullif(trim(coalesce(p_payload->>'note','')),'')
    where id=v_row.id;
    return jsonb_build_object('success',true,'id',v_row.id,'state','cancelled');
  end if;

  if v_action not in ('approve','reject') then
    raise exception 'invalid_staff_lifecycle_action' using errcode='22023';
  end if;

  if coalesce(v_actor.role,'') not in ('general_manager','executive_manager') then
    raise exception 'staff_lifecycle_decision_requires_top_management' using errcode='42501';
  end if;

  select * into v_row
  from public.hr_staff_lifecycle_changes_v2
  where id=p_change_id
  for update;

  if not found or v_row.state<>'pending' then
    raise exception 'staff_lifecycle_change_not_found_or_closed' using errcode='22023';
  end if;

  -- The general manager decides alone (owner decision 4/12/2026); anyone else needs a second top manager.
  if v_row.requested_by=v_actor.id and v_actor.role<>'general_manager' then
    raise exception 'staff_lifecycle_requester_cannot_approve_own_request' using errcode='42501';
  end if;

  v_note:=nullif(trim(coalesce(p_payload->>'note','')),'');
  if v_action='reject' and v_note is null then
    raise exception 'staff_lifecycle_rejection_reason_required' using errcode='22023';
  end if;

  update public.hr_staff_lifecycle_changes_v2
  set state=case when v_action='approve' then 'approved' else 'rejected' end,
      decided_by=v_actor.id,
      decided_at=now(),
      decision_note=v_note
  where id=v_row.id
  returning * into v_row;

  if v_action='approve' then
    perform public.hr_apply_due_staff_lifecycle_v2(v_row.staff_id);
  end if;

  return jsonb_build_object(
    'success',true,
    'id',v_row.id,
    'state',case when v_action='approve' then 'approved' else 'rejected' end,
    'effective_from',v_row.effective_from,
    'target_state',v_row.target_state
  );
end;
$function$;

-- 2) -------------------------------------------------------------------------------------------------------------
create or replace function public.dawaa_promote_biometric_log_v1(p_log public.biometric_attendance_logs)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  v_map record;
  v_staff public.staff%rowtype;
  v_account public.staff_accounts%rowtype;
  v_raw_type text;
  v_effective timestamptz:=public.dawaa_fingerprint_effective_time_v1(p_log.provider,p_log.raw_payload,p_log.punch_time);
  v_decision jsonb;
  v_semantic_type text;
  v_decision_name text;
  v_conf numeric;
  v_reason text;
  v_status text;
  v_rejection text;
begin
  if p_log.staff_id is not null then
    select * into v_staff
    from public.staff s
    where s.id=p_log.staff_id and coalesce(s.active,false)=true
    limit 1;
  end if;

  if v_staff.id is null and nullif(trim(p_log.biometric_user_id),'') is not null then
    select m.staff_id,m.staff_account_id into v_map
    from public.biometric_staff_mapping m
    where m.active=true
      and m.provider=p_log.provider
      and m.biometric_user_id=p_log.biometric_user_id
      and (m.device_id=coalesce(p_log.device_id::text,'*') or m.device_id='*')
    order by (m.device_id=coalesce(p_log.device_id::text,'*')) desc,m.updated_at desc
    limit 1;

    if v_map.staff_id is not null then
      select * into v_staff
      from public.staff s
      where s.id=v_map.staff_id and coalesce(s.active,false)=true
      limit 1;
    end if;

    if v_staff.id is null and v_map.staff_account_id is not null then
      select * into v_account from public.staff_accounts a where a.id=v_map.staff_account_id limit 1;
      if trim(coalesce(v_account.staff_id,'')) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
        select * into v_staff from public.staff s
        where s.id=trim(v_account.staff_id)::uuid and coalesce(s.active,false)=true
        limit 1;
      end if;
    end if;
  end if;

  if v_staff.id is null then return false; end if;

  update public.biometric_attendance_logs
  set staff_id=v_staff.id,
      staff_name_snapshot=coalesce(nullif(staff_name_snapshot,''),v_staff.name),
      punch_time=v_effective,
      branch=public.dawaa_biometric_source_branch_v1(raw_payload,branch)
  where id=p_log.id;

  v_raw_type:=case lower(trim(coalesce(p_log.punch_type,'')))
    when 'check_in' then 'check_in' when 'in' then 'check_in'
    when 'check_out' then 'check_out' when 'out' then 'check_out'
    else null end;

  v_decision:=public.dawaa_biometric_semantic_decision_v1(v_staff.id,v_effective,v_raw_type,p_log.id);
  v_semantic_type:=nullif(v_decision->>'semantic_type','');
  v_decision_name:=coalesce(nullif(v_decision->>'decision',''),'review');
  v_conf:=nullif(v_decision->>'confidence','')::numeric;
  v_reason:=v_decision->>'reason';

  insert into public.biometric_semantic_decisions(
    biometric_log_id,staff_id,raw_type,semantic_type,decision,confidence,reason,
    schedule_date,scheduled_start_at,scheduled_end_at,duplicate_of_log_id,updated_at
  ) values(
    p_log.id,v_staff.id,v_raw_type,v_semantic_type,v_decision_name,v_conf,v_reason,
    nullif(v_decision->>'schedule_date','')::date,
    nullif(v_decision->>'scheduled_start_at','')::timestamptz,
    nullif(v_decision->>'scheduled_end_at','')::timestamptz,
    nullif(v_decision->>'duplicate_of_log_id','')::uuid,
    now()
  )
  on conflict (biometric_log_id) do update set
    staff_id=excluded.staff_id,
    raw_type=excluded.raw_type,
    semantic_type=excluded.semantic_type,
    decision=excluded.decision,
    confidence=excluded.confidence,
    reason=excluded.reason,
    schedule_date=excluded.schedule_date,
    scheduled_start_at=excluded.scheduled_start_at,
    scheduled_end_at=excluded.scheduled_end_at,
    duplicate_of_log_id=excluded.duplicate_of_log_id,
    updated_at=now();

  if v_decision_name='duplicate' then
    v_status:='rejected';
    v_rejection:='بصمة تأكيد مكررة خلال دقيقتين — محفوظة كسجل خام ولا تُحسب في الحضور';
  elsif v_decision_name in ('review','manual_review')
     or v_semantic_type is null
     or coalesce(v_conf,0)<0.75 then
    v_status:='manual_review';
    v_rejection:='البصمة تحتاج مراجعة ذكية قبل الاحتساب — '||coalesce(v_reason,'سبب غير محدد');
  else
    v_status:='accepted';
    v_rejection:=null;
  end if;

  insert into public.staff_attendance_logs(
    staff_id,staff_name,role,branch_name,attendance_type,recorded_at,shift_date,
    biometric_verified,biometric_method,device_id,status,rejection_reason,biometric_source_log_id
  ) values(
    v_staff.id,v_staff.name,v_staff.role,v_staff.branch,
    coalesce(v_semantic_type,v_raw_type,'check_in'),
    v_effective,
    coalesce(nullif(v_decision->>'schedule_date','')::date,(v_effective at time zone 'Africa/Cairo')::date),
    true,'fingerprint_terminal',p_log.device_id::text,v_status,v_rejection,p_log.id
  )
  on conflict (biometric_source_log_id) where biometric_source_log_id is not null
  do update set
    staff_id=excluded.staff_id,
    attendance_type=excluded.attendance_type,
    recorded_at=excluded.recorded_at,
    shift_date=excluded.shift_date,
    status=excluded.status,
    rejection_reason=excluded.rejection_reason,
    staff_name=excluded.staff_name,
    role=excluded.role,
    branch_name=excluded.branch_name,
    updated_at=now();

  return true;
end;
$function$;

revoke all on function public.dawaa_promote_biometric_log_v1(public.biometric_attendance_logs) from public, anon, authenticated;

create or replace function public.dawaa_promote_biometric_attendance_v1()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
begin
  perform public.dawaa_promote_biometric_log_v1(new);
  return null;
end;
$function$;

-- 3) -------------------------------------------------------------------------------------------------------------
create or replace function public.dr_wael_return_to_work_v1(
  p_staff_id uuid, p_from date, p_open_login boolean default true, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_catalog'
as $function$
declare
  v_actor uuid := public.dr_wael_fingerprints_actor_v1();
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  v_staff public.staff%rowtype;
  v_reason text;
  v_change uuid;
  v_cancelled int := 0;
  v_reopened int := 0;
  v_linked int := 0;
  v_logins int := 0;
  v_log public.biometric_attendance_logs%rowtype;
  v_day date;
begin
  if p_staff_id is null or p_from is null or p_from > v_today or p_from < v_today - 60 then
    raise exception 'invalid_return_day' using errcode = '22023';
  end if;
  select * into v_staff from public.staff s
  where s.id = p_staff_id and s.branch in ('فرع شكري', 'فرع الشامي', 'المخزن') for update;
  if not found then
    raise exception 'staff_not_in_scope' using errcode = '22023';
  end if;

  -- A return on the same day again (a second tap) changes nothing.
  select c.id into v_change from public.hr_staff_lifecycle_changes_v2 c
  where c.staff_id = p_staff_id and c.state = 'approved' and c.target_state = 'active' and c.effective_from = p_from
  order by c.created_at desc limit 1;
  if found and coalesce(v_staff.active, false) then
    return jsonb_build_object('success', true, 'already', true, 'change_id', v_change, 'from', p_from);
  end if;

  if exists (select 1 from public.hr_staff_lifecycle_changes_v2 c
             where c.staff_id = p_staff_id and c.state = 'approved' and c.effective_from > p_from) then
    raise exception 'later_lifecycle_change_exists' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.payroll_finalized_snapshots_v2 f
    where f.staff_id = p_staff_id
      and f.month_cycle = (select b.month_cycle from public.dawaa_pay_cycle_bounds_v1(p_from) b)
  ) then
    raise exception 'payroll_finalized' using errcode = '55000';
  end if;

  v_reason := left(concat_ws(' — ', 'رجع للشغل من بصمات د وائل', nullif(trim(p_note), '')), 1000);

  update public.hr_staff_lifecycle_changes_v2
  set state = 'cancelled', decided_by = v_actor, decided_at = now(),
      decision_note = 'اتلغى — رجع للشغل مباشر من بصمات د وائل'
  where staff_id = p_staff_id and state = 'pending';
  get diagnostics v_cancelled = row_count;

  -- projection_applied_at is stamped up front, as in dr_wael_end_employment_v1: hr_apply_due_staff_lifecycle_v2
  -- then only updates staff, and skips add_staff_employment_event_v1 (the hourly job has no session).
  insert into public.hr_staff_lifecycle_changes_v2(
    staff_id, effective_from, target_state, reason, state,
    requested_by, requested_at, decided_by, decided_at, decision_note, projection_applied_at,
    previous_staff_status, previous_active, previous_is_active, previous_visible_in_schedule)
  values (
    p_staff_id, p_from, 'active', v_reason, 'approved',
    v_actor, now(), v_actor, now(), 'رجع للشغل بضغطة واحدة من بصمات د وائل', now(),
    v_staff.status, v_staff.active, v_staff.is_active, v_staff.visible_in_schedule)
  returning id into v_change;

  perform public.hr_apply_due_staff_lifecycle_v2(p_staff_id);

  if p_open_login then
    update public.staff_accounts sa
    set active = true, can_login = true, updated_at = now()
    where trim(coalesce(sa.staff_id, '')) = p_staff_id::text
      and (sa.active is not true or sa.can_login is not true);
    get diagnostics v_logins = row_count;
  end if;

  -- Punches since the return day that were dropped while he was not active.
  for v_log in
    select b.* from public.biometric_attendance_logs b
    where b.staff_id is null
      and b.punch_time >= (p_from::timestamp at time zone 'Africa/Cairo')
      and exists (select 1 from public.biometric_staff_mapping m
                  where m.active and m.staff_id = p_staff_id
                    and m.provider = b.provider and m.biometric_user_id = b.biometric_user_id)
    order by b.punch_time
  loop
    if public.dawaa_promote_biometric_log_v1(v_log) then
      v_linked := v_linked + 1;
    end if;
  end loop;

  -- Days from the return day that «ترك عمل» closed go back to the attendance engine.
  update public.attendance_daily_summary a
  set approved_by = 'system:return_to_work', approved_by_name = 'رجع للشغل — بصمات د وائل',
      approval_note = 'رجع للشغل من ' || to_char(p_from, 'DD/MM/YYYY') || '؛ اليوم بيتحسب من جديد.',
      updated_at = now()
  where a.staff_id = p_staff_id and a.attendance_date >= p_from
    and a.resolution_status = 'employment_ended';
  get diagnostics v_reopened = row_count;

  for v_day in select d::date from generate_series(p_from, v_today, interval '1 day') d loop
    perform public.dawaa_mark_attendance_dirty_v1(p_staff_id, v_day, 'return_to_work');
  end loop;

  insert into public.dr_wael_change_log_v1(kind, staff_id, payload, actor_id)
  values ('return_to_work', p_staff_id, jsonb_build_object('change_id', v_change, 'from', p_from,
    'note', p_note, 'cancelled_pending', v_cancelled, 'punches_linked', v_linked, 'days_reopened', v_reopened,
    'logins_opened', v_logins, 'previous_status', v_staff.status), v_actor);

  return jsonb_build_object(
    'success', true, 'change_id', v_change, 'from', p_from,
    'punches_linked', v_linked, 'days_reopened', v_reopened, 'logins_opened', v_logins,
    'has_login', exists (select 1 from public.staff_accounts sa
                         where trim(coalesce(sa.staff_id, '')) = p_staff_id::text
                           and sa.active is true and sa.can_login is true),
    'has_schedule', exists (select 1 from public.shift_schedules ss
                            where ss.staff_id = p_staff_id
                              and (ss.effective_to is null or ss.effective_to >= v_today)));
end;
$function$;

-- 4) -------------------------------------------------------------------------------------------------------------
create or replace function public.dr_wael_recent_end_employments_v1()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_catalog'
as $function$
declare
  v_actor uuid := public.dr_wael_fingerprints_actor_v1();
begin
  return coalesce((
    select jsonb_agg(x.row order by x.at desc)
    from (
      select c.created_at as at,
        public.dr_wael_end_employment_left_v1(c.staff_id, c.last_working_date) || jsonb_build_object(
          'change_id', c.id,
          'staff_id', c.staff_id,
          'name', s.name,
          'branch', s.branch,
          'last_day', c.last_working_date,
          'kind', c.separation_kind,
          'decided_at', c.created_at,
          -- A repeat of the same decision was logged apart, before 20261108120000.
          'days_closed', (
            select coalesce(sum((l.payload->>'days_closed')::int), 0)
            from public.dr_wael_change_log_v1 l
            where l.kind = 'end_employment' and l.staff_id = c.staff_id
              and l.payload->>'last_day' = c.last_working_date::text
          ),
          'can_undo', c.created_at >= now() - interval '30 days' and exists (
            select 1 from public.dr_wael_change_log_v1 l
            where l.kind = 'end_employment' and l.staff_id = c.staff_id
              and l.payload->>'change_id' = c.id::text and l.payload ? 'closed_days'
          ),
          'can_return', c.last_working_date < (now() at time zone 'Africa/Cairo')::date) as row
      from public.hr_staff_lifecycle_changes_v2 c
      join public.staff s on s.id = c.staff_id
      where c.state = 'approved' and c.target_state = 'leaving'
        and c.last_working_date is not null
        and c.created_at >= now() - interval '45 days'
        -- Someone who came back is no longer «ترك عمل».
        and not exists (select 1 from public.hr_staff_lifecycle_changes_v2 r
                        where r.staff_id = c.staff_id and r.state = 'approved' and r.target_state = 'active'
                          and r.effective_from > c.effective_from)
    ) x
  ), '[]'::jsonb);
end;
$function$;

revoke all on function public.dr_wael_return_to_work_v1(uuid, date, boolean, text) from public;
grant execute on function public.dr_wael_return_to_work_v1(uuid, date, boolean, text) to anon, authenticated;
revoke all on function public.dr_wael_recent_end_employments_v1() from public;
grant execute on function public.dr_wael_recent_end_employments_v1() to anon, authenticated;
