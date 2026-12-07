
create function public.dawaa_inventory_purchase_linked_v1(p_branch text default null,p_budget numeric default null,p_cover_days integer default 21,p_expected_day date default null)
returns jsonb language plpgsql security definer set search_path to 'public','pg_catalog' as $$
declare
 v_actor uuid:=public.purchase_review_actor_v1();
 v_full jsonb; v_transfer jsonb; v_day date; v_up uuid; v_today date:=(now() at time zone 'Africa/Cairo')::date;
 v_linked jsonb;
begin
 v_full:=public.dawaa_inventory_orders_full_v1(p_branch,p_budget,p_cover_days,p_expected_day);
 if coalesce((v_full->>'complete')::boolean,false) is not true then return v_full;end if;
 v_day:=(v_full->>'day')::date;v_up:=(v_full->>'upload_id')::uuid;
 v_transfer:=public.dawaa_inventory_transfer_list_v1(v_day,'recommended',null,'',0,10000);
 if coalesce((v_transfer->>'complete')::boolean,false) is not true or jsonb_array_length(v_transfer->'rows')<>(v_transfer->>'total')::integer then
  raise exception 'inventory_transfer_evidence_unavailable';
 end if;
 with
 base as materialized(select t row, t->>'branch' branch,t->>'code' code,ordinality pos from jsonb_array_elements(v_full->'orders') with ordinality as t(t,ordinality)),
 stock as materialized (
  select branch,product_code code,coalesce(sum(qty) filter(where expiry>v_today or expiry is null),0) usable,
    coalesce(sum(qty) filter(where qty>0 and expiry<=v_today),0) expired,
    coalesce(sum(qty) filter(where qty>0 and expiry is null),0) undated
  from public.inventory_stock_batches where upload_id=v_up and branch in ('فرع شكري','فرع الشامي') and store_kind in ('main','doctor') group by 1,2
 ),
 transfer as materialized(select t->>'code' code,t->>'source_branch' source,t->>'target_branch' target,(t->>'suggested_qty')::numeric qty,t->'lots' lots from jsonb_array_elements(v_transfer->'rows') t),
 catalog as materialized (
  select public.dawaa_inventory_norm_name_v1(name) k,btrim(product_code) code from public.products where nullif(btrim(product_code),'') is not null
  union select public.dawaa_inventory_norm_name_v1(product_name),btrim(product_code) from public.inventory_stock_batches where upload_id=v_up and nullif(btrim(product_code),'') is not null
 ),
 unique_names as (select k,min(code) code,count(distinct code) n from catalog where length(k)>3 group by k),
 known_codes as (select distinct code from catalog),
 requests as materialized (
  select g.branch,g.fingerprint,g.request_day,case when nullif(btrim(i->>'code'),'') is not null and kc.code is not null then kc.code
    when nullif(btrim(i->>'code'),'') is null and n.n=1 then n.code end code,
    case when jsonb_typeof(i->'qty')='number' and (i->>'qty')::numeric>0 then (i->>'qty')::numeric end qty,
    case when nullif(btrim(i->>'code'),'') is not null and kc.code is not null then 'code'
      when nullif(btrim(i->>'code'),'') is null and n.n=1 then 'exact_name'
      else 'unmatched' end method
  from public.customer_request_group_log_v1 g
  cross join lateral jsonb_array_elements(case when jsonb_typeof(g.items)='array' then g.items else '[]'::jsonb end) i
  left join unique_names n on n.k=public.dawaa_inventory_norm_name_v1(i->>'name')
  left join known_codes kc on kc.code=btrim(i->>'code')
  where g.status in ('new','sourcing') and g.request_day>=v_today-60 and g.branch in ('فرع شكري','فرع الشامي') and (p_branch is null or g.branch=p_branch)
 ),
 request_counts as (select branch,code,count(distinct fingerprint) n,count(*) filter(where qty is null) unknown_qty,max(request_day) last_request from requests where code is not null group by 1,2),
 recent_purchase as materialized (
  select h.branch,btrim(l.code) code,max(h.invoice_day) latest,
   count(distinct (h.store,h.serial)) filter(where h.invoice_day>=v_today-6) invoices7,
   coalesce(sum(greatest(0,coalesce(l.qty,0)+coalesce(l.bonus,0)-coalesce(l.return_qty,0))) filter(where h.invoice_day>=v_today-6),0) qty7,
   (array_agg(h.supplier_name order by h.invoice_at desc nulls last,h.store,h.serial) filter(where nullif(btrim(h.supplier_name),'') is not null))[1] supplier,
   (array_agg(h.store order by h.invoice_at desc nulls last,h.store,h.serial))[1] store
  from public.purchase_review_invoices h join public.purchase_review_invoice_lines l using(store,serial)
  left join public.purchase_review_invoice_flags f using(store,serial)
  where h.branch in ('فرع شكري','فرع الشامي') and h.invoice_day between v_today-90 and v_today
  and not coalesce(f.excluded,false) and nullif(btrim(l.code),'') is not null
  and coalesce(l.qty,0)+coalesce(l.bonus,0)-coalesce(l.return_qty,0)>0
  group by 1,2
 ),
 enriched as (
  select b.pos,b.row||jsonb_build_object(
   'linked_evidence',true,'usable_qty',coalesce(s.usable,0),'expired_qty',coalesce(s.expired,0),'undated_qty',coalesce(s.undated,0),
   'verified_transfer_qty',coalesce(t.qty,0),'verified_transfer_lots',coalesce(t.lots,'[]'::jsonb),'outgoing_verified_qty',coalesce(o.qty,0),
   'requests',greatest(coalesce((b.row->>'requests')::int,0),coalesce(r.n,0)),
   'linked_requests',coalesce(r.n,0),'requests_missing_qty',coalesce(r.unknown_qty,0),'last_request_day',r.last_request,
   'last_purchase_invoice_day',p.latest,'purchase_invoice_qty7',p.qty7,'purchase_invoice_count7',p.invoices7,'last_purchase_supplier',p.supplier,'last_purchase_store',p.store
  ) row
  from base b left join stock s using(branch,code)
   left join transfer t on t.target=b.branch and t.code=b.code
   left join transfer o on o.source=b.branch and o.code=b.code
   left join request_counts r using(branch,code)
   left join recent_purchase p using(branch,code)
 )
 select jsonb_build_object('orders',coalesce((select jsonb_agg(row order by pos) from enriched),'[]'::jsonb),
  'link_summary',jsonb_build_object(
    'request_items',(select count(*) from requests),
    'matched_items',(select count(*) from requests where code is not null),
    'unmatched_items',(select count(*) from requests where code is null),
    'matched_outside_order',(select count(*) from request_counts r where not exists(select 1 from base b where b.branch=r.branch and b.code=r.code)),
    'matched_request_stock',(select coalesce(jsonb_agg(jsonb_build_object('branch',r.branch,'code',r.code,'requests',r.n,'unknown_qty',r.unknown_qty,'usable_qty',coalesce(s.usable,0),'transfer_qty',coalesce(t.qty,0))), '[]'::jsonb) from request_counts r left join stock s using(branch,code) left join transfer t on t.target=r.branch and t.code=r.code),
    'supplier_order_records',(select count(*) from public.purchase_order_log where p_branch is null or branch=p_branch),
    'pending_supplier_qty_verified',false,
    'purchase_lines_latest',(select max(latest) from recent_purchase),
    'transfer_recommended_count',(v_transfer->>'total')::int
  )) into v_linked;
 return v_full||v_linked;
end $$;
revoke all on function public.dawaa_inventory_purchase_linked_v1(text,numeric,integer,date) from public;
grant execute on function public.dawaa_inventory_purchase_linked_v1(text,numeric,integer,date) to anon,authenticated,service_role;
