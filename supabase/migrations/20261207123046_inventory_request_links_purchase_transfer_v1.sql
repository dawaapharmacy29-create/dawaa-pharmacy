CREATE OR REPLACE FUNCTION public.dawaa_inventory_purchase_linked_v1(p_branch text DEFAULT NULL::text, p_budget numeric DEFAULT NULL::numeric, p_cover_days integer DEFAULT 21, p_expected_day date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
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
 requests as materialized (
 select fingerprint,branch,request_day,code,qty,method from public.inventory_request_resolved_items_v1(p_branch) where method<>'excluded'
 ),
 request_counts as (select branch,code,count(distinct fingerprint) n,count(*) filter(where qty is null) unknown_qty,sum(qty) confirmed_qty,max(request_day) last_request from requests where code is not null group by 1,2),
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
   'requests',coalesce(r.n,0),
   'linked_requests',coalesce(r.n,0),'confirmed_request_qty',r.confirmed_qty,'requests_missing_qty',coalesce(r.unknown_qty,0),'last_request_day',r.last_request,
   'last_purchase_invoice_day',p.latest,'purchase_invoice_qty7',p.qty7,'purchase_invoice_count7',p.invoices7,'last_purchase_supplier',p.supplier,'last_purchase_store',p.store
  ) row
  from base b left join stock s using(branch,code)
   left join transfer t on t.target=b.branch and t.code=b.code
   left join transfer o on o.source=b.branch and o.code=b.code
   left join request_counts r on r.branch=b.branch and r.code=b.code
   left join recent_purchase p on p.branch=b.branch and p.code=b.code
 )
 select jsonb_build_object('orders',coalesce((select jsonb_agg(row order by pos) from enriched),'[]'::jsonb),
  'link_summary',jsonb_build_object(
    'request_items',(select count(*) from requests),
    'matched_items',(select count(*) from requests where code is not null),
    'unmatched_items',(select count(*) from requests where code is null),
    'matched_outside_order',(select count(*) from request_counts r where not exists(select 1 from base b where b.branch=r.branch and b.code=r.code)),
    'matched_request_stock',(select coalesce(jsonb_agg(jsonb_build_object('branch',r.branch,'code',r.code,'requests',r.n,'unknown_qty',r.unknown_qty,'confirmed_qty',r.confirmed_qty,'usable_qty',coalesce(s.usable,0),'transfer_qty',coalesce(t.qty,0))), '[]'::jsonb) from request_counts r left join stock s using(branch,code) left join transfer t on t.target=r.branch and t.code=r.code),
    'supplier_order_records',(select count(*) from public.purchase_order_log where p_branch is null or branch=p_branch),
    'pending_supplier_qty_verified',false,
    'purchase_lines_latest',(select max(latest) from recent_purchase),
    'transfer_recommended_count',(v_transfer->>'total')::int
  )) into v_linked;
 return v_full||v_linked;
end $function$;
CREATE OR REPLACE FUNCTION public.dawaa_inventory_transfer_list_v1(p_expected_day date DEFAULT NULL::date, p_view text DEFAULT 'recommended'::text, p_source text DEFAULT NULL::text, p_query text DEFAULT ''::text, p_offset integer DEFAULT 0, p_limit integer DEFAULT 30)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
 v_actor uuid:=public.purchase_review_actor_v1();
 v_up uuid:=public.dawaa_inventory_current_upload_v1(false);
 v_day date; v_kind text; v_today date:=(now() at time zone 'Africa/Cairo')::date;
 v_result jsonb;
