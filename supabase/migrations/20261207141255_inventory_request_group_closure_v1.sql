
create table public.inventory_request_group_closures_v1(
 id uuid primary key default gen_random_uuid(),fingerprint text not null,
 prior_status text not null, evidence jsonb not null, note text not null,
 actor_id uuid not null,closed_at timestamptz not null default now(),
 reopened_at timestamptz,reopened_by uuid,reopen_reason text
);
alter table public.inventory_request_group_closures_v1 enable row level security;
revoke all on public.inventory_request_group_closures_v1 from public,anon,authenticated;
create unique index inventory_request_group_closures_active_v1 on public.inventory_request_group_closures_v1(fingerprint) where reopened_at is null;

create function public.inventory_request_group_readiness_v1(p_fingerprint text)
returns jsonb language plpgsql stable set search_path to 'public','pg_catalog' as $$
declare g public.customer_request_group_log_v1%rowtype; up uuid:=public.dawaa_inventory_current_upload_v1(false); d date; today date:=(now() at time zone 'Africa/Cairo')::date; j jsonb; verified boolean;
begin
 select * into g from public.customer_request_group_log_v1 where fingerprint=p_fingerprint;
 if not found then return null;end if;
 select snapshot_day into d from public.inventory_stock_uploads where id=up;
 verified:=exists(select 1 from public.customers c where c.id=g.customer_id and not coalesce(c.is_duplicate,false) and c.effective_branch=g.branch and c.effective_customer_code=g.customer_code and g.customer_code not in ('0','00','000','1') and (select count(*) from public.customers x where not coalesce(x.is_duplicate,false) and x.effective_branch=g.branch and x.effective_customer_code=g.customer_code)=1);
 with items as materialized(
 select x.ordinality::integer item_no,x.item source_item,l.product_code code,l.confirmed_qty qty,l.decision,
 coalesce((select jsonb_build_object('event_id',e.id,'sale_line_id',e.sale_line_id,'invoice_id',s.invoice_id,'invoice_number',s.invoice_number,'quantity',s.quantity)
 from public.inventory_request_fulfillment_events_v1 e join lateral public.inventory_request_sale_candidates_v1(g.fingerprint,x.ordinality::int,l.product_code) s on s.line_id=e.sale_line_id
 where e.fingerprint=g.fingerprint and e.item_no=x.ordinality and e.action='sale_confirmed' and e.voided_at is null
 and e.source_item=x.item and e.product_code=l.product_code and e.confirmed_qty=l.confirmed_qty and e.customer_id is not distinct from g.customer_id and e.customer_code is not distinct from g.customer_code and e.branch=g.branch and s.quantity>=l.confirmed_qty and s.invoice_id=e.sale_evidence->>'invoice_id' limit 1),'null'::jsonb) sale
 from jsonb_array_elements(case when jsonb_typeof(g.items)='array' then g.items else '[]'::jsonb end) with ordinality x(item,ordinality)
 left join public.inventory_request_item_links_v1 l on l.fingerprint=g.fingerprint and l.item_no=x.ordinality and l.source_item=x.item
 ), demand as (
 select code,sum(qty) qty from items where decision='linked' and qty>0 group by code
 ), stock as (
 select q.code,q.qty needed,coalesce(sum(b.qty) filter(where b.store_kind='main' and public.dawaa_expiry_end_v1(b.expiry)>=today),0) available,
 coalesce(bool_or(b.qty<0),false) negative
 from demand q left join public.inventory_stock_batches b on b.upload_id=up and b.branch=g.branch and b.product_code=q.code and b.store_kind in ('main','doctor') group by q.code,q.qty
 ), stats as (
 select count(*) total,count(*) filter(where decision='not_item') excluded,
 count(*) filter(where decision='linked' and qty>0) linked,
 count(*) filter(where sale<>'null'::jsonb) sold,
 coalesce(jsonb_agg(jsonb_build_object('item_no',item_no,'code',code,'qty',qty,'sale',sale,'decision',decision) order by item_no),'[]'::jsonb) evidence
 from items
 )
 select jsonb_build_object('fingerprint',g.fingerprint,'branch',g.branch,'request_day',g.request_day,'customer',g.customer_name,'customer_code',g.customer_code,'status',g.status,'customer_verified',verified,
 'total_items',total,'excluded',excluded,'linked',linked,'sold',sold,'evidence',evidence,'stock_day',d,
 'stock',coalesce((select jsonb_agg(to_jsonb(s)) from stock s),'[]'::jsonb),
 'can_notify',verified and g.status in ('new','sourcing') and total>excluded and linked=total-excluded and sold=0 and d=today and not exists(select 1 from stock where available<needed or negative),
 'can_close',verified and g.status in ('new','sourcing','available','notified') and total>excluded and linked=total-excluded and sold=linked,
 'notify_task_id',g.notify_task_id,'task_status',(select status from public.customer_service_daily_queue_items where id=g.notify_task_id),
 'closure_id',(select id from public.inventory_request_group_closures_v1 where fingerprint=g.fingerprint and reopened_at is null))
 into j from stats;
 return j;
