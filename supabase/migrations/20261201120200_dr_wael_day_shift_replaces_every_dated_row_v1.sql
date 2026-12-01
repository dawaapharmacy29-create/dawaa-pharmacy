-- A one-day / period shift change from «بصمات د وائل» only reused a dated row it had written itself
-- (source dr_wael_smart_shift_v1). A dated row written elsewhere for the same date (a correction from attendance
-- review, a weekly-off swap) kept its old times, the day then had two schedule configs and stopped as
-- «schedule_conflict» (اسلام السبع, 6/11: 22:00–08:00 from review and 23:00–08:00 from the quick change).
--
-- Now every dated row of that date takes the new times. Rows are updated in place, never deleted, so the
-- correction and swap records that point at them stay valid; the times they had are kept in the change log.
-- Everything else in the function is unchanged.

create or replace function public.dr_wael_apply_shift_change_v1(p_staff_id uuid, p_start time without time zone, p_end time without time zone, p_mode text, p_from date, p_to date default null::date, p_days text[] default null::text[], p_note text default null::text, p_origin text default null::text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_catalog'
as $function$
declare
  v_actor uuid := public.dr_wael_fingerprints_actor_v1();
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  v_week text[] := array['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  v_note text := coalesce(nullif(trim(p_note), ''), 'تعديل ميعاد من بصمات د وائل');
  v_staff public.staff%rowtype;
  v_to date;
  v_hours numeric;
  v_day text;
  v_date date;
  v_row record;
  v_has_row boolean;
  v_dated int;
  v_written int := 0;
  v_rebuilt int := 0;
  v_kept int := 0;
  v_skipped jsonb := '[]'::jsonb;
  v_replaced jsonb := '[]'::jsonb;
  v_written_dates date[] := '{}';
  v_covered boolean;
  v_old record;
  v_old_hours numeric;
begin
  if p_origin is not null and p_origin not in ('management', 'employee', 'correction') then
    raise exception 'invalid_shift_origin' using errcode = '22023';
  end if;
  if p_staff_id is null or p_start is null or p_end is null or p_start = p_end or p_from is null
     or p_mode not in ('permanent', 'day', 'period') then
    raise exception 'invalid_shift_change' using errcode = '22023';
  end if;
  if p_from < v_today - 40 or p_from > v_today + 60 then
    raise exception 'shift_change_date_out_of_range' using errcode = '22023';
  end if;
  v_to := case p_mode when 'permanent' then null when 'day' then p_from else p_to end;
  if p_mode = 'period' and (v_to is null or v_to < p_from or v_to - p_from > 62) then
    raise exception 'invalid_shift_change_period' using errcode = '22023';
  end if;
  if p_days is not null and not (p_days <@ v_week) then
    raise exception 'invalid_shift_change_days' using errcode = '22023';
  end if;

  select * into v_staff from public.staff s
  where s.id = p_staff_id and s.is_active is true and s.branch in ('فرع شكري', 'فرع الشامي', 'المخزن');
  if not found then
    raise exception 'staff_not_in_scope' using errcode = '22023';
  end if;

  v_hours := round((extract(epoch from (p_end - p_start)) / 3600.0
                    + case when p_end <= p_start then 24 else 0 end)::numeric, 2);
  if v_hours > 18 then
    raise exception 'shift_change_exceeds_18_hours' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('dr_wael_shift:' || p_staff_id::text, 0));

  -- The shift it replaces, read before anything is written: the credit shows whether the hours went down.
  select * into v_old from public.attendance_schedule_for_date_v1(p_staff_id, p_from) limit 1;
  if found and not coalesce(v_old.is_off, false) and not coalesce(v_old.is_day_off, false)
     and v_old.shift_start is not null and v_old.shift_end is not null then
    v_old_hours := round((extract(epoch from (v_old.shift_end - v_old.shift_start)) / 3600.0
                          + case when v_old.shift_end <= v_old.shift_start then 24 else 0 end)::numeric, 2);
  end if;

  if p_mode = 'permanent' then
    foreach v_day in array v_week loop
      select ss.* into v_row from public.shift_schedules ss
      where ss.staff_id = p_staff_id and ss.shift_date is null and ss.date is null and trim(ss.day_name) = v_day
        and ss.effective_from <= p_from and (ss.effective_to is null or ss.effective_to >= p_from)
      order by ss.effective_from desc, coalesce(ss.updated_at, ss.created_at) desc nulls last
      limit 1;
      v_has_row := found;
      if p_days is not null then
        if not (v_day = any(p_days)) then
          continue;
        end if;
      elsif v_has_row and (coalesce(v_row.is_off, false) or coalesce(v_row.is_day_off, false)) then
        continue;
      end if;

      -- «From p_from on» replaces this weekday's rows that start after it. One left open also blocked the new
      -- open row (uq_shift_schedules_staff_day_active_v2) and the change failed with «ماتسجلش».
      with gone as (
        delete from public.shift_schedules
        where staff_id = p_staff_id and shift_date is null and date is null and trim(day_name) = v_day
          and effective_from > p_from
        returning id, day_name, shift_start, shift_end, is_off, effective_from, effective_to, source
      )
      select v_replaced || coalesce(jsonb_agg(to_jsonb(gone)), '[]'::jsonb) into v_replaced from gone;

      if v_has_row and v_row.effective_from = p_from then
        update public.shift_schedules
        set shift_start = to_char(p_start, 'HH24:MI'), shift_end = to_char(p_end, 'HH24:MI'),
            start_time = p_start, end_time = p_end, hours = v_hours, is_off = false, is_day_off = false,
            has_custom_time = true, is_different = true, source = 'dr_wael_smart_shift_v1', effective_to = null,
            notes = concat_ws(' | ', nullif(notes, ''), v_note)
        where id = v_row.id;
      else
        update public.shift_schedules
        set effective_to = p_from - 1,
            notes = concat_ws(' | ', nullif(notes, ''), 'أُغلق بميعاد جديد من بصمات د وائل')
        where staff_id = p_staff_id and shift_date is null and date is null and trim(day_name) = v_day
          and effective_from < p_from and (effective_to is null or effective_to >= p_from);
        insert into public.shift_schedules(
          staff_id, staff_name, employee_name, role, branch, day_name, shift_start, shift_end, start_time, end_time,
          hours, is_off, is_day_off, is_different, has_custom_time, notes, source, status, effective_from, effective_to)
        values (
          p_staff_id, v_staff.name, v_staff.name, v_staff.role, v_staff.branch, v_day,
          to_char(p_start, 'HH24:MI'), to_char(p_end, 'HH24:MI'), p_start, p_end,
          v_hours, false, false, true, true, v_note, 'dr_wael_smart_shift_v1', 'scheduled', p_from, null);
      end if;
      v_written := v_written + 1;
    end loop;
  else
    for v_date in select g::date from generate_series(p_from, v_to, interval '1 day') g loop
      -- A period can cover chosen weekdays only («كل خميس من .. لحد ..»); a weekday chosen by name is applied
      -- even if the schedule has it off.
      if p_mode = 'period' and p_days is not null and not (v_week[extract(dow from v_date)::int + 1] = any(p_days)) then
        continue;
      end if;
      select * into v_row from public.attendance_schedule_for_date_v1(p_staff_id, v_date) limit 1;
      if p_mode = 'period' and p_days is null and found and (coalesce(v_row.is_off, false) or coalesce(v_row.is_day_off, false)) then
        v_skipped := v_skipped || jsonb_build_object('date', v_date, 'reason', 'day_off');
        continue;
      end if;
      -- Every dated row of this date takes the new times, whoever wrote it: one left with other times makes two
      -- schedule configs for the day and stops it as «schedule_conflict». Updated in place, never deleted, so the
      -- correction / swap records that point at a row stay valid.
      select v_replaced || coalesce(jsonb_agg(jsonb_build_object(
          'id', ss.id, 'date', v_date, 'source', ss.source, 'shift_start', ss.shift_start, 'shift_end', ss.shift_end,
          'is_off', ss.is_off)), '[]'::jsonb)
        into v_replaced
      from public.shift_schedules ss
      where ss.staff_id = p_staff_id and coalesce(ss.shift_date, ss.date) = v_date
        and (ss.source is distinct from 'dr_wael_smart_shift_v1'
             or ss.shift_start is distinct from to_char(p_start, 'HH24:MI')
             or ss.shift_end is distinct from to_char(p_end, 'HH24:MI'));
      update public.shift_schedules
      set shift_start = to_char(p_start, 'HH24:MI'), shift_end = to_char(p_end, 'HH24:MI'),
          start_time = p_start, end_time = p_end, hours = v_hours, is_off = false, is_day_off = false,
          has_custom_time = true, is_different = true,
          notes = case when source = 'dr_wael_smart_shift_v1' then v_note
                       else concat_ws(' | ', nullif(notes, ''), v_note) end
      where staff_id = p_staff_id and coalesce(shift_date, date) = v_date;
      get diagnostics v_dated = row_count;
      if v_dated = 0 then
        insert into public.shift_schedules(
          staff_id, staff_name, employee_name, role, branch, day_name, shift_start, shift_end, start_time, end_time,
          hours, is_off, is_day_off, is_different, has_custom_time, shift_date, date, notes, source, status,
          effective_from, effective_to)
        values (
          p_staff_id, v_staff.name, v_staff.name, v_staff.role, v_staff.branch, v_week[extract(dow from v_date)::int + 1],
          to_char(p_start, 'HH24:MI'), to_char(p_end, 'HH24:MI'), p_start, p_end,
          v_hours, false, false, true, true, v_date, v_date, v_note, 'dr_wael_smart_shift_v1', 'scheduled',
          v_date, v_date);
      end if;
      v_written := v_written + 1;
      v_written_dates := v_written_dates || v_date;
    end loop;
  end if;

  -- Rebuild the past days the change covers, and the day on each side of them: an overnight shift leaves its
  -- last punch on the next date and a new shift can release a punch to the day before.
  for v_date in
    select distinct g::date
    from (
      select generate_series(greatest(p_from, v_today - 40) - 1, least(coalesce(v_to, v_today), v_today) + 1, interval '1 day') as g
      where p_mode = 'permanent'
      union all
      select generate_series(d - 1, d + 1, interval '1 day')
      from unnest(v_written_dates) d
    ) x
    where g::date between v_today - 41 and v_today
    order by 1
  loop
    v_covered := v_date = any(v_written_dates)
      or (p_mode = 'permanent' and v_date >= p_from and v_date <= least(coalesce(v_to, v_today), v_today));
    if exists (select 1 from public.attendance_daily_summary a
               where a.staff_id = p_staff_id and a.attendance_date = v_date
                 and a.status = 'approved' and coalesce(a.approved_by, '') not like 'system:%') then
      if v_covered then
        v_kept := v_kept + 1;
      end if;
      continue;
    end if;
    if not exists (select 1 from public.attendance_daily_summary a where a.staff_id = p_staff_id and a.attendance_date = v_date)
       and not exists (select 1 from public.staff_attendance_logs l where l.staff_id = p_staff_id and l.shift_date = v_date) then
      continue;
    end if;
    update public.attendance_daily_summary
    set status = 'pending_review', updated_at = now()
    where staff_id = p_staff_id and attendance_date = v_date and status = 'approved' and approved_by like 'system:%';
    -- Punches were typed (in/out) against the old shift; read them again on the new one first.
    perform public.dr_wael_resync_day_punches_internal_v1(p_staff_id, v_date);
    perform public.dawaa_materialize_attendance_day_internal_v3(p_staff_id, v_date);
    if v_covered then
      v_rebuilt := v_rebuilt + 1;
    end if;
  end loop;

  insert into public.dr_wael_change_log_v1(kind, staff_id, payload, actor_id)
  values ('shift', p_staff_id, jsonb_build_object('mode', p_mode, 'start', p_start, 'end', p_end, 'from', p_from,
    'to', v_to, 'days', to_jsonb(p_days), 'written', v_written, 'rebuilt', v_rebuilt, 'kept', v_kept,
    'skipped', v_skipped, 'replaced', v_replaced, 'note', v_note, 'origin', p_origin,
    'old_start', case when v_old_hours is not null then v_old.shift_start end,
    'old_end', case when v_old_hours is not null then v_old.shift_end end,
    'old_hours', v_old_hours, 'new_hours', v_hours), v_actor);

  return jsonb_build_object('success', true, 'staff_id', p_staff_id, 'mode', p_mode, 'from', p_from, 'to', v_to,
    'rows_written', v_written, 'days_rebuilt', v_rebuilt, 'days_kept_manager_approved', v_kept, 'skipped', v_skipped);
end;
$function$;
