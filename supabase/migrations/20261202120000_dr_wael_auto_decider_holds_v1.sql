-- The automatic day decisions (dr_wael_auto_decisions_v1), smarter and quieter:
--  * A day is decided only once its shift has really ended (2 h after the scheduled end, 4 h for a forgotten
--    check-out), so a night shift ending at 08:00 is no longer closed by the 08:00 run before the punch syncs, and
--    a day shift of today can close the same evening. The run moves from once a day to every two hours.
--  * A day the decider cannot close is remembered with its reason (dr_wael_auto_decision_holds_v1) and not tried
--    again until the day changes, instead of failing the same way every morning unseen. The decisions box shows
--    the reason on the day's card.
--  * A forgotten check-out is closed on the shift end only when the employee usually leaves near it: someone who
--    leaves 45 min or more before the shift end on most of the last 4 weeks is held for the manager with that
--    habit spelled out, so the guess never pays hours he usually does not work.

create table if not exists public.dr_wael_auto_decision_holds_v1 (
  staff_id uuid not null references public.staff(id) on delete cascade,
  attendance_date date not null,
  kind text not null check (kind in ('day', 'overtime')),
  reason_code text not null,
  reason text not null,
  attempts int not null default 1,
  day_updated_at timestamptz,
  last_tried_at timestamptz not null default now(),
  primary key (staff_id, attendance_date, kind)
);
alter table public.dr_wael_auto_decision_holds_v1 enable row level security;
revoke all on table public.dr_wael_auto_decision_holds_v1 from public, anon, authenticated;

create or replace function public.dr_wael_auto_hold_reason_v1(p_error text)
returns text
language sql
immutable
set search_path = public, pg_catalog
as $function$
  select case
    when p_error like '%attendance_inline_requires_explicit_manager_approval%'
      then 'اليوم ده عليه مراجعة مفتوحة ومحتاج موافقتك إنت'
    when p_error like '%quick_decision_needs_details%'
      then 'البصمات مش كفاية لقرار سريع؛ افتح كارت اليوم'
    when p_error like '%overtime_compensation_profile_not_eligible%'
      then 'مالوش أوفر تايم في ملف المرتب'
    when p_error like '%not_authorized_for_overtime_staff%'
      then 'الحساب اللي بيقرر لوحده مالوش صلاحية على الموظف ده'
    else 'القرار الآلي ماقدرش يقفله: ' || left(p_error, 80)
  end;
$function$;

-- Minutes between his check-out and the shift end on his complete days of the last 4 weeks (negative = before).
create or replace function public.dr_wael_leave_habit_v1(p_staff_id uuid, p_before date)
returns table(days int, median_minutes numeric, early_share numeric)
language sql
stable
set search_path = public, pg_catalog
as $function$
  select count(*)::int,
    round((percentile_cont(0.5) within group (order by m))::numeric),
    round((count(*) filter (where m <= -45))::numeric / nullif(count(*), 0), 2)
  from (
    select extract(epoch from (a.last_out - a.scheduled_end_at)) / 60 m
    from public.attendance_daily_summary a
    where a.staff_id = p_staff_id
      and a.attendance_date between p_before - 28 and p_before - 1
      and not coalesce(a.missing_punch, false)
      and a.first_in is not null and a.last_out is not null and a.scheduled_end_at is not null
      and a.last_out > a.first_in + interval '3 hours'
  ) x;
$function$;

create or replace function public.dr_wael_auto_decisions_v1(p_days_back integer default 62)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_catalog
as $function$
declare
  v_account uuid;
  v_auth uuid;
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  v_day record;
  v_decision text;
  v_done jsonb := '{}'::jsonb;
  v_failed int := 0;
  v_ot record;
  v_choice jsonb;
  v_note text;
  v_habit record;
