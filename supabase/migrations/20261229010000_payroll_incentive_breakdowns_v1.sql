-- How each employee's monthly incentive was worked out, kept for the statement PDF.
-- Explains an amount only: payroll never reads this table.
create table if not exists public.payroll_incentive_breakdowns_v1 (
  staff_id uuid not null references public.staff(id),
  month_cycle text not null check (month_cycle ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  breakdown jsonb not null check (
    jsonb_typeof(breakdown) = 'object'
    and coalesce(breakdown->>'unit' in ('points', 'egp'), false)
    and coalesce(jsonb_typeof(breakdown->'items') = 'array', false)
    and coalesce(jsonb_typeof(breakdown->'total') = 'number', false)
  ),
  updated_at timestamptz not null default now(),
  primary key (staff_id, month_cycle)
);

alter table public.payroll_incentive_breakdowns_v1 enable row level security;
revoke all on public.payroll_incentive_breakdowns_v1 from public, anon, authenticated;

create or replace function public.get_payroll_incentive_breakdown_v1(p_staff_id uuid, p_month_cycle text)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public','pg_catalog'
as $function$
begin
  if p_staff_id is null or public.dawaa_can_manage_payroll_staff_id_v1(p_staff_id) is not true then
    raise exception 'not_authorized_for_payroll_staff' using errcode = '42501';
  end if;
  return (select b.breakdown from public.payroll_incentive_breakdowns_v1 b
          where b.staff_id = p_staff_id and b.month_cycle = p_month_cycle);
end;
$function$;

revoke execute on function public.get_payroll_incentive_breakdown_v1(uuid, text) from public;
-- The app calls as anon with the session token; the function checks the actor itself.
grant execute on function public.get_payroll_incentive_breakdown_v1(uuid, text) to anon, authenticated, service_role;
