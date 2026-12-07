
create or replace function public.void_inventory_request_fulfillment_v1(p_event uuid,p_reason text)
returns jsonb language plpgsql security definer set search_path to 'public','pg_catalog' as $$
declare a uuid:=public.purchase_review_actor_v1(); f text;
begin
 if nullif(btrim(p_reason),'') is null or length(p_reason)>1000 then raise exception 'void_reason_required';end if;
 select fingerprint into f from public.inventory_request_fulfillment_events_v1 where id=p_event and voided_at is null;
 if not found then raise exception 'fulfillment_event_not_active';end if;
 perform 1 from public.customer_request_group_log_v1 where fingerprint=f for update;
 if exists(select 1 from public.inventory_request_group_closures_v1 where fingerprint=f and reopened_at is null) then raise exception 'reopen_verified_group_before_void';end if;
 update public.inventory_request_fulfillment_events_v1 set voided_at=now(),voided_by=a,void_reason=btrim(p_reason) where id=p_event and voided_at is null;
 if not found then raise exception 'fulfillment_event_not_active';end if;
 return jsonb_build_object('saved',true);
end $$;
