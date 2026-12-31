-- Doctor attendance pay, effective on the shift date that starts the January 2027 cycle.
-- Apply inside the pay readers only. Attendance classification, points, shift approvals,
-- overtime, delivery rules, and frozen statements remain independent.
-- The attendance resolver stores completed minutes. Days classified late/very_late
-- already use bounded hours and must never lose these minutes a second time.
create or replace function public.dawaa_doctor_short_late_minutes_v1(
  p_day public.attendance_daily_summary, p_role text
) returns integer
language sql immutable security invoker
set search_path to 'pg_catalog', 'public'
as $rule$
  select case
    when p_day.attendance_date >= date '2026-12-26'
      and p_day.status = 'approved'
      and p_day.resolution_status = 'on_time'
      and p_day.late_minutes between 1 and 15
      and p_day.scheduled_end_at > p_day.scheduled_start_at
      and p_day.first_in > p_day.scheduled_start_at
      and p_day.last_out > p_day.first_in
      and p_day.candidate_hours > 0
      and p_day.time_off_request_id is null
      and coalesce(p_day.resolution_snapshot->>'permission_attached', 'false') = 'false'
      and coalesce(p_day.resolution_snapshot->>'flexible_attendance', 'false') = 'false'
      and coalesce(p_day.approval_note, '') not like '%بدون خصم%'
      and coalesce(p_day.approval_note, '') not like '%بإذن%'
      and public.hr_staff_role_group_v3(p_role) = 'doctor'
    then p_day.late_minutes else 0 end
$rule$;

revoke all on function public.dawaa_doctor_short_late_minutes_v1(public.attendance_daily_summary,text)
  from public, anon, authenticated;

-- Keep the two installed readers in sync. The companion fingerprint reader is
-- provisioned separately on some installations. Never install or grant it here.
-- Every substitution must match exactly once. A changed reader fails closed.
do $patch$
declare
  payroll regprocedure := 'public.attendance_payroll_engine_core_v2(uuid,text)'::regprocedure;
  fingerprint regprocedure := to_regprocedure('public.dawaa_fingerprint_app_payroll_v1(text,date)');
  reader regprocedure;
  body text;
  edit record;
begin
  foreach reader in array array[payroll, fingerprint] loop
    if reader is null then continue; end if;
    body := pg_get_functiondef(reader);
    for edit in select * from (values
      (payroll,
       $old$a.*,
      case$old$,
       $new$a.*,
      public.dawaa_doctor_short_late_minutes_v1(a,
        (select s.role from public.staff s where s.id=p_staff_id)) as short_late_minutes,
      case$new$),
      (payroll,
       $old$when coalesce(q.resolution_status,'') in (
          'on_time',$old$,
       $new$when q.short_late_minutes > 0 and q.paid_permission_minutes = 0
          and v_comp.salary_calculation_mode = 'attendance_hours_v1'
          then greatest(q.scheduled_hours - q.short_late_minutes / 60.0, 0)

        when coalesce(q.resolution_status,'') in (
          'on_time',$new$),
      (fingerprint,
       $old$select a.attendance_date dt, a.status,$old$,
       $new$select public.dawaa_doctor_short_late_minutes_v1(a, r.role) as short_late_minutes,
        a.attendance_date dt, a.status,$new$),
      (fingerprint,
       $old$when rs in ('on_time','approved_late',$old$,
       $new$when short_late_minutes > 0 and pm = 0 and not v_delivery and r.mode = 'attendance_hours_v1'
          then greatest(sh - short_late_minutes / 60.0, 0)
        when rs in ('on_time','approved_late',$new$)
    ) as t(target, original, replacement) where t.target = reader loop
      if strpos(body,edit.replacement) > 0 then continue; end if;
      if array_length(string_to_array(body,edit.original),1) is distinct from 2 then
        raise exception 'doctor short lateness: unexpected definition of %', reader;
      end if;
      body := replace(body,edit.original,edit.replacement);
    end loop;
    execute body;
  end loop;
end
$patch$;

-- A preview produced before deployment may look fresh for 24 hours. Evict only
-- matching January previews so the normal, authorized refresh path rebuilds them.
-- No finalized statement, pay entry or attendance record is changed.
delete from public.dr_wael_payroll_preview_cache_v1 c
using public.staff s
where c.staff_id = s.id and c.month_cycle = '2027-01'
  and not exists (select 1 from public.payroll_finalized_snapshots_v2 f
                  where f.staff_id = c.staff_id and f.month_cycle = c.month_cycle)
  and exists (select 1 from public.attendance_daily_summary a
              where a.staff_id = s.id
                and a.attendance_date between date '2026-12-26' and date '2027-01-25'
                and public.dawaa_doctor_short_late_minutes_v1(a,s.role) > 0);
