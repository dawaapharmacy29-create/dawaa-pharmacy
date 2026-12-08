-- Rollback only. Restores exact production function definitions captured before delta deployment.
-- Does not touch source or rollup data. Run only if the delta release needs reversal.
CREATE OR REPLACE FUNCTION public.dawaa_inventory_sales_rebuild_v1(p_from date)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  v_n int;
begin
  delete from public.inventory_sales_daily where day >= p_from;
  insert into public.inventory_sales_daily (day, branch, code, name, qty, value, invoices)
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
  group by 1, 2, 3;
  get diagnostics v_n = row_count;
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
  delete from public.inventory_sales_seller_daily where day >= p_from or day < (now() at time zone 'Africa/Cairo')::date - 120;
  insert into public.inventory_sales_seller_daily (day, branch, seller, code, qty, value, invoices)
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
  group by 1, 2, 3, 4;
  get diagnostics v_n = row_count;
  return v_n;
end;
$function$;
