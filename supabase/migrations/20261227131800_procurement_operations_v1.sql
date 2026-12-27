-- Delegated operations require the read assignment as well. Do not grant void, payment, cash recovery, delete or import commands.
create or replace function public.procurement_operator_v1()
returns uuid language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare a uuid := public.dawaa_current_staff_account_id_strict();
begin
  if a is not null and exists (
    select 1 from public.staff_accounts s
    join public.staff_permission_overrides o on o.staff_account_id=s.id
    where s.id=a and s.active and s.can_login and coalesce(s.is_active,true)
      and coalesce(s.status,'active')='active'
      and o.permission_key='manage_procurement_operations' and o.allowed
      and exists (select 1 from public.staff_permission_overrides v where v.staff_account_id=a and v.permission_key='view_procurement_workspace' and v.allowed)
      and public.get_user_permissions(a)->>'manage_procurement_operations'='true'
      and public.get_user_permissions(a)->>'view_procurement_workspace'='true'
  ) then return a; end if;
  return public.purchase_review_actor_v1();
end $$;
revoke all on function public.procurement_operator_v1() from public,anon,authenticated;

do $migration$
declare sig text; definition text; old_guard text := 'public.purchase_review_actor_v1()';
  new_guard text := 'public.procurement_reader_v1()';
begin
  foreach sig in array array[
    'public.list_inventory_expiry_recovery_v1(text,date)',
    'public.list_inventory_request_fulfillment_v1(text)',
    'public.list_inventory_supplier_orders_v1(text)',
    'public.search_inventory_request_products_v1(text)'
  ] loop
    select pg_get_functiondef(p.oid) into strict definition from pg_proc p
      where p.oid=sig::regprocedure and p.prosecdef;
    if strpos(definition,new_guard)>0 and strpos(definition,old_guard)=0 then continue; end if;
    if array_length(string_to_array(definition,old_guard),1) is distinct from 2 then
      raise exception 'Unexpected guard in %',sig;
    end if;
    execute replace(definition,old_guard,new_guard);
  end loop;
end $migration$;

do $migration$
declare sig text; definition text; old_guard text := 'public.purchase_review_actor_v1()';
  new_guard text := 'public.procurement_operator_v1()';
begin
  foreach sig in array array[
    'public.confirm_inventory_supplier_receipt_v1(uuid,text,text,integer,numeric,text)',
    'public.record_inventory_request_fulfillment_v1(text,integer,jsonb,text,numeric,text,text,uuid)',
    'public.record_inventory_supplier_order_v1(text,text,date,text,jsonb,date)',
    'public.review_inventory_expiry_formal_v1(uuid,jsonb,numeric,text,text)',
    'public.review_inventory_expiry_return_v1(text,text,integer,jsonb,text,numeric,text,text)'
  ] loop
    select pg_get_functiondef(p.oid) into strict definition from pg_proc p
      where p.oid=sig::regprocedure and p.prosecdef;
    if strpos(definition,new_guard)>0 and strpos(definition,old_guard)=0 then continue; end if;
    if array_length(string_to_array(definition,old_guard),1) is distinct from 2 then
      raise exception 'Unexpected guard in %',sig;
    end if;
    execute replace(definition,old_guard,new_guard);
  end loop;
end $migration$;

notify pgrst,'reload schema';
