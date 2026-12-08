CREATE OR REPLACE FUNCTION public.dawaa_cs_group_requests_reconcile_v1()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  v_n integer := 0;
  v_m integer := 0;
begin
  update public.customer_request_group_log_v1 g
     set bought_at = x.day, bought_net = x.net
  from (
    select g2.fingerprint, (v.invoice_date at time zone 'Africa/Cairo')::date as day,
           round(coalesce(v.net_amount, v.total_amount, 0), 2) as net,
           row_number() over (partition by g2.fingerprint order by v.invoice_date) as rn
    from public.customer_request_group_log_v1 g2
    join public.dawaa_sales_invoices_dashboard_v1 v
      on v.branch = g2.branch and btrim(v.customer_code) = btrim(g2.customer_code)
     and v.invoice_date > g2.sent_at and v.invoice_date < g2.sent_at + interval '7 days'
    where g2.bought_at is null and g2.customer_id is not null and g2.customer_id=public.inventory_request_exact_customer_v1(g2.branch,g2.customer_code,g2.customer_phone)
      and g2.sent_at >= now() - interval '30 days'
  ) x
  where x.rn = 1 and g.fingerprint = x.fingerprint;
  get diagnostics v_n = row_count;

  update public.customer_request_group_log_v1 g
     set followup_outcome = coalesce(q.outcome, q.result),
         followup_reason = q.reason_code,
         followup_note = nullif(btrim(coalesce(q.result_note, '')), ''),
         followup_by = q.by_name,
         followup_at = q.updated_at,
         status = case when g.status in ('new', 'sourcing') then
                    case coalesce(q.outcome, q.result)
                      when 'satisfied' then g.status
                      when 'done_ok' then g.status
                      when 'ordered' then 'notified'
                      when 'branch_notified' then 'notified'
                      when 'will_buy' then 'notified'
                      when 'not_needed' then 'cancelled'
                      when 'wants_item' then 'sourcing'
                      else g.status
                    end
                  else g.status end,
         status_by_name = case when g.status in ('new', 'sourcing')
                                and coalesce(q.outcome, q.result) in ('ordered', 'branch_notified',
                                                                      'will_buy', 'not_needed', 'wants_item')
                               then 'خدمة العملاء: ' || coalesce(q.by_name, '') else g.status_by_name end,
         status_at = case when g.status in ('new', 'sourcing')
                           and coalesce(q.outcome, q.result) in ('ordered', 'branch_notified',
                                                                 'will_buy', 'not_needed', 'wants_item')
                          then now() else g.status_at end
  from (
    select distinct on (coalesce(x.metadata->>'group_followup',case when x.metadata->>'inventory_verified_notification'='true' then x.metadata->>'group_request' end)) coalesce(x.metadata->>'group_followup',case when x.metadata->>'inventory_verified_notification'='true' then x.metadata->>'group_request' end) as fp, x.outcome, x.result,
           x.reason_code, x.result_note, x.updated_at, sa.name as by_name
    from public.customer_service_daily_queue_items x
    left join public.staff_accounts sa on sa.id::text = x.assigned_staff_id
    where (x.metadata ? 'group_followup' or (x.metadata->>'inventory_verified_notification'='true' and x.metadata ? 'group_request')) and x.result is not null
    order by coalesce(x.metadata->>'group_followup',case when x.metadata->>'inventory_verified_notification'='true' then x.metadata->>'group_request' end), x.updated_at desc
  ) q
  where g.fingerprint = q.fp and g.followup_at is distinct from q.updated_at;
  get diagnostics v_m = row_count;
  return v_n + v_m;
end;
$function$;