end $$;
revoke all on function public.inventory_request_group_readiness_v1(text) from public,anon,authenticated;

create function public.list_inventory_request_group_actions_v1(p_branch text default null)
returns jsonb language plpgsql stable security definer set search_path to 'public','pg_catalog' as $$
declare a uuid:=public.purchase_review_actor_v1();
begin
 if p_branch is not null and p_branch not in ('فرع شكري','فرع الشامي') then raise exception 'inventory_invalid_branch';end if;
 return (select jsonb_build_object('complete',true,'rows',coalesce(jsonb_agg(public.inventory_request_group_readiness_v1(g.fingerprint) order by g.request_day desc,g.fingerprint),'[]'::jsonb))
 from public.customer_request_group_log_v1 g where (p_branch is null or g.branch=p_branch)
 and ((g.status in ('new','sourcing','available','notified') and g.request_day>=(now() at time zone 'Africa/Cairo')::date-60 and exists(select 1 from public.inventory_request_item_links_v1 l where l.fingerprint=g.fingerprint)) or exists(select 1 from public.inventory_request_group_closures_v1 c where c.fingerprint=g.fingerprint and c.reopened_at is null)));
end $$;

create function public.act_inventory_request_group_v1(p_fingerprint text,p_action text,p_note text)
returns jsonb language plpgsql security definer set search_path to 'public','pg_catalog' as $$
declare a uuid:=public.purchase_review_actor_v1(); g public.customer_request_group_log_v1%rowtype; j jsonb; today date:=(now() at time zone 'Africa/Cairo')::date; member text; task_id uuid; existing record; closure public.inventory_request_group_closures_v1%rowtype; actor_name text; phone text; what text;
begin
 if p_action is null or p_action not in ('notify_task','close','reopen') or nullif(btrim(p_note),'') is null or length(p_note)>1000 then raise exception 'group_action_confirmation_required';end if;
 select * into g from public.customer_request_group_log_v1 where fingerprint=p_fingerprint for update;
 if not found then raise exception 'request_not_found';end if;
 select name into actor_name from public.staff_accounts where id=a;
 j:=public.inventory_request_group_readiness_v1(p_fingerprint);
 if p_action='notify_task' then
  if g.notify_task_id is not null then raise exception 'request_already_has_task';end if;
  if coalesce((j->>'can_notify')::boolean,false) is not true then raise exception 'request_not_ready_for_notification';end if;
  select coalesce(nullif(btrim(g.customer_phone),''),nullif(btrim(c.phone),'')) into phone from public.customers c where c.id=g.customer_id;
  if length(regexp_replace(coalesce(phone,''),'\D','','g'))<10 then raise exception 'customer_contact_missing';end if;
  member:=public.dawaa_cs_branch_member_v1(g.branch,today);
  if member is null or not exists(select 1 from public.staff_accounts sa where sa.id::text=member and sa.active and sa.can_login and coalesce(sa.is_active,true) and coalesce(sa.status,'active')='active') then raise exception 'customer_service_assignment_unavailable';end if;
  select string_agg(coalesce(p.name,l.product_code)||' × '||l.confirmed_qty::text,'، ' order by l.item_no) into what
  from public.inventory_request_item_links_v1 l left join lateral(select max(name) name from public.products where product_code=l.product_code)p on true
  where l.fingerprint=g.fingerprint and l.decision='linked' and l.source_item=g.items->(l.item_no-1);
  insert into public.customer_service_daily_queue_items(queue_date,branch,customer_key,customer_id,customer_code,customer_name,customer_phone,source,priority,reason,status,assigned_staff_id,next_followup_date,created_by,created_by_name,metadata)
  values(today,g.branch,'c:'||g.customer_code,g.customer_id::text,g.customer_code,coalesce(g.customer_name,g.customer_code),phone,'request','1','طلب متوفر بعد مراجعة الإدارة: '||left(coalesce(what,''),250),'not_started',member,today,a::text,actor_name,jsonb_build_object('group_request',g.fingerprint,'inventory_verified_notification',true,'verification_note',btrim(p_note)))
  on conflict(queue_date,branch,customer_key) do nothing returning id into task_id;
  if task_id is null then raise exception 'customer_already_has_daily_task_review_first';end if;
  update public.customer_request_group_log_v1 set notify_task_id=task_id where fingerprint=g.fingerprint;
  insert into public.cs_group_request_log(fingerprint,before,after,by_id,by_name) values(g.fingerprint,jsonb_build_object('status',g.status,'notify_task_id',g.notify_task_id),jsonb_build_object('action','inventory_notify_task','notify_task_id',task_id,'note',btrim(p_note)),a,actor_name);
 elsif p_action='close' then
  if coalesce((j->>'can_close')::boolean,false) is not true then raise exception 'request_all_items_not_verified_sold';end if;
  insert into public.inventory_request_group_closures_v1(fingerprint,prior_status,evidence,note,actor_id) values(g.fingerprint,g.status,j->'evidence',btrim(p_note),a);
  insert into public.cs_group_request_log(fingerprint,before,after,by_id,by_name) values(g.fingerprint,jsonb_build_object('status',g.status,'note',g.status_note),jsonb_build_object('status','delivered','action','inventory_verified_close','note',btrim(p_note),'evidence',j->'evidence'),a,actor_name);
  update public.customer_request_group_log_v1 set status='delivered',status_note='إغلاق بعد مطابقة جميع البنود: '||btrim(p_note),status_by=a,status_by_name=actor_name,status_at=now() where fingerprint=g.fingerprint;
 else
  select * into closure from public.inventory_request_group_closures_v1 where fingerprint=g.fingerprint and reopened_at is null for update;
  if not found or g.status<>'delivered' then raise exception 'verified_closure_not_active';end if;
  update public.inventory_request_group_closures_v1 set reopened_at=now(),reopened_by=a,reopen_reason=btrim(p_note) where id=closure.id;
  update public.customer_request_group_log_v1 set status=closure.prior_status,status_note='إعادة فتح للمراجعة: '||btrim(p_note),status_by=a,status_by_name=actor_name,status_at=now() where fingerprint=g.fingerprint;
  insert into public.cs_group_request_log(fingerprint,before,after,by_id,by_name) values(g.fingerprint,jsonb_build_object('status',g.status,'note',g.status_note),jsonb_build_object('status',closure.prior_status,'action','inventory_reopen','note',btrim(p_note)),a,actor_name);
 end if;
 return jsonb_build_object('saved',true,'action',p_action,'task_id',task_id);
end $$;
revoke all on function public.list_inventory_request_group_actions_v1(text),public.act_inventory_request_group_v1(text,text,text) from public;
grant execute on function public.list_inventory_request_group_actions_v1(text),public.act_inventory_request_group_v1(text,text,text) to anon,authenticated,service_role;
