-- Read-only daily B-Connect count proposal. The source stock is NOT a count result.
-- Scope is explicitly restricted to the two retail branches, main store only.
create or replace function public.dawaa_daily_inventory_proposal_v1(p_branch text, p_counters integer default 3)
returns jsonb language plpgsql stable security definer
set search_path = public, pg_catalog as $$
declare
  v_branch text;
  v_up uuid;
  v_day date := (now() at time zone 'Africa/Cairo')::date;
  v_snapshot date;
begin
  v_branch := case public.dawaa_customer_request_branch_key(p_branch)
    when 'shokry' then 'فرع شكري' when 'elshamy' then 'فرع الشامي' end;
  if v_branch is null or public.dawaa_current_staff_account_id_strict() is null
     or not coalesce(public.inventory_count_actor_allows_branch_v1('manage',v_branch),false) then
    raise exception 'not_authorized' using errcode='42501';
  end if;
  if p_counters is null or p_counters < 1 or p_counters > (case when v_branch='فرع شكري' then 5 else 3 end) then raise exception 'invalid_counter_count'; end if;
  select u.id,u.snapshot_day into v_up,v_snapshot from public.inventory_stock_uploads u
  where u.status='ready' and u.snapshot_day<=v_day
    and exists(select 1 from public.inventory_stock_batches b where b.upload_id=u.id and b.branch=v_branch and b.store_kind='main')
  order by u.snapshot_day desc,u.created_at desc limit 1;
  if v_up is null then return jsonb_build_object('rows','[]'::jsonb,'snapshot_day',null,'plan_day',v_day); end if;
  return (
    with stock as (
      select b.product_code code,max(b.product_name) name,
        case when count(distinct nullif(btrim(b.location),''))=1 then min(nullif(btrim(b.location),'')) end location,
        sum(b.qty) qty, min(b.expiry) filter(where b.qty>0) expiry,
        bool_or(b.qty>0 and b.expiry is null) missing_expiry
      from public.inventory_stock_batches b where b.upload_id=v_up and b.branch=v_branch and b.store_kind='main'
        and nullif(btrim(b.product_code),'') is not null and nullif(btrim(b.product_name),'') is not null
        and not public.dawaa_inventory_is_service_v1(b.product_name)
      group by b.product_code having sum(b.qty)>0
    ), movement as (
      select d.code, sum(d.qty) qty30 from public.inventory_sales_daily d
      where d.branch=v_branch and d.day>=v_day-30 and d.day<v_day group by d.code
    ), history as (
      select i.product_code code, max(i.counted_at)::date last_count,
        count(*) filter(where i.review_result='confirmed' and i.difference<>0 and i.counted_at>=v_day-90) differences
      from public.inventory_count_items i join public.inventory_count_sessions s on s.id=i.session_id
      where public.dawaa_customer_request_branch_key(s.branch)=public.dawaa_customer_request_branch_key(v_branch)
        and s.status='closed' and i.actual_qty is not null group by i.product_code
    ), categorized as (
      select s.*,public.dawaa_inventory_norm_name_v1(s.name) norm,
        public.dawaa_inventory_pack_base_v1(s.name) pack_base,
        case
          when s.name ~* '(\m(drops?|gtt)\M|قطر)' then 'القطرات'
          when s.name ~* '(\m(cream|ointments?|oint|gel)\M|كريم|مرهم|جل)' then 'الكريمات والمراهم'
          when s.name ~* '(\m(amps?|ampoules?|vials?|inj|injection)\M|أمبول|امبول|حقن)' then 'الحقن'
          when s.name ~* '(mouthwash|gargle|مضمض)' then 'المضمضة'
          when s.name ~* '(spray|inhal|بخاخ)' then 'البخاخات'
          when s.name ~* '(efferv|فوار)' then 'الفوارات'
          when s.name ~* '(syrup|susp|شراب)' then 'أدوية الشرب'
          when s.name ~* '(\m(tabs?|tablets?|caps?|capsules?)\M|قرص|اقراص|أقراص|كبسول)' then 'الأقراص والكبسولات'
          else 'غير مصنف - تحقق من مكانه' end zone,
        coalesce(m.qty30,0) sold30,h.last_count,coalesce(h.differences,0) differences
      from stock s left join movement m on m.code=s.code left join history h on h.code=s.code
    ), signals as (
      select c.*,count(*) over(partition by pack_base) similar_count,
        percent_rank() over(order by sold30) speed
      from categorized c
    ), ordered as (
      select s.*,
        row_number() over(partition by coalesce('location:'||location,'zone:'||zone)
          order by norm,code) rn
      from signals s
      where location is not null or zone <> 'غير مصنف - تحقق من مكانه'
    ), grouped as (
      select o.*, ((rn-1)/50)::integer block,
        coalesce('location:'||location,'zone:'||zone) route,
        (case when last_count is null then 40 else least(40,greatest(0,v_day-last_count)) end
         + case when speed>=0.9 and sold30>0 then 15 else 0 end
         + case when differences>0 then 25 else 0 end
         + case when similar_count>1 then 12 else 0 end
         + case when expiry<=v_day+90 or missing_expiry then 8 else 0 end) priority
      from ordered o
    ), blocks as (
      select route,block,count(*) n,avg(priority) priority,
        row_number() over(order by (count(*)=50) desc,avg(priority) desc,md5(route||':'||block||':'||v_day)) slot
      from grouped group by route,block
    )
    select jsonb_build_object('plan_day',v_day,'snapshot_day',v_snapshot,'branch',v_branch,
      'carried',v_snapshot<>v_day,
      'unmapped_count',(select count(*) from signals where location is null and zone='غير مصنف - تحقق من مكانه'),
      'rows',coalesce(jsonb_agg(jsonb_build_object('slot',b.slot,'code',g.code,'name',g.name,
      'zone',g.zone,'location',g.location,'route_verified',g.location is not null,
      'reasons',array_remove(array['جرد دوري',case when g.speed>=0.9 and g.sold30>0 then 'سريع الحركة' end,
        case when g.differences>0 then 'فروق مؤكدة سابقة' end,
        case when g.similar_count>1 then 'تشابه اسم أو عبوة - تحقق' end,
        case when g.expiry<=v_day+90 or g.missing_expiry then 'مراجعة الصلاحية' end],null))
      order by b.slot,g.rn),'[]'::jsonb))
    from grouped g join blocks b on b.route=g.route and b.block=g.block where b.slot<=p_counters
  );
end; $$;
revoke all on function public.dawaa_daily_inventory_proposal_v1(text,integer) from public,anon,authenticated;
grant execute on function public.dawaa_daily_inventory_proposal_v1(text,integer) to anon,authenticated;
