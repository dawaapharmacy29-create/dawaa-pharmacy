-- First live release: planning, distribution and read-only exports only. No stock, payroll or completion writes.
-- Persistent daily assignment evidence; no inventory quantity writes or financial effects.
-- Same verified staff-session model as inventory count RPCs. No direct client table access.
create table if not exists public.inventory_daily_plans (
  id uuid primary key default gen_random_uuid(),
  branch text not null check (branch in ('فرع شكري','فرع الشامي')),
  plan_day date not null,
  snapshot_day date not null,
  source_upload_id uuid not null,
  created_by_account_id uuid not null references public.staff_accounts(id),
  created_at timestamptz not null default now(),
  unique(branch,plan_day)
);
create table if not exists public.inventory_daily_plan_items (
  plan_id uuid not null references public.inventory_daily_plans(id) on delete restrict,
  product_code text not null,
  item_name text not null,
  zone text not null,
  location text,
  slot integer not null check(slot between 1 and 5),
  position integer not null check(position between 1 and 50),
  staff_account_id uuid not null references public.staff_accounts(id),
  staff_id uuid not null references public.staff(id),
  reasons jsonb not null default '[]'::jsonb,
  primary key(plan_id,product_code),
  unique(plan_id,slot,position)
);
create index if not exists inventory_daily_plan_items_staff_idx on public.inventory_daily_plan_items(staff_account_id,plan_id);
alter table public.inventory_daily_plans enable row level security;
alter table public.inventory_daily_plan_items enable row level security;
revoke all on public.inventory_daily_plans,public.inventory_daily_plan_items from public,anon,authenticated;

-- Coverage-first rotation: assignment recency is not proof of count. Never silently exclude unmapped codes from denominator.
-- Read-only daily B-Connect count proposal. The source stock is NOT a count result.
-- Scope is explicitly restricted to the two retail branches, main store only.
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
    ), assigned as (
      select i.product_code code,max(p.plan_day) last_assigned
      from public.inventory_daily_plan_items i join public.inventory_daily_plans p on p.id=i.plan_id
      where p.branch=v_branch and p.plan_day<v_day
      group by i.product_code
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
        coalesce(m.qty30,0) sold30,h.last_count,coalesce(h.differences,0) differences,a.last_assigned
      from stock s left join movement m on m.code=s.code left join history h on h.code=s.code left join assigned a on a.code=s.code
    ), signals as (
      select c.*,case when nullif(btrim(pack_base),'') is null then 1 else count(*) over(partition by pack_base) end similar_count,
        percent_rank() over(order by sold30) speed
      from categorized c
    ), ordered as (
      select s.*,
        row_number() over(partition by coalesce('location:'||location,'zone:'||zone)
          order by norm,code) rn
      from signals s
      where location is not null or zone <> 'غير مصنف - تحقق من مكانه'
    ), grouped as (
      select o.*, ((rn-1)/p_items_per_counter)::integer block,
        coalesce('location:'||location,'zone:'||zone) route,
        (case when last_count is null then 40 else least(40,greatest(0,v_day-last_count)) end
         + case when speed>=0.9 and sold30>0 then 15 else 0 end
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
          + case when speed>=0.9 and sold30>0 then 12 else 0 end
          + case when similar_count>1 then 10 else 0 end
          + case when expiry<=v_day+90 or missing_expiry then 8 else 0 end) risk,
        max(last_assigned) last_assigned
      from grouped group by route,block
    ), coverage_rank as (
      select *,row_number() over(order by never_share desc,overdue_share desc,first_assigned nulls first,(n=p_items_per_counter) desc,priority desc,route,block) rn
      from block_stats
    ), coverage_chosen as (
      select route,block,rn slot,'coverage' lane from coverage_rank
      where rn<=greatest(1,floor(p_counters*0.7)::integer)
    ), risk_rank as (
      select b.*,row_number() over(order by
        (last_assigned is null or last_assigned<v_day-7) desc nulls last,
        risk desc,never_share desc,first_assigned nulls first,route,block) rn
      from block_stats b where not exists(select 1 from coverage_chosen c where c.route=b.route and c.block=b.block)
    ), blocks as (
      select route,block,slot,lane from coverage_chosen
      union all
      select route,block,rn+greatest(1,floor(p_counters*0.7)::integer),'risk' from risk_rank
      where rn<=p_counters-greatest(1,floor(p_counters*0.7)::integer)
    )
    select jsonb_build_object('plan_day',v_day,'snapshot_day',v_snapshot,'branch',v_branch,
      'source_upload_id',v_up,'carried',v_snapshot<>v_day,'items_per_counter',p_items_per_counter,
      'total_codes',(select count(*) from signals),
      'never_counted',(select count(*) from signals where last_count is null),
      'counted_60d',(select count(*) from signals where last_count>=v_day-60),
      'recently_assigned',(select count(*) from signals where last_assigned>=v_day-7),
      'unmapped_count',(select count(*) from signals where location is null and zone='غير مصنف - تحقق من مكانه'),
      'rows',coalesce(jsonb_agg(jsonb_build_object('slot',b.slot,'code',g.code,'name',g.name,
      'zone',g.zone,'location',g.location,'lane',b.lane,'route_verified',g.location is not null,
      'reasons',array_remove(array[case when b.lane='risk' then 'مسار تدقيق المخاطر' else 'تغطية دورية' end,case when g.speed>=0.9 and g.sold30>0 then 'سريع الحركة' end,
        case when g.differences>0 then 'فروق مؤكدة سابقة' end,
        case when g.similar_count>1 then 'تشابه اسم أو عبوة - تحقق' end,
        case when g.expiry<=v_day+90 or g.missing_expiry then 'مراجعة الصلاحية' end],null))
      order by b.slot,g.rn),'[]'::jsonb))
    from grouped g join blocks b on b.route=g.route and b.block=g.block where b.slot<=p_counters
  );