begin
 if p_view is null or p_view not in ('recommended','review','surplus') then raise exception 'inventory_invalid_view';end if;
 if p_source is not null and p_source not in ('فرع شكري','فرع الشامي') then raise exception 'inventory_invalid_branch';end if;
 if v_up is null then return jsonb_build_object('empty',true); end if;
 select snapshot_day,kind into v_day,v_kind from public.inventory_stock_uploads where id=v_up;
 if p_expected_day is not null and v_day is distinct from p_expected_day then raise exception 'inventory_snapshot_changed'; end if;
 if v_kind<>'batches' then return jsonb_build_object('empty',true,'reason','latest_upload_not_batches','day',v_day);end if;
 with
 stock as materialized (
  select branch,product_code code,max(product_name) name,
   sum(qty) qty,
   coalesce(sum(qty) filter(where store_kind='main'),0) main_qty,
   coalesce(sum(qty) filter(where store_kind='doctor'),0) doctor_qty,
   coalesce(sum(qty) filter(where expiry is null or expiry>v_today),0) usable,
   coalesce(sum(qty) filter(where expiry>=v_today+90),0) safe_qty,
   coalesce(sum(qty) filter(where expiry<=v_today and qty>0),0) expired_qty,
   coalesce(sum(qty) filter(where expiry>v_today and expiry<v_today+90 and qty>0),0) near_qty,
   coalesce(sum(qty) filter(where expiry is null and qty>0),0) undated_qty,
   min(expiry) filter(where qty>0 and expiry>v_today) nearest_expiry,
   bool_or(qty<0) negative,
   count(distinct nullif(btrim(unit),'')) filter(where qty<>0) unit_count,
   max(nullif(btrim(unit),'')) filter(where qty<>0) unit,
   bool_or(qty<>0 and nullif(btrim(unit),'') is null) missing_unit
  from public.inventory_stock_batches
  where upload_id=v_up and branch in ('فرع شكري','فرع الشامي') and store_kind in ('main','doctor')
  group by branch,product_code
 ), sales as materialized (
  select branch,code,max(name) name,
   greatest(0,coalesce(sum(qty) filter(where day>=v_today-6),0)) q7,
   greatest(0,coalesce(sum(qty) filter(where day>=v_today-29),0)) q30,
   greatest(0,coalesce(sum(qty),0)) q90,
   coalesce(sum(invoices),0) n90
  from public.inventory_sales_daily where day between v_today-89 and v_today
   and branch in ('فرع شكري','فرع الشامي') group by branch,code
 ), fresh as (
  select branch,max(day) last_day from public.inventory_sales_daily where day<=v_today
   and branch in ('فرع شكري','فرع الشامي') group by branch
 ), req as materialized (
 select branch,code,count(distinct fingerprint) n from public.inventory_request_resolved_items_v1(null) where code is not null group by 1,2
 ),
