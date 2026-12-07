
create function public.inventory_request_exact_customer_v1(p_branch text,p_code text,p_phone text)
returns uuid language sql stable set search_path to 'public','pg_catalog' as $$
 select case when count(*)=1 and bool_and(
 nullif(public.dawaa_sync_norm_phone(p_phone),'') is null or
 nullif(public.dawaa_sync_norm_phone(coalesce(nullif(c.customer_phone,''),nullif(c.phone,''),nullif(c.mobile,''),nullif(c.whatsapp_phone,''),c.whatsapp)),'') is null or
 public.dawaa_sync_norm_phone(p_phone)=public.dawaa_sync_norm_phone(coalesce(nullif(c.customer_phone,''),nullif(c.phone,''),nullif(c.mobile,''),nullif(c.whatsapp_phone,''),c.whatsapp))
 ) then min(c.id::text)::uuid end
 from public.customers c where c.effective_branch=p_branch and c.effective_customer_code=p_code
 and p_code not in ('0','00','000','1') and not coalesce(c.is_duplicate,false) and not coalesce(c.is_test,false)
$$;
revoke all on function public.inventory_request_exact_customer_v1(text,text,text) from public,anon,authenticated;
create table public.inventory_request_data_repair_events_v1(
 id uuid primary key default gen_random_uuid(),fingerprint text not null,action text not null check(action in ('exact_customer','extract_items')),before_state jsonb not null,after_state jsonb not null,reason text not null,actor_id uuid,created_at timestamptz not null default now()
);
alter table public.inventory_request_data_repair_events_v1 enable row level security;
revoke all on public.inventory_request_data_repair_events_v1 from public,anon,authenticated;
create index inventory_request_data_repair_fp_v1 on public.inventory_request_data_repair_events_v1(fingerprint);
-- Fix only missing IDs, never overwrite a previously linked customer or supplied identifiers.
with candidates as materialized(
 select g.fingerprint,public.inventory_request_exact_customer_v1(g.branch,g.customer_code,g.customer_phone) id
 from public.customer_request_group_log_v1 g where g.status in ('new','sourcing','available','notified') and g.customer_id is null and g.branch in ('فرع شكري','فرع الشامي')
), repaired as (
 update public.customer_request_group_log_v1 g set customer_id=c.id
 from candidates c where c.fingerprint=g.fingerprint and c.id is not null and g.customer_id is null and g.status in ('new','sourcing','available','notified')
 and public.inventory_request_exact_customer_v1(g.branch,g.customer_code,g.customer_phone)=c.id
 returning g.fingerprint,g.customer_id,g.branch,g.customer_code
)
insert into public.inventory_request_data_repair_events_v1(fingerprint,action,before_state,after_state,reason)
select fingerprint,'exact_customer',jsonb_build_object('customer_id',null),jsonb_build_object('customer_id',customer_id,'branch',branch,'customer_code',customer_code),'ترميم المعرف الناقص فقط: تطابق فريد للكود والفرع وعدم تعارض الهاتف المسجل' from repaired;

create function public.get_inventory_request_source_v1(p_fingerprint text)
returns jsonb language plpgsql stable security definer set search_path to 'public','pg_catalog' as $$
declare a uuid:=public.purchase_review_actor_v1(); g public.customer_request_group_log_v1%rowtype;
begin
 select * into g from public.customer_request_group_log_v1 where fingerprint=p_fingerprint and branch in ('فرع شكري','فرع الشامي') and status in ('new','sourcing');
 if not found then raise exception 'request_not_open';end if;
 return jsonb_build_object('fingerprint',g.fingerprint,'body',g.body,'details',g.details,'items',g.items,'customer_verified',coalesce(g.customer_id=public.inventory_request_exact_customer_v1(g.branch,g.customer_code,g.customer_phone),false));
end $$;
create function public.extract_inventory_request_items_v1(p_fingerprint text,p_body text,p_details text,p_items jsonb,p_note text)
returns jsonb language plpgsql security definer set search_path to 'public','pg_catalog' as $$
declare a uuid:=public.purchase_review_actor_v1(); g public.customer_request_group_log_v1%rowtype; v_items jsonb; actor_name text;
begin
 if p_items is null or jsonb_typeof(p_items)<>'array' or nullif(btrim(p_note),'') is null or length(p_note)>1000 then raise exception 'request_extraction_confirmation_required';end if;
 if jsonb_array_length(p_items) not between 1 and 30 then raise exception 'request_extraction_invalid_items';end if;
 if exists(select 1 from jsonb_array_elements(p_items) i where jsonb_typeof(i)<>'object' or nullif(btrim(i->>'name'),'') is null or length(i->>'name')>300 or (i ? 'qty' and jsonb_typeof(i->'qty') not in ('null','number')) or case when jsonb_typeof(i->'qty')='number' then (i->>'qty')::numeric<=0 or (i->>'qty')::numeric>100000 else false end) then raise exception 'request_extraction_invalid_items';end if;
 select * into g from public.customer_request_group_log_v1 where fingerprint=p_fingerprint for update;
 if not found or g.status not in ('new','sourcing') or g.branch not in ('فرع شكري','فرع الشامي') then raise exception 'request_not_open';end if;
 if g.body is distinct from p_body or g.details is distinct from p_details then raise exception 'request_source_changed';end if;
 if jsonb_typeof(g.items)='array' and jsonb_array_length(g.items)>0 then raise exception 'request_already_has_items';end if;
 if g.notify_task_id is not null or exists(select 1 from public.inventory_request_item_links_v1 where fingerprint=g.fingerprint) or exists(select 1 from public.inventory_request_fulfillment_events_v1 where fingerprint=g.fingerprint) or exists(select 1 from public.inventory_request_group_closures_v1 where fingerprint=g.fingerprint) then raise exception 'request_existing_evidence_review_first';end if;
 select jsonb_agg(jsonb_build_object('name',btrim(i->>'name'),'qty',case when jsonb_typeof(i->'qty')='number' then i->'qty' else 'null'::jsonb end) order by n) into v_items from jsonb_array_elements(p_items) with ordinality x(i,n);
 select name into actor_name from public.staff_accounts where id=a;
 insert into public.inventory_request_data_repair_events_v1(fingerprint,action,before_state,after_state,reason,actor_id) values(g.fingerprint,'extract_items',jsonb_build_object('items',g.items,'body',g.body,'details',g.details),jsonb_build_object('items',v_items),btrim(p_note),a);
 insert into public.cs_group_request_log(fingerprint,before,after,by_id,by_name) values(g.fingerprint,jsonb_build_object('items',g.items),jsonb_build_object('action','extract_inventory_items','items',v_items,'note',btrim(p_note)),a,actor_name);
 update public.customer_request_group_log_v1 set items=v_items where fingerprint=g.fingerprint;
 return jsonb_build_object('saved',true,'items',v_items);
