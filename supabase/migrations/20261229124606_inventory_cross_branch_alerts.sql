-- Snapshot only the risk-bearing codes together with the existing rollup.
-- An upload ID is mandatory when reading either projection (same-day corrections).
create table if not exists public.inventory_cross_risks_v1(
  day date not null,branch text not null,code text not null,upload_id uuid not null,
  qty numeric not null,dead boolean not null,excess boolean not null,near_qty numeric,near_date date,
  observed_at timestamptz not null default now(),primary key(day,branch,code)
);
create index if not exists inventory_cross_upload_v1 on public.inventory_cross_risks_v1(upload_id,branch,code);
alter table public.inventory_cross_risks_v1 enable row level security;
revoke all on public.inventory_cross_risks_v1 from public,anon,authenticated;

CREATE OR REPLACE FUNCTION public.capture_inventory_risk_v1(p_upload uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare v_day date;
begin
  select snapshot_day into strict v_day from public.inventory_stock_uploads
  where id=p_upload and status='ready';
  -- Keep only a bounded evidence window in this private projection.
  delete from public.inventory_cross_risks_v1 where day<v_day-34;
  with stock as (
    select b.branch, b.product_code as code,
      sum(b.qty) filter (where b.store_kind in ('main','doctor') and b.qty>0 and b.expiry between v_day and v_day+180) near_qty,
      min(b.expiry) filter (where b.store_kind in ('main','doctor') and b.qty>0 and b.expiry between v_day and v_day+180) near_date,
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
  ), costs as materialized (
    select a.*,case when a.qty/nullif(a.rate,0)>120
      then (a.qty-a.rate*60)*coalesce(a.cost,0) else 0 end as surplus
    from items a
  ), facts as (
    insert into public.inventory_cross_risks_v1(day,branch,code,upload_id,qty,dead,excess,near_qty,near_date)
    select v_day,branch,code,p_upload,qty,stagnant,coalesce(qty/nullif(rate,0)>120,false),near_qty,near_date
    from costs where nullif(btrim(code),'') is not null
      and (stagnant or qty/nullif(rate,0)>120 or near_qty>0)
    on conflict(day,branch,code) do update set upload_id=excluded.upload_id,qty=excluded.qty,
      dead=excluded.dead,excess=excluded.excess,near_qty=excluded.near_qty,
      near_date=excluded.near_date,observed_at=now()
    where inventory_cross_risks_v1.upload_id<>excluded.upload_id
  )
  insert into public.inventory_risk_daily_v1
    (snapshot_day,branch,upload_id,dead,excess,release_dead,release_excess)
  select v_day,branch,p_upload,
    round(coalesce(sum(value) filter (where stagnant),0)),round(sum(surplus)),
    round(coalesce(sum(release_value) filter (where stagnant and q30<=0),0)),
    round(coalesce(sum(surplus) filter (where q30>0),0))
  from costs group by branch
  on conflict (snapshot_day,branch) do update set
    upload_id=excluded.upload_id, dead=excluded.dead, excess=excluded.excess,
    release_dead=excluded.release_dead, release_excess=excluded.release_excess
  where inventory_risk_daily_v1.upload_id<>excluded.upload_id;
end $function$;
revoke all on function public.capture_inventory_risk_v1(uuid) from public,anon,authenticated;

-- Prime from the current approved stock file only. Existing totals for the
-- same file must remain unchanged (the original idempotent update condition).
do $$
declare u uuid:=public.dawaa_inventory_current_upload_v1(false);
begin
  if u is not null then perform public.capture_inventory_risk_v1(u); end if;
end $$;

-- Match by store + serial + product code, never by product names.
-- Return units net of returned units, without counting a free bonus as a purchase.
create or replace function public.inventory_cross_buys_v1(p_from date,p_to date,p_upload uuid)
returns table(src text,dst text,code text,name text,store text,serial text,invoice_day date,
 supplier text,bought numeric,risk_day date,risk_qty numeric,dead boolean,excess boolean,
 near_qty numeric,near_date date,prior boolean)
language sql stable set search_path=pg_catalog,public as $$
  with purchases as materialized (
    select case i.branch when 'فرع شكري' then 'فرع الشامي' else 'فرع شكري' end as src,i.branch,i.store,i.serial,i.invoice_day,i.supplier_name,btrim(l.code) as code,max(l.name) as name,
       sum(greatest(l.qty-coalesce(l.return_qty,0),0)) as bought
  from public.purchase_review_invoices i join public.purchase_review_invoice_lines l using(store,serial)
  left join public.purchase_review_invoice_flags f using(store,serial)
  left join public.purchase_review_supplier_terms t on t.supplier_code=i.supplier_code
  where i.branch in ('فرع شكري','فرع الشامي') and i.invoice_day between p_from and p_to
    and not coalesce(f.excluded,false) and not coalesce(t.excluded,false)
    and not public.dawaa_cs_is_transfer_supplier_v1(i.branch,i.supplier_code,i.supplier_name)
    and nullif(btrim(i.supplier_code),'') is not null and i.supplier_code not in ('8','300','475')
    and public.dawaa_real_supplier_v1(i.supplier_name) is not null
    and i.supplier_name !~ '(جر+د|تحويل|دواء (ابو العزم|الشامي))'
    and i.net>0 and l.buy_total>0 and l.qty>coalesce(l.return_qty,0)
    and nullif(btrim(l.code),'') is not null
  group by i.branch,i.store,i.serial,i.invoice_day,i.supplier_name,btrim(l.code)
  ), dates as (
    select distinct x.src,x.invoice_day from purchases x
  ), preceding as materialized (
    -- Latest available file before each invoice date. Never search backwards
    -- through older positives when a more recent file no longer has that risk.
    select d.*,f.snapshot_day,f.upload_id
    from dates d left join lateral (
      select s.snapshot_day,s.upload_id from public.inventory_stock_daily s
      where s.branch=d.src and s.snapshot_day between d.invoice_day-3 and d.invoice_day-1
        and s.carried_from is null and s.store_kind in ('main','doctor')
      order by s.snapshot_day desc limit 1
    ) f on true
  )
  select p.src,p.branch,p.code,p.name,p.store,p.serial,p.invoice_day,p.supplier_name,p.bought,
    coalesce(h.day,c.day),coalesce(h.qty,c.qty),coalesce(h.dead,c.dead),coalesce(h.excess,c.excess),
    case when h.day is not null then h.near_qty else c.near_qty end,
    case when h.day is not null then h.near_date else c.near_date end,h.day is not null
  from purchases p join preceding z on z.src=p.src and z.invoice_day=p.invoice_day
  left join public.inventory_cross_risks_v1 h on h.day=z.snapshot_day and h.upload_id=z.upload_id
    and h.branch=p.src and h.code=p.code and h.observed_at < (p.invoice_day::timestamp at time zone 'Africa/Cairo')
  left join public.inventory_cross_risks_v1 c on c.day between p_from-3 and p_to
    and c.upload_id=p_upload and c.branch=p.src and c.code=p.code
  where h.day is not null or c.day is not null
$$;
revoke all on function public.inventory_cross_buys_v1(date,date,uuid) from public,anon,authenticated;

create or replace function public.dawaa_inventory_cross_branch_v1(
  p_expected_day date,p_expected_at timestamptz,p_source text default null,
  p_view text default 'bought',p_days integer default 7,p_risk text default 'all',
  p_query text default '',p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare
  a uuid:=public.purchase_review_actor_v1();
  u public.inventory_stock_uploads%rowtype;
  d date:=(now() at time zone 'Africa/Cairo')::date;
  start_day date:=d-(p_days-1);
  q text:=lower(btrim(coalesce(p_query,'')));
  result jsonb;
begin
  if a is null then raise exception 'not_authorized' using errcode='42501';end if;
  if p_source is not null and p_source not in ('فرع الشامي','فرع شكري')
    or p_days is null or p_days not in (7,30) or p_view is null or p_view not in ('sold','bought','empty')
    or p_risk is null or p_risk not in ('all','dead','over','near') or length(q)>80
    or p_offset is null or p_offset<0 or p_offset>100000 then raise exception 'invalid_scope';end if;
  select * into u from public.inventory_stock_uploads where id=public.dawaa_inventory_current_upload_v1(false);
  if not found or u.snapshot_day is distinct from p_expected_day or u.finished_at is distinct from p_expected_at
    then raise exception 'inventory_snapshot_changed';end if;
  if u.kind<>'batches' or u.snapshot_day not between d-3 and d or
    (select count(*) from public.inventory_risk_daily_v1 where snapshot_day=u.snapshot_day and upload_id=u.id
       and branch in ('فرع شكري','فرع الشامي'))<>2 or
    (select count(distinct (branch,store_kind)) from public.inventory_stock_daily where snapshot_day=u.snapshot_day
       and upload_id=u.id and carried_from is null and branch in ('فرع شكري','فرع الشامي') and store_kind in ('main','doctor'))<>4
    then raise exception 'cross_stock_incomplete'; end if;

  with balances as materialized (
    select b.branch,b.product_code as code,max(b.product_name) as name,max(b.unit) as unit,
      sum(b.qty) as qty,sum(b.qty) filter(where b.store_kind='doctor') as warehouse,
      min(b.expiry) filter(where b.qty>0 and b.expiry>d) as next_expiry,
      bool_or(b.qty<0) or count(distinct b.unit) filter(where b.qty>0)>1 as check_units,
      coalesce(sum(b.qty) filter(where b.qty>0 and b.expiry>=d+90),0) as dated
    from public.inventory_stock_batches b where b.upload_id=u.id and b.store_kind in ('main','doctor')
      and b.branch in ('فرع شكري','فرع الشامي') group by b.branch,b.product_code
  ), sold as materialized (
    select s.branch,s.code,sum(s.qty) as sold,max(s.day) filter(where s.qty>0) as last_sale,max(s.day) as through_day
    from public.inventory_sales_daily s where s.day between start_day and d and s.branch in ('فرع شكري','فرع الشامي')
    group by s.branch,s.code
  ), coverage as (
    select b.branch,(select max(through_day) from sold s where s.branch=b.branch) as sales_day,
      (select max(i.invoice_day) from public.purchase_review_invoices i where i.branch=b.branch
        and i.invoice_day between d-30 and d and exists(select 1 from public.purchase_review_invoice_lines l
          where l.store=i.store and l.serial=i.serial)) as purchases_day
    from (values ('فرع الشامي'),('فرع شكري')) b(branch)
  ), buys as materialized (
    select * from public.inventory_cross_buys_v1(start_day,d,u.id)
  ), matches as (
    select 'bought' as kind,b.* from buys b
    union all
    select 'sold',r.branch,s.branch,s.code,null::text,null::text,null::text,null::date,null::text,null::numeric,
      r.day,r.qty,r.dead,r.excess,r.near_qty,r.near_date,false
    from public.inventory_cross_risks_v1 r join sold s on s.code=r.code and s.branch<>r.branch
    where r.day=u.snapshot_day and r.upload_id=u.id and s.sold>0
  ), scoped as materialized (
    select m.kind,m.src,m.dst,m.code,coalesce(a.name,m.name,b.name) as name,
      m.store,m.serial,m.invoice_day,m.supplier,m.bought,m.risk_day,m.risk_qty,m.dead,m.excess,m.near_qty,m.near_date,m.prior,
      a.code is not null as listed,b.code is not null as other_listed,
      coalesce(a.qty,0) as qty,coalesce(a.warehouse,0) as warehouse,coalesce(a.unit,b.unit) as unit,a.next_expiry,
      coalesce(a.dated,0) as dated,coalesce(b.qty,0) as other_qty,
      (a.check_units or b.check_units or (a.unit is not null and b.unit is not null and a.unit<>b.unit)) is true as check_units,
      s.sold,s.last_sale,
      (coalesce(b.qty,0)=0 and a.qty>=1 and a.dated>=1 and not a.check_units and not coalesce(b.check_units,false)
        and nullif(btrim(a.unit),'') is not null and (b.unit is null or b.unit=a.unit)) is true as empty_target
    from matches m left join balances a on a.branch=m.src and a.code=m.code
    left join balances b on b.branch=m.dst and b.code=m.code
    left join sold s on s.branch=m.dst and s.code=m.code
    where (p_source is null or m.src=p_source)
      and (p_risk='all' or (p_risk='dead' and m.dead) or (p_risk='over' and m.excess) or (p_risk='near' and m.near_qty>0))
      and (q='' or strpos(lower(concat_ws(' ',m.code,a.name,m.name,b.name,m.serial,m.supplier)),q)>0)
  ), filtered as (
    select * from scoped where kind=p_view or (p_view='empty' and kind='sold' and empty_target)
  )
  select jsonb_build_object('day',u.snapshot_day,'today',d,'start',start_day,
    'coverage',(select jsonb_agg(to_jsonb(c) order by c.branch) from coverage c),
    'bought',count(distinct (src,code)) filter(where kind='bought'),
    'sold',count(*) filter(where kind='sold'),
    'empty',count(*) filter(where kind='sold' and empty_target),
    'prior',count(distinct (src,code)) filter(where kind='bought' and prior),
    'total',(select count(*) from filtered),
    'rows',coalesce((select jsonb_agg(to_jsonb(t)) from (
       select * from filtered order by invoice_day desc nulls last,prior desc,empty_target desc,
         sold desc nulls last,src,code,store,serial offset p_offset limit 25
    ) t),'[]'::jsonb)) into result from scoped;
  return result;
end $$;
revoke all on function public.dawaa_inventory_cross_branch_v1(date,timestamptz,text,text,integer,text,text,integer) from public;
grant execute on function public.dawaa_inventory_cross_branch_v1(date,timestamptz,text,text,integer,text,text,integer) to anon,authenticated;

-- The bell shows one daily summary per purchasing branch. Re-importing
-- the same invoice (including splits into multiple lots) does not re-open it.
create table if not exists public.inventory_cross_notice_v1(
  invoice_day date not null,store text not null,serial text not null,code text not null,
  primary key(invoice_day,store,serial,code)
);
alter table public.inventory_cross_notice_v1 enable row level security;
revoke all on public.inventory_cross_notice_v1 from public,anon,authenticated;

-- Baseline existing invoices once, so installation never sends retrospective alerts.
do $$
begin
  if not exists(select 1 from pg_trigger where tgname='inventory_cross_line_notice_v1'
    and tgrelid='public.purchase_review_invoice_lines'::regclass) then
    insert into public.inventory_cross_notice_v1
    select distinct i.invoice_day,l.store,l.serial,btrim(l.code)
    from public.purchase_review_invoices i join public.purchase_review_invoice_lines l using(store,serial)
    where i.invoice_day between (now() at time zone 'Africa/Cairo')::date-6 and (now() at time zone 'Africa/Cairo')::date
      and nullif(btrim(l.code),'') is not null
    on conflict do nothing;
  end if;
end $$;

create or replace function public.inventory_cross_notice_trigger_v1()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare
  d date:=(now() at time zone 'Africa/Cairo')::date;
  u uuid:=public.dawaa_inventory_current_upload_v1(false);
  r record;
begin
  if not exists(select 1 from public.inventory_stock_uploads
    where id=u and kind='batches' and snapshot_day between d-3 and d) then return null; end if;
  delete from public.inventory_cross_notice_v1 where invoice_day<d-8;
  for r in
    with matches as materialized (select * from public.inventory_cross_buys_v1(d-6,d,u)),
    written as (
      insert into public.inventory_cross_notice_v1(invoice_day,store,serial,code)
      select invoice_day,store,serial,code from matches order by invoice_day,store,serial,code
      on conflict do nothing returning *
    )
    select m.dst,m.src,count(distinct m.code) as n from matches m
    join written w using(invoice_day,store,serial,code) group by m.dst,m.src
  loop
    perform public.emit_system_notification_v2(
      p_recipient_role=>'general_manager',p_notification_type=>'inventory',
      p_title=>'مراجعة مشتريات '||r.dst,
      p_message=>'تطابق جديد مع رواكد أو فائض أو قرب صلاحية في '||r.src||' · عدد الأكواد الجديدة '||r.n||'. راجع الرصيد وتاريخ الفاتورة.',
      p_entity_type=>'inventory_cross_branch',p_entity_id=>d::text||':'||r.dst,
      p_action_url=>'/inventory-stock',p_priority=>'normal',
      p_metadata=>jsonb_build_object('schemaVersion','2','source','inventory_cross_branch','purchaseBranch',r.dst),
      p_dedupe_key=>'inventory-cross:'||d::text||':'||r.dst,
      p_requires_action=>false,p_sound_enabled=>false);
  end loop;
  return null;
exception when others then
  raise warning 'inventory cross notice failed (%)',sqlstate;
  return null;
end $$;
revoke all on function public.inventory_cross_notice_trigger_v1() from public,anon,authenticated;
create or replace trigger inventory_cross_line_notice_v1
after insert on public.purchase_review_invoice_lines for each statement
execute function public.inventory_cross_notice_trigger_v1();
-- Covers the opposite file ordering. Alphabetically after the risk capture.
create or replace trigger inventory_risk_synced_notice_v1
after update of status on public.inventory_stock_uploads for each row
when (old.status is distinct from new.status and new.status='ready')
execute function public.inventory_cross_notice_trigger_v1();
notify pgrst,'reload schema';
