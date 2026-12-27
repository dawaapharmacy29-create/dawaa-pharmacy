-- The previous cycle is refreshed on change or every 12 hours, but was trusted for one hour only, so opening a
-- payroll after that recomputed the whole branch's list lines (up to 48 s) for every employee.
create or replace function public.payroll_list_lines_for_staff_v1(p_staff_id text, p_month_cycle text)
returns table(medicine_id text, product_code text, units numeric, rate numeric)
language plpgsql stable security definer set search_path to 'public', 'pg_catalog'
as $function$
declare
  v_start date;
  v_end date;
begin
  if exists (select 1 from public.payroll_list_lines_cache_state_v1 s
             where s.month_cycle = p_month_cycle and s.refreshed_at > now() - interval '13 hours') then
    return query select c.medicine_id, nullif(c.product_code, ''), c.units, c.rate
      from public.payroll_list_lines_cache_v1 c where c.month_cycle = p_month_cycle and c.seller_id = p_staff_id;
    return;
  end if;
  select cycle_start, cycle_end into v_start, v_end
  from public.dawaa_pay_cycle_bounds_v1(to_date(p_month_cycle || '-25', 'YYYY-MM-DD'));
  return query select l.medicine_id, l.product_code, l.units, l.rate
    from public.get_list_incentive_invoice_lines_v1(v_start, v_end, null) l
    where l.seller_id = p_staff_id and l.kind = 'list' and l.attribution = 'eligible';
end;
$function$;

-- Sales already mark the cache for a refresh; an edit to the incentive list has to as well.
create or replace function public.dawaa_mark_incentive_list_changed_v1()
returns trigger
language plpgsql security definer set search_path to 'public', 'pg_catalog'
as $function$
begin
  update public.app_refresh_flags
     set is_pending = true, last_triggered_at = now(), updated_at = now()
   where flag_key in ('payroll_list_lines', 'payroll_list_lines_prev');
  return null;
end;
$function$;
revoke all on function public.dawaa_mark_incentive_list_changed_v1() from public, anon, authenticated;

drop trigger if exists trg_mark_incentive_list_changed_v1 on public.incentive_medicines;
create trigger trg_mark_incentive_list_changed_v1
  after insert or update or delete on public.incentive_medicines
  for each statement execute function public.dawaa_mark_incentive_list_changed_v1();