end $$;
revoke all on function public.get_inventory_request_source_v1(text),public.extract_inventory_request_items_v1(text,text,text,jsonb,text) from public;
grant execute on function public.get_inventory_request_source_v1(text),public.extract_inventory_request_items_v1(text,text,text,jsonb,text) to anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION public.dawaa_cs_group_request_create_v1(p_branch text, p_customer_code text, p_customer_phone text, p_customer_name text, p_items jsonb, p_note text DEFAULT NULL::text, p_staff_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  a public.staff_accounts := public.dawaa_cs_group_actor_v1();
  v_name text := coalesce(nullif(btrim(a.name), ''), a.username);
  v_code text := nullif(regexp_replace(translate(coalesce(p_customer_code, ''), '٠١٢٣٤٥٦٧٨٩', '0123456789'), '\D', '', 'g'), '');
  v_phone text := nullif(regexp_replace(translate(coalesce(p_customer_phone, ''), '٠١٢٣٤٥٦٧٨٩', '0123456789'), '\D', '', 'g'), '');
  v_items jsonb := case when jsonb_typeof(p_items) = 'array' then p_items else '[]'::jsonb end;
  v_fp text := 'app-' || gen_random_uuid()::text;
  v_now timestamp := (now() at time zone 'Africa/Cairo');
  v_cust uuid;
begin
  if p_branch not in ('فرع شكري', 'فرع الشامي') then raise exception 'group_invalid_branch'; end if;
  if v_code is null and v_phone is null then raise exception 'request_needs_customer'; end if;
  if jsonb_array_length(v_items) = 0 then raise exception 'request_needs_items'; end if;
  if p_staff_id is not null and not exists (select 1 from public.staff s where s.id = p_staff_id) then
    raise exception 'unknown_staff';
  end if;

  -- Never pick a customer across branches or resolve a shared code arbitrarily.
  v_cust := public.inventory_request_exact_customer_v1(p_branch,v_code,v_phone);
  if v_cust is null and v_code is null and v_phone is not null then
    select min(c.id::text)::uuid into v_cust from public.customers c
    where not coalesce(c.is_duplicate,false) and not coalesce(c.is_test,false)
      and c.effective_branch=p_branch and c.effective_customer_code not in ('0','00','000','1')
      and length(public.dawaa_sync_norm_phone(v_phone))>=10
      and public.dawaa_sync_norm_phone(coalesce(nullif(c.customer_phone,''),nullif(c.phone,''),nullif(c.mobile,''),nullif(c.whatsapp_phone,''),c.whatsapp))=public.dawaa_sync_norm_phone(v_phone)
    having count(*)=1;
    if v_cust is not null then
      select effective_customer_code into v_code from public.customers where id=v_cust;
      if public.inventory_request_exact_customer_v1(p_branch,v_code,v_phone) is distinct from v_cust then v_cust:=null;v_code:=null;end if;
    end if;
  end if;
  if exists(select 1 from jsonb_array_elements(v_items) x where jsonb_typeof(x)<>'object' or nullif(btrim(x->>'name'),'') is null) then raise exception 'request_item_name_required';end if;

  insert into public.customer_request_group_log_v1
    (fingerprint, staff_id, branch, sent_at, request_day, sender_name, customer_code, customer_phone, body, attribution,
     file_name, imported_by, customer_id, customer_name, details, items, status, status_note, status_by, status_by_name, status_at)
  values (v_fp, p_staff_id, p_branch, now(), v_now::date, v_name, v_code, v_phone,
          'اتسجل من التطبيق: ' || coalesce((select string_agg(coalesce(x->>'name', '') || coalesce(' × ' || nullif(x->>'qty', ''), ''), '، ')
                                            from jsonb_array_elements(v_items) x), ''),
          case when p_staff_id is null then 'none' else 'manual' end,
          'app', a.id::text, v_cust, left(nullif(btrim(p_customer_name), ''), 120),
          left((select string_agg(x->>'name', ' · ') from jsonb_array_elements(v_items) x), 400),
          v_items, 'new', nullif(btrim(p_note), ''), a.id, v_name, now());

  insert into public.cs_group_request_log (fingerprint, before, after, by_id, by_name)
  values (v_fp, null, jsonb_build_object('created', true, 'items', v_items, 'note', p_note), a.id, v_name);
  return jsonb_build_object('fingerprint', v_fp);
end;
$function$;