end; $$;
revoke all on function public.dawaa_daily_inventory_proposal_v3(text,integer,integer) from public,anon,authenticated;
grant execute on function public.dawaa_daily_inventory_proposal_v3(text,integer,integer) to anon,authenticated;

create or replace function public.dawaa_save_daily_inventory_plan_v3(p_branch text,p_assignees uuid[],p_preview_codes text[],p_items_per_counter integer,p_snapshot_day date,p_source_upload_id uuid,p_plan_day date)
returns uuid language plpgsql security definer set search_path=public,pg_catalog as $$
declare
  v_actor uuid:=public.dawaa_current_staff_account_id_strict();
  v_branch text;
  v_plan jsonb;
  v_id uuid;
  v_day date:=(now() at time zone 'Africa/Cairo')::date;
  v_n integer:=coalesce(cardinality(p_assignees),0);
  v_codes text[];
begin
  v_branch:=case public.dawaa_customer_request_branch_key(p_branch) when 'shokry' then 'فرع شكري' when 'elshamy' then 'فرع الشامي' end;
  if v_actor is null or v_branch is null or not coalesce(public.inventory_count_actor_allows_branch_v1('manage',v_branch),false) then
    raise exception 'not_authorized' using errcode='42501';
  end if;
  if v_n<1 or v_n>(case when v_branch='فرع شكري' then 5 else 3 end)
     or (select count(distinct a) from unnest(p_assignees) a)<>v_n then raise exception 'invalid_assignees'; end if;
  if exists(select 1 from unnest(p_assignees) a where not exists (
    select 1 from public.inventory_counters c join public.staff_accounts sa on sa.id=c.staff_account_id
    where c.staff_account_id=a and c.active and sa.active and sa.can_login and sa.staff_id is not null
      and c.branch_scope=public.dawaa_customer_request_branch_key(v_branch)
  )) then raise exception 'invalid_assignees'; end if;
  perform pg_advisory_xact_lock(hashtext('inventory_daily_plan:'||v_branch||':'||v_day));
  if exists(select 1 from public.inventory_daily_plans where branch=v_branch and plan_day=v_day) then
    raise exception 'daily_plan_exists';
  end if;
  v_plan:=public.dawaa_daily_inventory_proposal_v3(v_branch,v_n,p_items_per_counter);
  if p_plan_day is distinct from v_day or p_snapshot_day is distinct from (v_plan->>'snapshot_day')::date or p_source_upload_id is distinct from (v_plan->>'source_upload_id')::uuid then raise exception 'daily_preview_changed'; end if;
  select array_agg(x->>'code' order by ord) into v_codes from jsonb_array_elements(v_plan->'rows') with ordinality t(x,ord);
  if v_codes is null or v_codes is distinct from p_preview_codes
    or (select count(distinct (x->>'slot')::integer) from jsonb_array_elements(v_plan->'rows') x)<>v_n then
    raise exception 'daily_preview_changed';
  end if;
  insert into public.inventory_daily_plans(branch,plan_day,snapshot_day,source_upload_id,created_by_account_id)
  values(v_branch,v_day,(v_plan->>'snapshot_day')::date,p_source_upload_id,v_actor) returning id into v_id;
  insert into public.inventory_daily_plan_items(plan_id,product_code,item_name,zone,location,slot,position,staff_account_id,staff_id,reasons)
  select v_id,x->>'code',x->>'name',x->>'zone',x->>'location',(x->>'slot')::integer,
    row_number() over(partition by (x->>'slot')::integer order by ord),
    sa.id,sa.staff_id,coalesce(x->'reasons','[]'::jsonb)
  from jsonb_array_elements(v_plan->'rows') with ordinality t(x,ord)
  join public.staff_accounts sa on sa.id=p_assignees[(x->>'slot')::integer];
  return v_id;
