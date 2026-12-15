set local lock_timeout = '1500ms';
set local statement_timeout = '10s';
do $guard$
begin
  if md5(pg_get_functiondef('public.refresh_payroll_list_lines_cache_v1(text)'::regprocedure)) <> '9a9ce40eee22e25ec34210bf91f12e41' then
    raise exception 'payroll_cache_definition_changed';
  end if;
  if exists(select 1 from cron.job_run_details where jobid in (105,110) and status in ('running','starting','connecting')) then
    raise exception 'payroll_cache_cron_in_progress';
  end if;
  if exists(select 1 from pg_stat_activity where pid <> pg_backend_pid() and state='active' and query ilike '%refresh_payroll_list_lines_cache_v1%') then
    raise exception 'payroll_cache_refresh_in_progress';
  end if;
end
$guard$;
-- Review only; no production migration. Exact aggregation and cache freshness retained.
CREATE OR REPLACE FUNCTION public.refresh_payroll_list_lines_cache_v1(p_month_cycle text DEFAULT NULL::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  v_cycle text := coalesce(p_month_cycle, to_char(((now() at time zone 'Africa/Cairo')::date + 6), 'YYYY-MM'));
  v_start date;
  v_end date;
  v_n integer;
begin
  if v_cycle !~ '^\d{4}-(0[1-9]|1[0-2])$' then raise exception 'invalid_month_cycle' using errcode = '22023'; end if;
  select cycle_start, cycle_end into v_start, v_end
  from public.dawaa_pay_cycle_bounds_v1(to_date(v_cycle || '-25', 'YYYY-MM-DD'));
  if not pg_try_advisory_xact_lock(hashtextextended('dawaa.payroll_list_lines_cache.v1:' || v_cycle, 0)) then
    raise exception 'payroll_list_refresh_busy' using errcode = '55P03';
  end if;
  with desired(month_cycle, seller_id, medicine_id, product_code, units, rate) as materialized (
select v_cycle, l.seller_id, l.medicine_id, coalesce(l.product_code, ''), sum(l.units), max(l.rate)
  from public.get_list_incentive_invoice_lines_v1(v_start, v_end, null) l
  where l.kind = 'list' and l.attribution = 'eligible' and l.seller_id is not null and l.medicine_id is not null
  group by l.seller_id, l.medicine_id, coalesce(l.product_code, '')
  ), removed as (
    delete from public.payroll_list_lines_cache_v1 t
    where t.month_cycle = v_cycle
      and not exists (select 1 from desired d where d.month_cycle = t.month_cycle and d.seller_id = t.seller_id and d.medicine_id = t.medicine_id and d.product_code = t.product_code)
    returning 1
  ), written as (
    insert into public.payroll_list_lines_cache_v1 as t (month_cycle, seller_id, medicine_id, product_code, units, rate)
    select d.month_cycle, d.seller_id, d.medicine_id, d.product_code, d.units, d.rate from desired d
    where not exists (select 1 from public.payroll_list_lines_cache_v1 e where e.month_cycle = d.month_cycle and e.seller_id = d.seller_id and e.medicine_id = d.medicine_id and e.product_code = d.product_code
      and (e.units, e.rate) is not distinct from (d.units, d.rate))
    on conflict (month_cycle, seller_id, medicine_id, product_code) do update set units=excluded.units, rate=excluded.rate
      where (t.units,t.rate) is distinct from (excluded.units,excluded.rate)
    returning 1
  )
  select count(*)::integer into v_n from desired;
  insert into public.payroll_list_lines_cache_state_v1 values (v_cycle, now(), v_n)
  on conflict (month_cycle) do update set refreshed_at = excluded.refreshed_at, line_count = excluded.line_count;
  return v_n;
end;
$function$;
