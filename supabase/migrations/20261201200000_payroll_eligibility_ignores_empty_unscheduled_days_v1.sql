-- November payroll blocked seven pharmacists whose worked days were all approved: the cycle had days with no schedule
-- at all for them (before they started, after they left, or on open leave), and the attendance eligibility check
-- treated every such day as a "schedule gap".
--
-- A day with no schedule now blocks only when something happened on it: an attendance row that is not approved, or a
-- punch with no attendance row. A day with no schedule, no punch and no attendance row has nothing to pay and no
-- longer blocks. Hours are unchanged.
--
-- The check also authorizes by the employee record like the rest of the engine (20261201140000/150000), so staff
-- whose account was closed or who never had one are not reported as "eligibility unavailable".

do $migration$
declare
  v_fn constant text := 'public.get_payroll_attendance_eligibility_v1(uuid,text)';
  v_def text := pg_get_functiondef(v_fn::regprocedure);
  v_pair record;
begin
  for v_pair in
    select * from (values
      ($o$      a.id as attendance_summary_id,a.status as attendance_status,a.payroll_eligible_hours
$o$,
       $n$      a.id as attendance_summary_id,a.status as attendance_status,a.payroll_eligible_hours,
      (select a2.status from public.attendance_daily_summary a2
        where a2.staff_id=p_staff_id and a2.attendance_date=d.d limit 1) as any_status,
      exists(select 1 from public.staff_attendance_logs l
        where l.staff_id=p_staff_id and l.shift_date=d.d and coalesce(l.status,'')<>'rejected') as has_punch
$n$),
      ($o$    count(*) filter(where schedule_id is null)::integer,$o$,
       $n$    count(*) filter(where schedule_id is null
      and (coalesce(any_status,'approved')<>'approved' or (any_status is null and has_punch)))::integer,$n$),
      ($o$  if v_username is null then raise exception 'payroll_attendance_staff_identity_missing'; end if;
  if not public.dawaa_can_manage_payroll_staff_v1(v_username) then$o$,
       $n$  if v_username is null then
    select s.name into v_name from public.staff s where s.id=p_staff_id;
    if not found then raise exception 'payroll_attendance_staff_identity_missing'; end if;
    select case when coalesce(p.salary_calculation_mode,'')='attendance_hours_v1' then 'resolved' else 'manual' end
      into v_mode
    from public.employee_compensation_profiles p
    where p.staff_id=p_staff_id::text and coalesce(p.active,true)
    order by p.effective_from desc nulls last,p.updated_at desc nulls last
    limit 1;
    v_mode:=coalesce(v_mode,'manual');
  end if;
  if not public.dawaa_can_manage_payroll_staff_id_v1(p_staff_id) then$n$)
    ) t(old_text, new_text)
  loop
    if (length(v_def) - length(replace(v_def, v_pair.old_text, ''))) / length(v_pair.old_text) <> 1 then
      raise exception 'eligibility migration: anchor not found exactly once: %', left(v_pair.old_text, 80);
    end if;
    v_def := replace(v_def, v_pair.old_text, v_pair.new_text);
  end loop;
  execute v_def;
end;
$migration$;
