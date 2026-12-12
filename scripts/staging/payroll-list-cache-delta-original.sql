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
  delete from public.payroll_list_lines_cache_v1 where month_cycle = v_cycle;
  insert into public.payroll_list_lines_cache_v1 (month_cycle, seller_id, medicine_id, product_code, units, rate)
  select v_cycle, l.seller_id, l.medicine_id, coalesce(l.product_code, ''), sum(l.units), max(l.rate)
  from public.get_list_incentive_invoice_lines_v1(v_start, v_end, null) l
  where l.kind = 'list' and l.attribution = 'eligible' and l.seller_id is not null and l.medicine_id is not null
  group by l.seller_id, l.medicine_id, coalesce(l.product_code, '');
  get diagnostics v_n = row_count;
  insert into public.payroll_list_lines_cache_state_v1 values (v_cycle, now(), v_n)
  on conflict (month_cycle) do update set refreshed_at = excluded.refreshed_at, line_count = excluded.line_count;
  return v_n;
end;
$function$;
