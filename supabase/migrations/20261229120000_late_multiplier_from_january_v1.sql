-- Owner rule, from the cycle that starts 2026-12-26: a late arrival of 20 minutes or more costs twice
-- its time, and 60 minutes or more without a permission costs four times. Earlier days are unchanged.
-- One function decides the extra minutes; the three pay calculations only subtract them.

create or replace function public.dawaa_late_multiplier_days_v1(p_staff_id uuid, p_start date, p_end date)
returns table(work_date date, late_minutes integer, multiplier integer, extra_minutes numeric)
language sql
stable security definer
set search_path to 'public', 'pg_catalog'
as $function$
  with late as (
    select a.attendance_date,
      floor(extract(epoch from (a.first_in - a.scheduled_start_at)) / 60.0)::integer as minutes,
      greatest(extract(epoch from (least(a.last_out, a.scheduled_end_at) - a.first_in)) / 60.0, 0) as worked,
      extract(epoch from (a.last_out - a.scheduled_end_at)) / 60.0 as stayed
    from public.attendance_daily_summary a
    where a.staff_id = p_staff_id
      and a.attendance_date between greatest(p_start, date '2026-12-26') and p_end
      and a.status = 'approved'
      and coalesce(a.candidate_hours, 0) > 0
      and a.scheduled_end_at > a.scheduled_start_at
      and a.last_out is not null
      and a.first_in >= a.scheduled_start_at + interval '20 minutes'
      -- Days management already settled another way keep that decision.
      and coalesce(a.resolution_status, '') not in (
        'off_day', 'approved_time_off', 'approved_annual_leave', 'approved_time_off_permission', 'approved_leave',
        'approved_absence_permission', 'absence_review', 'on_time', 'on_time_with_permission', 'approved_late',
        'approved_schedule_change', 'approved_early_leave', 'approved_actual_hours_only')
      and coalesce(a.approval_note, '') not like '%بدون خصم%'
      and coalesce(a.approval_note, '') not like '%بإذن%'
      and not exists (
        select 1 from public.staff_time_off_requests r
        where r.staff_id = a.staff_id and r.request_kind = 'permission' and r.status = 'approved' and r.start_date = a.attendance_date)
      and coalesce((
        select nullif((x.new_value->>'deduction_minutes')::numeric, 0)
        from public.attendance_manual_actions_audit x
        where x.target_id = a.id and x.action_type = 'deduction_adjustment' and x.new_value ? 'deduction_minutes'
        order by x.created_at desc limit 1), 0) = 0
      and not coalesce((
        select p.exempt_from_lateness_deduction from public.employee_compensation_profiles p
        where p.staff_id = p_staff_id::text and coalesce(p.active, true)
          and (p.effective_from is null or p.effective_from <= a.attendance_date)
        order by p.effective_from desc nulls last, p.updated_at desc nulls last, p.created_at desc nulls last limit 1), false)
  ), ruled as (
    select l.*, case
      -- Staying at least as long after the shift makes up for the delay, unless that time is already paid as overtime.
      when l.stayed >= l.minutes and not exists (
        select 1 from public.staff_overtime_approvals o
        where o.staff_id = p_staff_id and o.attendance_date = l.attendance_date and o.status = 'approved') then 1
      when l.minutes >= 60 then 4
      else 2 end as times
    from late l
  )
  -- The late time itself is already unpaid, so only the rest is taken, and never more than the day earned.
  select attendance_date, minutes, times, round(least(minutes * (times - 1), worked), 4)
  from ruled where times > 1
$function$;

revoke all on function public.dawaa_late_multiplier_days_v1(uuid, date, date) from public, anon, authenticated;
grant execute on function public.dawaa_late_multiplier_days_v1(uuid, date, date) to service_role;

do $patch$
declare
  v_edit record; v_def text; v_next text;
begin
  for v_edit in select * from (values
    ('public.attendance_payroll_engine_core_v2(uuid,text)'::regprocedure,
      'else least(q.scheduled_hours,q.bounded_hours)',
      'else greatest(least(q.scheduled_hours,q.bounded_hours)-coalesce((select m.extra_minutes from public.dawaa_late_multiplier_days_v1(q.staff_id,q.attendance_date,q.attendance_date) m),0)/60.0,0)'),
    ('public.attendance_payroll_engine_core_v2(uuid,text)'::regprocedure,
      '''worked_on_off_days'',v_worked_on_off,',
      '''worked_on_off_days'',v_worked_on_off,''late_multiplier_days'',(select coalesce(jsonb_agg(to_jsonb(m) order by m.work_date),''[]''::jsonb) from public.dawaa_late_multiplier_days_v1(p_staff_id,v_start,v_end) m),'),
    ('public.dawaa_delivery_hours_truth_v1(uuid,text)'::regprocedure,
      'else least(q.scheduled_hours,q.bounded_hours)',
      'else greatest(least(q.scheduled_hours,q.bounded_hours)-coalesce((select m.extra_minutes from public.dawaa_late_multiplier_days_v1(q.staff_id,q.attendance_date,q.attendance_date) m),0)/60.0,0)'),
    ('public.dawaa_delivery_hours_truth_v1(uuid,text)'::regprocedure,
      '''pending_attendance_days'',v_pending_days,',
      '''pending_attendance_days'',v_pending_days,''late_multiplier_days'',(select coalesce(jsonb_agg(to_jsonb(m) order by m.work_date),''[]''::jsonb) from public.dawaa_late_multiplier_days_v1(p_staff_id,v_start,v_end) m),'),
    ('public.dawaa_fingerprint_app_payroll_v1(text,date)'::regprocedure,
      'else least(sh, bounded) end ph',
      'else greatest(least(sh, bounded) - coalesce((select m.extra_minutes from public.dawaa_late_multiplier_days_v1(r.id, dt, dt) m), 0) / 60.0, 0) end ph')
  ) as t(fn, old_text, new_text)
  loop
    v_def := pg_get_functiondef(v_edit.fn);
    if position(v_edit.new_text in v_def) > 0 then continue; end if;
    v_next := replace(v_def, v_edit.old_text, v_edit.new_text);
    if length(v_def) - length(replace(v_def, v_edit.old_text, '')) <> length(v_edit.old_text) then
      raise exception 'late multiplier: % no longer has the expected line once', v_edit.fn;
    end if;
    execute v_next;
  end loop;
end
$patch$;
