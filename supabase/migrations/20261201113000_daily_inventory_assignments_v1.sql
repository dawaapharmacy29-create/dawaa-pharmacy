-- Persistent daily assignment evidence; no inventory quantity writes or financial effects.
-- Same verified staff-session model as inventory count RPCs. No direct client table access.
create table if not exists public.inventory_daily_plans (
  id uuid primary key default gen_random_uuid(),
  branch text not null check (branch in ('فرع شكري','فرع الشامي')),
  plan_day date not null,
  snapshot_day date not null,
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

-- Manager confirms the actual staff available. The server recomputes the proposal and refuses
-- changed previews, duplicate assignees and cross-branch/disabled accounts. Atomic and one plan/day.
create or replace function public.dawaa_save_daily_inventory_plan_v1(p_branch text,p_assignees uuid[],p_preview_codes text[])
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
  v_plan:=public.dawaa_daily_inventory_proposal_v1(v_branch,v_n);
  select array_agg(x->>'code' order by ord) into v_codes from jsonb_array_elements(v_plan->'rows') with ordinality t(x,ord);
  if v_codes is null or v_codes is distinct from p_preview_codes
    or (select count(distinct (x->>'slot')::integer) from jsonb_array_elements(v_plan->'rows') x)<>v_n then
    raise exception 'daily_preview_changed';
  end if;
  insert into public.inventory_daily_plans(branch,plan_day,snapshot_day,created_by_account_id)
  values(v_branch,v_day,(v_plan->>'snapshot_day')::date,v_actor) returning id into v_id;
  insert into public.inventory_daily_plan_items(plan_id,product_code,item_name,zone,location,slot,position,staff_account_id,staff_id,reasons)
  select v_id,x->>'code',x->>'name',x->>'zone',x->>'location',(x->>'slot')::integer,
    row_number() over(partition by (x->>'slot')::integer order by ord),
    sa.id,sa.staff_id,coalesce(x->'reasons','[]'::jsonb)
  from jsonb_array_elements(v_plan->'rows') with ordinality t(x,ord)
  join public.staff_accounts sa on sa.id=p_assignees[(x->>'slot')::integer];
  return v_id;
end; $$;

-- Managers see their selected branch. An assigned counter sees only their own items,
-- irrespective of the home branch in the staff account. No expected balances exposed.
create or replace function public.dawaa_daily_inventory_tasks_v1(p_branch text default null)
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
revoke all on function public.dawaa_save_daily_inventory_plan_v1(text,uuid[],text[]),public.dawaa_daily_inventory_tasks_v1(text) from public,anon,authenticated;
grant execute on function public.dawaa_save_daily_inventory_plan_v1(text,uuid[],text[]),public.dawaa_daily_inventory_tasks_v1(text) to anon,authenticated;
