-- Narrow, read-only procurement views for code-5 shortage sales and inventory count evidence.
-- The existing procurement reader is the single authorization boundary for delegated readers.

create or replace function public.procurement_code5_items_v1(
  p_from date, p_to date, p_branch text default null,
  p_offset integer default 0, p_limit integer default 50
)
returns jsonb
language plpgsql stable security definer set search_path=pg_catalog,public
as $$
declare
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  v_upload uuid;
  v_stock_day date;
  v_result jsonb;
begin
  perform public.procurement_reader_v1();
  if p_from is null or p_to is null or p_from>p_to or p_to>v_today
     or p_to-p_from>366 or p_offset is null or p_offset<0
     or p_limit is null or p_limit<1 or p_limit>100
     or (p_branch is not null and p_branch not in ('فرع شكري','فرع الشامي')) then
    raise exception 'invalid_period';
  end if;

  v_upload := public.dawaa_inventory_current_upload_v1(false);
  select u.snapshot_day into v_stock_day
  from public.inventory_stock_uploads u
  where u.id=v_upload and u.status='ready' and u.kind='batches';

  with line_rows as materialized (
    select
      i.id as invoice_id,
      coalesce(nullif(i.invoice_number,''),nullif(i.invoice_no,'')) as invoice_number,
      (i.invoice_date at time zone 'Africa/Cairo')::date as day,
      i.branch,
      i.seller_name,
      l.product_code,
      l.product_name,
      l.quantity,
      l.unit_price,
      coalesce(l.line_total,l.quantity*l.unit_price) as line_amount,
      st.branch_stock as branch_stock,
      st.warehouse_stock as warehouse_stock,
      v_stock_day as stock_day,
      issue.status as shortage_status,
      issue.current_qty as shortage_current_qty,
      issue.min_qty as shortage_min_qty,
      issue.requested_qty as shortage_requested_qty
    from public.sales_invoices i
    left join lateral (
      select li.product_id,li.product_code,li.product_name,li.quantity,li.unit_price,li.line_total
      from public.sales_invoice_items_v21 li where li.invoice_id=i.id
      union all
      select li.product_id,li.product_code,li.product_name,li.quantity,li.unit_price,li.line_total
      from public.sales_invoice_items_v21 li
      where coalesce(nullif(i.invoice_number,''),nullif(i.invoice_no,'')) is not null
        and li.invoice_number=coalesce(nullif(i.invoice_number,''),nullif(i.invoice_no,''))
        and li.branch=i.branch
        and (li.invoice_date at time zone 'Africa/Cairo')::date=(i.invoice_date at time zone 'Africa/Cairo')::date
        and not exists(select 1 from public.sales_invoice_items_v21 by_id where by_id.invoice_id=i.id)
    ) l on true
    left join lateral (
      select
        sum(b.qty) filter(where b.store_kind='main') as branch_stock,
        sum(b.qty) filter(where b.store_kind='doctor') as warehouse_stock
      from public.inventory_stock_batches b
      where v_upload is not null and b.upload_id=v_upload and b.branch=i.branch
        and l.product_code is not null and b.product_code=l.product_code
        and b.store_kind in ('main','doctor')
    ) st on true
    left join lateral (
      select s.status,s.current_qty,s.min_qty,s.requested_qty
      from public.shortage_items s
      where s.branch=i.branch and (
        (l.product_id is not null and s.product_id is not null and s.product_id::text=l.product_id)
        or (l.product_name is not null and lower(trim(s.item_name))=lower(trim(l.product_name)))
      )
      order by case when l.product_id is not null and s.product_id::text=l.product_id then 0 else 1 end,
        s.updated_at desc nulls last
      limit 1
    ) issue on true
    where trim(coalesce(i.customer_code,''))='5'
      and i.invoice_date >= (p_from::timestamp at time zone 'Africa/Cairo')
      and i.invoice_date < ((p_to+1)::timestamp at time zone 'Africa/Cairo')
      and (p_branch is null or i.branch=p_branch)
  )
  select jsonb_build_object(
    'count',count(*)::integer,
    'invoice_count',count(distinct invoice_id)::integer,
    'line_count',count(*) filter(where product_name is not null or product_code is not null)::integer,
    'total',coalesce(sum(line_amount),0),
    'rows',coalesce((
      select jsonb_agg(to_jsonb(page_rows) order by page_rows.day desc,page_rows.invoice_id,page_rows.product_code)
      from (
        select invoice_id,invoice_number,day,branch,seller_name,product_code,product_name,
          quantity,unit_price,line_amount,branch_stock,warehouse_stock,stock_day,
          shortage_status,shortage_current_qty,shortage_min_qty,shortage_requested_qty
        from line_rows
        order by day desc,invoice_id,product_code nulls last
        offset p_offset limit p_limit
      ) page_rows
    ),'[]'::jsonb)
  ) into v_result from line_rows;

  return v_result;
end $$;

revoke all on function public.procurement_code5_items_v1(date,date,text,integer,integer) from public;
grant execute on function public.procurement_code5_items_v1(date,date,text,integer,integer) to anon,authenticated;

