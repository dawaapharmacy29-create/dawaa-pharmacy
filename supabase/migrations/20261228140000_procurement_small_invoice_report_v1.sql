-- Read-only procurement control report: invoice counts under three item lines,
-- user-selected value threshold, and a paginated invoice list.
create or replace function public.list_procurement_small_invoices_v1(
  p_from date,
  p_to date,
  p_branch text default null,
  p_value_limit numeric default null,
  p_offset integer default 0,
  p_limit integer default 20
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_catalog'
as $function$
declare
  result jsonb;
begin
  perform public.procurement_reader_v1();

  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 400 then
    raise exception 'invalid_period' using errcode = '22023';
  end if;
  if p_branch is not null and p_branch not in ('فرع شكري', 'فرع الشامي') then
    raise exception 'inventory_invalid_branch' using errcode = '22023';
  end if;
  if p_value_limit is not null and p_value_limit < 0 then
    raise exception 'invalid_value_limit' using errcode = '22023';
  end if;
  if p_offset < 0 or p_offset > 1000000 or p_limit < 1 or p_limit > 100 then
    raise exception 'invalid_page' using errcode = '22023';
  end if;

  with included as materialized (
    select i.store, i.serial, i.branch, i.payment, i.invoice_day, i.invoice_at,
           i.supplier_code, i.supplier_name, i.supplier_invoice_no,
           coalesce(i.items, 0) items, i.net
    from public.purchase_review_invoices i
    left join public.purchase_review_invoice_flags f
      on f.store = i.store and f.serial = i.serial
    left join public.purchase_review_supplier_terms t
      on t.supplier_code = i.supplier_code
    where i.invoice_day between p_from and p_to
      and (p_branch is null or i.branch = p_branch)
      and not coalesce(f.excluded, false)
      and not coalesce(t.excluded, false)
  ), small as materialized (
    select * from included where items < 3
  ), filtered as materialized (
    select * from small where p_value_limit is null or net <= p_value_limit
  )
  select jsonb_build_object(
    'complete', true,
    'total', (select count(*) from filtered),
    'summary', jsonb_build_object(
      'all_invoice_count', (select count(*) from included),
      'all_value', coalesce((select sum(net) from included), 0),
      'small_invoice_count', (select count(*) from small),
      'small_value', coalesce((select sum(net) from small), 0),
      'under_limit_count', case when p_value_limit is null then null
        else (select count(*) from small where net <= p_value_limit) end,
      'under_limit_value', case when p_value_limit is null then null
        else coalesce((select sum(net) from small where net <= p_value_limit), 0) end
    ),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'store', i.store, 'serial', i.serial, 'branch', i.branch,
        'payment', i.payment, 'invoice_day', i.invoice_day,
        'supplier_code', i.supplier_code, 'supplier_name', i.supplier_name,
        'supplier_invoice_no', i.supplier_invoice_no, 'items', i.items, 'net', i.net
      ) order by i.invoice_at desc, i.store, i.serial)
      from (
        select * from filtered order by invoice_at desc, store, serial
        limit p_limit offset p_offset
      ) i
    ), '[]'::jsonb)
  ) into result;

  return result;
end;
$function$;

revoke all on function public.list_procurement_small_invoices_v1(date, date, text, numeric, integer, integer) from public, anon;
grant execute on function public.list_procurement_small_invoices_v1(date, date, text, numeric, integer, integer) to authenticated;
