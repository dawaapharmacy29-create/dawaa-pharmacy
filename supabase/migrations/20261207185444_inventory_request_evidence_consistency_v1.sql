CREATE OR REPLACE FUNCTION public.inventory_request_sale_candidates_v1(p_fingerprint text, p_item_no integer, p_code text)
 RETURNS TABLE(line_id uuid, invoice_id text, invoice_number text, invoice_at timestamp with time zone, quantity numeric, line_total numeric)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_catalog'
AS $function$
 select l.id,h.id,coalesce(h.invoice_number,h.invoice_no),h.invoice_datetime,l.quantity,l.line_total
 from public.customer_request_group_log_v1 g
 join public.customers c on c.id=g.customer_id and not coalesce(c.is_duplicate,false) and c.effective_branch=g.branch
  and nullif(btrim(c.effective_customer_code),'')=nullif(btrim(g.customer_code),'')
 join public.sales_invoice_items_v21 l on l.product_code=p_code and l.branch=g.branch and l.customer_code=g.customer_code
 join public.sales_invoices h on h.id=l.invoice_id and h.branch=g.branch and h.customer_code=g.customer_code
 where g.fingerprint=p_fingerprint and p_item_no>0
 and g.customer_id=public.inventory_request_exact_customer_v1(g.branch,g.customer_code,g.customer_phone) and g.sent_at is not null
 and h.invoice_datetime>=g.sent_at and h.invoice_datetime<=now()
 and h.import_validation_status='valid' and h.save_status='تم حفظها' and h.invoice_type in ('كاش','آجل','توصيل منزلى')
 and coalesce(h.net_amount,h.net_total,h.amount,0)>0 and l.quantity>0 and l.line_total>0
 and (h.customer_id is null or h.customer_id=g.customer_id)
 and (l.customer_id is null or l.customer_id=g.customer_id)
 and (select count(*) from public.customers d where not coalesce(d.is_duplicate,false) and d.effective_branch=g.branch and d.effective_customer_code=g.customer_code)=1
 order by h.invoice_datetime desc,l.id
$function$;

