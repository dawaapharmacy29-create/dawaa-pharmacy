-- Investigation read model. A recorded sale identifies the invoice recorder, not physical
-- custody or responsibility. No financial decisions, employee penalties or stock adjustments.
-- Legacy counted_at/count_by identify the saved record; actual B-Connect counter/time must
-- be populated by the future evidence importer, never inferred from the uploader.
-- The future B-Connect importer must distinguish the physical counter from the upload actor.
alter table public.inventory_count_items
  add column if not exists physical_counted_at timestamptz,
  add column if not exists physical_counter_staff_id uuid references public.staff(id),
  add column if not exists physical_count_evidence_ref text;

create or replace function public.list_inventory_shortage_trace_cases_v1(p_cycle_start date,p_branch text)
returns jsonb language plpgsql stable security definer set search_path=public,pg_catalog as $$
declare v_branch text:=public.dawaa_customer_request_branch_key(p_branch);
begin
  if public.dawaa_current_staff_account_id_strict() is null or v_branch not in ('shokry','elshamy')
     or not coalesce(public.inventory_count_actor_allows_branch_v1('manage',p_branch),false) then
    raise exception 'not_authorized' using errcode='42501';
  end if;
  if p_cycle_start is null or extract(day from p_cycle_start)<>26 then raise exception 'invalid_cycle'; end if;
  return coalesce((select jsonb_agg(to_jsonb(q) order by q.counted_at desc,q.id)
    from (select c.id,c.product_code,c.item_name,c.counted_at,c.shortage_qty,c.status
      from public.inventory_stock_shortage_cases c
      where c.branch_key=v_branch and c.cycle_start=p_cycle_start and c.status<>'voided') q),'[]'::jsonb);
end; $$;

create or replace function public.inventory_shortage_trace_v1(p_case_id uuid)
returns jsonb language plpgsql stable security definer set search_path=public,pg_catalog as $$
declare
  c public.inventory_stock_shortage_cases%rowtype;
  v_branch text;
  v_previous jsonb;
  v_from timestamptz;
  v_until timestamptz;
  v_fallback boolean;
