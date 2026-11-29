-- Read the protected verified-returns evidence through the aggregate only.
-- The underlying invoice-line reader and evidence table retain their existing grants.
create or replace function public.get_doctor_competition_invoice_incentives_v1(
  p_start date, p_end date, p_branch text default null
)
returns table(staff_id text, branch text, list_units numeric, stagnant_units numeric, incentive_egp numeric)
language plpgsql stable security definer
set search_path = public, pg_catalog
as $function$
declare
  v_scope text := public.dawaa_current_sales_invoice_scope_v1(array[
    'view_dashboard', 'view_sales', 'view_invoice_import', 'view_all_invoices',
    'import_sales_invoices', 'view_quarterly_incentives', 'view_points'
  ]);
  v_branch text := nullif(btrim(p_branch), '');
begin
  if p_start is null or p_end is null or p_end < p_start or p_end - p_start > 100 then
    raise exception 'invoice_incentive_invalid_range' using errcode = '22023';
  end if;
  if v_scope is null or v_scope = 'NONE' then
    raise exception 'invoice_incentive_not_authorized' using errcode = '42501';
  end if;
  if v_scope <> 'ALL' then
    if v_branch is not null and public.dawaa_customer_request_branch_key(v_branch)
        is distinct from public.dawaa_customer_request_branch_key(v_scope) then
      return;
    end if;
    v_branch := v_scope;
  end if;

  return query
  select l.seller_id, l.branch,
         coalesce(sum(l.units) filter (where l.kind = 'list'), 0),
         coalesce(sum(l.units) filter (where l.kind = 'stagnant'), 0),
         sum(l.units * l.rate)
  from public.get_list_incentive_invoice_lines_v1(p_start, p_end, v_branch) l
  where l.attribution = 'eligible'
    and (v_scope = 'ALL' or (
      exists (select 1 from public.sales_invoices h
              where h.id = l.invoice_id and h.sale_date = l.sale_date and h.branch = v_scope)
      and exists (select 1 from public.sales_invoice_items_v21 i
                  where i.invoice_id = l.invoice_id and i.line_no = l.line_no
                    and btrim(i.product_code) = l.product_code and i.branch = v_scope)
    ))
  group by l.seller_id, l.branch;
end;
$function$;
