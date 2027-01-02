-- One immutable basis per approved stock file. Keep the original inventory reports intact.
-- No FK to uploads (the uploader prunes superseded detail after approval).
create table if not exists public.inventory_risk_daily_v1 (
  snapshot_day date not null,
  branch text not null,
  upload_id uuid not null,
  dead numeric not null,
  excess numeric not null,
  release_dead numeric not null,
  release_excess numeric not null,
  primary key (snapshot_day, branch)
);
alter table public.inventory_risk_daily_v1 enable row level security;
revoke all on public.inventory_risk_daily_v1 from public, anon, authenticated;

-- Project both existing definitions in one pass. Unlike the live lists, anchor
-- the sales windows to the file day. A missing sales window is not zero sales.
create or replace function public.capture_inventory_risk_v1(p_upload uuid)
returns void language plpgsql security definer set search_path=pg_catalog,public
as $$
declare v_day date;
begin
  select snapshot_day into strict v_day from public.inventory_stock_uploads
  where id=p_upload and status='ready';
  insert into public.inventory_risk_daily_v1
    (snapshot_day,branch,upload_id,dead,excess,release_dead,release_excess)
  with stock as (
    select b.branch, b.product_code as code,
      sum(b.qty) filter (where b.store_kind in ('main','doctor')) as qty,
      sum(b.qty * coalesce(b.cost,0)) filter
        (where b.store_kind in ('main','doctor') and b.qty > 0) as value,
      sum(b.qty * coalesce(b.cost,c.cost,0)) filter
        (where b.store_kind in ('main','doctor') and b.qty > 0) as release_value,
      coalesce(max(b.cost) filter (where b.qty > 0),max(c.cost)) as cost,
      max(b.purchase_day) as last_buy
    from public.inventory_stock_batches b
    left join public.inventory_product_costs c on c.product_code=b.product_code
    where b.upload_id=p_upload and b.branch in ('فرع شكري','فرع الشامي')
    group by b.branch,b.product_code
  ), sales as materialized (
    select d.branch,d.code,sum(d.qty) as q90,
      coalesce(sum(d.qty) filter (where d.day >= v_day-30),0) as q30,
      min(d.day) as first_day,max(d.day) as last_day
    from public.inventory_sales_daily d
    where d.day between v_day-90 and v_day and d.branch in ('فرع شكري','فرع الشامي')
    group by d.branch,d.code
  ), coverage as (
    select branch from sales group by branch
    having min(first_day)<=v_day-89 and max(last_day)>=v_day-2
  ), items as (
    select s.*,coalesce(v.q90,0) as q90,coalesce(v.q30,0) as q30,
      greatest(0,0.6*v.q30/30.0 + 0.4*v.q90/90.0) as rate,
      coalesce(v.q90,0)<=0 and coalesce(s.last_buy,date '2000-01-01')<v_day-30 as stagnant
    from stock s join coverage g on g.branch=s.branch
    left join sales v on v.branch=s.branch and v.code=s.code
    where s.qty>0
  ), costs as (
    select a.*,case when a.qty/nullif(a.rate,0)>120
      then (a.qty-a.rate*60)*coalesce(a.cost,0) else 0 end as surplus
    from items a
  )
  select v_day,branch,p_upload,
    round(coalesce(sum(value) filter (where stagnant),0)),round(sum(surplus)),
    round(coalesce(sum(release_value) filter (where stagnant and q30<=0),0)),
    round(coalesce(sum(surplus) filter (where q30>0),0))
  from costs group by branch
  on conflict (snapshot_day,branch) do update set
    upload_id=excluded.upload_id, dead=excluded.dead, excess=excluded.excess,
    release_dead=excluded.release_dead, release_excess=excluded.release_excess
  where inventory_risk_daily_v1.upload_id<>excluded.upload_id;
end $$;
revoke all on function public.capture_inventory_risk_v1(uuid) from public,anon,authenticated;

