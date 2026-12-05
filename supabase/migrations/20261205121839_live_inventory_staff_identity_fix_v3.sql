-- Forward correction for the actual staff_accounts.staff_id text -> staff.id UUID boundary.
-- Only the new daily-plan writer is replaced. No data backfill or other domain writes.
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
    sa.id,st.id,coalesce(x->'reasons','[]'::jsonb)
  from jsonb_array_elements(v_plan->'rows') with ordinality t(x,ord)
  join public.staff_accounts sa on sa.id=p_assignees[(x->>'slot')::integer] and sa.active and sa.can_login
  join public.staff st on st.id::text=sa.staff_id
  join public.inventory_counters c on c.staff_account_id=sa.id and c.active and c.branch_scope=public.dawaa_customer_request_branch_key(v_branch);
  get diagnostics v_inserted=row_count;
  if v_inserted<>cardinality(v_codes) then raise exception 'assignee_changed'; end if;
  return v_id;
end; $$;


revoke all on function public.dawaa_save_daily_inventory_plan_v3(text,uuid[],text[],integer,date,uuid,date) from public,anon,authenticated;
grant execute on function public.dawaa_save_daily_inventory_plan_v3(text,uuid[],text[],integer,date,uuid,date) to anon,authenticated;

