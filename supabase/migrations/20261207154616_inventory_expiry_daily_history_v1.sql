
create table public.inventory_expiry_daily_history_v1(
 snapshot_day date not null,branch text not null,store text not null,store_kind text not null,
 upload_id uuid not null,captured_at timestamptz not null default now(),
 overdue_lines bigint not null,overdue_cost numeric not null,month_lines bigint not null,month_cost numeric not null,
 expiry_store_lines bigint not null,expiry_store_cost numeric not null,unknown_lines bigint not null,unpriced_lines bigint not null,
 primary key(snapshot_day,branch,store)
);
alter table public.inventory_expiry_daily_history_v1 enable row level security;
revoke all on public.inventory_expiry_daily_history_v1 from public,anon,authenticated;
create function public.capture_inventory_expiry_history_v1(p_upload uuid)
returns void language plpgsql security definer set search_path to 'public','pg_catalog' as $$
declare u public.inventory_stock_uploads%rowtype;
begin
 select * into u from public.inventory_stock_uploads where id=p_upload and kind='batches' and status='ready';
 if not found then return;end if;
 perform pg_advisory_xact_lock(hashtextextended('expiry_history:'||u.snapshot_day::text,0));
 if exists(select 1 from public.inventory_stock_uploads x where x.kind='batches' and x.status='ready' and x.snapshot_day=u.snapshot_day and (x.created_at,x.id)>(u.created_at,u.id)) then return;end if;
 delete from public.inventory_expiry_daily_history_v1 where snapshot_day=u.snapshot_day;
 insert into public.inventory_expiry_daily_history_v1(snapshot_day,branch,store,store_kind,upload_id,overdue_lines,overdue_cost,month_lines,month_cost,expiry_store_lines,expiry_store_cost,unknown_lines,unpriced_lines)
 select u.snapshot_day,branch,store,store_kind,p_upload,
 count(*) filter(where expiry_end<u.snapshot_day),coalesce(sum(known_cost) filter(where expiry_end<u.snapshot_day),0),
 count(*) filter(where expiry_end>=u.snapshot_day and expiry_end<(date_trunc('month',u.snapshot_day)+interval '1 month')::date),
 coalesce(sum(known_cost) filter(where expiry_end>=u.snapshot_day and expiry_end<(date_trunc('month',u.snapshot_day)+interval '1 month')::date),0),
 count(*) filter(where store_kind='expiry'),coalesce(sum(known_cost) filter(where store_kind='expiry'),0),
 count(*) filter(where expiry is null),
 count(*) filter(where unpriced_qty>0 and (store_kind='expiry' or expiry_end<(date_trunc('month',u.snapshot_day)+interval '1 month')::date))
 from (
 select branch,store,store_kind,product_code,unit,expiry,supplier,public.dawaa_expiry_end_v1(expiry) expiry_end,
 coalesce(sum(qty*cost) filter(where cost>0),0) known_cost,
 coalesce(sum(qty) filter(where cost is null or cost<=0),0) unpriced_qty
 from public.inventory_stock_batches where upload_id=p_upload and qty>0 and branch in ('فرع شكري','فرع الشامي') and store_kind in ('main','doctor','expiry')
 group by branch,store,store_kind,product_code,unit,expiry,supplier
 ) s group by branch,store,store_kind;
end $$;
revoke all on function public.capture_inventory_expiry_history_v1(uuid) from public,anon,authenticated;
create function public.capture_inventory_expiry_ready_trigger_v1()
returns trigger language plpgsql security definer set search_path to 'public','pg_catalog' as $$
begin
 if new.kind='batches' and new.status='ready' and old.status is distinct from 'ready' then perform public.capture_inventory_expiry_history_v1(new.id);end if;
 return new;
