
create table public.inventory_request_fulfillment_events_v1(
 id uuid primary key default gen_random_uuid(), fingerprint text not null,item_no integer not null,
 source_item jsonb not null,product_code text not null,confirmed_qty numeric not null check(confirmed_qty>0),
 customer_id uuid,customer_code text,branch text not null,
 action text not null check(action in ('notified','unreachable','declined','sale_confirmed')),
 sale_line_id uuid,sale_evidence jsonb,note text not null,
 actor_id uuid not null,created_at timestamptz not null default now(),
 voided_at timestamptz,voided_by uuid,void_reason text,
 check((action='sale_confirmed' and sale_line_id is not null and sale_evidence is not null) or (action<>'sale_confirmed' and sale_line_id is null and sale_evidence is null))
);
alter table public.inventory_request_fulfillment_events_v1 enable row level security;
revoke all on public.inventory_request_fulfillment_events_v1 from public,anon,authenticated;
create unique index inventory_request_fulfillment_sale_once_v1 on public.inventory_request_fulfillment_events_v1(sale_line_id) where sale_line_id is not null and voided_at is null;
create unique index inventory_request_fulfillment_item_once_v1 on public.inventory_request_fulfillment_events_v1(fingerprint,item_no) where action='sale_confirmed' and voided_at is null;
create index inventory_request_fulfillment_item_idx_v1 on public.inventory_request_fulfillment_events_v1(fingerprint,item_no,created_at desc);

create function public.inventory_request_sale_candidates_v1(p_fingerprint text,p_item_no integer,p_code text)
returns table(line_id uuid,invoice_id text,invoice_number text,invoice_at timestamptz,quantity numeric,line_total numeric)
language sql stable set search_path to 'public','pg_catalog' as $$
 select l.id,h.id,coalesce(h.invoice_number,h.invoice_no),h.invoice_datetime,l.quantity,l.line_total
 from public.customer_request_group_log_v1 g
 join public.customers c on c.id=g.customer_id and not coalesce(c.is_duplicate,false) and c.effective_branch=g.branch
  and nullif(btrim(c.effective_customer_code),'')=nullif(btrim(g.customer_code),'')
 join public.sales_invoice_items_v21 l on l.product_code=p_code and l.branch=g.branch and l.customer_code=g.customer_code
 join public.sales_invoices h on h.id=l.invoice_id and h.branch=g.branch and h.customer_code=g.customer_code
 where g.fingerprint=p_fingerprint and p_item_no>0
 and g.customer_code not in ('0','00','000','1') and g.sent_at is not null
 and h.invoice_datetime>=g.sent_at and h.invoice_datetime<=now()
 and h.import_validation_status='valid' and h.save_status='تم حفظها' and h.invoice_type in ('كاش','آجل','توصيل منزلى')
 and coalesce(h.net_amount,h.net_total,h.amount,0)>0 and l.quantity>0 and l.line_total>0
 and (h.customer_id is null or h.customer_id=g.customer_id)
 and (l.customer_id is null or l.customer_id=g.customer_id)
 and (select count(*) from public.customers d where not coalesce(d.is_duplicate,false) and d.effective_branch=g.branch and d.effective_customer_code=g.customer_code)=1
 order by h.invoice_datetime desc,l.id
$$;
revoke all on function public.inventory_request_sale_candidates_v1(text,integer,text) from public,anon,authenticated;

