-- Type-aware inventory planning: rank turnover within category; risk lists remain same type.
-- Group by product type only; all positive non-service codes remain eligible. No location dependency.
create or replace function public.dawaa_daily_inventory_proposal_v3(p_branch text, p_counters integer default 3,p_items_per_counter integer default 50)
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
  if p_items_per_counter is null or p_items_per_counter not in (30,50) then raise exception 'invalid_daily_target'; end if;
  select u.id,u.snapshot_day into v_up,v_snapshot from public.inventory_stock_uploads u
  where u.status='ready' and u.snapshot_day<=v_day
    and exists(select 1 from public.inventory_stock_batches b where b.upload_id=u.id and b.branch=v_branch and b.store_kind='main')
  order by u.snapshot_day desc,u.created_at desc limit 1;
  if v_up is null then return jsonb_build_object('rows','[]'::jsonb,'snapshot_day',null,'plan_day',v_day); end if;
  return (
    with stock as (
      select b.product_code code,max(b.product_name) name,
        null::text location, max(b.unit) unit,
        sum(b.qty) qty, min(b.expiry) filter(where b.qty>0) expiry,
        bool_or(b.qty>0 and b.expiry is null) missing_expiry
      from public.inventory_stock_batches b where b.upload_id=v_up and b.branch=v_branch and b.store_kind='main'
        and nullif(btrim(b.product_code),'') is not null and nullif(btrim(b.product_name),'') is not null
        and not public.dawaa_inventory_is_service_v1(b.product_name)
      group by b.product_code having sum(b.qty)>0
    ), movement as (
      select d.code, sum(d.qty) qty30, sum(d.invoices) invoices30 from public.inventory_sales_daily d
      where d.branch=v_branch and d.day>=v_day-30 and d.day<v_day group by d.code
    ), history as (
      select i.product_code code, max(i.counted_at)::date last_count,
        count(*) filter(where i.review_result='confirmed' and i.difference<>0 and i.counted_at>=v_day-90) differences
      from public.inventory_count_items i join public.inventory_count_sessions s on s.id=i.session_id
      where public.dawaa_customer_request_branch_key(s.branch)=public.dawaa_customer_request_branch_key(v_branch)
        and s.status='closed' and i.actual_qty is not null group by i.product_code
    ), assigned as (
      select i.product_code code,max(p.plan_day) last_assigned
      from public.inventory_daily_plan_items i join public.inventory_daily_plans p on p.id=i.plan_id
      where p.branch=v_branch and p.plan_day<v_day
      group by i.product_code
    ), categorized as (
      select s.*,public.dawaa_inventory_norm_name_v1(s.name) norm,
        public.dawaa_inventory_pack_base_v1(s.name) pack_base,
        case
          when s.name ~* '(cotton candy|roll[ -]?on|deodorant|ديودرانت|مزيل عرق)' then 'العناية الشخصية'
          when s.name ~* '(diapers?|pampers|always|carefree|private natural cotton|حفاض|بامبرز|اولويز|أولويز|فوط صحية)' then 'الحفاضات والعناية الشخصية'
          when s.name ~* '(cotton pads?|cotton.*(make|mack)[ -]?up|make[ -]?up.*cotton|قطن (مكياج|اذن|أذن)|scrub.*gloves?|gloves?.*(bath|spa)|spa.*gloves?|teether.*glove)' then 'العناية الشخصية'
          when s.name ~* '(^\s*(syringes?|syring|seringes?)\M|سرنج[ةات]*|سرنجه|(\m(cannulas?|canulas?|cannulae|catheters?|gauze|gause|dressing|bandages?|sutures?|scalpels?|lancets?)\M)|كانيول|كانول|قسطرة|دريسينج|رباط (ضاغط|جبس)|شاش|غيار قيصري|(\mcotton\M.*\m(gm|gram|g)\M)|^\s*cotton\s*[- ]*[0-9]|قطن.*(جرام|جم)|^\s*قطن\s*$|^\s*(alice\s+)?gloves?\s*$|(\m(examination|surgical|sterile|medical|latex|nitrile)\M.*\mgloves?\M)|(\mgloves?\M.*\m(examination|surgical|sterile|medical|latex|nitrile)\M)|\m(infusion|giving|blood|iv)\s+sets?\M|urine bag|wound plaster|^\s*(classic\s+)?plaster\M|umbilical plaster|قفاز طبي|جوانتي|محبس ثلاثي|وصلات محاليل)' then 'المستلزمات الطبية'
          when s.name ~* '(mouth\s*wash|gargle|مضمض|غسول الفم)' then 'المضمضة'
          when s.name ~* '(efferv|فوار|فوارات)' then 'الفوارات'
          when s.name ~* '(\m(drops?|gtt)\M|قطر)' then 'القطرات'
          when s.name ~* '(spray|inhaler|inhalation|بخاخ)' then 'البخاخات'
          when s.name ~* '(\m(cream|ointments?|oint|gel|paste)\M|كريم|مرهم|جل)' and s.name !~* '(toothpaste|toothpast|معجون)' then 'الكريمات والمراهم'
          when s.name ~* '(syrup|\msusp(ension)?\M|oral solution|شراب|معلق)' then 'أدوية الشرب'
          when s.name ~* '(\m(amps?|ampoules?|vials?|inj|injections?|syringes?|syring)\M|[0-9](amp|vial|inj)\M|أمبول|امبول|حقن)' or s.unit in ('حقنة','أمبول','امبول') then 'الحقن'
          when s.name ~* '(\m(tabs?|tablets?|caps?|capsules?|softgels?)\M|[0-9](tabs?|caps?)\M|قرص|اقراص|أقراص|كبسول)' or s.unit in ('قرص','شريط') then 'الأقراص والكبسولات'
          when s.name ~* '(suppositor|\msupp\M|لبوس|تحاميل)' then 'اللبوس'
          when s.name ~* '(sachets?|\msach\M|powder|بودر|أكياس)' then 'الأكياس والمساحيق'
          when s.name ~* '(shampoo|conditioner|hair mask|شامبو|بلسم|ماسك)' then 'العناية بالشعر'
          when s.name ~* '(cleanser|face wash|serum|lotion|sunscreen|sun screen|spf|micellar|غسول|سيرم|لوشن)' then 'العناية بالبشرة'
          when s.name ~* '(toothpaste|toothpast|toothbrush|معجون|فرشاة أسنان)' then 'العناية بالأسنان'
          when s.name ~* '(baby milk|infant formula|aptamil|bebelac|nan [123]|لبن أطفال)' then 'ألبان الأطفال'
          when s.name ~* '(patch|plaster|لزقة|لاصق)' or s.unit='لزقة' then 'اللزقات'
          else 'أصناف أخرى - مراجعة النوع' end zone,
        coalesce(m.qty30,0) sold30,coalesce(m.invoices30,0) invoices30,h.last_count,coalesce(h.differences,0) differences,a.last_assigned
      from stock s left join movement m on m.code=s.code left join history h on h.code=s.code left join assigned a on a.code=s.code
    ), signals as (
      select c.*,case when nullif(btrim(pack_base),'') is null then 1 else count(*) over(partition by pack_base) end similar_count,
        row_number() over(partition by zone order by (invoices30>0 and sold30>0) desc,invoices30 desc,sold30 desc,code) movement_rank,
        count(*) filter(where invoices30>0 and sold30>0) over(partition by zone) moving_count
      from categorized c
    ), ranked as (
      select s.*, (invoices30>0 and sold30>0 and movement_rank<=greatest(1,ceil(moving_count*0.2))) fast,
        (last_assigned is null or last_assigned<=v_day-7) review_due
      from signals s
    ), ordered as (
      select s.*,
        row_number() over(partition by zone
          order by norm,code) rn
      from ranked s

    ), grouped as (
      select o.*, ((rn-1)/p_items_per_counter)::integer block,
        zone route,
        (case when last_count is null then 40 else least(40,greatest(0,v_day-last_count)) end
         + case when fast then 20 else 0 end
         + case when differences>0 then 25 else 0 end
         + case when similar_count>1 then 12 else 0 end
         + case when expiry<=v_day+90 or missing_expiry then 8 else 0 end) priority
      from ordered o
    ), block_stats as (
      select route,block,count(*) n,avg(priority) priority,
        count(*) filter(where last_assigned is null)::numeric/count(*) never_share,
        count(*) filter(where last_count is null or last_count<v_day-60)::numeric/count(*) overdue_share,
        min(last_assigned) first_assigned,
        max(case when differences>0 then 15 else 0 end
          + case when fast and review_due then 30 else 0 end
          + case when similar_count>1 then 10 else 0 end
          + case when expiry<=v_day+90 or missing_expiry then 8 else 0 end) risk,
        max(last_assigned) last_assigned
      from grouped group by route,block
    ), coverage_rank as (
      select *,row_number() over(order by never_share desc,overdue_share desc,first_assigned nulls first,(n=p_items_per_counter) desc,(route<>'أصناف أخرى - مراجعة النوع') desc,priority desc,route,block) rn
      from block_stats
    ), coverage_chosen as (
      select route,block,rn slot,'coverage' lane from coverage_rank
      where rn<=greatest(1,floor(p_counters*0.7)::integer)
    ), risk_candidates as (
      select g.*, row_number() over(partition by g.zone order by (g.fast and g.review_due) desc,(g.differences>0 and g.review_due) desc,g.review_due desc,g.priority desc,g.invoices30 desc,g.sold30 desc,g.last_assigned nulls first,g.norm,g.code) risk_rn
      from grouped g where not exists(select 1 from coverage_chosen c where c.route=g.route and c.block=g.block)
    ), risk_grouped as (
      select r.*, ((risk_rn-1)/p_items_per_counter)::integer risk_block from risk_candidates r
    ), risk_history as (
      select i.zone,max(p.plan_day) last_risk_plan from public.inventory_daily_plan_items i join public.inventory_daily_plans p on p.id=i.plan_id
      where p.branch=v_branch and p.plan_day<v_day and i.reasons ? 'مسار تدقيق المخاطر' group by i.zone
    ), risk_stats as (
      select zone route,risk_block block,count(*) n,count(*) filter(where fast and review_due) due_fast,count(*) filter(where differences>0 and review_due) due_diff,
        max(invoices30) filter(where fast and review_due) peak_invoices,avg(priority) priority,min(last_assigned) first_assigned
      from risk_grouped group by zone,risk_block
    ), risk_rank as (
      select b.*,row_number() over(order by (due_fast>0 or due_diff>0) desc,(route<>'أصناف أخرى - مراجعة النوع') desc,(block=0) desc,h.last_risk_plan nulls first,due_diff desc,peak_invoices desc nulls last,due_fast desc,(n=p_items_per_counter) desc,priority desc,first_assigned nulls first,route,block) rn from risk_stats b left join risk_history h on h.zone=b.route
    ), chosen_rows as (
      select g.*,c.slot,c.lane from grouped g join coverage_chosen c on c.route=g.route and c.block=g.block
      union all
      select g.code,g.name,g.location,g.unit,g.qty,g.expiry,g.missing_expiry,g.norm,g.pack_base,g.zone,g.sold30,g.invoices30,g.last_count,g.differences,g.last_assigned,g.similar_count,g.movement_rank,g.moving_count,g.fast,g.review_due,g.rn,g.block,g.route,g.priority,
        r.rn+greatest(1,floor(p_counters*0.7)::integer),'risk'
      from risk_grouped g join risk_rank r on r.route=g.zone and r.block=g.risk_block
      where r.rn<=p_counters-greatest(1,floor(p_counters*0.7)::integer)
    )
    select jsonb_build_object('plan_day',v_day,'snapshot_day',v_snapshot,'branch',v_branch,
      'source_upload_id',v_up,'carried',v_snapshot<>v_day,'items_per_counter',p_items_per_counter,
      'total_codes',(select count(*) from signals),
      'never_counted',(select count(*) from signals where last_count is null),
      'counted_60d',(select count(*) from signals where last_count>=v_day-60),
      'recently_assigned',(select count(*) from signals where last_assigned>=v_day-7),
      'unmapped_count',(select count(*) from signals where zone='أصناف أخرى - مراجعة النوع'),
      'rows',coalesce(jsonb_agg(jsonb_build_object('slot',g.slot,'code',g.code,'name',g.name,
      'zone',g.zone,'location',g.location,'lane',g.lane,'route_verified',false,
      'reasons',array_remove(array[case when g.lane='risk' then 'مسار تدقيق المخاطر' else 'تغطية دورية' end,case when g.zone='أصناف أخرى - مراجعة النوع' then 'مراجعة نوع الصنف' end,case when g.fast then 'سريع الحركة داخل النوع' end,case when g.fast and g.review_due then 'أولوية مراجعة بعد 7 أيام من آخر تكليف' end,
        case when g.differences>0 then 'فروق مؤكدة سابقة' end,
        case when g.similar_count>1 then 'تشابه اسم أو عبوة - تحقق' end,
        case when g.expiry<=v_day+90 or g.missing_expiry then 'مراجعة الصلاحية' end],null))
      order by g.slot,g.norm,g.code),'[]'::jsonb))
    from chosen_rows g where g.slot<=p_counters
  );
end; $$;
revoke all on function public.dawaa_daily_inventory_proposal_v3(text,integer,integer) from public,anon,authenticated;
grant execute on function public.dawaa_daily_inventory_proposal_v3(text,integer,integer) to anon,authenticated;

