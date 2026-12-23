-- Owner 2026-12-23: د علياء (customer service lead on a pharmacist account) reads the conversation reviews of the
-- doctors in both branches, automatic ones included. Read only: edit, approve and delete stay closed.
-- dawaa_conversation_review_read_scope_v1 is left alone on purpose: whatsapp_customer_cases_v22 and the evaluation
-- lab use it too, and this opens the reviews table only.
-- Both keys must be explicit overrides on the account, so no other pharmacist's scope changes.
create or replace function public.dawaa_is_conversation_review_lead_v1()
returns boolean
language sql
stable
security definer
set search_path to 'public', 'pg_catalog'
as $function$
  select exists (
    select 1
    from public.staff_accounts sa
    where sa.id = public.dawaa_current_staff_account_id_strict()
      and coalesce(sa.active, false)
      and coalesce(sa.can_login, false)
      and lower(trim(coalesce(sa.role, ''))) = 'pharmacist'
      and (
        select count(distinct o.permission_key)
        from public.staff_permission_overrides o
        where o.staff_account_id = sa.id
          and o.allowed
          and o.permission_key in ('add_reviews', 'customer_service_daily_tasks_manage')
      ) = 2
  );
$function$;

revoke all on function public.dawaa_is_conversation_review_lead_v1() from public;
grant execute on function public.dawaa_is_conversation_review_lead_v1() to anon, authenticated;

drop policy if exists conversation_sales_reviews_select_review_lead_v1 on public.conversation_sales_reviews;
create policy conversation_sales_reviews_select_review_lead_v1
on public.conversation_sales_reviews
for select
to anon, authenticated
using (
  is_current = true
  and (select public.dawaa_current_actor_can(array['view_reviews']))
  and (select public.dawaa_is_conversation_review_lead_v1())
);
