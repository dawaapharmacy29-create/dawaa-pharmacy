-- «رجع للشغل» on someone who is back already moves the return day earlier (owner, 2026-12-05: د احمد حافظ
-- came back on about 23/11 but was returned from 1/12). The return day must come after the last working day.
-- The recent decisions list keeps a «رجع للشغل» of the last 30 days with its day, so it can be corrected, and
-- a flexible-schedule employee counts as having a schedule.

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
  v_prev public.hr_staff_lifecycle_changes_v2%rowtype;
  v_last_day date;
  v_moved_from date;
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

  -- The return comes after the last working day of the leaving decision.
  select max(c.last_working_date) into v_last_day from public.hr_staff_lifecycle_changes_v2 c
  where c.staff_id = p_staff_id and c.state = 'approved' and c.target_state = 'leaving';
  if v_last_day is not null and p_from <= v_last_day then
    raise exception 'invalid_return_day' using errcode = '22023';
  end if;

  -- He is back already, from a later day than he really came back (owner, 2026-12-05): an earlier
  -- «رجع للشغل» moves to the earlier day instead of a second return.
  select c.* into v_prev from public.hr_staff_lifecycle_changes_v2 c
  where c.staff_id = p_staff_id and c.state = 'approved'
  order by c.effective_from desc, c.created_at desc limit 1;
  if found and coalesce(v_staff.active, false) and v_prev.target_state = 'active'
     and v_prev.effective_from > p_from and v_prev.reason like 'رجع للشغل من بصمات د وائل%' then
    v_moved_from := v_prev.effective_from;
    v_change := v_prev.id;
  elsif exists (select 1 from public.hr_staff_lifecycle_changes_v2 c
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

  if v_moved_from is not null then
    update public.hr_staff_lifecycle_changes_v2
    set effective_from = p_from,
        decision_note = coalesce(decision_note, '') || ' · يوم الرجوع اتعدّل من ' || to_char(v_moved_from, 'DD/MM/YYYY')
          || ' لـ ' || to_char(p_from, 'DD/MM/YYYY')
    where id = v_change;
  else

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
  end if;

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
    'logins_opened', v_logins, 'previous_status', v_staff.status, 'moved_from', v_moved_from), v_actor);

  return jsonb_build_object(
    'success', true, 'change_id', v_change, 'from', p_from, 'moved_from', v_moved_from,
    'punches_linked', v_linked, 'days_reopened', v_reopened, 'logins_opened', v_logins,
    'has_login', exists (select 1 from public.staff_accounts sa
                         where trim(coalesce(sa.staff_id, '')) = p_staff_id::text
                           and sa.active is true and sa.can_login is true),
    'has_schedule', public.dawaa_staff_flexible_attendance_v1(p_staff_id)
                    or exists (select 1 from public.shift_schedules ss
                               where ss.staff_id = p_staff_id
                                 and (ss.effective_to is null or ss.effective_to >= v_today)));
end;
$function$;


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
          'can_undo', c.created_at >= now() - interval '30 days'
            and not exists (select 1 from public.hr_staff_lifecycle_changes_v2 r
                            where r.staff_id = c.staff_id and r.state = 'approved' and r.target_state = 'active'
                              and r.effective_from > c.effective_from)
            and exists (
            select 1 from public.dr_wael_change_log_v1 l
            where l.kind = 'end_employment' and l.staff_id = c.staff_id
              and l.payload->>'change_id' = c.id::text and l.payload ? 'closed_days'
          ),
          'can_return', c.last_working_date < (now() at time zone 'Africa/Cairo')::date,
          -- Back from «رجع للشغل» in the last 30 days: the return day can still move earlier.
          'returned_from', (select r.effective_from from public.hr_staff_lifecycle_changes_v2 r
                            where r.staff_id = c.staff_id and r.state = 'approved' and r.target_state = 'active'
                              and r.effective_from > c.effective_from
                            order by r.effective_from desc limit 1)) as row
      from public.hr_staff_lifecycle_changes_v2 c
      join public.staff s on s.id = c.staff_id
      where c.state = 'approved' and c.target_state = 'leaving'
        and c.last_working_date is not null
        and c.created_at >= now() - interval '45 days'
        -- Someone who came back is no longer «ترك عمل», unless the return was a «رجع للشغل» of the last
        -- 30 days, whose day can still be corrected.
        and not exists (select 1 from public.hr_staff_lifecycle_changes_v2 r
                        where r.staff_id = c.staff_id and r.state = 'approved' and r.target_state = 'active'
                          and r.effective_from > c.effective_from
                          and not (r.reason like 'رجع للشغل من بصمات د وائل%' and r.created_at >= now() - interval '30 days'))
    ) x
  ), '[]'::jsonb);
end;
$function$;


revoke all on function public.dr_wael_return_to_work_v1(uuid, date, boolean, text) from public;
grant execute on function public.dr_wael_return_to_work_v1(uuid, date, boolean, text) to anon, authenticated;
revoke all on function public.dr_wael_recent_end_employments_v1() from public;
grant execute on function public.dr_wael_recent_end_employments_v1() to anon, authenticated;
