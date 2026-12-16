-- Conversation item of the doctors' monthly evaluation (owner 2026-12-16). From the cycle that opened
-- 2026-11-26 it reads every WhatsApp conversation the doctor handled himself, not the weekly sample: the
-- sample is drawn by who made the invoice, and in 33 of 56 samples another colleague handled the chat.
-- A human review replaces the automatic score of the same conversation; an automatic score that asks for a
-- clinical review waits (it is counted in "awaiting") until someone reviews it.
create or replace function public.get_evaluation_own_conversation_scores_v1(p_cycle_start date)
returns table (staff_id uuid, reviews integer, human_reviews integer, awaiting integer, average numeric)
language plpgsql
stable security definer
set search_path to 'public', 'pg_catalog'
as $function$
declare
  v_from timestamptz := p_cycle_start::timestamp at time zone 'Africa/Cairo';
  v_to timestamptz := (p_cycle_start + interval '1 month') at time zone 'Africa/Cairo';
begin
  if coalesce(auth.role(), '') <> 'service_role' and not coalesce(public.dawaa_current_actor_can(array['manage_evaluation_rules']), false) then
    raise exception 'conversation_scores_not_authorized' using errcode = '42501';
  end if;
  return query
  with human as materialized (
    -- The latest human review of each conversation per doctor.
    select distinct on (v.staff_id, coalesce(v.whatsapp_review_source_id, v.id))
      v.staff_id as sid, v.whatsapp_review_source_id as source_id, v.final_score as score
    from public.conversation_sales_reviews_official_v1 v
    where v.conversation_date >= v_from and v.conversation_date < v_to
      and v.staff_id is not null and v.final_score is not null
    order by v.staff_id, coalesce(v.whatsapp_review_source_id, v.id), v.reviewed_at desc nulls last
  ), automatic as materialized (
    select c.staff_id as sid, c.final_score as score, coalesce(c.manual_clinical_review_required, false) as waits
    from public.conversation_sales_reviews_canonical_v2 c
    where c.conversation_date >= v_from and c.conversation_date < v_to
      and c.evaluation_kind = 'automatic' and c.staff_id is not null and c.final_score is not null
      and c.superseded_at is null
      and lower(coalesce(c.impact_status, '')) not in ('reversed', 'rejected', 'cancelled')
      and not exists (select 1 from human h where h.sid = c.staff_id and h.source_id = c.whatsapp_review_source_id)
  ), counted as (
    select h.sid, h.score, true as by_human, false as waits from human h
    union all
    select a.sid, a.score, false, a.waits from automatic a
  )
  select k.sid,
    (count(*) filter (where not k.waits))::int,
    (count(*) filter (where k.by_human))::int,
    (count(*) filter (where k.waits))::int,
    round(avg(k.score) filter (where not k.waits), 1)
  from counted k
  group by k.sid;
end;
$function$;

revoke all on function public.get_evaluation_own_conversation_scores_v1(date) from public;
grant execute on function public.get_evaluation_own_conversation_scores_v1(date) to anon, authenticated, service_role;

-- Invoice search by part of a customer's phone or name (WhatsApp import): added live with the owner's
-- approval on 2026-12-16 (built concurrently there); recorded here so a rebuilt database has them too.
create index if not exists idx_sales_invoices_customer_phone_trgm_v1 on public.sales_invoices using gin (customer_phone public.gin_trgm_ops);
create index if not exists idx_sales_invoices_customer_name_trgm_v1 on public.sales_invoices using gin (customer_name public.gin_trgm_ops);
