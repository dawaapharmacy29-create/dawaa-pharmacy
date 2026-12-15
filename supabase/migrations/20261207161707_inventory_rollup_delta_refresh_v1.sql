set local lock_timeout = '1500ms';
set local statement_timeout = '10s';
do $guard$
begin
  if md5(pg_get_functiondef('public.dawaa_inventory_sales_rebuild_v1(date)'::regprocedure)) <> '07db6622b03fb1d9d8dfda8182d1dd0e'
    or md5(pg_get_functiondef('public.dawaa_inventory_seller_rebuild_v1(date)'::regprocedure)) <> 'baad4b4453bda4a7b1da4546cb276217' then
    raise exception 'inventory_definition_changed';
  end if;
  if exists(select 1 from cron.job_run_details where jobid in (107,108) and status in ('running','starting','connecting')) then
    raise exception 'inventory_cron_in_progress';
  end if;
  if not pg_try_advisory_xact_lock(hashtextextended('dawaa.inventory_sales_rebuild.v1',0)) then
    raise exception 'inventory_refresh_busy';
  end if;
end
$guard$;
-- REVIEW CANDIDATE ONLY. Not a migration; do not apply to production without parity and concurrency checks.
-- Preserves source aggregation, return count and seller retention; writes only changed/new/missing rollup keys.
CREATE OR REPLACE FUNCTION public.dawaa_inventory_sales_rebuild_v1(p_from date)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  v_n int;
begin
  if not pg_try_advisory_xact_lock(hashtextextended('dawaa.inventory_sales_rebuild.v1', 0)) then
    raise exception 'inventory_refresh_busy' using errcode = '55P03';
  end if;
  with desired(day, branch, code, name, qty, value, invoices) as materialized (
with si as (
    select s.branch, s.invoice_number, max(s.net_amount) net from public.sales_invoices s
    where s.invoice_date >= ((p_from - 2)::timestamp at time zone 'UTC') and s.branch in ('فرع شكري', 'فرع الشامي')
    group by 1, 2)
  select (i.invoice_date at time zone 'UTC')::date, i.branch, btrim(i.product_code), max(i.product_name),
         sum(i.quantity - coalesce(nullif(i.raw_data->>'returned_quantity', '')::numeric, 0)),
         coalesce(sum(i.line_total), 0), count(distinct i.invoice_number)
  from public.sales_invoice_items_v21 i
  left join si on si.invoice_number = i.invoice_number and si.branch = i.branch
  where i.invoice_date >= (p_from::timestamp at time zone 'UTC')
    and i.branch in ('فرع شكري', 'فرع الشامي')
    and btrim(coalesce(i.customer_code, '')) not in ('170', '10')
    and nullif(btrim(coalesce(i.product_code, '')), '') is not null
    and not public.dawaa_inventory_is_service_v1(i.product_name)
    and (si.net is null or coalesce(i.line_total, 0) <= greatest(si.net, 0) * 1.3 + 50)
  group by 1, 2, 3
  ), removed as (
    delete from public.inventory_sales_daily t
    where t.day >= p_from
      and not exists (select 1 from desired d where d.day = t.day and d.branch = t.branch and d.code = t.code)
    returning 1
  ), written as (
    insert into public.inventory_sales_daily as t (day, branch, code, name, qty, value, invoices)
    select d.day, d.branch, d.code, d.name, d.qty, d.value, d.invoices from desired d
    where not exists (select 1 from public.inventory_sales_daily existing where existing.day = d.day and existing.branch = d.branch and existing.code = d.code
      and (existing.name, existing.qty, existing.value, existing.invoices) is not distinct from (d.name, d.qty, d.value, d.invoices))
    on conflict (day, branch, code) do update set name = excluded.name, qty = excluded.qty, value = excluded.value, invoices = excluded.invoices
      where (t.name, t.qty, t.value, t.invoices) is distinct from (excluded.name, excluded.qty, excluded.value, excluded.invoices)
    returning 1
  )
  select count(*)::integer into v_n from desired;
  perform public.dawaa_inventory_seller_rebuild_v1(p_from);
  return v_n;
end;
$function$;

CREATE OR REPLACE FUNCTION public.dawaa_inventory_seller_rebuild_v1(p_from date)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  v_n int;
begin
  if not pg_try_advisory_xact_lock(hashtextextended('dawaa.inventory_sales_rebuild.v1', 0)) then
    raise exception 'inventory_refresh_busy' using errcode = '55P03';
  end if;
  with desired(day, branch, seller, code, qty, value, invoices) as materialized (
select (i.invoice_date at time zone 'UTC')::date, i.branch,
         coalesce(public.dawaa_seller_key_v1(s.normalized_seller_name), public.dawaa_seller_key_v1(s.seller_name), 'مش معروف'),
         btrim(i.product_code),
         sum(i.quantity - coalesce(nullif(i.raw_data->>'returned_quantity', '')::numeric, 0)),
         coalesce(sum(i.line_total), 0), count(distinct i.invoice_number)
  from public.sales_invoice_items_v21 i
  join public.sales_invoices s on s.id = i.invoice_id
  where i.invoice_date >= (p_from::timestamp at time zone 'UTC')
    and i.branch in ('فرع شكري', 'فرع الشامي')
    and btrim(coalesce(i.customer_code, '')) not in ('170', '10')
    and nullif(btrim(coalesce(i.product_code, '')), '') is not null
    and not public.dawaa_inventory_is_service_v1(i.product_name)
    and coalesce(i.line_total, 0) <= greatest(coalesce(s.net_amount, s.total_amount, 0), 0) * 1.3 + 50
  group by 1, 2, 3, 4
  ), removed as (
    delete from public.inventory_sales_seller_daily t
    where (t.day >= p_from or t.day < (now() at time zone 'Africa/Cairo')::date - 120)
      and not exists (select 1 from desired d where d.day = t.day and d.branch = t.branch and d.seller = t.seller and d.code = t.code)
    returning 1
  ), written as (
    insert into public.inventory_sales_seller_daily as t (day, branch, seller, code, qty, value, invoices)
    select d.day, d.branch, d.seller, d.code, d.qty, d.value, d.invoices from desired d
    where not exists (select 1 from public.inventory_sales_seller_daily existing where existing.day = d.day and existing.branch = d.branch and existing.seller = d.seller and existing.code = d.code
      and (existing.qty, existing.value, existing.invoices) is not distinct from (d.qty, d.value, d.invoices))
    on conflict (day, branch, seller, code) do update set qty = excluded.qty, value = excluded.value, invoices = excluded.invoices
      where (t.qty, t.value, t.invoices) is distinct from (excluded.qty, excluded.value, excluded.invoices)
    returning 1
  )
  select count(*)::integer into v_n from desired;
  return v_n;
end;
$function$;
