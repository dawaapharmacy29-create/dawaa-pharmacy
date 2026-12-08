
create or replace function public.list_inventory_request_identity_review_v1(p_branch text default null)
returns jsonb language plpgsql stable security definer set search_path to 'public','pg_catalog' as $$
declare a uuid:=public.purchase_review_actor_v1(); today date:=(now() at time zone 'Africa/Cairo')::date;
begin
 if p_branch is not null and p_branch not in ('فرع شكري','فرع الشامي') then raise exception 'inventory_invalid_branch';end if;
 return (with g as materialized(
 select fingerprint,branch,request_day,customer_name,customer_code,customer_phone,customer_id,public.dawaa_sync_norm_phone(customer_phone) normalized,notify_task_id,bought_at,followup_at
 from public.customer_request_group_log_v1 where status in ('new','sourcing','available','notified') and request_day>=today-60 and branch in ('فرع شكري','فرع الشامي') and (p_branch is null or branch=p_branch) and (customer_id is null or customer_id is distinct from public.inventory_request_exact_customer_v1(branch,customer_code,customer_phone))
 ), c as materialized(
 select id,effective_branch branch,effective_customer_code code,coalesce(display_name,name,customer_name) name,public.dawaa_sync_norm_phone(coalesce(nullif(customer_phone,''),nullif(phone,''),nullif(mobile,''),nullif(whatsapp_phone,''),whatsapp)) phone
 from public.customers where not coalesce(is_duplicate,false) and not coalesce(is_test,false) and effective_customer_code not in ('0','00','000','1') and effective_branch in ('فرع شكري','فرع الشامي')
 ), phones as (
 select c.branch,c.phone,min(c.id::text)::uuid id from c join (select distinct branch,normalized from g where length(normalized)>=10) n on n.branch=c.branch and n.normalized=c.phone group by c.branch,c.phone having count(*)=1
 ), codes as (
 select branch,code,count(*) n from c group by 1,2
 ), candidates as (
 select p.branch,p.phone,c.id,c.code,c.name from phones p join c on c.id=p.id join codes d on d.branch=c.branch and d.code=c.code and d.n=1
 )
 select jsonb_build_object('complete',true,'rows',coalesce(jsonb_agg(jsonb_build_object('fingerprint',g.fingerprint,'branch',g.branch,'request_day',g.request_day,'customer_name',g.customer_name,'customer_code',g.customer_code,'customer_phone',g.customer_phone,'customer_id',g.customer_id,'candidate',case when x.id is not null then jsonb_build_object('id',x.id,'code',x.code,'name',x.name,'phone',x.phone) end,
 'other_branch_code',exists(select 1 from codes z where z.branch<>g.branch and z.code=g.customer_code),
 'blocked',g.notify_task_id is not null or g.bought_at is not null or g.followup_at is not null or exists(select 1 from public.inventory_request_fulfillment_events_v1 e where e.fingerprint=g.fingerprint) or exists(select 1 from public.inventory_request_group_closures_v1 e where e.fingerprint=g.fingerprint)) order by g.request_day desc,g.fingerprint),'[]'::jsonb)) from g left join candidates x on x.branch=g.branch and x.phone=g.normalized);
end $$;
