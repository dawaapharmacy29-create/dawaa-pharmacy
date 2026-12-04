-- Normalized draft evidence. Never treat upload as count approval or financial event.
create table if not exists public.inventory_daily_count_uploads (
 id uuid primary key default gen_random_uuid(),
 plan_id uuid not null references public.inventory_daily_plans(id),
 slot integer not null check(slot between 1 and 5),
 part integer not null check(part between 1 and 5),
 uploaded_by_account_id uuid not null references public.staff_accounts(id),
 uploaded_at timestamptz not null default now(),
 source_name text not null check(length(source_name) between 1 and 255),
 client_sha256 text not null check(client_sha256 ~ '^[a-f0-9]{64}$'),
 normalized_rows jsonb not null check(jsonb_typeof(normalized_rows)='array'),
 unique(plan_id,slot,part),
 unique(plan_id,client_sha256)
);
alter table public.inventory_daily_count_uploads enable row level security;
revoke all on public.inventory_daily_count_uploads from public,anon,authenticated;
create or replace function public.dawaa_stage_daily_count_upload_v1(p_plan_id uuid,p_slot integer,p_part integer,p_filename text,p_sha text,p_rows jsonb)
returns uuid language plpgsql security definer set search_path=public,pg_catalog as $$
declare
 v_actor uuid:=public.dawaa_current_staff_account_id_strict();
 v_plan public.inventory_daily_plans%rowtype;
 v_owner uuid;
 v_codes text[];
 v_received text[];
 v_id uuid;
 v_existing public.inventory_daily_count_uploads%rowtype;
begin
 if v_actor is null or p_slot is null or p_part is null or p_slot not between 1 and 5 or p_part not between 1 and 5 then raise exception 'not_authorized' using errcode='42501'; end if;
 select * into v_plan from public.inventory_daily_plans where id=p_plan_id;
 if not found then raise exception 'not_authorized' using errcode='42501'; end if;
 select array_agg(i.product_code order by i.product_code) into v_codes
 from public.inventory_daily_plan_items i where i.plan_id=p_plan_id and i.slot=p_slot and ((i.position-1)/10)+1=p_part;
 select i.staff_account_id into v_owner from public.inventory_daily_plan_items i
 where i.plan_id=p_plan_id and i.slot=p_slot and ((i.position-1)/10)+1=p_part limit 1;
 if v_owner is null or not (
   coalesce(public.inventory_count_actor_allows_branch_v1('manage',v_plan.branch),false) or
   (v_owner=v_actor and exists(select 1 from public.inventory_counters c where c.staff_account_id=v_actor and c.active
    and c.branch_scope in ('ALL',public.dawaa_customer_request_branch_key(v_plan.branch))))
 ) then raise exception 'not_authorized' using errcode='42501'; end if;
 if v_plan.plan_day<>(now() at time zone 'Africa/Cairo')::date then raise exception 'not_current_plan'; end if;
 if p_filename is null or length(p_filename) not between 1 and 255 or p_sha is null or p_sha !~ '^[a-f0-9]{64}$'
   or p_rows is null or jsonb_typeof(p_rows)<>'array' then raise exception 'invalid_count_upload'; end if;
 if jsonb_array_length(p_rows) not between 1 and 1000 then raise exception 'invalid_count_upload'; end if;
 if exists(select 1 from jsonb_array_elements(p_rows) r where
    jsonb_typeof(r)<>'object' or coalesce(jsonb_typeof(r->'code'),'')<>'string' or
    coalesce(jsonb_typeof(r->'unit'),'')<>'string' or coalesce(btrim(r->>'unit'),'')='' or
    coalesce(jsonb_typeof(r->'qty'),'')<>'number' or
    coalesce(r->>'qty','') !~ '^[0-9]+(\.[0-9]{1,6})?$' or length(r->>'qty')>16 or
    (r->>'expiry' is not null and (r->>'expiry') !~ '^[0-9]{4}-(0[1-9]|1[0-2])$')
 ) then raise exception 'invalid_count_upload'; end if;
 if exists(select 1 from jsonb_array_elements(p_rows) r where (r->>'qty')::numeric>100000000
    or ((r->>'qty')::numeric>0 and r->>'expiry' is null)) then raise exception 'invalid_count_upload'; end if;
 select array_agg(distinct r->>'code' order by r->>'code') into v_received from jsonb_array_elements(p_rows) r;
 if v_codes is distinct from v_received then raise exception 'count_codes_mismatch'; end if;
 if exists(select 1 from jsonb_array_elements(p_rows) r group by r->>'code',r->>'expiry' having count(*)>1)
 or exists(select 1 from jsonb_array_elements(p_rows) r group by r->>'code' having count(distinct r->>'unit')<>1)
 then raise exception 'ambiguous_count_rows'; end if;
 perform pg_advisory_xact_lock(hashtext('daily_count_upload:'||p_plan_id::text||':'||p_slot||':'||p_part));
 select * into v_existing from public.inventory_daily_count_uploads where plan_id=p_plan_id and slot=p_slot and part=p_part;
 if found then
   if v_existing.client_sha256=p_sha and v_existing.normalized_rows=p_rows then return v_existing.id; end if;
   raise exception 'count_upload_already_staged';
 end if;
 insert into public.inventory_daily_count_uploads(plan_id,slot,part,uploaded_by_account_id,source_name,client_sha256,normalized_rows)
 values(p_plan_id,p_slot,p_part,v_actor,p_filename,p_sha,p_rows) returning id into v_id;
 return v_id;
end; $$;
revoke all on function public.dawaa_stage_daily_count_upload_v1(uuid,integer,integer,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.dawaa_stage_daily_count_upload_v1(uuid,integer,integer,text,text,jsonb) to anon,authenticated;
-- Existing task read scope still applies.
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
      'position',i.position,'uploaded_at',u.uploaded_at,'upload_name',u.source_name,'code',i.product_code,'name',i.item_name,'zone',i.zone,'location',i.location)
      order by p.branch,i.slot,i.position)
    from public.inventory_daily_plans p join public.inventory_daily_plan_items i on i.plan_id=p.id
    join public.staff_accounts sa on sa.id=i.staff_account_id
    left join public.inventory_daily_count_uploads u on u.plan_id=p.id and u.slot=i.slot and u.part=((i.position-1)/10)+1
    where p.plan_day=v_day and ((v_manage and p.branch=v_branch) or (p_branch is null and i.staff_account_id=v_actor
      and exists(select 1 from public.inventory_counters c where c.staff_account_id=v_actor and c.active
        and c.branch_scope in ('ALL',public.dawaa_customer_request_branch_key(p.branch)))))
  ),'[]'::jsonb);
end; $$;