CREATE OR REPLACE FUNCTION public.list_inventory_request_fulfillment_v1(p_branch text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare a uuid:=public.purchase_review_actor_v1(); up uuid:=public.dawaa_inventory_current_upload_v1(false); today date:=(now() at time zone 'Africa/Cairo')::date; d date;
begin
 if p_branch is not null and p_branch not in ('فرع شكري','فرع الشامي') then raise exception 'inventory_invalid_branch';end if;
 select snapshot_day into d from public.inventory_stock_uploads where id=up;
 return (with items as materialized(select * from public.inventory_request_resolved_items_v1(p_branch) where code is not null),
 rows as (
 select i.*,g.customer_id,g.customer_code,g.customer_name,
  coalesce(c.display_name,c.name,g.customer_name) display_customer,
  coalesce(g.customer_id=public.inventory_request_exact_customer_v1(g.branch,g.customer_code,g.customer_phone),false) customer_verified,
  coalesce((select max(name) from public.products p where p.product_code=i.code),(select max(product_name) from public.inventory_stock_batches b where b.upload_id=up and b.product_code=i.code)) product_name,
  coalesce((select sum(b.qty) from public.inventory_stock_batches b where b.upload_id=up and b.branch=i.branch and b.product_code=i.code and b.store_kind in ('main','doctor') and public.dawaa_expiry_end_v1(b.expiry)>=(date_trunc('month',today)+interval '1 month')::date),0) dated_stock,
  coalesce((select jsonb_agg(to_jsonb(z) order by z.store) from (select b.store,b.store_kind,sum(b.qty) qty,min(b.expiry) filter(where b.qty>0 and public.dawaa_expiry_end_v1(b.expiry)>=(date_trunc('month',today)+interval '1 month')::date) expiry from public.inventory_stock_batches b where b.upload_id=up and b.branch=i.branch and b.product_code=i.code and b.store_kind in ('main','doctor') and public.dawaa_expiry_end_v1(b.expiry)>=(date_trunc('month',today)+interval '1 month')::date group by 1,2)z),'[]'::jsonb) stock,
  coalesce((select jsonb_agg(to_jsonb(z) order by z.sent_day desc) from (select l.supplier_name,l.reference,l.sent_day,l.expected_day,l.unit,l.ordered_qty,coalesce((select sum(r.qty) from public.inventory_supplier_order_receipts_v1 r where r.line_id=l.id),0) received_qty,l.cancelled_at from public.inventory_supplier_order_lines_v1 l where l.branch=i.branch and l.code=i.code and l.sent_day>=i.request_day-7 order by l.sent_day desc limit 20)z),'[]'::jsonb) supplier_orders,
  coalesce((select jsonb_agg(to_jsonb(s) order by s.invoice_at desc,s.line_id) from (select * from public.inventory_request_sale_candidates_v1(i.fingerprint,i.item_no,i.code) s where not exists(select 1 from public.inventory_request_fulfillment_events_v1 e where e.sale_line_id=s.line_id and e.voided_at is null) limit 20)s),'[]'::jsonb) candidates,
  coalesce((select jsonb_agg((to_jsonb(e)-'actor_id'-'voided_by'-'source_item'-'customer_id')||jsonb_build_object('current_evidence', e.source_item=i.source_item and e.product_code=i.code and e.confirmed_qty is not distinct from i.qty and e.customer_id is not distinct from g.customer_id and e.customer_code is not distinct from g.customer_code and e.branch=i.branch and (e.action<>'sale_confirmed' or exists(select 1 from public.inventory_request_sale_candidates_v1(i.fingerprint,i.item_no,i.code) s where s.line_id=e.sale_line_id and s.quantity>=e.confirmed_qty and to_jsonb(s)=e.sale_evidence))) order by e.created_at desc) from public.inventory_request_fulfillment_events_v1 e where e.fingerprint=i.fingerprint and e.item_no=i.item_no),'[]'::jsonb) events
 from items i join public.customer_request_group_log_v1 g using(fingerprint) left join public.customers c on c.id=g.customer_id
 )
 select jsonb_build_object('complete',true,'day',d,'latest_sales_detail_day',(select max((invoice_date at time zone 'Africa/Cairo')::date) from public.sales_invoice_items_v21),'rows',coalesce(jsonb_agg(to_jsonb(r)-'customer_id' order by r.request_day desc,r.fingerprint,r.item_no),'[]'::jsonb),'linked_items',count(*),'manual_qty_items',count(*) filter(where method='manual' and qty>0),'sale_candidate_items',count(*) filter(where jsonb_array_length(candidates)>0)) from rows r);
end $function$;

CREATE OR REPLACE FUNCTION public.record_inventory_request_fulfillment_v1(p_fingerprint text, p_item_no integer, p_source_item jsonb, p_code text, p_qty numeric, p_action text, p_note text, p_sale_line uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare a uuid:=public.purchase_review_actor_v1(); g public.customer_request_group_log_v1%rowtype; l public.inventory_request_item_links_v1%rowtype; sale record; event_id uuid;
begin
 if p_action is null or p_action not in ('notified','unreachable','declined','sale_confirmed') or nullif(btrim(p_note),'') is null or length(p_note)>1000 then raise exception 'fulfillment_confirmation_required';end if;
 select * into g from public.customer_request_group_log_v1 where fingerprint=p_fingerprint for update;
 if not found or g.status not in ('new','sourcing','available','notified') or g.branch not in ('فرع شكري','فرع الشامي') or g.items->(p_item_no-1) is distinct from p_source_item then raise exception 'request_item_changed';end if;
 select * into l from public.inventory_request_item_links_v1 where fingerprint=p_fingerprint and item_no=p_item_no;
 if not found or l.decision<>'linked' or l.source_item is distinct from p_source_item or l.product_code is distinct from p_code or l.confirmed_qty is null or l.confirmed_qty is distinct from p_qty then raise exception 'confirm_product_and_quantity_first';end if;
 if g.customer_id is null or g.customer_id is distinct from public.inventory_request_exact_customer_v1(g.branch,g.customer_code,g.customer_phone) then raise exception 'customer_identity_unverified';end if;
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
end $function$;

CREATE OR REPLACE FUNCTION public.inventory_request_group_readiness_v1(p_fingerprint text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare g public.customer_request_group_log_v1%rowtype; up uuid:=public.dawaa_inventory_current_upload_v1(false); d date; today date:=(now() at time zone 'Africa/Cairo')::date; j jsonb; verified boolean;
begin
 select * into g from public.customer_request_group_log_v1 where fingerprint=p_fingerprint;
 if not found then return null;end if;
 select snapshot_day into d from public.inventory_stock_uploads where id=up;
 verified:=coalesce(g.customer_id=public.inventory_request_exact_customer_v1(g.branch,g.customer_code,g.customer_phone),false);
 with items as materialized(
 select x.ordinality::integer item_no,x.item source_item,l.product_code code,l.confirmed_qty qty,l.decision,
 coalesce((select jsonb_build_object('event_id',e.id,'sale_line_id',e.sale_line_id,'invoice_id',s.invoice_id,'invoice_number',s.invoice_number,'quantity',s.quantity)
 from public.inventory_request_fulfillment_events_v1 e join lateral public.inventory_request_sale_candidates_v1(g.fingerprint,x.ordinality::int,l.product_code) s on s.line_id=e.sale_line_id
 where e.fingerprint=g.fingerprint and e.item_no=x.ordinality and e.action='sale_confirmed' and e.voided_at is null
 and e.source_item=x.item and e.product_code=l.product_code and e.confirmed_qty=l.confirmed_qty and e.customer_id is not distinct from g.customer_id and e.customer_code is not distinct from g.customer_code and e.branch=g.branch and s.quantity>=l.confirmed_qty and to_jsonb(s)=e.sale_evidence limit 1),'null'::jsonb) sale
 from jsonb_array_elements(case when jsonb_typeof(g.items)='array' then g.items else '[]'::jsonb end) with ordinality x(item,ordinality)
 left join public.inventory_request_item_links_v1 l on l.fingerprint=g.fingerprint and l.item_no=x.ordinality and l.source_item=x.item
 ), demand as (
 select code,sum(qty) qty from items where decision='linked' and qty>0 group by code
 ), stock as (
 select q.code,q.qty needed,coalesce(sum(b.qty) filter(where b.store_kind='main' and public.dawaa_expiry_end_v1(b.expiry)>=(date_trunc('month',today)+interval '1 month')::date),0) available,
 coalesce(bool_or(b.qty<0),false) negative
 from demand q left join public.inventory_stock_batches b on b.upload_id=up and b.branch=g.branch and b.product_code=q.code and b.store_kind in ('main','doctor') group by q.code,q.qty
 ), stats as (
 select count(*) total,count(*) filter(where decision='not_item') excluded,
 count(*) filter(where decision='linked' and qty>0) linked,
 count(*) filter(where sale<>'null'::jsonb) sold,
 coalesce(jsonb_agg(jsonb_build_object('item_no',item_no,'code',code,'qty',qty,'sale',sale,'decision',decision) order by item_no),'[]'::jsonb) evidence
 from items
 )
 select jsonb_build_object('fingerprint',g.fingerprint,'branch',g.branch,'request_day',g.request_day,'customer',g.customer_name,'customer_code',g.customer_code,'status',g.status,'customer_verified',verified,
 'total_items',total,'excluded',excluded,'linked',linked,'sold',sold,'evidence',evidence,'stock_day',d,
 'stock',coalesce((select jsonb_agg(to_jsonb(s)) from stock s),'[]'::jsonb),
 'can_notify',verified and g.status in ('new','sourcing') and total>excluded and linked=total-excluded and sold=0 and d=today and exists(select 1 from public.inventory_stock_uploads u where u.id=up and u.kind='batches') and not exists(select 1 from stock where available<needed or negative),
 'can_close',verified and g.status in ('new','sourcing','available','notified') and total>excluded and linked=total-excluded and sold=linked,
 'notify_task_id',g.notify_task_id,'task_status',(select status from public.customer_service_daily_queue_items where id=g.notify_task_id),
 'closure_id',(select id from public.inventory_request_group_closures_v1 where fingerprint=g.fingerprint and reopened_at is null))
 into j from stats;
 return j;
end $function$;

CREATE OR REPLACE FUNCTION public.dawaa_inventory_request_links_v1(p_expected_day date DEFAULT NULL::date, p_branch text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare a uuid:=public.purchase_review_actor_v1(); up uuid:=public.dawaa_inventory_current_upload_v1(false); d date; today date:=(now() at time zone 'Africa/Cairo')::date; j jsonb;
begin
 if p_branch is not null and p_branch not in ('فرع شكري','فرع الشامي') then raise exception 'inventory_invalid_branch';end if;
 select snapshot_day into d from public.inventory_stock_uploads where id=up;
 if up is null or (p_expected_day is not null and d is distinct from p_expected_day) then raise exception 'inventory_snapshot_changed';end if;
 with items as materialized(select * from public.inventory_request_resolved_items_v1(p_branch)),
 codes as (select distinct code from items where code is not null),
 stock as (
  select b.product_code code,b.branch,b.store,b.store_kind,sum(b.qty) qty,
   coalesce(sum(b.qty) filter(where public.dawaa_expiry_end_v1(b.expiry)>=(date_trunc('month',today)+interval '1 month')::date),0) dated_usable,
   coalesce(sum(b.qty) filter(where b.expiry is null),0) undated,
   min(b.expiry) filter(where b.qty>0 and public.dawaa_expiry_end_v1(b.expiry)>=(date_trunc('month',today)+interval '1 month')::date) nearest_expiry
  from public.inventory_stock_batches b join codes c on c.code=b.product_code
  where b.upload_id=up and b.branch in ('فرع شكري','فرع الشامي') group by 1,2,3,4
 ), stock_json as (select code,jsonb_agg(to_jsonb(s)-'code' order by branch,store) stock from stock s group by code),
 purchase as (
  select l.code,h.branch,max(h.invoice_day) last_invoice_day,count(distinct(h.store,h.serial)) filter(where h.invoice_day>=today-6) invoices7,
  (array_agg(h.supplier_name order by h.invoice_at desc nulls last,h.serial))[1] supplier
  from public.purchase_review_invoices h join public.purchase_review_invoice_lines l using(store,serial) join codes c on c.code=l.code
  left join public.purchase_review_invoice_flags f using(store,serial)
  where h.invoice_day between today-90 and today and not coalesce(f.excluded,false) and coalesce(l.qty,0)+coalesce(l.bonus,0)-coalesce(l.return_qty,0)>0 group by 1,2
 ), names as (
  select c.code,coalesce((select max(name) from public.products p where p.product_code=c.code),(select max(product_name) from public.inventory_stock_batches b where b.upload_id=up and b.product_code=c.code)) name from codes c
 ), group_rows as (
  select g.fingerprint,g.branch,g.request_day,g.customer_code,g.customer_name,g.customer_id,
   case when g.customer_id=public.inventory_request_exact_customer_v1(g.branch,g.customer_code,g.customer_phone) then 'linked_id' else 'unverified' end customer_link,
   coalesce(c.display_name,c.name,g.customer_name) display_customer,
   case when jsonb_typeof(g.items)='array' then jsonb_array_length(g.items) else 0 end parsed_items
  from public.customer_request_group_log_v1 g left join public.customers c on c.id=g.customer_id and not coalesce(c.is_duplicate,false)
  where g.status in ('new','sourcing','available','notified') and g.request_day>=today-60 and g.branch in ('فرع شكري','فرع الشامي') and (p_branch is null or g.branch=p_branch)
 )
 select jsonb_build_object('complete',true,'day',d,
 'summary',jsonb_build_object('groups',(select count(*) from group_rows),'no_items',(select count(*) from group_rows where parsed_items=0),'items',(select count(*) from items),'linked',(select count(*) from items where code is not null),'excluded',(select count(*) from items where method='excluded'),'unmatched',(select count(*) from items where method='unmatched'),'customers_linked',(select count(*) from group_rows where customer_link='linked_id')),
 'rows',(select coalesce(jsonb_agg(to_jsonb(i)||jsonb_build_object('customer',g.display_customer,'customer_code',g.customer_code,'customer_link',g.customer_link,'product_name',n.name,'stock',coalesce(s.stock,'[]'::jsonb),'last_invoice_day',p.last_invoice_day,'supplier',p.supplier,'invoices7',p.invoices7) order by i.request_day desc,i.fingerprint,i.item_no),'[]'::jsonb) from items i join group_rows g using(fingerprint) left join names n on n.code=i.code left join stock_json s on s.code=i.code left join purchase p on p.code=i.code and p.branch=i.branch),
 'unparsed',(select coalesce(jsonb_agg(to_jsonb(g)-'customer_id' order by request_day desc,fingerprint),'[]'::jsonb) from group_rows g where parsed_items=0),
 'supplier_order_tracking_verified',false) into j;
 return j;
end $function$;

CREATE OR REPLACE FUNCTION public.inventory_request_resolved_items_v1(p_branch text DEFAULT NULL::text)
 RETURNS TABLE(fingerprint text, item_no integer, branch text, request_day date, source_item jsonb, code text, qty numeric, method text)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_catalog'
AS $function$
 with catalog as (
  select public.dawaa_inventory_norm_name_v1(name) k,btrim(product_code) code from public.products where nullif(btrim(product_code),'') is not null
  union select public.dawaa_inventory_norm_name_v1(product_name),btrim(product_code) from public.inventory_stock_batches where upload_id=public.dawaa_inventory_current_upload_v1(false) and nullif(btrim(product_code),'') is not null
 ), names as (select k,min(code) code,count(distinct code) n from catalog where length(k)>3 group by k),
 known as (select distinct code from catalog where code not in ('10','S10','72124')),
 raw as (
 select g.fingerprint,i.ordinality::int item_no,g.branch,g.request_day,i.item source_item,
  l.decision,l.product_code manual_code,l.confirmed_qty,
  kc.code explicit_code,n.code exact_code,n.n exact_count
 from public.customer_request_group_log_v1 g cross join lateral jsonb_array_elements(case when jsonb_typeof(g.items)='array' then g.items else '[]'::jsonb end) with ordinality i(item,ordinality)
 left join public.inventory_request_item_links_v1 l on l.fingerprint=g.fingerprint and l.item_no=i.ordinality and l.source_item=i.item
 left join known kc on kc.code=btrim(i.item->>'code')
 left join names n on n.k=public.dawaa_inventory_norm_name_v1(i.item->>'name')
 where g.status in ('new','sourcing','available','notified') and g.request_day>=(now() at time zone 'Africa/Cairo')::date-60 and g.branch in ('فرع شكري','فرع الشامي') and (p_branch is null or g.branch=p_branch)
 )
 select fingerprint,item_no,branch,request_day,source_item,
 case when decision='not_item' then null when decision='linked' then manual_code when explicit_code is not null then explicit_code when nullif(btrim(source_item->>'code'),'') is null and exact_count=1 and exact_code not in ('10','S10','72124') then exact_code end,
 case when decision='linked' then confirmed_qty else null end,
 case when decision='not_item' then 'excluded' when decision='linked' then 'manual' when explicit_code is not null then 'code' when nullif(btrim(source_item->>'code'),'') is null and exact_count=1 and exact_code not in ('10','S10','72124') then 'exact_name' else 'unmatched' end
 from raw
$function$;

CREATE OR REPLACE FUNCTION public.set_inventory_request_item_link_v1(p_fingerprint text, p_item_no integer, p_source_item jsonb, p_decision text, p_code text DEFAULT NULL::text, p_qty numeric DEFAULT NULL::numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare a uuid:=public.purchase_review_actor_v1(); g public.customer_request_group_log_v1%rowtype; old_row jsonb; new_row jsonb; c text:=nullif(btrim(p_code),'');
begin
 if p_item_no is null or p_item_no<1 or p_decision is null or p_decision not in ('linked','not_item','reset') then raise exception 'invalid_request_item';end if;
 select * into g from public.customer_request_group_log_v1 where fingerprint=p_fingerprint for update;
 if not found or g.status not in ('new','sourcing','available','notified') or g.branch not in ('فرع شكري','فرع الشامي') then raise exception 'request_not_open';end if;
 if jsonb_typeof(g.items) is distinct from 'array' or g.items->(p_item_no-1) is null or g.items->(p_item_no-1) is distinct from p_source_item then raise exception 'request_item_changed';end if;
 if exists(select 1 from public.inventory_request_fulfillment_events_v1 e where e.fingerprint=g.fingerprint and e.item_no=p_item_no and e.voided_at is null) or exists(select 1 from public.inventory_request_group_closures_v1 e where e.fingerprint=g.fingerprint and e.reopened_at is null) then raise exception 'reverse_fulfillment_evidence_before_edit';end if;
 if p_decision='linked' then
  if c is null or c in ('10','S10','72124') or not exists(select 1 from public.products where product_code=c union all select 1 from public.inventory_stock_batches where upload_id=public.dawaa_inventory_current_upload_v1(false) and product_code=c) then raise exception 'request_invalid_product_code';end if;
  if p_qty is not null and (p_qty<=0 or p_qty>100000) then raise exception 'request_invalid_quantity';end if;
 end if;
 select to_jsonb(l) into old_row from public.inventory_request_item_links_v1 l where fingerprint=p_fingerprint and item_no=p_item_no;
 if p_decision='reset' then delete from public.inventory_request_item_links_v1 where fingerprint=p_fingerprint and item_no=p_item_no;
 else
  insert into public.inventory_request_item_links_v1(fingerprint,item_no,source_item,product_code,confirmed_qty,decision,updated_by)
  values(p_fingerprint,p_item_no,p_source_item,case when p_decision='linked' then c end,case when p_decision='linked' then p_qty end,p_decision,a)
  on conflict(fingerprint,item_no) do update set source_item=excluded.source_item,product_code=excluded.product_code,confirmed_qty=excluded.confirmed_qty,decision=excluded.decision,updated_by=a,updated_at=now();
  select to_jsonb(l) into new_row from public.inventory_request_item_links_v1 l where fingerprint=p_fingerprint and item_no=p_item_no;
 end if;
 if old_row is distinct from new_row then insert into public.inventory_request_item_link_events_v1(fingerprint,item_no,before_state,after_state,actor_id) values(p_fingerprint,p_item_no,old_row,new_row,a);end if;
 return jsonb_build_object('saved',true,'decision',p_decision,'code',case when p_decision='linked' then c end);
end $function$;