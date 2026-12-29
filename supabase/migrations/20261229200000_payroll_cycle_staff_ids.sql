-- Who has payroll data in a cycle, so the payroll page can also list leavers whose accounts are closed.
create or replace function public.payroll_cycle_staff_ids_v1(p_month_cycle text)
returns setof uuid
language plpgsql
stable security definer
set search_path to 'public', 'pg_catalog'
as $function$
declare
  v_start date;
  v_end date;
begin
  if coalesce(trim(p_month_cycle),'') !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    raise exception 'invalid_payroll_cycle' using errcode='22023';
  end if;
  if not coalesce(public.dawaa_current_actor_can(array['manage_payroll']),false) then
    raise exception 'not_authorized_for_payroll_cycle_staff' using errcode='42501';
  end if;
  select b.cycle_start,b.cycle_end into v_start,v_end
  from public.dawaa_pay_cycle_bounds_v1(to_date(p_month_cycle||'-25','YYYY-MM-DD')) b;
  return query
  select x.staff_id from (
    select g.staff_id from public.payroll_final_snapshot_staging g where g.month_cycle=p_month_cycle
    union
    select e.staff_id from public.staff_payroll_manual_entries_v1 e where e.month_cycle=p_month_cycle
    union
    select a.staff_id from public.attendance_daily_summary a
    where a.attendance_date between v_start and v_end and a.status='approved' and a.candidate_hours>0
  ) x
  where x.staff_id is not null and public.dawaa_can_manage_payroll_staff_id_v1(x.staff_id);
end;
$function$;
revoke all on function public.payroll_cycle_staff_ids_v1(text) from public;
grant execute on function public.payroll_cycle_staff_ids_v1(text) to anon, authenticated, service_role;