base as (
  select s.branch source_branch,case when s.branch='فرع شكري' then 'فرع الشامي' else 'فرع شكري' end target_branch,
   s.code,s.name, s.qty source_qty,s.main_qty source_main,s.doctor_qty source_doctor,
   s.usable source_usable,s.safe_qty source_safe,s.expired_qty source_expired,s.near_qty source_near,s.undated_qty source_undated,s.nearest_expiry source_expiry,s.unit,
   coalesce(d.qty,0) target_qty,coalesce(d.main_qty,0) target_main,coalesce(d.doctor_qty,0) target_doctor,
   coalesce(d.usable,0) target_usable,d.nearest_expiry target_expiry,coalesce(d.expired_qty,0) target_expired,coalesce(d.near_qty,0) target_near,coalesce(d.undated_qty,0) target_undated,
   coalesce(a.q7,0) source_q7,coalesce(a.q30,0) source_q30,coalesce(a.q90,0) source_q90,
   coalesce(b.q7,0) target_q7,coalesce(b.q30,0) target_q30,coalesce(b.q90,0) target_q90,coalesce(b.n90,0) target_n90,
   coalesce(rs.n,0) source_requests,coalesce(rt.n,0) target_requests,
   ceil(greatest(coalesce(a.q30,0)/30.0,coalesce(a.q90,0)/90.0)*14) source_reserve,
   ceil(least(coalesce(b.q30,0)/30.0,0.6*coalesce(b.q30,0)/30.0+0.4*coalesce(b.q90,0)/90.0)*7) target_week_need,
   s.negative or coalesce(d.negative,false) negative_stock,
   s.unit_count<>1 or s.missing_unit or coalesce(d.unit_count,0)>1 or coalesce(d.missing_unit,false) or (d.unit is not null and s.unit is distinct from d.unit) unit_conflict,
   fs.last_day source_sales_day,ft.last_day target_sales_day,
   (s.code in ('10','S10','72124') or coalesce(s.name,'') ~* '(كا+ش *با+ك|cash *back|^ملغ)' or coalesce(d.name,'') ~* '(كا+ش *با+ك|cash *back|^ملغ)') identity_hold
  from stock s
  left join stock d on d.code=s.code and d.branch<>s.branch
  left join sales a on a.code=s.code and a.branch=s.branch
  left join sales b on b.code=s.code and b.branch<>s.branch
  left join req rs on rs.code=s.code and rs.branch=s.branch
  left join req rt on rt.code=s.code and rt.branch<>s.branch
  left join fresh fs on fs.branch=s.branch
  left join fresh ft on ft.branch<>s.branch
  where s.qty>0
 ), calc as (
  select *, greatest(0,floor(source_usable-source_reserve)) excess,
   greatest(0,floor(least(source_usable,source_safe)-source_reserve)) safe_excess,
   greatest(0,ceil(target_week_need-greatest(target_usable,0))) shortage
  from base
 ), reasons as (
  select *,case
   when identity_hold then 'هوية الصنف تحتاج مراجعة'
   when negative_stock then 'رصيد سالب في أحد الفرعين'
   when unit_conflict then 'وحدة الصنف غير مؤكدة أو مختلفة'
   when v_day<v_today-1 then 'ملف الرصيد قديم'
   when source_sales_day is null or target_sales_day is null or least(source_sales_day,target_sales_day)<v_today-2 then 'بيانات البيع تحتاج تحديث'
   when source_requests>0 then 'للفرع المرسل طلبات عملاء مفتوحة'
   when shortage<=0 and target_requests>0 then 'طلب عميل بالفرع المستلم يحتاج تأكيد الكمية'
   when shortage<=0 then 'الفرع الآخر لا يحتاج كمية حسب بيع الأسبوع'
   when target_q30<=0 or target_n90<2 then 'حركة المستلم غير كافية؛ راجع الطلب'
   when safe_excess<=0 then 'لا فائض صالح مؤكد بعد احتياطي المرسل'
   else null end reason
  from calc where excess>0 or shortage>0 or target_requests>0
 ), proposed as materialized (
  select *,case when reason is null then least(safe_excess,shortage) else 0 end suggested_qty
  from reasons
 ), lots as (
  select b.branch,b.product_code code,b.store,b.expiry,max(b.unit) unit,sum(b.qty) qty
  from public.inventory_stock_batches b
  join proposed p on p.source_branch=b.branch and p.code=b.product_code and p.suggested_qty>0
  where b.upload_id=v_up and b.store_kind in ('main','doctor') and b.expiry>=v_today+90
  group by 1,2,3,4 having sum(b.qty)>0
 ), alloc as (
  select l.*,greatest(0,least(l.qty,p.suggested_qty-coalesce(sum(l.qty) over(partition by l.branch,l.code order by l.expiry,l.store rows between unbounded preceding and 1 preceding),0))) take_qty
  from lots l join proposed p on p.source_branch=l.branch and p.code=l.code
 ), lot_json as (
  select branch,code,jsonb_agg(jsonb_build_object('store',store,'expiry',expiry,'available',qty,'qty',take_qty,'unit',unit) order by expiry,store) batches,sum(take_qty) allocated
  from alloc where take_qty>0 group by 1,2
 )

 , ready as materialized (
  select p.*,coalesce(l.batches,'[]'::jsonb) batches,
    case when coalesce(l.allocated,0)=p.suggested_qty then p.suggested_qty else 0 end verified_qty,
    case when coalesce(l.allocated,0)<>p.suggested_qty then 'تعذر مطابقة الكمية بالتشغيلات' else p.reason end verified_reason
  from proposed p left join lot_json l on l.branch=p.source_branch and l.code=p.code
 ), scoped as materialized (
  select * from ready where (p_source is null or source_branch=p_source)
   and (coalesce(btrim(p_query),'')='' or strpos(lower(coalesce(name,'')||' '||code),lower(btrim(p_query)))>0)
 ), filtered as materialized (
  select * from scoped where case p_view
    when 'recommended' then verified_qty>0
    when 'review' then verified_qty=0 and (shortage>0 or target_requests>0)
    else excess>0 end
 ), page as (
  select * from filtered order by case when p_view='surplus' then excess else verified_qty end desc,shortage desc,excess desc,code,source_branch
  offset greatest(0,coalesce(p_offset,0)) limit greatest(1,least(coalesce(p_limit,30),10000))
 )
 select jsonb_build_object('day',v_day,'complete',true,'reserve_days',14,'need_days',7,'minimum_expiry_days',90,
 'total',(select count(*) from filtered),'stats',(select jsonb_build_object('recommended',count(*) filter(where verified_qty>0),'review',count(*) filter(where verified_qty=0 and (shortage>0 or target_requests>0)),'surplus',count(*) filter(where excess>0),'units',coalesce(sum(verified_qty),0)) from scoped),
 'directions',(select coalesce(jsonb_agg(to_jsonb(t) order by source_branch),'[]'::jsonb) from (select source_branch,target_branch,count(*) filter(where verified_qty>0) recommended,coalesce(sum(verified_qty),0) units,count(*) filter(where excess>0) surplus from ready group by 1,2)t),
 'rows',(select coalesce(jsonb_agg((to_jsonb(p)-'batches'-'verified_qty'-'verified_reason') || jsonb_build_object('lots',p.batches,'suggested_qty',p.verified_qty,'reason',p.verified_reason) order by case when p_view='surplus' then p.excess else p.verified_qty end desc,p.shortage desc,p.excess desc,p.code,p.source_branch),'[]'::jsonb) from page p))
 into v_result;
 return v_result;
end $function$;
