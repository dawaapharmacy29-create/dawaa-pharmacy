
create function public.dawaa_inventory_workspace_header_v1(p_branch text default null)
returns jsonb language plpgsql stable security definer set search_path to 'public','pg_catalog' as $$
declare a uuid:=public.purchase_review_actor_v1(); u public.inventory_stock_uploads%rowtype; today date:=(now() at time zone 'Africa/Cairo')::date; expiry_day date; j jsonb;
begin
 if p_branch is not null and p_branch not in ('فرع شكري','فرع الشامي') then raise exception 'inventory_invalid_branch';end if;
 select * into u from public.inventory_stock_uploads where id=public.dawaa_inventory_current_upload_v1(false);
 if not found then return jsonb_build_object('complete',true,'empty',true,'today',today);end if;
 select snapshot_day into expiry_day from public.inventory_stock_uploads where id=public.dawaa_inventory_current_upload_v1(true);
 with scope as (select branch from (values('فرع شكري'),('فرع الشامي')) b(branch) where p_branch is null or branch=p_branch),
 stores as materialized (
 select d.store,d.branch,d.store_kind kind,d.items,d.qty,d.cost_value value,d.sale_value,d.near_expiry_value near_expiry,d.expired_value expired
 from public.inventory_stock_daily d join scope s on s.branch=d.branch where d.snapshot_day=u.snapshot_day and d.upload_id=u.id and d.carried_from is null
 ), requests as (
 select g.branch,count(*) open_requests,count(*) filter(where case when jsonb_typeof(g.items)='array' then jsonb_array_length(g.items)=0 else true end) no_items,
 count(*) filter(where g.customer_id is null) no_customer_id
 from public.customer_request_group_log_v1 g join scope s on s.branch=g.branch
 where g.status in ('new','sourcing','available','notified') and g.request_day>=today-60 group by g.branch
 ), supplier as (
 select l.branch,count(*) pending_lines,count(*) filter(where l.expected_day<today) overdue_lines
 from public.inventory_supplier_order_lines_v1 l join scope s on s.branch=l.branch
 where l.cancelled_at is null and l.ordered_qty>coalesce((select sum(r.qty) from public.inventory_supplier_order_receipts_v1 r where r.line_id=l.id),0) group by l.branch
 ), expiry as (
 select h.branch,coalesce(sum(h.overdue_lines+h.month_lines) filter(where h.store_kind in ('main','doctor')),0) actionable_lines,
 coalesce(sum(h.overdue_cost+h.month_cost) filter(where h.store_kind in ('main','doctor')),0) actionable_cost
 from public.inventory_expiry_daily_history_v1 h join scope s on s.branch=h.branch
 where u.kind='batches' and h.snapshot_day=u.snapshot_day and h.upload_id=u.id group by h.branch
 ), branches as (
 select s.branch,(select max(x.value) from stores x where x.branch=s.branch and x.kind='main') main_value,
 (select sum(x.value) from stores x where x.branch=s.branch and x.kind='doctor') doctor_value,
 (select sum(x.value) from stores x where x.branch=s.branch and x.kind='expiry') expiry_value,
 e.actionable_lines expiry_actionable_lines,e.actionable_cost expiry_actionable_cost,
 coalesce(r.open_requests,0) open_requests,coalesce(r.no_items,0) unparsed_requests,coalesce(r.no_customer_id,0) missing_customer_id,
 coalesce(v.pending_lines,0) pending_supplier_lines,coalesce(v.overdue_lines,0) overdue_supplier_lines
 from scope s left join requests r using(branch) left join supplier v using(branch) left join expiry e using(branch)
 )
 select jsonb_build_object('complete',true,'today',today,'upload',jsonb_build_object('day',u.snapshot_day,'kind',u.kind,'file',u.file_name,'by',u.uploaded_by_name,'at',u.finished_at,'rows',u.rows,'batches_day',expiry_day),
 'stores',(select coalesce(jsonb_agg(to_jsonb(s) order by branch,store),'[]'::jsonb) from stores s),
 'branches',(select coalesce(jsonb_agg(to_jsonb(b) order by branch),'[]'::jsonb) from branches b)) into j;
 return j;
end $$;
revoke all on function public.dawaa_inventory_workspace_header_v1(text) from public;
grant execute on function public.dawaa_inventory_workspace_header_v1(text) to anon,authenticated,service_role;