end $$;
revoke all on function public.capture_inventory_expiry_ready_trigger_v1() from public,anon,authenticated;
create trigger inventory_expiry_history_ready_v1 after update of status on public.inventory_stock_uploads for each row execute function public.capture_inventory_expiry_ready_trigger_v1();
select public.capture_inventory_expiry_history_v1(id) from public.inventory_stock_uploads where kind='batches' and status='ready';
create function public.list_inventory_expiry_history_v1(p_month date default null,p_branch text default null)
returns jsonb language plpgsql stable security definer set search_path to 'public','pg_catalog' as $$
declare a uuid:=public.purchase_review_actor_v1(); today date:=(now() at time zone 'Africa/Cairo')::date; m date:=date_trunc('month',coalesce(p_month,(now() at time zone 'Africa/Cairo')::date))::date; up uuid:=public.dawaa_inventory_current_upload_v1(true); d date; j jsonb;
begin
 if p_branch is not null and p_branch not in ('فرع شكري','فرع الشامي') then raise exception 'inventory_invalid_branch';end if;
 if m>today or m<date_trunc('month',today-interval '24 months')::date then raise exception 'expiry_month_invalid';end if;
 select snapshot_day into d from public.inventory_stock_uploads where id=up;
 with daily as materialized(
 select snapshot_day,branch,
 coalesce(sum(overdue_lines) filter(where store_kind in ('main','doctor')),0) overdue_lines,
 coalesce(sum(overdue_cost) filter(where store_kind in ('main','doctor')),0) overdue_cost,
 coalesce(sum(month_lines) filter(where store_kind in ('main','doctor')),0) month_lines,
 coalesce(sum(month_cost) filter(where store_kind in ('main','doctor')),0) month_cost,
 sum(expiry_store_cost) expiry_store_cost,sum(expiry_store_lines) expiry_store_lines,sum(unpriced_lines) unpriced_lines
 from public.inventory_expiry_daily_history_v1 where snapshot_day>=m and snapshot_day<m+interval '1 month' and (p_branch is null or branch=p_branch) group by snapshot_day,branch
 ), now_stock as (
 select branch,
 count(*) filter(where store_kind<>'expiry' and expiry_end<today) overdue_lines,
 coalesce(sum(value) filter(where store_kind<>'expiry' and expiry_end<today),0) overdue_cost,
 count(*) filter(where store_kind<>'expiry' and expiry_end>=today and expiry_end<(date_trunc('month',today)+interval '1 month')::date) month_lines,
 coalesce(sum(value) filter(where store_kind<>'expiry' and expiry_end>=today and expiry_end<(date_trunc('month',today)+interval '1 month')::date),0) month_cost
 from (select branch,store,store_kind,product_code,unit,expiry,supplier,public.dawaa_expiry_end_v1(expiry) expiry_end,coalesce(sum(qty*cost) filter(where cost>0),0) value
 from public.inventory_stock_batches where upload_id=up and qty>0 and branch in ('فرع شكري','فرع الشامي') and store_kind in ('main','doctor','expiry') and (p_branch is null or branch=p_branch)
 group by branch,store,store_kind,product_code,unit,expiry,supplier) x group by branch
 )
 select jsonb_build_object('complete',true,'month',m,'today',today,'day',d,'stale',d is null or d<today,
 'current',(select coalesce(jsonb_agg(to_jsonb(n) order by branch),'[]'::jsonb) from now_stock n),
 'first_day',(select min(snapshot_day) from daily),'last_day',(select max(snapshot_day) from daily),
 'days',(select count(distinct snapshot_day) from daily),
 'history',(select coalesce(jsonb_agg(to_jsonb(x) order by snapshot_day,branch),'[]'::jsonb) from daily x),
 'stores',(select coalesce(jsonb_agg(to_jsonb(h)-'upload_id' order by snapshot_day,branch,store),'[]'::jsonb) from public.inventory_expiry_daily_history_v1 h where snapshot_day>=m and snapshot_day<m+interval '1 month' and (p_branch is null or branch=p_branch))) into j;
 return j;
end $$;
revoke all on function public.list_inventory_expiry_history_v1(date,text) from public;
grant execute on function public.list_inventory_expiry_history_v1(date,text) to anon,authenticated,service_role;
