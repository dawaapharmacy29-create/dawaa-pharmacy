-- branch_sales_targets keeps one row per branch with no cycle. Once a cycle's payroll is
-- finalized, the daily target-bonus job must not recompute it against the next cycle's target.
create or replace function public.settle_target_achievement_bonus()
returns integer
language plpgsql
security definer
set search_path to 'public', 'pg_catalog'
as $function$
declare
  v_cycle_start date;
  v_cycle_end date;
  v_count integer;
begin
  if extract(day from current_date) > 25 then
    v_cycle_end := (date_trunc('month', current_date) + interval '24 days')::date;
  else
    v_cycle_end := (date_trunc('month', current_date) - interval '1 month' + interval '24 days')::date;
  end if;
  v_cycle_start := (date_trunc('month', v_cycle_end) - interval '1 month' + interval '25 days')::date;

  if v_cycle_end >= current_date then
    return 0;
  end if;
  if exists (select 1 from public.payroll_finalized_snapshots_v2 f where f.month_cycle = to_char(v_cycle_end, 'YYYY-MM')) then
    return 0;
  end if;

  select public.settle_target_achievement_bonus_v1_internal(v_cycle_start, v_cycle_end)
  into v_count;
  return v_count;
end;
$function$;

create or replace function public.settle_target_achievement_bonus(p_cycle_start date, p_cycle_end date)
returns integer
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_count integer;
begin
  if p_cycle_end >= current_date then
    raise exception 'target bonus can only be settled after the cycle closes';
  end if;
  if exists (select 1 from public.payroll_finalized_snapshots_v2 f where f.month_cycle = to_char(p_cycle_end, 'YYYY-MM')) then
    raise exception 'target bonus cycle already closed in payroll' using errcode = '55000';
  end if;
  -- Preserve the verified v1 implementation while enforcing the financial close gate.
  select public.settle_target_achievement_bonus_v1_internal(p_cycle_start, p_cycle_end) into v_count;
  return v_count;
end;
$function$;