create or replace function public.inventory_risk_ready_v1()
returns trigger language plpgsql security definer set search_path=pg_catalog,public
as $$
begin
  perform public.capture_inventory_risk_v1(new.id);
  return new;
exception when others then
  -- Do not invalidate a valid import. Readers require matching upload_id,
  -- so a failed refresh is a gap, never the previous file's totals.
  raise warning 'inventory risk projection failed (%)', sqlstate;
  return new;
end $$;
revoke all on function public.inventory_risk_ready_v1() from public,anon,authenticated;
create or replace trigger inventory_risk_ready_v1
after update of status on public.inventory_stock_uploads
for each row when (old.status is distinct from new.status and new.status='ready')
execute function public.inventory_risk_ready_v1();

-- Only the latest approved file still has stock detail. Never replay today's
-- batches against old dates or silently mix historical and current definitions.
do $$
declare u uuid := public.dawaa_inventory_current_upload_v1(false);
begin
  if u is not null then perform public.capture_inventory_risk_v1(u); end if;
end $$;

create or replace function public.dawaa_inventory_risk_trends_v1(p_branch text default null)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public
as $$
declare
  actor uuid := public.purchase_review_actor_v1();
  u public.inventory_stock_uploads%rowtype;
  result jsonb;
begin
  if actor is null then raise exception 'not_authorized' using errcode='42501'; end if;
  if p_branch is not null and p_branch not in ('فرع الشامي','فرع شكري') then
    raise exception 'inventory_invalid_branch';
  end if;
  select * into strict u from public.inventory_stock_uploads
  where id=public.dawaa_inventory_current_upload_v1(false);

  with files as (
    select d.snapshot_day as day,d.branch,d.upload_id,round(sum(d.cost_value)) as capital,
      case when count(d.near_expiry_value)=count(*) and
        (case when d.snapshot_day=u.snapshot_day then u.kind='batches'
              else bool_and(h.upload_id is not null) or sum(d.near_expiry_value)>0 end)
        then round(sum(d.near_expiry_value)) end as near
    from public.inventory_stock_daily d
    left join public.inventory_expiry_daily_history_v1 h on h.snapshot_day=d.snapshot_day
      and h.branch=d.branch and h.store=d.store and h.upload_id=d.upload_id
    where d.snapshot_day between u.snapshot_day-120 and u.snapshot_day
      and d.carried_from is null and d.store_kind in ('main','doctor')
      and d.branch in ('فرع شكري','فرع الشامي') and (p_branch is null or d.branch=p_branch)
      and (d.snapshot_day<>u.snapshot_day or d.upload_id=u.id)
    group by d.snapshot_day,d.branch,d.upload_id
    having count(distinct d.store_kind)=2 and count(d.cost_value)=count(*) and sum(d.cost_value)>0
  ), observations as (
    select f.day,f.branch,f.capital,f.near,r.dead,r.excess,
      coalesce(r.release_dead,l.dead) as release_dead,
      coalesce(r.release_excess,l."over") as release_excess
    from files f
    left join public.inventory_risk_daily_v1 r
      on r.snapshot_day=f.day and r.branch=f.branch and r.upload_id=f.upload_id
    -- Old liberation reports are dated by opening day, which may precede
    -- that day's upload. Only take matching capital from actual older files.
    left join public.inventory_liberation_daily l
      on l.day=f.day and l.branch=f.branch and l.capital=f.capital
      and f.day<(select min(snapshot_day) from public.inventory_risk_daily_v1)
  )
  select jsonb_build_object('day',u.snapshot_day,'at',u.finished_at,
    'rows',coalesce(jsonb_agg(to_jsonb(o) order by o.day desc,o.branch),'[]'::jsonb))
  into result from observations o;
  return result;
end $$;
revoke all on function public.dawaa_inventory_risk_trends_v1(text) from public;
grant execute on function public.dawaa_inventory_risk_trends_v1(text) to anon,authenticated;
