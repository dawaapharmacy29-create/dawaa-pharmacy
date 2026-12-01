-- The payroll sheet of «بصمات د وائل» asked the payroll engine for every employee on every visit: one call of
-- 3–25 seconds each, 84 seconds for 34 employees, and the slowest ones timed out. The engine is unchanged; its
-- last answer per employee and cycle is kept here so the sheet opens at once and only the employees whose inputs
-- changed are computed again.
--
-- A stored result is «stale» when, after it was computed: an attendance day of the cycle changed, a payroll ledger
-- entry or an employee transaction of the cycle was written, a time-off request touching the cycle changed, the
-- salary was finalized, or two hours passed (delivery orders and evaluations have no cheap change stamp).

create table if not exists public.dr_wael_payroll_preview_cache_v1 (
  staff_id uuid not null references public.staff(id) on delete cascade,
  month_cycle text not null check (month_cycle ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  payload jsonb not null,
  computed_at timestamptz not null default now(),
  computed_by uuid,
  primary key (staff_id, month_cycle)
);

alter table public.dr_wael_payroll_preview_cache_v1 enable row level security;
revoke all on table public.dr_wael_payroll_preview_cache_v1 from public, anon, authenticated;

-- Computes one employee on the current payroll entrypoint (which checks the caller may manage this salary) and
-- keeps the answer.
create or replace function public.dr_wael_payroll_preview_refresh_v1(p_staff_id uuid, p_month_cycle text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_catalog
as $function$
declare
  v_result jsonb;
begin
  v_result := public.employee_payroll_financial_composition_current_v1(p_staff_id, p_month_cycle);
  insert into public.dr_wael_payroll_preview_cache_v1 (staff_id, month_cycle, payload, computed_at, computed_by)
  values (p_staff_id, p_month_cycle, v_result, now(), public.dawaa_current_staff_account_id_strict())
  on conflict (staff_id, month_cycle) do update
    set payload = excluded.payload, computed_at = excluded.computed_at, computed_by = excluded.computed_by;
  return v_result;
end;
$function$;

revoke all on function public.dr_wael_payroll_preview_refresh_v1(uuid, text) from public;
grant execute on function public.dr_wael_payroll_preview_refresh_v1(uuid, text) to anon, authenticated;

-- The stored answers of a cycle, only for the employees the caller may manage, each with whether it is stale.
create or replace function public.get_dr_wael_payroll_preview_cache_v1(p_month_cycle text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_catalog
as $function$
declare
  v_start date;
  v_end date;
begin
  if coalesce(trim(p_month_cycle), '') !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    raise exception 'invalid_payroll_preview_cycle' using errcode = '22023';
  end if;
  if public.dawaa_current_staff_account_id_strict() is null
     or not public.dawaa_current_actor_can(array['manage_payroll']) then
    raise exception 'not_authorized_for_payroll_preview_cache' using errcode = '42501';
  end if;
  select b.cycle_start, b.cycle_end into v_start, v_end
  from public.dawaa_pay_cycle_bounds_v1(to_date(p_month_cycle || '-15', 'YYYY-MM-DD')) b;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'staff_id', c.staff_id,
      'payload', c.payload,
      'computed_at', c.computed_at,
      'stale',
        c.computed_at < now() - interval '2 hours'
        or exists (select 1 from public.payroll_finalized_snapshots_v2 f
                   where f.staff_id = c.staff_id and f.month_cycle = c.month_cycle and f.finalized_at > c.computed_at)
        or exists (select 1 from public.attendance_daily_summary a
                   where a.staff_id = c.staff_id and a.attendance_date between v_start and v_end
                     and a.updated_at > c.computed_at)
        or exists (select 1 from public.staff_payroll_manual_entries_v1 m
                   where m.staff_id = c.staff_id and m.month_cycle = c.month_cycle and m.created_at > c.computed_at)
        or exists (select 1 from public.employee_transactions t
                   where t.staff_id = c.staff_id and t.month_cycle = c.month_cycle
                     and greatest(t.created_at, coalesce(t.updated_at, t.created_at)) > c.computed_at)
        or exists (select 1 from public.staff_time_off_requests r
                   where r.staff_id = c.staff_id and coalesce(r.updated_at, r.created_at) > c.computed_at
                     and r.start_date <= v_end and coalesce(r.end_date, r.start_date) >= v_start)
    ))
    from public.dr_wael_payroll_preview_cache_v1 c
    where c.month_cycle = p_month_cycle
      and public.dawaa_can_manage_payroll_staff_id_v1(c.staff_id)
  ), '[]'::jsonb);
end;
$function$;

revoke all on function public.get_dr_wael_payroll_preview_cache_v1(text) from public;
grant execute on function public.get_dr_wael_payroll_preview_cache_v1(text) to anon, authenticated;
