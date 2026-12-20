-- Keep combined branch+doctor stock as the canonical demand/surplus basis.
-- Allocate verified FEFO lots from the doctor's warehouse first, then main pharmacy.
-- Preserve authorization, purchase/request consumers, quantity, freshness, unit and expiry safeguards.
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
  select b.branch,b.product_code code,b.store,b.store_kind,b.expiry,max(b.unit) unit,sum(b.qty) qty,
   case when b.store_kind='doctor' then 0 else 1 end source_priority
  from public.inventory_stock_batches b
  join proposed p on p.source_branch=b.branch and p.code=b.product_code and p.suggested_qty>0
  where b.upload_id=v_up and b.store_kind in ('main','doctor') and b.expiry>=v_today+90
  group by 1,2,3,4,5 having sum(b.qty)>0
 ), alloc as (
  select l.*,greatest(0,least(l.qty,p.suggested_qty-coalesce(sum(l.qty) over(partition by l.branch,l.code order by l.source_priority,l.expiry,l.store rows between unbounded preceding and 1 preceding),0))) take_qty
  from lots l join proposed p on p.source_branch=l.branch and p.code=l.code
 ), lot_json as (
  select branch,code,jsonb_agg(jsonb_build_object('store',store,'store_kind',store_kind,'expiry',expiry,'available',qty,'qty',take_qty,'unit',unit) order by source_priority,expiry,store) batches,
   sum(take_qty) allocated,
   coalesce(sum(take_qty) filter(where store_kind='doctor'),0) allocated_doctor,
   coalesce(sum(take_qty) filter(where store_kind='main'),0) allocated_main
  from alloc where take_qty>0 group by 1,2
 )

 , ready as materialized (
  select p.*,case when coalesce(l.allocated,0)=p.suggested_qty then coalesce(l.batches,'[]'::jsonb) else '[]'::jsonb end batches,
    case when coalesce(l.allocated,0)=p.suggested_qty then coalesce(l.allocated_doctor,0) else 0 end source_doctor_transfer,
    case when coalesce(l.allocated,0)=p.suggested_qty then coalesce(l.allocated_main,0) else 0 end source_main_transfer,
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
 select jsonb_build_object('day',v_day,'complete',true,'reserve_days',14,'need_days',7,'minimum_expiry_days',90,'source_policy','warehouse_first_v1',
 'total',(select count(*) from filtered),'stats',(select jsonb_build_object('recommended',count(*) filter(where verified_qty>0),'review',count(*) filter(where verified_qty=0 and (shortage>0 or target_requests>0)),'surplus',count(*) filter(where excess>0),'units',coalesce(sum(verified_qty),0)) from scoped),
 'directions',(select coalesce(jsonb_agg(to_jsonb(t) order by source_branch),'[]'::jsonb) from (select source_branch,target_branch,count(*) filter(where verified_qty>0) recommended,coalesce(sum(verified_qty),0) units,count(*) filter(where excess>0) surplus from ready group by 1,2)t),
 'rows',(select coalesce(jsonb_agg((to_jsonb(p)-'batches'-'verified_qty'-'verified_reason') || jsonb_build_object('lots',p.batches,'suggested_qty',p.verified_qty,'reason',p.verified_reason) order by case when p_view='surplus' then p.excess else p.verified_qty end desc,p.shortage desc,p.excess desc,p.code,p.source_branch),'[]'::jsonb) from page p))
 into v_result;
 return v_result;
end $function$;
