
-- HR-aware eligibility; preserve historical plans and all HR account settings.
create or replace function public.inventory_daily_counter_allowed_v1(p_account uuid,p_scope text,p_day date)
returns boolean language sql stable security definer set search_path=public,pg_catalog as $$
select exists(select 1 from public.inventory_counters c join public.staff_accounts a on a.id=c.staff_account_id
join public.staff s on s.id::text=a.staff_id
where c.staff_account_id=p_account and c.branch_scope=p_scope and c.active and a.active and a.can_login
and coalesce(s.active,false) and coalesce(s.is_active,false)
and lower(btrim(coalesce(s.status,''))) not in ('inactive','terminated','resigned','suspended','موقوف','غير نشط','ترك العمل','استقال')
and (p_scope='ALL' or (public.dawaa_customer_request_branch_key(s.branch)=p_scope and public.dawaa_customer_request_branch_key(a.branch)=p_scope)
or exists(select 1 from public.staff_branch_coverage b where b.staff_id=s.id and b.active and b.start_date<=p_day and (b.end_date is null or b.end_date>=p_day) and public.dawaa_customer_request_branch_key(b.covering_branch)=p_scope)));
$$;
revoke all on function public.inventory_daily_counter_allowed_v1(uuid,text,date) from public,anon,authenticated;
update public.inventory_counters c set branch_scope='elshamy',updated_at=now()
from public.staff_accounts a join public.staff s on s.id::text=a.staff_id
where c.staff_account_id=a.id and c.branch_scope='shokry' and c.active
and btrim(s.name)='هبه محمد' and a.active and a.can_login and s.active and s.is_active
and public.dawaa_customer_request_branch_key(s.branch)='elshamy' and public.dawaa_customer_request_branch_key(a.branch)='elshamy';
create or replace function public.list_inventory_counters_v1()
returns table(staff_account_id uuid,name text,branch_scope text,active boolean,can_login boolean)
language sql stable security definer set search_path=public,pg_catalog as $$
select c.staff_account_id,coalesce(s.name,a.staff_name,a.name),c.branch_scope,
public.inventory_daily_counter_allowed_v1(a.id,c.branch_scope,(now() at time zone 'Africa/Cairo')::date),
coalesce(a.active,false) and coalesce(a.can_login,false)
from public.inventory_counters c join public.staff_accounts a on a.id=c.staff_account_id left join public.staff s on s.id::text=a.staff_id
where public.dawaa_current_staff_account_id_strict() is not null and
((c.branch_scope='ALL' and public.inventory_count_actor_scope_v1('manage')='ALL')
or (c.branch_scope='shokry' and coalesce(public.inventory_count_actor_allows_branch_v1('manage','فرع شكري'),false))
or (c.branch_scope='elshamy' and coalesce(public.inventory_count_actor_allows_branch_v1('manage','فرع الشامي'),false))
or c.staff_account_id=public.dawaa_current_staff_account_id_strict())
order by c.branch_scope,coalesce(s.name,a.staff_name,a.name);
$$;
CREATE OR REPLACE FUNCTION public.dawaa_save_daily_inventory_plan_v3(p_branch text, p_assignees uuid[], p_preview_codes text[], p_items_per_counter integer, p_snapshot_day date, p_source_upload_id uuid, p_plan_day date)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  v_actor uuid:=public.dawaa_current_staff_account_id_strict();
  v_branch text;
  v_plan jsonb;
  v_id uuid;
  v_day date:=(now() at time zone 'Africa/Cairo')::date;
  v_n integer:=coalesce(cardinality(p_assignees),0);
  v_codes text[];
  v_inserted integer;
begin
  v_branch:=case public.dawaa_customer_request_branch_key(p_branch) when 'shokry' then 'فرع شكري' when 'elshamy' then 'فرع الشامي' end;
  if v_actor is null or v_branch is null or not coalesce(public.inventory_count_actor_allows_branch_v1('manage',v_branch),false) then
    raise exception 'not_authorized' using errcode='42501';
  end if;
  if v_n<1 or v_n>(case when v_branch='فرع شكري' then 5 else 3 end)
     or (select count(distinct a) from unnest(p_assignees) a)<>v_n then raise exception 'invalid_assignees'; end if;
  if exists(select 1 from unnest(p_assignees) a where not exists (
    select 1 from public.inventory_counters c join public.staff_accounts sa on sa.id=c.staff_account_id join public.staff st on st.id::text=sa.staff_id
    where c.staff_account_id=a and c.active and sa.active and sa.can_login and sa.staff_id is not null
      and c.branch_scope=public.dawaa_customer_request_branch_key(v_branch) and public.inventory_daily_counter_allowed_v1(sa.id,c.branch_scope,v_day)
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
    sa.id,st.id,coalesce(x->'reasons','[]'::jsonb)
  from jsonb_array_elements(v_plan->'rows') with ordinality t(x,ord)
  join public.staff_accounts sa on sa.id=p_assignees[(x->>'slot')::integer] and sa.active and sa.can_login
  join public.staff st on st.id::text=sa.staff_id
  join public.inventory_counters c on c.staff_account_id=sa.id and c.active and c.branch_scope=public.dawaa_customer_request_branch_key(v_branch) and public.inventory_daily_counter_allowed_v1(sa.id,c.branch_scope,v_day);
  get diagnostics v_inserted=row_count;
  if v_inserted<>cardinality(v_codes) then raise exception 'assignee_changed'; end if;
  return v_id;
end; $function$
;
CREATE OR REPLACE FUNCTION public.dawaa_daily_inventory_tasks_v3(p_branch text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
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
      'position',i.position,'code',i.product_code,'name',i.item_name,'zone',i.zone,'location',i.location,'reasons',i.reasons)
      order by p.branch,i.slot,i.position)
    from public.inventory_daily_plans p join public.inventory_daily_plan_items i on i.plan_id=p.id
    join public.staff_accounts sa on sa.id=i.staff_account_id
    where p.plan_day=v_day and ((v_manage and p.branch=v_branch) or (p_branch is null and i.staff_account_id=v_actor
      and exists(select 1 from public.inventory_counters c where c.staff_account_id=v_actor and c.active
        and c.branch_scope in ('ALL',public.dawaa_customer_request_branch_key(p.branch)) and public.inventory_daily_counter_allowed_v1(v_actor,c.branch_scope,v_day))))
  ),'[]'::jsonb);