create function public.list_inventory_request_fulfillment_v1(p_branch text default null)
returns jsonb language plpgsql stable security definer set search_path to 'public','pg_catalog' as $$
declare a uuid:=public.purchase_review_actor_v1(); up uuid:=public.dawaa_inventory_current_upload_v1(false); today date:=(now() at time zone 'Africa/Cairo')::date; d date;
begin
 if p_branch is not null and p_branch not in ('فرع شكري','فرع الشامي') then raise exception 'inventory_invalid_branch';end if;
 select snapshot_day into d from public.inventory_stock_uploads where id=up;
 return (with items as materialized(select * from public.inventory_request_resolved_items_v1(p_branch) where code is not null),
 rows as (
 select i.*,g.customer_id,g.customer_code,g.customer_name,
  coalesce(c.display_name,c.name,g.customer_name) display_customer,
  case when c.id is not null and c.effective_branch=g.branch and c.effective_customer_code=g.customer_code and not coalesce(c.is_duplicate,false) and (select count(*) from public.customers d2 where not coalesce(d2.is_duplicate,false) and d2.effective_branch=g.branch and d2.effective_customer_code=g.customer_code)=1 then true else false end customer_verified,
  coalesce((select max(name) from public.products p where p.product_code=i.code),(select max(product_name) from public.inventory_stock_batches b where b.upload_id=up and b.product_code=i.code)) product_name,
  coalesce((select sum(b.qty) from public.inventory_stock_batches b where b.upload_id=up and b.branch=i.branch and b.product_code=i.code and b.store_kind in ('main','doctor') and public.dawaa_expiry_end_v1(b.expiry)>=today),0) dated_stock,
  coalesce((select jsonb_agg(to_jsonb(z) order by z.store) from (select b.store,b.store_kind,sum(b.qty) qty,min(b.expiry) filter(where b.qty>0 and public.dawaa_expiry_end_v1(b.expiry)>=today) expiry from public.inventory_stock_batches b where b.upload_id=up and b.branch=i.branch and b.product_code=i.code and b.store_kind in ('main','doctor') and public.dawaa_expiry_end_v1(b.expiry)>=today group by 1,2)z),'[]'::jsonb) stock,
  coalesce((select jsonb_agg(to_jsonb(z) order by z.sent_day desc) from (select l.supplier_name,l.reference,l.sent_day,l.expected_day,l.unit,l.ordered_qty,coalesce((select sum(r.qty) from public.inventory_supplier_order_receipts_v1 r where r.line_id=l.id),0) received_qty,l.cancelled_at from public.inventory_supplier_order_lines_v1 l where l.branch=i.branch and l.code=i.code and l.sent_day>=i.request_day-7 order by l.sent_day desc limit 20)z),'[]'::jsonb) supplier_orders,
  coalesce((select jsonb_agg(to_jsonb(s) order by s.invoice_at desc,s.line_id) from (select * from public.inventory_request_sale_candidates_v1(i.fingerprint,i.item_no,i.code) s where not exists(select 1 from public.inventory_request_fulfillment_events_v1 e where e.sale_line_id=s.line_id and e.voided_at is null) limit 20)s),'[]'::jsonb) candidates,
  coalesce((select jsonb_agg((to_jsonb(e)-'actor_id'-'voided_by'-'source_item'-'customer_id')||jsonb_build_object('current_evidence', e.source_item=i.source_item and e.product_code=i.code and e.confirmed_qty is not distinct from i.qty and e.customer_id is not distinct from g.customer_id and e.customer_code is not distinct from g.customer_code and e.branch=i.branch and (e.action<>'sale_confirmed' or exists(select 1 from public.inventory_request_sale_candidates_v1(i.fingerprint,i.item_no,i.code) s where s.line_id=e.sale_line_id and s.quantity>=e.confirmed_qty and s.invoice_id=e.sale_evidence->>'invoice_id'))) order by e.created_at desc) from public.inventory_request_fulfillment_events_v1 e where e.fingerprint=i.fingerprint and e.item_no=i.item_no),'[]'::jsonb) events
 from items i join public.customer_request_group_log_v1 g using(fingerprint) left join public.customers c on c.id=g.customer_id
 )
 select jsonb_build_object('complete',true,'day',d,'latest_sales_detail_day',(select max((invoice_date at time zone 'Africa/Cairo')::date) from public.sales_invoice_items_v21),'rows',coalesce(jsonb_agg(to_jsonb(r)-'customer_id' order by r.request_day desc,r.fingerprint,r.item_no),'[]'::jsonb),'linked_items',count(*),'manual_qty_items',count(*) filter(where method='manual' and qty>0),'sale_candidate_items',count(*) filter(where jsonb_array_length(candidates)>0)) from rows r);
end $$;