begin
  select a.id, a.auth_user_id into v_account, v_auth
  from public.dr_wael_auto_decider_v1 d
  join public.staff_accounts a on a.id = d.staff_account_id
  where coalesce(a.active, false) and coalesce(a.can_login, false) and a.auth_user_id is not null
  order by d.created_at limit 1;
  if v_auth is null then
    return jsonb_build_object('ran', false, 'why', 'no_active_decider');
  end if;
  perform set_config('request.jwt.claim.sub', v_auth::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_auth, 'role', 'authenticated')::text, true);

  -- Holds of days that are closed now, or changed since, have nothing left to say.
  delete from public.dr_wael_auto_decision_holds_v1 h
  using public.attendance_daily_summary a
  where h.kind = 'day' and a.staff_id = h.staff_id and a.attendance_date = h.attendance_date
    and (a.status = 'approved' or a.updated_at > h.day_updated_at);

  for v_day in
    with r as (
      select a.staff_id, a.attendance_date d,
        extract(hour from a.first_in at time zone 'Africa/Cairo') * 60 + extract(minute from a.first_in at time zone 'Africa/Cairo') i,
        extract(hour from a.last_out at time zone 'Africa/Cairo') * 60 + extract(minute from a.last_out at time zone 'Africa/Cairo') o,
        extract(hour from a.scheduled_start_at at time zone 'Africa/Cairo') * 60 + extract(minute from a.scheduled_start_at at time zone 'Africa/Cairo') si,
        extract(hour from a.scheduled_end_at at time zone 'Africa/Cairo') * 60 + extract(minute from a.scheduled_end_at at time zone 'Africa/Cairo') so
      from public.attendance_daily_summary a
      where a.attendance_date >= v_today - 28 and a.first_in is not null and a.last_out is not null
        and a.scheduled_start_at is not null and a.scheduled_end_at is not null
    ), plan as (
      select distinct on (staff_id) staff_id, si pi, so po from r order by staff_id, d desc
    ), off as (
      select r.staff_id, (((r.i - p.pi)::int % 1440 + 2160) % 1440) - 720 oi, (((r.o - p.po)::int % 1440 + 2160) % 1440) - 720 oo
      from r join plan p using (staff_id)
    ), ks as (
      select o.staff_id, k, count(*) n from off o, generate_series(-240, 240, 15) k
      where abs(o.oi - k) <= 45 and abs(o.oo - k) <= 45 group by 1, 2
    ), best as (
      select distinct on (staff_id) staff_id, k, n from ks order by staff_id, n desc, k
    ), med as (
      select b.staff_id, b.n, (select count(*) from off t where t.staff_id = b.staff_id) total,
        percentile_cont(0.5) within group (order by o.oi) mi, percentile_cont(0.5) within group (order by o.oo) mo
      from best b join off o on o.staff_id = b.staff_id and abs(o.oi - b.k) <= 45 and abs(o.oo - b.k) <= 45
      group by b.staff_id, b.n
    ), drifting as (
      select staff_id from med
      where n >= 5 and n::numeric / total >= 0.6 and abs(mi) >= 20 and abs(mo) >= 20 and sign(mi) = sign(mo)
        and abs(mi + mo) / 2 >= 30 and abs(mi - mo) <= 45
    )
    select a.staff_id, a.attendance_date, a.resolution_status, a.first_in, a.last_out,
      a.scheduled_start_at, a.scheduled_end_at, a.updated_at,
      d.staff_id is not null as drifting
    from public.attendance_daily_summary a
    join public.staff s on s.id = a.staff_id
    left join drifting d on d.staff_id = a.staff_id
    where coalesce(s.active, false)
      and a.attendance_date between v_today - p_days_back and v_today
      and a.status <> 'approved'
      -- The shift has really ended: today only with a known shift end, and never right at it.
      and (a.attendance_date < v_today or a.scheduled_end_at is not null)
      and (a.scheduled_end_at is null or a.scheduled_end_at < now() - interval '2 hours')
      and not exists (
        select 1 from public.staff_monthly_hour_rules hr
        where hr.staff_id = s.id and hr.is_active is true and hr.flexible_daily_hours is true)
      -- Tried before and failed, or held: wait until the day changes.
      and not exists (
        select 1 from public.dr_wael_auto_decision_holds_v1 h
        where h.kind = 'day' and h.staff_id = a.staff_id and h.attendance_date = a.attendance_date
          and a.updated_at <= h.day_updated_at)
    order by a.attendance_date, a.staff_id
  loop
    v_decision := case
      when v_day.resolution_status in ('off_day', 'no_schedule', 'approved_time_off', 'worked_on_off')
           and v_day.first_in is null and v_day.last_out is null then 'as_is'
      when v_day.resolution_status = 'worked_on_off'
           and public.dr_wael_punch_belongs_to_neighbor_v1(v_day.staff_id, v_day.attendance_date) then 'as_is'
      when v_day.resolution_status = 'absence_review' and v_day.first_in is null and v_day.last_out is null
           and v_day.attendance_date <= v_today - 2 then 'absent'
      when v_day.drifting then null
      when v_day.resolution_status = 'missing_checkout' and v_day.first_in is not null
           and v_day.scheduled_start_at is not null and v_day.scheduled_end_at is not null
           and v_day.scheduled_end_at < now() - interval '4 hours'
           and abs(extract(epoch from (v_day.first_in - v_day.scheduled_start_at))) < 90 * 60 then 'to_shift_end'
      when v_day.resolution_status = 'missing_checkin' and v_day.last_out is not null
           and v_day.scheduled_start_at is not null and v_day.scheduled_end_at is not null
           and abs(extract(epoch from (v_day.last_out - v_day.scheduled_end_at))) < 120 * 60 then 'from_shift_start'
      when v_day.resolution_status in ('late', 'early_leave_review')
           and v_day.first_in is not null and v_day.last_out is not null
           and v_day.scheduled_start_at is not null and v_day.scheduled_end_at is not null
           and not (abs(extract(epoch from (v_day.first_in - v_day.scheduled_start_at))) >= 90 * 60
                and abs(extract(epoch from (v_day.last_out - v_day.scheduled_end_at))) >= 90 * 60) then 'as_is'
      else null
    end;
    continue when v_decision is null;

    -- A forgotten check-out closes on the shift end only for someone who usually leaves near it.
    if v_decision = 'to_shift_end' then
      select * into v_habit from public.dr_wael_leave_habit_v1(v_day.staff_id, v_day.attendance_date);
      if v_habit.days >= 5 and (v_habit.median_minutes <= -45 or v_habit.early_share >= 0.5) then
        insert into public.dr_wael_auto_decision_holds_v1(staff_id, attendance_date, kind, reason_code, reason, attempts, day_updated_at)
        values (v_day.staff_id, v_day.attendance_date, 'day', 'habit_leaves_early',
          'نسي بصمة الخروج، وعادته في آخر ' || v_habit.days || ' يوم إنه بيمشي قبل آخر الشيفت بحوالي '
            || abs(v_habit.median_minutes)::int || ' د؛ عشان كده ماقفلتوش لآخر الشيفت لوحدي',
          1, v_day.updated_at)
        on conflict (staff_id, attendance_date, kind) do update
          set reason_code = excluded.reason_code, reason = excluded.reason,
              attempts = public.dr_wael_auto_decision_holds_v1.attempts + 1,
              day_updated_at = excluded.day_updated_at, last_tried_at = now();
        v_done := jsonb_set(v_done, array['held_habit'], to_jsonb(coalesce((v_done->>'held_habit')::int, 0) + 1));
        continue;
      end if;
    end if;

    begin
      perform public.dr_wael_quick_day_decision_v1(v_day.staff_id, v_day.attendance_date, v_decision);
      v_done := jsonb_set(v_done, array[v_decision], to_jsonb(coalesce((v_done->>v_decision)::int, 0) + 1));
      delete from public.dr_wael_auto_decision_holds_v1
      where kind = 'day' and staff_id = v_day.staff_id and attendance_date = v_day.attendance_date;
    exception when others then
      v_failed := v_failed + 1;
      v_done := jsonb_set(v_done, array['day_error: ' || left(sqlerrm, 60)],
        to_jsonb(coalesce((v_done->>('day_error: ' || left(sqlerrm, 60)))::int, 0) + 1));
      insert into public.dr_wael_auto_decision_holds_v1(staff_id, attendance_date, kind, reason_code, reason, attempts, day_updated_at)
      values (v_day.staff_id, v_day.attendance_date, 'day', left(sqlerrm, 80),
        public.dr_wael_auto_hold_reason_v1(sqlerrm), 1,
        (select a.updated_at from public.attendance_daily_summary a
         where a.staff_id = v_day.staff_id and a.attendance_date = v_day.attendance_date))
      on conflict (staff_id, attendance_date, kind) do update
        set reason_code = excluded.reason_code, reason = excluded.reason,
            attempts = public.dr_wael_auto_decision_holds_v1.attempts + 1,
            day_updated_at = excluded.day_updated_at, last_tried_at = now();
    end;
  end loop;

  for v_ot in
    select o.id, o.staff_id, o.attendance_date from public.staff_overtime_approvals o
    join public.attendance_daily_summary a
      on a.staff_id = o.staff_id and a.attendance_date = o.attendance_date and a.status = 'approved'
    where o.status = 'pending' and o.attendance_date between v_today - p_days_back and v_today - 1
      and not exists (
        select 1 from public.dr_wael_auto_decision_holds_v1 h
        where h.kind = 'overtime' and h.staff_id = o.staff_id and h.attendance_date = o.attendance_date
          and h.last_tried_at > now() - interval '1 day')
    order by o.attendance_date
  loop
    begin
      v_choice := public.dr_wael_overtime_auto_choice_v1(v_ot.id);
      v_note := 'قرار تلقائي: ' || coalesce(v_choice->>'why', '');
      if v_choice->>'action' = 'reject' then
        perform public.decide_overtime_approval_v3(v_ot.id, 'rejected', v_note);
      elsif v_choice->>'action' = 'approve' and v_choice ? 'minutes' then
        perform public.decide_overtime_approval_capped_v1(v_ot.id, (v_choice->>'minutes')::int, v_note);
      elsif v_choice->>'action' = 'approve' then
        perform public.decide_overtime_approval_v3(v_ot.id, 'approved', v_note);
      else
        v_done := jsonb_set(v_done, array['overtime_ask'], to_jsonb(coalesce((v_done->>'overtime_ask')::int, 0) + 1));
        continue;
      end if;
      v_note := 'overtime_' || (v_choice->>'action') || case when v_choice ? 'minutes' then '_part' else '' end;
      v_done := jsonb_set(v_done, array[v_note], to_jsonb(coalesce((v_done->>v_note)::int, 0) + 1));
      delete from public.dr_wael_auto_decision_holds_v1
      where kind = 'overtime' and staff_id = v_ot.staff_id and attendance_date = v_ot.attendance_date;
    exception when others then
      v_failed := v_failed + 1;
      v_done := jsonb_set(v_done, array['overtime_error: ' || left(sqlerrm, 60)],
        to_jsonb(coalesce((v_done->>('overtime_error: ' || left(sqlerrm, 60)))::int, 0) + 1));
      insert into public.dr_wael_auto_decision_holds_v1(staff_id, attendance_date, kind, reason_code, reason, attempts)
      values (v_ot.staff_id, v_ot.attendance_date, 'overtime', left(sqlerrm, 80), public.dr_wael_auto_hold_reason_v1(sqlerrm), 1)
      on conflict (staff_id, attendance_date, kind) do update
        set reason_code = excluded.reason_code, reason = excluded.reason,
            attempts = public.dr_wael_auto_decision_holds_v1.attempts + 1, last_tried_at = now();
    end;
  end loop;

  -- A run that found nothing to do is not worth a row.
  if v_done <> '{}'::jsonb or v_failed > 0 then
    insert into public.dr_wael_auto_decision_runs_v1(actor_id, result)
    values (v_account, v_done || jsonb_build_object('failed', v_failed));
  end if;
  return jsonb_build_object('ran', true, 'done', v_done, 'failed', v_failed);
