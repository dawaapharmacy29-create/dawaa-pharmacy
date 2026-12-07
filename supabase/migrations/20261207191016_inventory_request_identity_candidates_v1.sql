
alter table public.inventory_request_data_repair_events_v1 drop constraint inventory_request_data_repair_events_v1_action_check;
alter table public.inventory_request_data_repair_events_v1 add constraint inventory_request_data_repair_events_v1_action_check check(action in ('exact_customer','extract_items','exact_phone_customer','review_customer'));
create function public.inventory_request_phone_customer_v1(p_branch text,p_phone text)
returns uuid language sql stable set search_path to 'public','pg_catalog' as $$
 select case when count(*)=1 then min(c.id::text)::uuid end
 from public.customers c where c.effective_branch=p_branch and not coalesce(c.is_duplicate,false) and not coalesce(c.is_test,false)
 and c.effective_customer_code not in ('0','00','000','1') and length(public.dawaa_sync_norm_phone(p_phone))>=10
 and public.dawaa_sync_norm_phone(coalesce(nullif(c.customer_phone,''),nullif(c.phone,''),nullif(c.mobile,''),nullif(c.whatsapp_phone,''),c.whatsapp))=public.dawaa_sync_norm_phone(p_phone)
$$;
revoke all on function public.inventory_request_phone_customer_v1(text,text) from public,anon,authenticated;
with candidates as materialized(
 select g.fingerprint,g.branch,g.customer_code old_code,g.customer_phone,public.inventory_request_phone_customer_v1(g.branch,g.customer_phone) id
 from public.customer_request_group_log_v1 g where g.status in ('new','sourcing','available','notified') and g.customer_id is null and nullif(btrim(g.customer_code),'') is null and g.branch in ('فرع شكري','فرع الشامي')
), repaired as (
 update public.customer_request_group_log_v1 g set customer_id=c.id,customer_code=x.effective_customer_code
 from candidates c join public.customers x on x.id=c.id
 where g.fingerprint=c.fingerprint and g.customer_id is null and nullif(btrim(g.customer_code),'') is null
 and g.status in ('new','sourcing','available','notified') and g.notify_task_id is null
 and g.customer_phone is not distinct from c.customer_phone
 and c.id=public.inventory_request_exact_customer_v1(g.branch,x.effective_customer_code,g.customer_phone)
 and c.id=public.inventory_request_phone_customer_v1(g.branch,g.customer_phone)
 and not exists(select 1 from public.inventory_request_fulfillment_events_v1 e where e.fingerprint=g.fingerprint)
 returning g.fingerprint,g.branch,g.customer_id,g.customer_code,c.old_code
)
insert into public.inventory_request_data_repair_events_v1(fingerprint,action,before_state,after_state,reason)
select fingerprint,'exact_phone_customer',jsonb_build_object('customer_id',null,'customer_code',old_code),jsonb_build_object('customer_id',customer_id,'customer_code',customer_code,'branch',branch),'هاتف مطابق فريد داخل الفرع مع كود عميل فريد؛ استكمال حقلين فارغين فقط' from repaired;

create function public.list_inventory_request_identity_review_v1(p_branch text default null)
returns jsonb language plpgsql stable security definer set search_path to 'public','pg_catalog' as $$
declare a uuid:=public.purchase_review_actor_v1(); today date:=(now() at time zone 'Africa/Cairo')::date;
begin
 if p_branch is not null and p_branch not in ('فرع شكري','فرع الشامي') then raise exception 'inventory_invalid_branch';end if;
 return (with g as materialized(select * from public.customer_request_group_log_v1 where status in ('new','sourcing','available','notified') and request_day>=today-60 and branch in ('فرع شكري','فرع الشامي') and (p_branch is null or branch=p_branch) and (customer_id is null or customer_id is distinct from public.inventory_request_exact_customer_v1(branch,customer_code,customer_phone))),
 c as materialized(select id,effective_branch branch,effective_customer_code code,coalesce(display_name,name,customer_name) name,public.dawaa_sync_norm_phone(coalesce(nullif(customer_phone,''),nullif(phone,''),nullif(mobile,''),nullif(whatsapp_phone,''),whatsapp)) phone from public.customers where not coalesce(is_duplicate,false) and not coalesce(is_test,false) and effective_customer_code not in ('0','00','000','1'))
 select jsonb_build_object('complete',true,'rows',coalesce(jsonb_agg(jsonb_build_object('fingerprint',g.fingerprint,'branch',g.branch,'request_day',g.request_day,'customer_name',g.customer_name,'customer_code',g.customer_code,'customer_phone',g.customer_phone,'customer_id',g.customer_id,'candidate',(
 select jsonb_build_object('id',c.id,'code',c.code,'name',c.name,'phone',c.phone) from c where c.id=public.inventory_request_phone_customer_v1(g.branch,g.customer_phone) and c.id=public.inventory_request_exact_customer_v1(g.branch,c.code,g.customer_phone)),
 'other_branch_code',exists(select 1 from c where c.branch<>g.branch and c.code=g.customer_code)) order by g.request_day desc,g.fingerprint),'[]'::jsonb)) from g);
end $$;

