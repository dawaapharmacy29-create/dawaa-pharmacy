-- A day approved "as the punches say" on an off day, or with no schedule, kept its hours only in payroll_eligible_hours,
-- while payroll reads candidate_hours, so the day was paid zero. Two punches minutes apart also read as an entry and an
-- exit, hiding the real exit after midnight (owner, 2027-01-02).
do $migration$
declare f text; g text;
begin
 f:=pg_get_functiondef('public.approve_attendance_day_resolution_v2(uuid,date,numeric,text)'::regprocedure);
 g:=replace(f,E'  select coalesce(sa.name,sa.staff_name,sa.username),coalesce(sa.role,'''')\n    into v_actor_name',E'  -- Payroll reads candidate_hours: a day with no measured hours (off day, no schedule) takes the approved ones.\n  if v_candidate<=0 and v_hours>0 then v_candidate:=v_hours; end if;\n\n  select coalesce(sa.name,sa.staff_name,sa.username),coalesce(sa.role,'''')\n    into v_actor_name');
 if g=f then raise exception 'approve_attendance_day_resolution_v2 changed'; end if;
 execute g;
 f:=pg_get_functiondef('public.dr_wael_day_own_punches_v1(uuid,date)'::regprocedure);
 g:=replace(f,E'  with own as (\n    select count(*)::int as n,',E'  -- Punches within one hour are the same punch repeated, not an entry and an exit.\n  with own as (\n    select case when max(l.recorded_at) - min(l.recorded_at) < interval ''1 hour'' then least(count(*), 1) else count(*) end::int as n,');
 if g=f then raise exception 'dr_wael_day_own_punches_v1 changed'; end if;
 execute g;
end $migration$;