end;
$function$;

-- What the decider left for the manager, with the reason, for the open days of the page.
create or replace function public.get_dr_wael_auto_holds_v1()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_catalog
as $function$
begin
  perform public.dr_wael_fingerprints_actor_v1();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'staff_id', h.staff_id, 'date', h.attendance_date, 'kind', h.kind,
      'reason_code', h.reason_code, 'reason', h.reason, 'attempts', h.attempts, 'last_tried_at', h.last_tried_at)
      order by h.attendance_date desc)
    from public.dr_wael_auto_decision_holds_v1 h
    where h.attendance_date >= (now() at time zone 'Africa/Cairo')::date - 62
  ), '[]'::jsonb);
end;
$function$;

revoke all on function public.get_dr_wael_auto_holds_v1() from public;
grant execute on function public.get_dr_wael_auto_holds_v1() to anon, authenticated, service_role;
revoke all on function public.dr_wael_auto_decisions_v1(integer) from public, anon, authenticated;
revoke all on function public.dr_wael_leave_habit_v1(uuid, date) from public, anon, authenticated;

-- Every two hours instead of once at 08:00.
do $$
begin
  perform cron.alter_job(j.jobid, schedule := '5 */2 * * *')
  from cron.job j where j.command = 'select public.dr_wael_auto_decisions_v1();';
end;
$$;