create function public.record_inventory_request_fulfillment_v1(p_fingerprint text,p_item_no integer,p_source_item jsonb,p_code text,p_qty numeric,p_action text,p_note text,p_sale_line uuid default null)
returns jsonb language plpgsql security definer set search_path to 'public','pg_catalog' as $$
declare a uuid:=public.purchase_review_actor_v1(); g public.customer_request_group_log_v1%rowtype; l public.inventory_request_item_links_v1%rowtype; sale record; event_id uuid;
begin
 if p_action is null or p_action not in ('notified','unreachable','declined','sale_confirmed') or nullif(btrim(p_note),'') is null or length(p_note)>1000 then raise exception 'fulfillment_confirmation_required';end if;
 select * into g from public.customer_request_group_log_v1 where fingerprint=p_fingerprint for update;
 if not found or g.status not in ('new','sourcing') or g.branch not in ('فرع شكري','فرع الشامي') or g.items->(p_item_no-1) is distinct from p_source_item then raise exception 'request_item_changed';end if;
 select * into l from public.inventory_request_item_links_v1 where fingerprint=p_fingerprint and item_no=p_item_no;
 if not found or l.decision<>'linked' or l.source_item is distinct from p_source_item or l.product_code is distinct from p_code or l.confirmed_qty is null or l.confirmed_qty is distinct from p_qty then raise exception 'confirm_product_and_quantity_first';end if;
 if not exists(select 1 from public.customers c where c.id=g.customer_id and not coalesce(c.is_duplicate,false) and c.effective_branch=g.branch and c.effective_customer_code=g.customer_code and g.customer_code not in ('0','00','000','1') and (select count(*) from public.customers d where not coalesce(d.is_duplicate,false) and d.effective_branch=g.branch and d.effective_customer_code=g.customer_code)=1) then raise exception 'customer_identity_unverified';end if;
 if exists(select 1 from public.inventory_request_fulfillment_events_v1 where fingerprint=p_fingerprint and item_no=p_item_no and action='sale_confirmed' and voided_at is null) then raise exception 'request_sale_already_confirmed';end if;
 if p_action='sale_confirmed' then
  select * into sale from public.inventory_request_sale_candidates_v1(p_fingerprint,p_item_no,p_code) s where s.line_id=p_sale_line and s.quantity>=p_qty;
  if not found then raise exception 'sale_evidence_mismatch';end if;
  insert into public.inventory_request_fulfillment_events_v1(fingerprint,item_no,source_item,product_code,confirmed_qty,customer_id,customer_code,branch,action,sale_line_id,sale_evidence,note,actor_id)
  values(p_fingerprint,p_item_no,p_source_item,p_code,p_qty,g.customer_id,g.customer_code,g.branch,p_action,p_sale_line,to_jsonb(sale),btrim(p_note),a) returning id into event_id;
 else
  if p_sale_line is not null then raise exception 'invalid_contact_event';end if;
  insert into public.inventory_request_fulfillment_events_v1(fingerprint,item_no,source_item,product_code,confirmed_qty,customer_id,customer_code,branch,action,note,actor_id)
  values(p_fingerprint,p_item_no,p_source_item,p_code,p_qty,g.customer_id,g.customer_code,g.branch,p_action,btrim(p_note),a) returning id into event_id;
 end if;
 return jsonb_build_object('saved',true,'event_id',event_id);
end $$;

create function public.void_inventory_request_fulfillment_v1(p_event uuid,p_reason text)
returns jsonb language plpgsql security definer set search_path to 'public','pg_catalog' as $$
declare a uuid:=public.purchase_review_actor_v1();
begin
 if nullif(btrim(p_reason),'') is null or length(p_reason)>1000 then raise exception 'void_reason_required';end if;
 update public.inventory_request_fulfillment_events_v1 set voided_at=now(),voided_by=a,void_reason=btrim(p_reason) where id=p_event and voided_at is null;
 if not found then raise exception 'fulfillment_event_not_active';end if;
 return jsonb_build_object('saved',true);
end $$;
revoke all on function public.list_inventory_request_fulfillment_v1(text),public.record_inventory_request_fulfillment_v1(text,integer,jsonb,text,numeric,text,text,uuid),public.void_inventory_request_fulfillment_v1(uuid,text) from public;
grant execute on function public.list_inventory_request_fulfillment_v1(text),public.record_inventory_request_fulfillment_v1(text,integer,jsonb,text,numeric,text,text,uuid),public.void_inventory_request_fulfillment_v1(uuid,text) to anon,authenticated,service_role;
