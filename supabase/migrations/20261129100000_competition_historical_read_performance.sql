-- Pre-filter invoice lines against the incentive catalog before aggregating returns
-- and resolve eligible sellers once per request. Preserve the deployed returns rules.
do $patch$
declare
  v_def text := pg_get_functiondef('public.get_list_incentive_invoice_lines_v1(date,date,text)'::regprocedure);
  v_start integer := strpos(v_def, '  ), catalog as (');
  v_end integer := strpos(v_def, '  ), ranked as (');
  v_catalog text;
begin
  if v_start = 0 or v_end <= v_start
     or strpos(v_def, '  with headers as (') = 0
     or strpos(v_def, '    where h.header_count = 1') = 0 then
    raise exception 'competition_list_source_definition_changed';
  end if;
  v_catalog := substr(v_def, v_start + length('  ), catalog as ('), v_end - v_start - length('  ), catalog as ('));
  v_def := overlay(v_def placing '' from v_start for v_end - v_start);
  v_def := replace(v_def, '  with headers as (',
    '  with catalog as materialized (' || v_catalog || '  ), eligible as materialized (
      select distinct staff_id from public.get_eligible_doctor_accounts()
    ), headers as (');
  v_def := replace(v_def, '    where h.header_count = 1',
    '    where h.header_count = 1
      and exists (select 1 from catalog c where c.product_code = btrim(i.product_code))');
  v_def := replace(v_def,
    'when exists (select 1 from public.get_eligible_doctor_accounts() a where a.staff_id = p.seller)',
    'when e.staff_id is not null');
  if strpos(v_def, 'when e.staff_id is not null') = 0 or strpos(v_def, '  from priced p') = 0 then
    raise exception 'competition_list_eligibility_definition_changed';
  end if;
  v_def := replace(v_def, '  from priced p', '  from priced p left join eligible e on e.staff_id = p.seller');
  execute v_def;
end
$patch$;

-- Aggregate the report from one bounded invoice scan while retaining invoker RLS.
CREATE OR REPLACE FUNCTION public.get_doctor_competition_design_pack_v1(p_start date, p_end date, p_branch text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_catalog'
 SET jit TO 'off'
AS $function$
declare
  v_branch text := nullif(btrim(coalesce(p_branch, '')), '');
  v_sales jsonb;
  v_hours jsonb;
  v_requests jsonb;
  v_last_sale date;
  v_last_import timestamptz;
begin
  if p_start is null or p_end is null or p_end < p_start or p_end - p_start > 100 then
    raise exception 'design_pack_invalid_range' using errcode = '22023';
  end if;
  if v_branch in ('الكل', 'كل الفروع') then
    v_branch := null;
  end if;

  with base as materialized (
    select v.sale_date as sale_day, v.created_at,
           coalesce(nullif(btrim(v.branch), ''), 'غير محدد') as branch,
           coalesce(nullif(btrim(v.seller_name), ''), nullif(btrim(v.staff_name), ''), nullif(btrim(v.normalized_seller_name), '')) as seller,
           nullif(v.staff_id, '') as staff_id,
           extract(hour from v.invoice_datetime at time zone 'Africa/Cairo')::int as sale_hour,
           coalesce(nullif(v.net_total, 0), nullif(v.net_amount, 0), nullif(v.discounted_amount, 0),
                    nullif(v.total_amount, 0), nullif(v.amount, 0), 0)::numeric as amount
    from public.dawaa_sales_invoices_dashboard_v1 v
    where v.invoice_date >= p_start and v.invoice_date < (p_end + 1)::timestamp
      and (v_branch is null or v.branch = v_branch)
  ), sales_rows as (
    select sale_day, branch, seller, staff_id, sum(amount) as sales, count(*) as invoices
    from base where seller ~ '^\s*د([/\.\s]|$)'
    group by 1, 2, 3, 4
  ), hour_rows as (
    select sale_day, branch, sale_hour, count(*) as invoices
    from base where sale_hour is not null
    group by 1, 2, 3
  )
  select
    (select coalesce(jsonb_agg(jsonb_build_object('day', sale_day, 'branch', branch,
      'seller', seller, 'staff_id', staff_id, 'sales', round(sales, 2), 'invoices', invoices)), '[]'::jsonb)
     from sales_rows),
    (select coalesce(jsonb_agg(jsonb_build_object('day', sale_day, 'branch', branch,
      'hour', sale_hour, 'invoices', invoices)), '[]'::jsonb) from hour_rows),
    max(sale_day), max(created_at)
  into v_sales, v_hours, v_last_sale, v_last_import
  from base;

  select coalesce(jsonb_agg(jsonb_build_object('day', q.request_day, 'branch', q.branch, 'staff_id', q.staff_id, 'name', q.staff_name,
           'requests', q.requests, 'fulfilled', q.fulfilled)), '[]'::jsonb)
    into v_requests
  from (
    select (r.created_at at time zone 'Africa/Cairo')::date as request_day,
           r.branch,
           r.primary_responsible_id::text as staff_id,
           r.primary_responsible_name as staff_name,
           count(*) as requests,
           count(*) filter (where r.status in ('delivered', 'available')) as fulfilled
    from public.customer_requests r
    where r.created_at >= (p_start::timestamp at time zone 'Africa/Cairo')
      and r.created_at < ((p_end + 1)::timestamp at time zone 'Africa/Cairo')
      and coalesce(r.status, '') <> 'cancelled'
      and (v_branch is null or public.dawaa_customer_request_branch_key(r.branch) = public.dawaa_customer_request_branch_key(v_branch))
    group by 1, 2, 3, 4
  ) q;

  return jsonb_build_object('sales', v_sales, 'hours', v_hours, 'requests', v_requests,
    'last_sale_date', v_last_sale, 'last_import_at', v_last_import);
end;
$function$;
