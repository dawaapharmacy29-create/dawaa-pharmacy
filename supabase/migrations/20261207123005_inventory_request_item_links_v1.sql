
create table public.inventory_request_item_links_v1(
 fingerprint text not null, item_no integer not null check(item_no>0), source_item jsonb not null,
 product_code text, confirmed_qty numeric check(confirmed_qty>0), decision text not null check(decision in ('linked','not_item')),
 updated_by uuid not null, updated_at timestamptz not null default now(),
 primary key(fingerprint,item_no),
 check((decision='linked' and product_code is not null) or (decision='not_item' and product_code is null and confirmed_qty is null))
);
alter table public.inventory_request_item_links_v1 enable row level security;
revoke all on public.inventory_request_item_links_v1 from public,anon,authenticated;
create table public.inventory_request_item_link_events_v1(
 id bigint generated always as identity primary key,fingerprint text not null,item_no integer not null,
 before_state jsonb,after_state jsonb,actor_id uuid not null,created_at timestamptz not null default now()
);
alter table public.inventory_request_item_link_events_v1 enable row level security;
revoke all on public.inventory_request_item_link_events_v1 from public,anon,authenticated;

create function public.set_inventory_request_item_link_v1(p_fingerprint text,p_item_no integer,p_source_item jsonb,p_decision text,p_code text default null,p_qty numeric default null)
returns jsonb language plpgsql security definer set search_path to 'public','pg_catalog' as $$
declare a uuid:=public.purchase_review_actor_v1(); g public.customer_request_group_log_v1%rowtype; old_row jsonb; new_row jsonb; c text:=nullif(btrim(p_code),'');
begin
 if p_item_no is null or p_item_no<1 or p_decision is null or p_decision not in ('linked','not_item','reset') then raise exception 'invalid_request_item';end if;
 select * into g from public.customer_request_group_log_v1 where fingerprint=p_fingerprint for update;
 if not found or g.status not in ('new','sourcing') or g.branch not in ('فرع شكري','فرع الشامي') then raise exception 'request_not_open';end if;
 if jsonb_typeof(g.items) is distinct from 'array' or g.items->(p_item_no-1) is null or g.items->(p_item_no-1) is distinct from p_source_item then raise exception 'request_item_changed';end if;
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
end $$;

create function public.inventory_request_resolved_items_v1(p_branch text default null)
returns table(fingerprint text,item_no integer,branch text,request_day date,source_item jsonb,code text,qty numeric,method text)
language sql stable set search_path to 'public','pg_catalog' as $$
 with catalog as (
  select public.dawaa_inventory_norm_name_v1(name) k,btrim(product_code) code from public.products where nullif(btrim(product_code),'') is not null
  union select public.dawaa_inventory_norm_name_v1(product_name),btrim(product_code) from public.inventory_stock_batches where upload_id=public.dawaa_inventory_current_upload_v1(false) and nullif(btrim(product_code),'') is not null
 ), names as (select k,min(code) code,count(distinct code) n from catalog where length(k)>3 group by k),
 known as (select distinct code from catalog),
 raw as (
 select g.fingerprint,i.ordinality::int item_no,g.branch,g.request_day,i.item source_item,
  l.decision,l.product_code manual_code,l.confirmed_qty,
  kc.code explicit_code,n.code exact_code,n.n exact_count
 from public.customer_request_group_log_v1 g cross join lateral jsonb_array_elements(case when jsonb_typeof(g.items)='array' then g.items else '[]'::jsonb end) with ordinality i(item,ordinality)
 left join public.inventory_request_item_links_v1 l on l.fingerprint=g.fingerprint and l.item_no=i.ordinality and l.source_item=i.item
 left join known kc on kc.code=btrim(i.item->>'code')
 left join names n on n.k=public.dawaa_inventory_norm_name_v1(i.item->>'name')
 where g.status in ('new','sourcing') and g.request_day>=(now() at time zone 'Africa/Cairo')::date-60 and g.branch in ('فرع شكري','فرع الشامي') and (p_branch is null or g.branch=p_branch)
 )
 select fingerprint,item_no,branch,request_day,source_item,
 case when decision='not_item' then null when decision='linked' then manual_code when explicit_code is not null then explicit_code when nullif(btrim(source_item->>'code'),'') is null and exact_count=1 then exact_code end,
 case when decision='linked' then confirmed_qty else null end,
 case when decision='not_item' then 'excluded' when decision='linked' then 'manual' when explicit_code is not null then 'code' when nullif(btrim(source_item->>'code'),'') is null and exact_count=1 then 'exact_name' else 'unmatched' end
 from raw
$$;
revoke all on function public.inventory_request_resolved_items_v1(text) from public,anon,authenticated;

