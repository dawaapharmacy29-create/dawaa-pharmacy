-- Who is on shift right now, for the «الفريق» page.
--
-- The page used to read the weekly shift_schedules rows and the legacy attendance table (last row in May 2026),
-- so every person showed «لم يبصم», and staff hidden from the schedule page (visible_in_schedule = false) were
-- dropped even while they were on shift and had punched in. This function reads:
--   * the published schedule for today and yesterday's overnight shift (attendance_schedule_for_date_v1), for
--     every active staff member whatever visible_in_schedule says;
--   * presence from attendance_daily_summary (today and yesterday), and for punches the summary has not taken in
--     yet, the raw biometric punches of the last 16 hours (an odd number of separate punches means still inside).
-- Anyone inside now is listed even without a shift now (shift times null).

create or replace function public.current_shift_presence_v1()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_catalog'
as $function$
declare
  v_now_local timestamp := now() at time zone 'Africa/Cairo';
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  v_rows jsonb;
begin
  if not public.dawaa_current_actor_can(array['view_team', 'view_schedule', 'view_attendance_leaves']) then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  with active_staff as (
    select s.id, btrim(s.name) as name, s.role, s.branch
    from public.staff s
    where coalesce(s.active, s.is_active, true)
      and lower(btrim(coalesce(s.status, 'active'))) in ('active', 'نشط')
      and public.dawaa_can_read_staff_attendance_log(s.id, s.branch)
  ),
  shifts as (
    select st.id as staff_id, d.dt, x.branch, x.shift_start, x.shift_end,
           d.dt + x.shift_start as start_at,
           d.dt + x.shift_end + case when x.shift_end <= x.shift_start then interval '1 day' else interval '0' end as end_at
    from active_staff st
    cross join (values (v_today), (v_today - 1)) d(dt)
    cross join lateral public.attendance_schedule_for_date_v1(st.id, d.dt) x
    where not coalesce(x.is_off, false)
      and not coalesce(x.is_day_off, false)
      and x.shift_start is not null
      and x.shift_end is not null
  ),
  scheduled as (
    select distinct on (sh.staff_id) sh.staff_id, sh.branch, sh.shift_start, sh.shift_end, sh.start_at
    from shifts sh
    where v_now_local >= sh.start_at and v_now_local < sh.end_at
    order by sh.staff_id, sh.dt desc
  ),
  last_end as (
    select sh.staff_id, max(sh.end_at) as end_at from shifts sh where sh.end_at <= v_now_local group by sh.staff_id
  ),
  summary as (
    select distinct on (a.staff_id) a.staff_id, a.first_in, a.last_out
    from public.attendance_daily_summary a
    join active_staff st on st.id = a.staff_id
    where a.attendance_date between v_today - 1 and v_today
      and (a.first_in is not null or a.last_out is not null)
    order by a.staff_id, coalesce(a.first_in, a.last_out) desc
  ),
  raw as (
    -- Taps less than 2 minutes after the previous one are the same punch.
    select t.staff_id, min(t.punch_time) as first_punch, max(t.punch_time) as last_punch,
           count(*) filter (where t.gap is null or t.gap > interval '2 minutes') as punches
    from (
      select b.staff_id, b.punch_time,
             b.punch_time - lag(b.punch_time) over (partition by b.staff_id order by b.punch_time) as gap
      from public.biometric_attendance_logs b
      join active_staff st on st.id = b.staff_id
      where b.punch_time >= now() - interval '16 hours'
        and b.punch_time <= now()
    ) t
    group by t.staff_id
  ),
  presence_raw as (
    select st.id as staff_id,
      case
        when r.staff_id is not null and r.last_punch > coalesce(sm.last_out, sm.first_in, '-infinity'::timestamptz)
          then case when r.punches % 2 = 1 then 'present' else 'left' end
        when sm.first_in is not null and (sm.last_out is null or sm.last_out < sm.first_in) then 'present'
        when sm.last_out is not null and sm.last_out <= now() then 'left'
        when sm.first_in is not null then 'present'
        else null
      end as state,
      coalesce(sm.first_in, r.first_punch) as first_in
    from active_staff st
    left join summary sm on sm.staff_id = st.id
    left join raw r on r.staff_id = st.id
  ),
  -- A forgotten check-out must not keep someone «inside»: an entry older than 14 hours, or one made before a shift
  -- of theirs that ended more than 2 hours ago (with no shift now), counts as gone. An entry from well before the
  -- current shift (3 hours or more) belongs to an earlier day: for this shift they have not punched yet.
  presence as (
    select pr.staff_id,
      case
        when sc.staff_id is not null and pr.first_in is not null
             and (pr.first_in at time zone 'Africa/Cairo') < sc.start_at - interval '3 hours' then null
        when pr.state = 'present' and (
          pr.first_in < now() - interval '14 hours'
          or (sc.staff_id is null and le.end_at is not null
              and (pr.first_in at time zone 'Africa/Cairo') < le.end_at
              and v_now_local > le.end_at + interval '2 hours')
        ) then 'left'
        else pr.state
      end as state,
      pr.first_in
    from presence_raw pr
    left join scheduled sc on sc.staff_id = pr.staff_id
    left join last_end le on le.staff_id = pr.staff_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'staff_id', st.id,
      'name', st.name,
      'role', st.role,
      'branch', coalesce(sc.branch, st.branch),
      'shift_start', to_char(sc.shift_start, 'HH24:MI'),
      'shift_end', to_char(sc.shift_end, 'HH24:MI'),
      'scheduled', sc.staff_id is not null,
      'presence', coalesce(p.state, 'none'),
      'first_in', p.first_in
    ) order by coalesce(sc.branch, st.branch), sc.shift_start nulls last, st.name), '[]'::jsonb)
  into v_rows
  from active_staff st
  left join scheduled sc on sc.staff_id = st.id
  left join presence p on p.staff_id = st.id
  where sc.staff_id is not null or p.state = 'present';

  return jsonb_build_object('now', v_now_local, 'rows', v_rows);
end;
$function$;

revoke all on function public.current_shift_presence_v1() from public;
grant execute on function public.current_shift_presence_v1() to anon, authenticated, service_role;

comment on function public.current_shift_presence_v1() is
  'Team page: who is on shift now (published schedule, today and overnight) and who is inside now (attendance summary + fresh biometric punches). Replaces the legacy attendance table read.';
