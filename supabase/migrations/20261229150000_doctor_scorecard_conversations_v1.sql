-- The doctors' ranking on the salary statement counts the conversation evaluation (25) in place of total sales.
CREATE OR REPLACE FUNCTION public.get_payroll_doctor_scorecard_v1(p_month_cycle text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  v_start date; v_end date; v_rows jsonb;
begin
  if coalesce(trim(p_month_cycle), '') !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    raise exception 'invalid_doctor_scorecard_cycle' using errcode = '22023';
  end if;
  if public.dawaa_current_staff_account_id_strict() is null
     or not public.dawaa_current_actor_can(array['manage_payroll']) then
    raise exception 'not_authorized_for_doctor_scorecard' using errcode = '42501';
  end if;
  select b.cycle_start, b.cycle_end into v_start, v_end
  from public.dawaa_pay_cycle_bounds_v1(to_date(p_month_cycle || '-15', 'YYYY-MM-DD')) b;

  with doctors as (
    select s.id, s.name, s.branch
    from public.staff s
    where (exists (select 1 from public.evaluation_cycle_approvals_v1 e
                  where e.staff_id = s.id and e.month_cycle = p_month_cycle and e.family = 'doctor')
       or (lower(trim(coalesce(s.role, ''))) in ('صيدلاني', 'pharmacist', 'صيدلي', 'مدير فرع', 'branch_manager')
           and exists (select 1 from public.dr_wael_payroll_preview_cache_v1 c where c.staff_id = s.id and c.month_cycle = p_month_cycle))
    ) and not exists (select 1 from public.payroll_staff_exclusions_v1 x where x.staff_id = s.id and (x.month_cycle is null or x.month_cycle = p_month_cycle))
  ), identities as (
    select distinct d.id staff_id, public.normalize_cs_identity_name(x.identity_name) norm
    from doctors d
    cross join lateral (
      select d.name identity_name
      union all
      select a.alias_name from public.staff_identity_aliases a where a.staff_id = d.id and coalesce(a.active, true)
    ) x
    where nullif(btrim(coalesce(x.identity_name, '')), '') is not null
  ), sales as (
    select i.staff_id,
      sum(coalesce(nullif(si.net_total,0), nullif(si.net_amount,0), nullif(si.discounted_amount,0), nullif(si.total_amount,0), nullif(si.amount,0), 0))::numeric total,
      count(*)::bigint invoices
    from public.dawaa_sales_invoices_dashboard_v1 si
    join identities i on i.norm = public.normalize_cs_identity_name(coalesce(nullif(btrim(si.seller_name),''), nullif(btrim(si.staff_name),''), nullif(btrim(si.normalized_seller_name),'')))
    where si.invoice_date >= v_start::timestamp and si.invoice_date < (v_end + 1)::timestamp
    group by i.staff_id
  ), followups as (
    select l.staff_id, count(*) n from public.doctor_followup_request_log_v1 l
    where l.request_day between v_start and v_end group by l.staff_id
  ), requests as (
    select l.staff_id, count(*) n from public.customer_request_group_log_v1 l
    where l.request_day between v_start and v_end and l.staff_id is not null group by l.staff_id
  ), lists as (
    select d.id staff_id, coalesce(sum(l.units), 0) units, coalesce(sum(l.units * l.rate), 0) incentive, count(distinct coalesce(l.medicine_id, l.product_code)) items
    from doctors d
    left join lateral public.payroll_list_lines_for_staff_v1(d.id::text, p_month_cycle) l on true
    group by d.id
  ), presence as (
    select a.staff_id,
      count(*) filter (where a.first_in is not null or a.last_out is not null) worked_days,
      coalesce(sum(a.late_minutes) filter (where a.first_in is not null), 0) late_minutes,
      count(*) filter (where coalesce(a.late_minutes, 0) > 0 and a.first_in is not null) late_days,
      coalesce(sum(a.early_leave_minutes) filter (where a.last_out is not null), 0) early_minutes,
      count(*) filter (where coalesce(a.resolution_status, '') like '%absence%' and a.first_in is null) absence_days,
      count(*) filter (where (a.first_in is null) <> (a.last_out is null)) missing_punch_days,
      round(coalesce(sum(a.candidate_hours) filter (where coalesce(a.candidate_hours, 0) > 0), 0), 2) hours
    from public.attendance_daily_summary a
    join doctors d on d.id = a.staff_id
    where a.attendance_date between v_start and v_end
    group by a.staff_id
  ), chats as (
    -- The month's average of the doctor's evaluated conversations, as the incentive was worked out on it.
    select d.id staff_id, coalesce(
      (select (b.breakdown->>'chat_score')::numeric from public.payroll_incentive_breakdowns_v1 b
        where b.staff_id = d.id and b.month_cycle = p_month_cycle and jsonb_typeof(b.breakdown->'chat_score') = 'number'),
      (select (x->>'value')::numeric
        from public.evaluation_cycle_approvals_v1 e
        cross join lateral jsonb_array_elements(case when jsonb_typeof(e.axes) = 'array' then e.axes else '[]'::jsonb end) x
        where e.staff_id = d.id and e.month_cycle = p_month_cycle and e.family = 'doctor'
          and x->>'key' = 'conversation_quality' and jsonb_typeof(x->'value') = 'number'
        limit 1)) score
    from doctors d
  ), base as (
    select d.id, d.name, d.branch,
      round(coalesce(s.total, 0), 2) sales_total, coalesce(s.invoices, 0) invoices,
      case when coalesce(s.invoices, 0) > 0 then round(s.total / s.invoices, 2) else 0 end avg_invoice,
      coalesce(f.n, 0) followups, coalesce(r.n, 0) customer_requests, round(c.score, 1) chat_score,
      round(coalesce(li.units, 0), 1) list_units, round(coalesce(li.incentive, 0), 2) list_incentive, coalesce(li.items, 0) list_items,
      coalesce(p.worked_days, 0) worked_days, coalesce(p.late_minutes, 0) late_minutes, coalesce(p.late_days, 0) late_days,
      coalesce(p.early_minutes, 0) early_minutes, coalesce(p.absence_days, 0) absence_days, coalesce(p.missing_punch_days, 0) missing_punch_days,
      coalesce(p.hours, 0) hours
    from doctors d
    left join sales s on s.staff_id = d.id
    left join followups f on f.staff_id = d.id
    left join requests r on r.staff_id = d.id
    left join chats c on c.staff_id = d.id
    left join lists li on li.staff_id = d.id
    left join presence p on p.staff_id = d.id
    where coalesce(s.invoices, 0) > 0 or coalesce(p.hours, 0) > 0 or coalesce(f.n, 0) > 0 or coalesce(r.n, 0) > 0
  ), branch_sales as (
    select coalesce(nullif(btrim(si.branch_name),''), nullif(btrim(si.branch),'')) branch,
      sum(coalesce(nullif(si.net_total,0), nullif(si.net_amount,0), nullif(si.discounted_amount,0), nullif(si.total_amount,0), nullif(si.amount,0), 0))::numeric total
    from public.dawaa_sales_invoices_dashboard_v1 si
    where si.invoice_date >= v_start::timestamp and si.invoice_date < (v_end + 1)::timestamp
    group by 1
  ), branch_targets as (
    select t.branch_name branch, max(t.target_amount)::numeric target from public.branch_sales_targets t where coalesce(t.active, true) group by 1
  ), branch_logs as (
    select d.branch, sum(coalesce(f.n,0)) followups, sum(coalesce(r.n,0)) requests
    from doctors d left join followups f on f.staff_id = d.id left join requests r on r.staff_id = d.id group by d.branch
  ), scored as (
    select b.*,
      -- Conversations count by their own score out of 100; not evaluated, their weight goes to the other items.
      round((
        35 * coalesce(b.followups / nullif(max(b.followups) over w, 0)::numeric, 0)
        + 25 * least(coalesce(b.chat_score, 0), 100) / 100
        + 15 * coalesce(b.customer_requests / nullif(max(b.customer_requests) over w, 0)::numeric, 0)
        + 15 * coalesce(b.avg_invoice / nullif(max(b.avg_invoice) over w, 0), 0)
        + 10 * coalesce(b.list_units / nullif(max(b.list_units) over w, 0), 0)
      ) * case when b.chat_score is null then 100.0 / 75 else 1 end, 1) score,
      count(*) over w branch_size,
      round(coalesce(bs.total, 0), 2) branch_sales_total, coalesce(bt.target, 0) branch_target,
      case when coalesce(bt.target, 0) > 0 then round(100 * coalesce(bs.total, 0) / bt.target, 1) else null end branch_target_pct,
      case when coalesce(bs.total, 0) > 0 then round(100 * b.sales_total / bs.total, 1) else 0 end sales_share_pct,
      coalesce(bl.followups, 0) branch_followups, coalesce(bl.requests, 0) branch_requests,
      rank() over (partition by b.branch order by b.sales_total desc) sales_rank,
      rank() over (partition by b.branch order by b.avg_invoice desc) avg_invoice_rank,
      rank() over (partition by b.branch order by b.followups desc) followups_rank,
      rank() over (partition by b.branch order by b.customer_requests desc) requests_rank,
      rank() over (partition by b.branch order by b.list_units desc) list_rank,
      rank() over (partition by b.branch order by b.late_minutes asc) punctuality_rank
    from base b
    left join branch_sales bs on bs.branch = b.branch
    left join branch_targets bt on bt.branch = b.branch
    left join branch_logs bl on bl.branch = b.branch
    window w as (partition by b.branch)
  )
  select coalesce(jsonb_agg((to_jsonb(x) - 'rnk') || jsonb_build_object('rank_in_branch', x.rnk) order by x.branch, x.rnk), '[]'::jsonb)
  into v_rows
  from (select sc.*, rank() over (partition by sc.branch order by sc.score desc) rnk from scored sc) x;

  return jsonb_build_object(
    'schema', 'payroll_doctor_scorecard_v1', 'month_cycle', p_month_cycle, 'cycle_start', v_start, 'cycle_end', v_end,
    'weights', jsonb_build_object('followups', 35, 'conversations', 25, 'customer_requests', 15, 'avg_invoice', 15, 'list_units', 10),
    'rows', v_rows, 'generated_at', now()
  );
end;
$function$;
