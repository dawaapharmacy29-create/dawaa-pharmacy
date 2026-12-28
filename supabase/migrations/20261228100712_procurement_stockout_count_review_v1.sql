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
      coalesce(st.branch_stock,0) as branch_stock,
      coalesce(st.warehouse_stock,0) as warehouse_stock,
      v_stock_day as stock_day,
      issue.status as shortage_status,
      issue.current_qty as shortage_current_qty,
      issue.min_qty as shortage_min_qty,
      issue.requested_qty as shortage_requested_qty
    from public.sales_invoices i
    left join public.sales_invoice_items_v21 l on l.invoice_id=i.id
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

create or replace function public.procurement_count_sessions_v1(
  p_branch text default null, p_offset integer default 0, p_limit integer default 50
)
returns jsonb
language plpgsql stable security definer set search_path=pg_catalog,public
as $$
declare v_result jsonb;
begin
  perform public.procurement_reader_v1();
  if p_offset is null or p_offset<0 or p_limit is null or p_limit<1 or p_limit>100
     or (p_branch is not null and p_branch not in ('فرع شكري','فرع الشامي')) then
    raise exception 'invalid_scope';
  end if;

  with filtered as materialized (
    select s.id,s.title,s.branch,s.count_type,s.status,s.due_date,s.week_start,s.created_at,
      s.submitted_at,s.closed_at,s.responsible_staff_name
    from public.inventory_count_sessions s
    where p_branch is null or s.branch=p_branch
    order by s.created_at desc,s.id
    offset p_offset limit p_limit
  ),
  stats as (
    select s.id,count(i.id)::integer as item_count,
      count(i.id) filter(where i.actual_qty is not null)::integer as counted_count,
      count(i.id) filter(where i.difference is not null and i.difference<>0)::integer as difference_count
    from filtered s left join public.inventory_count_items i on i.session_id=s.id
    group by s.id
  )
  select jsonb_build_object(
    'count',(select count(*)::integer from public.inventory_count_sessions s
      where p_branch is null or s.branch=p_branch),
    'rows',coalesce(jsonb_agg(jsonb_build_object(
      'id',s.id,'title',s.title,'branch',s.branch,'count_type',s.count_type,'status',s.status,
      'due_date',s.due_date,'week_start',s.week_start,'created_at',s.created_at,
      'submitted_at',s.submitted_at,'closed_at',s.closed_at,
      'responsible_staff_name',s.responsible_staff_name,
      'item_count',coalesce(st.item_count,0),'counted_count',coalesce(st.counted_count,0),
      'difference_count',coalesce(st.difference_count,0)
    ) order by s.created_at desc,s.id),'[]'::jsonb)
  ) into v_result
  from filtered s left join stats st on st.id=s.id;

  return v_result;
end $$;

revoke all on function public.procurement_count_sessions_v1(text,integer,integer) from public;
grant execute on function public.procurement_count_sessions_v1(text,integer,integer) to anon,authenticated;

create or replace function public.procurement_count_items_v1(
  p_session_id uuid, p_offset integer default 0, p_limit integer default 100
)
returns jsonb
language plpgsql stable security definer set search_path=pg_catalog,public
as $$
declare v_result jsonb;
begin
  perform public.procurement_reader_v1();
  if p_session_id is null or p_offset is null or p_offset<0
     or p_limit is null or p_limit<1 or p_limit>200 then
    raise exception 'invalid_scope';
  end if;
  if not exists(select 1 from public.inventory_count_sessions s where s.id=p_session_id) then
    raise exception 'count_session_not_found';
  end if;

  select jsonb_build_object(
    'count',(select count(*)::integer from public.inventory_count_items i where i.session_id=p_session_id),
    'rows',coalesce((
      select jsonb_agg(to_jsonb(page_rows) order by page_rows.item_name,page_rows.product_code)
      from (
        select i.id,i.product_code,i.item_name,i.expected_qty,i.actual_qty,i.difference,
          i.reason,i.action,i.expiry_date,i.reviewed_qty,i.review_result,i.counted_at,i.reviewed_at
        from public.inventory_count_items i
        where i.session_id=p_session_id
        order by i.item_name,i.product_code,i.id
        offset p_offset limit p_limit
      ) page_rows
    ),'[]'::jsonb)
  ) into v_result;

  return v_result;
end $$;

revoke all on function public.procurement_count_items_v1(uuid,integer,integer) from public;
grant execute on function public.procurement_count_items_v1(uuid,integer,integer) to anon,authenticated;

notify pgrst,'reload schema';
