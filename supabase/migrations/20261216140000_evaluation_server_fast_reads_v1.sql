-- The doctors' evaluation is computed by the doctor-evaluation-v6 edge function with the service key. These two
-- one-call reads refused it (no signed-in staff account), so each computation fell back to about 55 paged requests
-- and, as the cycle grew, hit the 8 s statement timeout or the function's CPU limit: every attempt failed from
-- 2026-12-14 07:06 Cairo. The service role is now accepted; the checks for staff sessions are unchanged.
CREATE OR REPLACE FUNCTION public.get_evaluation_lab_invoices_v1(p_start date, p_end_exclusive date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  -- The evaluation server (service key) reads every branch; staff keep their own scope.
  v_service boolean := coalesce(auth.role(), '') = 'service_role';
  v_scope text := case when coalesce(auth.role(), '') = 'service_role' then 'ALL' else public.dawaa_current_sales_invoice_scope_v1(array['view_dashboard', 'view_sales', 'view_invoice_import',
    'view_all_invoices', 'import_sales_invoices', 'view_quarterly_incentives', 'view_points']) end;
  v_from timestamptz;
  v_to timestamptz;
begin
  if not v_service and (public.dawaa_current_staff_account_id_strict() is null or coalesce(v_scope, 'NONE') = 'NONE') then
    raise exception 'evaluation_lab_invoices_not_authorized' using errcode = '42501';
  end if;
  if p_start is null or p_end_exclusive is null or p_end_exclusive <= p_start or p_end_exclusive - p_start > 62 then
    raise exception 'evaluation_lab_invoices_invalid_range' using errcode = '22023';
  end if;
  -- Cairo wall-clock day boundaries, as the app's cairoDateBoundaryIso.
  v_from := p_start::timestamp at time zone 'Africa/Cairo';
  v_to := p_end_exclusive::timestamp at time zone 'Africa/Cairo';
  -- Column order is the client's contract (EVALUATION_LAB_INVOICE_COLUMNS).
  return coalesce((
    select jsonb_agg(jsonb_build_array(i.id, i.staff_id, i.net_amount, i.total_amount, i.customer_code, i.branch,
                                       i.delivery_staff, i.sale_date, i.invoice_datetime, i.line_items_count, i.discount_amount)
                     order by i.invoice_date, i.id)
    from public.sales_invoices i
    where i.invoice_date >= v_from and i.invoice_date < v_to
      and (v_scope = 'ALL' or i.branch = v_scope)
  ), '[]'::jsonb);
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_evaluation_lab_reviews_v1(p_start date, p_end_exclusive date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
begin
  -- The evaluation server (service key) is allowed; staff need the review permission as before.
  if coalesce(auth.role(), '') <> 'service_role' and (public.dawaa_current_staff_account_id_strict() is null
     or not coalesce(public.dawaa_current_actor_can(array['view_reviews']), false)
     or coalesce((select s.read_mode from public.dawaa_conversation_review_read_scope_v1() s(read_mode, actor_id, actor_staff_id, branch_key) limit 1), '') <> 'all') then
    raise exception 'evaluation_lab_reviews_not_authorized' using errcode = '42501';
  end if;
  if p_start is null or p_end_exclusive is null or p_end_exclusive <= p_start or p_end_exclusive - p_start > 62 then
    raise exception 'evaluation_lab_reviews_invalid_range' using errcode = '22023';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', r.id, 'staff_id', r.staff_id, 'doctor_id', r.doctor_id, 'is_current', r.is_current,
      'superseded_at', r.superseded_at, 'impact_status', r.impact_status, 'evaluation_kind', r.evaluation_kind,
      'automatic_evaluation_version', r.automatic_evaluation_version, 'manager_reviewed_at', r.manager_reviewed_at,
      'manager_reviewed_by', r.manager_reviewed_by, 'conversation_date', r.conversation_date,
      'final_score', r.final_score, 'total_score', r.total_score) order by r.id)
    from public.conversation_sales_reviews_canonical_v2 r
    where r.conversation_date >= (p_start::timestamp at time zone 'Africa/Cairo')
      and r.conversation_date < (p_end_exclusive::timestamp at time zone 'Africa/Cairo')
  ), '[]'::jsonb);
end;
$function$;