create function public.dawaa_inventory_request_links_v1(p_expected_day date default null,p_branch text default null)
returns jsonb language plpgsql stable security definer set search_path to 'public','pg_catalog' as $$
declare a uuid:=public.purchase_review_actor_v1(); up uuid:=public.dawaa_inventory_current_upload_v1(false); d date; today date:=(now() at time zone 'Africa/Cairo')::date; j jsonb;
begin
 if p_branch is not null and p_branch not in ('فرع شكري','فرع الشامي') then raise exception 'inventory_invalid_branch';end if;
 select snapshot_day into d from public.inventory_stock_uploads where id=up;
 if up is null or (p_expected_day is not null and d is distinct from p_expected_day) then raise exception 'inventory_snapshot_changed';end if;
 with items as materialized(select * from public.inventory_request_resolved_items_v1(p_branch)),
 codes as (select distinct code from items where code is not null),
 stock as (
  select b.product_code code,b.branch,b.store,b.store_kind,sum(b.qty) qty,
   coalesce(sum(b.qty) filter(where public.dawaa_expiry_end_v1(b.expiry)>=today),0) dated_usable,
   coalesce(sum(b.qty) filter(where b.expiry is null),0) undated,
   min(b.expiry) filter(where b.qty>0 and public.dawaa_expiry_end_v1(b.expiry)>=today) nearest_expiry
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
   case when c.id is not null then 'linked_id' else 'unverified' end customer_link,
   coalesce(c.display_name,c.name,g.customer_name) display_customer,
   case when jsonb_typeof(g.items)='array' then jsonb_array_length(g.items) else 0 end parsed_items
  from public.customer_request_group_log_v1 g left join public.customers c on c.id=g.customer_id and not coalesce(c.is_duplicate,false)
  where g.status in ('new','sourcing') and g.request_day>=today-60 and g.branch in ('فرع شكري','فرع الشامي') and (p_branch is null or g.branch=p_branch)
 )
 select jsonb_build_object('complete',true,'day',d,
 'summary',jsonb_build_object('groups',(select count(*) from group_rows),'no_items',(select count(*) from group_rows where parsed_items=0),'items',(select count(*) from items),'linked',(select count(*) from items where code is not null),'excluded',(select count(*) from items where method='excluded'),'unmatched',(select count(*) from items where method='unmatched'),'customers_linked',(select count(*) from group_rows where customer_link='linked_id')),
 'rows',(select coalesce(jsonb_agg(to_jsonb(i)||jsonb_build_object('customer',g.display_customer,'customer_code',g.customer_code,'customer_link',g.customer_link,'product_name',n.name,'stock',coalesce(s.stock,'[]'::jsonb),'last_invoice_day',p.last_invoice_day,'supplier',p.supplier,'invoices7',p.invoices7) order by i.request_day desc,i.fingerprint,i.item_no),'[]'::jsonb) from items i join group_rows g using(fingerprint) left join names n on n.code=i.code left join stock_json s on s.code=i.code left join purchase p on p.code=i.code and p.branch=i.branch),
 'unparsed',(select coalesce(jsonb_agg(to_jsonb(g)-'customer_id' order by request_day desc,fingerprint),'[]'::jsonb) from group_rows g where parsed_items=0),
 'supplier_order_tracking_verified',false) into j;
 return j;
end $$;

create function public.search_inventory_request_products_v1(p_query text)
returns jsonb language plpgsql stable security definer set search_path to 'public','pg_catalog' as $$
declare a uuid:=public.purchase_review_actor_v1(); q text:=public.dawaa_inventory_norm_name_v1(p_query); up uuid:=public.dawaa_inventory_current_upload_v1(false);
begin
 if length(q)<2 then return '[]'::jsonb;end if;
 return (with catalog as (
 select product_code code,name from public.products where nullif(btrim(product_code),'') is not null
 union select product_code,product_name from public.inventory_stock_batches where upload_id=up and nullif(btrim(product_code),'') is not null
 ), hits as (
 select code,max(name) name,count(distinct public.dawaa_inventory_norm_name_v1(name)) name_variants from catalog
 where code not in ('10','S10','72124') and (code=btrim(p_query) or strpos(public.dawaa_inventory_norm_name_v1(name),q)>0) group by code
 order by (code=btrim(p_query)) desc,(max(public.dawaa_inventory_norm_name_v1(name))=q) desc,max(name),code limit 25
 ) select coalesce(jsonb_agg(to_jsonb(h) order by (code=btrim(p_query)) desc,name,code),'[]'::jsonb) from hits h);
end $$;
revoke all on function public.set_inventory_request_item_link_v1(text,integer,jsonb,text,text,numeric) from public;
revoke all on function public.dawaa_inventory_request_links_v1(date,text) from public;
revoke all on function public.search_inventory_request_products_v1(text) from public;
grant execute on function public.set_inventory_request_item_link_v1(text,integer,jsonb,text,text,numeric) to anon,authenticated,service_role;
grant execute on function public.dawaa_inventory_request_links_v1(date,text) to anon,authenticated,service_role;
grant execute on function public.search_inventory_request_products_v1(text) to anon,authenticated,service_role;