create function public.review_inventory_request_identity_v1(p_fingerprint text,p_old_id uuid,p_old_code text,p_old_phone text,p_new_code text,p_verified_phone text,p_note text)
returns jsonb language plpgsql security definer set search_path to 'public','pg_catalog' as $$
declare a uuid:=public.purchase_review_actor_v1(); g public.customer_request_group_log_v1%rowtype; target uuid; normalized text:=public.dawaa_sync_norm_phone(p_verified_phone); actor_name text;
begin
 if nullif(btrim(p_note),'') is null or length(p_note)>1000 or coalesce(length(normalized),0)<10 then raise exception 'identity_verified_phone_and_note_required';end if;
 select * into g from public.customer_request_group_log_v1 where fingerprint=p_fingerprint for update;
 if not found or g.status not in ('new','sourcing','available','notified') or g.branch not in ('فرع شكري','فرع الشامي') then raise exception 'request_not_open';end if;
 if g.customer_id is distinct from p_old_id or g.customer_code is distinct from p_old_code or g.customer_phone is distinct from p_old_phone then raise exception 'request_identity_changed';end if;
 if g.customer_id is not null and g.customer_id=public.inventory_request_exact_customer_v1(g.branch,g.customer_code,g.customer_phone) then raise exception 'request_identity_already_verified';end if;
 if g.notify_task_id is not null or g.bought_at is not null or g.followup_at is not null or exists(select 1 from public.inventory_request_fulfillment_events_v1 where fingerprint=g.fingerprint) or exists(select 1 from public.inventory_request_group_closures_v1 where fingerprint=g.fingerprint) then raise exception 'request_identity_existing_evidence_review_first';end if;
 target:=public.inventory_request_exact_customer_v1(g.branch,btrim(p_new_code),normalized);
 if target is null or target is distinct from public.inventory_request_phone_customer_v1(g.branch,normalized) then raise exception 'identity_code_phone_not_unique_same_branch';end if;
 select name into actor_name from public.staff_accounts where id=a;
 insert into public.inventory_request_data_repair_events_v1(fingerprint,action,before_state,after_state,reason,actor_id)
 values(g.fingerprint,'review_customer',jsonb_build_object('customer_id',g.customer_id,'customer_code',g.customer_code,'customer_phone',g.customer_phone),jsonb_build_object('customer_id',target,'customer_code',btrim(p_new_code),'customer_phone',normalized),btrim(p_note),a);
 insert into public.cs_group_request_log(fingerprint,before,after,by_id,by_name) values(g.fingerprint,jsonb_build_object('customer_id',g.customer_id,'customer_code',g.customer_code,'customer_phone',g.customer_phone),jsonb_build_object('action','verified_identity_repair','customer_id',target,'customer_code',btrim(p_new_code),'customer_phone',normalized,'note',btrim(p_note)),a,actor_name);
 update public.customer_request_group_log_v1 set customer_id=target,customer_code=btrim(p_new_code),customer_phone=normalized where fingerprint=g.fingerprint;
 return jsonb_build_object('saved',true);
end $$;
revoke all on function public.list_inventory_request_identity_review_v1(text),public.review_inventory_request_identity_v1(text,uuid,text,text,text,text,text) from public;
grant execute on function public.list_inventory_request_identity_review_v1(text),public.review_inventory_request_identity_v1(text,uuid,text,text,text,text,text) to anon,authenticated,service_role;

create function public.suggest_inventory_request_products_v1(p_fingerprint text,p_item_no integer,p_source_item jsonb)
returns jsonb language plpgsql stable security definer set search_path to 'public','pg_catalog' as $$
declare a uuid:=public.purchase_review_actor_v1(); g public.customer_request_group_log_v1%rowtype; q text:=public.dawaa_inventory_norm_name_v1(p_source_item->>'name'); up uuid:=public.dawaa_inventory_current_upload_v1(false);
begin
 select * into g from public.customer_request_group_log_v1 where fingerprint=p_fingerprint and status in ('new','sourcing','available','notified') and branch in ('فرع شكري','فرع الشامي');
 if not found or p_item_no<1 or g.items->(p_item_no-1) is distinct from p_source_item then raise exception 'request_item_changed';end if;
 if length(q)<3 or length(q)>300 then return '[]'::jsonb;end if;
 return (with catalog as materialized(
 select product_code code,name from public.products where nullif(btrim(product_code),'') is not null
 union select product_code,product_name from public.inventory_stock_batches where upload_id=up and nullif(btrim(product_code),'') is not null
 ), scored as (
 select code,name,public.dawaa_inventory_norm_name_v1(name) k,
 greatest(public.similarity(q,public.dawaa_inventory_norm_name_v1(name)),public.word_similarity(q,public.dawaa_inventory_norm_name_v1(name))*0.85) score
 from catalog where code not in ('10','S10','72124')
 ), ranked as (select distinct on(code) code,name,score,case when k=q then 'exact_name' when strpos(k,q)>0 then 'contains' else 'similar_text' end reason from scored where score>=0.24 order by code,score desc,name),
 top_hits as (select * from ranked order by score desc,code limit 8)
 select coalesce(jsonb_agg(jsonb_build_object('code',h.code,'name',h.name,'score',round(h.score::numeric,3),'reason',h.reason,'name_variants',(select count(distinct public.dawaa_inventory_norm_name_v1(c.name)) from catalog c where c.code=h.code)) order by h.score desc,h.code),'[]'::jsonb) from top_hits h);
end $$;
revoke all on function public.suggest_inventory_request_products_v1(text,integer,jsonb) from public;
grant execute on function public.suggest_inventory_request_products_v1(text,integer,jsonb) to anon,authenticated,service_role;