end; $$;


revoke all on function public.dawaa_save_daily_inventory_plan_v3(text,uuid[],text[],integer,date,uuid,date) from public,anon,authenticated;
grant execute on function public.dawaa_save_daily_inventory_plan_v3(text,uuid[],text[],integer,date,uuid,date) to anon,authenticated;

create or replace function public.dawaa_daily_inventory_tasks_v3(p_branch text default null)
returns jsonb language plpgsql stable security definer set search_path=public,pg_catalog as $$
declare
  v_actor uuid:=public.dawaa_current_staff_account_id_strict();
  v_branch text;
  v_manage boolean:=false;
  v_day date:=(now() at time zone 'Africa/Cairo')::date;
begin
  if v_actor is null then raise exception 'not_authorized' using errcode='42501'; end if;
  if p_branch is not null then
    v_branch:=case public.dawaa_customer_request_branch_key(p_branch) when 'shokry' then 'فرع شكري' when 'elshamy' then 'فرع الشامي' end;
    v_manage:=v_branch is not null and coalesce(public.inventory_count_actor_allows_branch_v1('manage',v_branch),false);
    if not v_manage then raise exception 'not_authorized' using errcode='42501'; end if;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('plan_id',p.id,'branch',p.branch,'plan_day',p.plan_day,'snapshot_day',p.snapshot_day,
      'staff_account_id',i.staff_account_id,'staff_name',coalesce(sa.staff_name,sa.name),'slot',i.slot,
      'position',i.position,'code',i.product_code,'name',i.item_name,'zone',i.zone,'location',i.location)
      order by p.branch,i.slot,i.position)
    from public.inventory_daily_plans p join public.inventory_daily_plan_items i on i.plan_id=p.id
    join public.staff_accounts sa on sa.id=i.staff_account_id
    where p.plan_day=v_day and ((v_manage and p.branch=v_branch) or (p_branch is null and i.staff_account_id=v_actor
      and exists(select 1 from public.inventory_counters c where c.staff_account_id=v_actor and c.active
        and c.branch_scope in ('ALL',public.dawaa_customer_request_branch_key(p.branch)))))
  ),'[]'::jsonb);
end; $$;

revoke all on function public.dawaa_daily_inventory_tasks_v3(text) from public,anon,authenticated;
grant execute on function public.dawaa_daily_inventory_tasks_v3(text) to anon,authenticated;