end; $function$
;
create or replace function public.inventory_daily_manager_report_v1(p_branch text,p_from date,p_to date)
returns jsonb language plpgsql stable security definer set search_path=public,pg_catalog as $$
declare v_branch text:=case public.dawaa_customer_request_branch_key(p_branch) when 'shokry' then 'فرع شكري' when 'elshamy' then 'فرع الشامي' end;
begin
if v_branch is null or public.dawaa_current_staff_account_id_strict() is null or not coalesce(public.inventory_count_actor_allows_branch_v1('manage',v_branch),false) then raise exception 'not_authorized' using errcode='42501';end if;
if p_from is null or p_to is null or p_from>p_to or p_to-p_from>92 then raise exception 'invalid_range';end if;
return (
with roster as (
select c.staff_account_id,coalesce(s.name,a.staff_name,a.name) name,s.branch hr_branch,a.branch account_branch,
public.inventory_daily_counter_allowed_v1(a.id,c.branch_scope,(now() at time zone 'Africa/Cairo')::date) eligible,
case when not c.active then 'تكليف جرد موقوف' when not coalesce(a.active,false) or not coalesce(a.can_login,false) or not coalesce(s.active,false) or not coalesce(s.is_active,false) then 'غير نشط أو الحساب مغلق'
when public.inventory_daily_counter_allowed_v1(a.id,c.branch_scope,(now() at time zone 'Africa/Cairo')::date) then 'متاح للتكليف (ليس إثبات حضور)' else 'الفرع غير مطابق أو حالة تحتاج مراجعة' end reason
from public.inventory_counters c join public.staff_accounts a on a.id=c.staff_account_id left join public.staff s on s.id::text=a.staff_id where c.branch_scope=public.dawaa_customer_request_branch_key(v_branch)
), plans as (
select p.plan_day,i.product_code,i.staff_id,i.zone,coalesce(s.name,a.staff_name,a.name) name
from public.inventory_daily_plans p join public.inventory_daily_plan_items i on i.plan_id=p.id join public.staff_accounts a on a.id=i.staff_account_id left join public.staff s on s.id=i.staff_id where p.branch=v_branch and p.plan_day between p_from and p_to
), evidence as (
select (r->>'recorded_local')::date as count_day,r->>'code' as code,d.review_status,d.id as document_id
from public.inventory_native_count_documents d cross join lateral jsonb_array_elements(d.rows) r where d.branch=v_branch and (r->>'recorded_local')::date between p_from and p_to
), ec as (
select count_day,code,bool_or(review_status='approved') approved,bool_or(review_status='pending') pending,count(distinct document_id) docs from evidence group by count_day,code
), coverage as (
select p.*,coalesce(e.approved,false) approved,coalesce(e.pending,false) pending,coalesce(e.docs,0) docs from plans p left join ec e on e.count_day=p.plan_day and e.code=p.product_code
), staff_report as (
select staff_id,name,count(*) assigned,count(*) filter(where approved) approved_evidence,count(*) filter(where pending and not approved) pending_evidence,count(*) filter(where not approved and not pending) no_evidence,count(*) filter(where docs>1) duplicate_evidence from coverage group by staff_id,name
), zones as (
select zone,count(*) assigned,count(*) filter(where approved) approved_evidence,count(*) filter(where pending and not approved) pending_evidence from coverage group by zone
)
select jsonb_build_object('roster',coalesce((select jsonb_agg(to_jsonb(r) order by eligible desc,name) from roster r),'[]'::jsonb),
'assigned',(select count(*) from coverage),'approved_evidence',(select count(*) from coverage where approved),'pending_evidence',(select count(*) from coverage where pending and not approved),'no_evidence',(select count(*) from coverage where not approved and not pending),'duplicate_evidence',(select count(*) from coverage where docs>1),
'staff',coalesce((select jsonb_agg(to_jsonb(s) order by name) from staff_report s),'[]'::jsonb),'zones',coalesce((select jsonb_agg(to_jsonb(z) order by zone) from zones z),'[]'::jsonb),
'pending_documents',(select count(distinct document_id) from evidence where review_status='pending'),
'approved_documents',(select count(distinct document_id) from evidence where review_status='approved'),
'unmatched_codes',(select count(*) from ec e where not exists(select 1 from plans p where p.plan_day=e.count_day and p.product_code=e.code)))
);
end;$$;
revoke all on function public.inventory_daily_manager_report_v1(text,date,date) from public,anon,authenticated;
grant execute on function public.inventory_daily_manager_report_v1(text,date,date) to anon,authenticated;