begin
  if public.dawaa_current_staff_account_id_strict() is null then raise exception 'not_authorized' using errcode='42501'; end if;
  select * into c from public.inventory_stock_shortage_cases where id=p_case_id;
  if not found then raise exception 'not_authorized' using errcode='42501'; end if;
  v_branch:=case c.branch_key when 'shokry' then 'فرع شكري' when 'elshamy' then 'فرع الشامي' end;
  if not coalesce(public.inventory_count_actor_allows_branch_v1('manage',v_branch),false) then raise exception 'not_authorized' using errcode='42501'; end if;
  v_until:=c.counted_at;
  select jsonb_build_object('item_id',i.id,'session_id',s.id,'recorded_at',i.counted_at,
    'recorded_by',coalesce(a.staff_name,a.name),'physical_counted_at',case when nullif(btrim(i.physical_count_evidence_ref),'') is not null then i.physical_counted_at end,
    'physical_counter',case when nullif(btrim(i.physical_count_evidence_ref),'') is not null then p.name end,'reviewed_by',coalesce(r.staff_name,r.name,s.reviewer_staff_name),
    'reviewed_at',i.reviewed_at,'actual_qty',coalesce(i.reviewed_qty,i.actual_qty),'expected_qty',i.expected_qty,
    'identity_kind',case when p.id is not null and nullif(btrim(i.physical_count_evidence_ref),'') is not null then 'physical_counter_evidence' else 'recorded_by_not_verified_physical_counter' end,
    'time_kind',case when i.physical_counted_at is not null and nullif(btrim(i.physical_count_evidence_ref),'') is not null then 'physical_count_evidence' else 'recorded_at_not_verified_physical_time' end)
    into v_previous
    from public.inventory_count_items i join public.inventory_count_sessions s on s.id=i.session_id
    left join public.staff p on p.id=i.physical_counter_staff_id
    left join public.staff_accounts a on a.id=i.counted_by_staff_id
    left join public.staff_accounts r on r.id=i.reviewed_by_staff_id
    where i.product_code=c.product_code and public.dawaa_customer_request_branch_key(s.branch)=c.branch_key
      and coalesce(case when nullif(btrim(i.physical_count_evidence_ref),'') is not null then i.physical_counted_at end,i.counted_at)<v_until and i.actual_qty is not null and s.status='closed'
      and i.review_result in ('confirmed','corrected')
    order by coalesce(case when nullif(btrim(i.physical_count_evidence_ref),'') is not null then i.physical_counted_at end,i.counted_at) desc,i.id desc limit 1;
  v_fallback:=v_previous is null;
  v_from:=coalesce((v_previous->>'physical_counted_at')::timestamptz,(v_previous->>'recorded_at')::timestamptz,v_until-interval '30 days');
  return (
    with lines as materialized (
      select i.id,i.invoice_id,i.invoice_number,i.quantity,i.customer_code,
        coalesce(nullif(btrim(s.staff_name),''),nullif(btrim(s.seller_name),''),nullif(btrim(s.normalized_seller_name),''),'غير معروف') seller,
        s.staff_id, s.invoice_type,s.save_status,
        s.invoice_datetime event_at,i.invoice_date item_date,
        s.close_datetime,
        coalesce(i.raw_data->>'returned_quantity',i.raw_data->>'returned') return_raw
      from public.sales_invoice_items_v21 i join public.sales_invoices s on s.id=i.invoice_id
      where i.product_code=c.product_code and i.branch=v_branch and s.branch=v_branch
        and (s.invoice_datetime>v_from and s.invoice_datetime<=v_until
          or (s.invoice_datetime is null and (i.invoice_date at time zone 'Africa/Cairo')::date between
            (v_from at time zone 'Africa/Cairo')::date and (v_until at time zone 'Africa/Cairo')::date))
    ), classified as (
      select *,
        case when event_at is null then 'date_only'
             else 'timestamp_recorded' end time_quality,
        case when btrim(coalesce(customer_code,'')) in ('170','10') then 'transfer'
             when coalesce(save_status,'')~ '(ملغا|ملغاة|محذوف|الغاء|إلغاء)' then 'cancelled'
             when coalesce(invoice_type,'')~ '(مرتجع|ارجاع|إرجاع)' or quantity<0 then 'return'
             when coalesce(save_status,'')='تم حفظها' and quantity>0 then 'saved_invoice'
             else 'unclassified' end kind
      from lines
    ), sellers as (
      select seller,staff_id,count(distinct invoice_id) invoices,sum(quantity) gross_recorded_qty,
        min(event_at) first_at,max(event_at) last_at
      from classified where time_quality='timestamp_recorded' and kind='saved_invoice'
      group by seller,staff_id
    ), movements as (
      select movement_date,movement_type,quantity,source,source_ref from public.product_movement_evidence
      where product_code=c.product_code and public.dawaa_customer_request_branch_key(branch)=c.branch_key
        and movement_date between (v_from at time zone 'Africa/Cairo')::date and (v_until at time zone 'Africa/Cairo')::date
      order by movement_date desc limit 200
    )
    select jsonb_build_object('case_id',c.id,'branch',v_branch,'product_code',c.product_code,'item_name',c.item_name,
      'shortage_qty',c.shortage_qty,'previous_count',v_previous,'window_start',v_from,'window_end',v_until,
      'fallback_30_days',v_fallback,'window_basis','recorded timestamps only; not verified custody',
      'sellers',coalesce((select jsonb_agg(to_jsonb(z) order by z.invoices desc,z.seller) from sellers z),'[]'::jsonb),
      'invoice_line_count',(select count(*) from classified),
      'date_only_count',(select count(*) from classified where time_quality='date_only'),
      'invoice_lines',coalesce((select jsonb_agg(to_jsonb(z) order by z.event_at desc nulls last,z.invoice_number)
        from (select invoice_id,invoice_number,seller,staff_id,event_at,item_date,close_datetime,quantity,return_raw,invoice_type,save_status,time_quality,kind
          from classified order by event_at desc nulls last,item_date desc,id limit 200) z),'[]'::jsonb),
      'movements',coalesce((select jsonb_agg(to_jsonb(m)) from movements m),'[]'::jsonb),
      'movement_time_precision','day_only','detail_limit',200)
  );
end; $$;
revoke all on function public.list_inventory_shortage_trace_cases_v1(date,text),public.inventory_shortage_trace_v1(uuid) from public,anon,authenticated;
grant execute on function public.list_inventory_shortage_trace_cases_v1(date,text),public.inventory_shortage_trace_v1(uuid) to anon,authenticated;
