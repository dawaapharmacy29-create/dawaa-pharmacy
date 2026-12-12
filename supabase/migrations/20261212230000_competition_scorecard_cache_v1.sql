-- «أداء ومنافسة الدكاترة» waits on get_doctor_competition_scorecard_facts_v1: 8.8 s on average, 15 s at worst
-- (the anon statement timeout). Its answer is the same for every reader except three attendance figures, so
-- one full answer is kept per range and those figures are hidden on the way out for readers who may not see
-- attendance, as before. The background job refreshes the running cycle's answer when it is 15 minutes old;
-- a reader recomputes only when it is 30 minutes old or a newer sales file is saved.

-- The former body, under a new name, always computing the full answer. Not callable from the app.
CREATE OR REPLACE FUNCTION public.dawaa_scorecard_facts_compute_v1(p_start date, p_end date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  v_list jsonb;
  v_followups jsonb;
  v_requests jsonb;
  v_attendance jsonb := null;
  -- Always the full answer; get_doctor_competition_scorecard_facts_v1 hides what the reader may not see.
  v_full_attendance boolean := true;
begin
  if p_start is null or p_end is null or p_end < p_start or p_end - p_start > 100 then
    raise exception 'scorecard_invalid_range' using errcode = '22023';
  end if;

  -- List and stagnant lines: units, their share of the line's value, and the incentive.
  select coalesce(jsonb_agg(jsonb_build_object(
           'staff_id', x.seller_id, 'branch', x.branch,
           'list_units', x.list_units, 'list_value', x.list_value, 'list_incentive', x.list_incentive,
           'list_products', x.list_products,
           'stagnant_units', x.stagnant_units, 'stagnant_value', x.stagnant_value,
           'stagnant_incentive', x.stagnant_incentive)), '[]'::jsonb)
    into v_list
  from (
    select l.seller_id, l.branch,
           round(coalesce(sum(l.units) filter (where l.kind = 'list'), 0), 2) as list_units,
           round(coalesce(sum(i.line_value) filter (where l.kind = 'list'), 0), 2) as list_value,
           round(coalesce(sum(l.units * l.rate) filter (where l.kind = 'list'), 0), 2) as list_incentive,
           count(distinct l.product_code) filter (where l.kind = 'list') as list_products,
           round(coalesce(sum(l.units) filter (where l.kind = 'stagnant'), 0), 2) as stagnant_units,
           round(coalesce(sum(i.line_value) filter (where l.kind = 'stagnant'), 0), 2) as stagnant_value,
           round(coalesce(sum(l.units * l.rate) filter (where l.kind = 'stagnant'), 0), 2) as stagnant_incentive
    from public.get_list_incentive_invoice_lines_v1(p_start, p_end, null) l
    left join lateral (
      -- unit_price holds the LINE amount (it sums to the invoice total). The line's value is that amount
      -- less any returned part; it no longer follows l.units, which counts a strip as a share of a box.
      select x.unit_price * greatest(0, 1 - coalesce(case when x.raw_data->>'returned' ~ '^[0-9]+([.][0-9]+)?$'
               then (x.raw_data->>'returned')::numeric end, 0) / nullif(x.quantity, 0)) as line_value
      from public.sales_invoice_items_v21 x
      where x.invoice_id::text = l.invoice_id
        and x.line_no = l.line_no
        and btrim(x.product_code) = l.product_code
      order by x.updated_at desc nulls last
      limit 1
    ) i on true
    where l.attribution = 'eligible'
    group by l.seller_id, l.branch
  ) x;

  -- Follow-up requests, credited to the branch the doctor worked in that day.
  with logd as (
    select l.staff_id, l.request_day, btrim(s.branch) as home, count(*) as requests
    from public.doctor_followup_request_log_v1 l
    join public.staff s on s.id = l.staff_id
    where l.request_day between p_start and p_end
    group by 1, 2, 3
  ), sold as (
    select distinct on (v.staff_id, v.sale_date) v.staff_id, v.sale_date, btrim(v.branch) as branch
    from public.dawaa_sales_invoices_dashboard_v1 v
    where v.sale_date between p_start and p_end
      and nullif(v.staff_id, '') is not null
      and public.dawaa_customer_request_branch_key(v.branch) in ('shokry', 'elshamy')
    group by v.staff_id, v.sale_date, v.branch
    order by v.staff_id, v.sale_date, count(*) desc
  ), att as (
    select distinct on (a.staff_id, a.attendance_date) a.staff_id, a.attendance_date, btrim(a.branch) as branch
    from public.attendance_daily_summary a
    where a.attendance_date between p_start and p_end
      and public.dawaa_customer_request_branch_key(a.branch) in ('shokry', 'elshamy')
      and coalesce(a.resolution_status, '') not in ('off_day', 'approved_time_off', 'employment_ended', 'absence_review')
    order by a.staff_id, a.attendance_date, a.first_in nulls last
  )
  select coalesce(jsonb_agg(jsonb_build_object('staff_id', f.staff_id, 'branch', f.branch, 'requests', f.requests,
           'days', f.days)), '[]'::jsonb)
    into v_followups
  from (
    select l.staff_id::text as staff_id, coalesce(sold.branch, att.branch, l.home) as branch,
           sum(l.requests)::int as requests, count(distinct l.request_day)::int as days
    from logd l
    left join sold on sold.staff_id = l.staff_id::text and sold.sale_date = l.request_day
    left join att on att.staff_id = l.staff_id and att.attendance_date = l.request_day
    group by 1, 2
  ) f;

  -- Customer requests, credited to the doctor who recorded them: the app's requests plus the WhatsApp
  -- group requests (and those typed in the customer service page) that are not already in the app for
  -- the same customer on the same day (owner decision 2026-11-15, same rule as the monthly evaluation).
  with app as (
    select coalesce(nullif(r.source_recorded_staff_id::text, ''), nullif(r.created_by::text, '')) as staff_id,
           btrim(r.branch) as branch,
           r.status in ('delivered', 'available') as done,
           (r.created_at at time zone 'Africa/Cairo')::date as day,
           public.dawaa_request_customer_key_v1(r.customer_code, r.customer_phone) as ckey
    from public.customer_requests r
    where r.created_at >= (p_start::timestamp at time zone 'Africa/Cairo')
      and r.created_at < ((p_end + 1)::timestamp at time zone 'Africa/Cairo')
      and coalesce(r.status, '') <> 'cancelled'
  ), grp as (
    select k.*, row_number() over (partition by k.day, k.ckey order by k.sent_at, k.fingerprint) as rn
    from (
      select g.staff_id::text as staff_id, btrim(g.branch) as branch,
             coalesce(g.status, '') in ('available', 'notified', 'delivered') as done,
             g.request_day as day, g.sent_at, g.fingerprint,
             public.dawaa_request_customer_key_v1(g.customer_code, g.customer_phone) as ckey
      from public.customer_request_group_log_v1 g
      where g.request_day between p_start and p_end
        and coalesce(g.status, '') <> 'cancelled'
    ) k
    where k.ckey <> ''
  ), credited as (
    select a.staff_id, a.branch, a.done from app a
    union all
    select g.staff_id, g.branch, g.done from grp g
    where g.rn = 1 and not exists (select 1 from app a where a.day = g.day and a.ckey = g.ckey)
  )
  select coalesce(jsonb_agg(jsonb_build_object('staff_id', q.staff_id, 'branch', q.branch, 'requests', q.requests,
           'fulfilled', q.fulfilled)), '[]'::jsonb)
    into v_requests
  from (
    select c.staff_id, c.branch, count(*)::int as requests, count(*) filter (where c.done)::int as fulfilled
    from credited c
    group by 1, 2
  ) q
  where q.staff_id is not null;

  -- Attendance commitment. Everyone gets the day counts the score is made of, so the ranking is the
  -- same for every viewer; minutes late, on-time days and days under review stay with people allowed
  -- to see attendance.
  begin
    select coalesce(jsonb_agg(jsonb_build_object(
             'staff_id', a.staff_id, 'shift_days', a.shift_days,
             'on_time_days', case when v_full_attendance then a.on_time_days end,
             'late_days', a.late_days, 'late_minutes', case when v_full_attendance then a.late_minutes end,
             'early_leave_days', a.early_leave_days, 'absence_days', a.absence_days,
             'under_review_days', case when v_full_attendance then a.under_review_days end)), '[]'::jsonb)
      into v_attendance
    from (
      select s.staff_id::text as staff_id,
             count(*) filter (where s.worked)::int as shift_days,
             count(*) filter (where s.worked and coalesce(s.late_minutes, 0) <= 15
               and s.resolution_status <> 'early_leave_review')::int as on_time_days,
             count(*) filter (where s.worked and coalesce(s.late_minutes, 0) > 15)::int as late_days,
             coalesce(sum(s.late_minutes) filter (where s.worked and coalesce(s.late_minutes, 0) > 15), 0)::int as late_minutes,
             count(*) filter (where s.worked and s.resolution_status = 'early_leave_review')::int as early_leave_days,
             count(*) filter (where s.status = 'approved' and s.resolution_status = 'absence_review')::int as absence_days,
             count(*) filter (where s.status = 'pending_review')::int as under_review_days
      from (
        select a.staff_id, a.status, coalesce(a.resolution_status, '') as resolution_status, a.late_minutes,
               (a.status = 'approved'
                 and coalesce(a.resolution_status, '') not in ('off_day', 'approved_time_off', 'employment_ended', 'absence_review', 'flexible_no_activity')) as worked
        from public.attendance_daily_summary a
        where a.attendance_date between p_start and p_end
      ) s
      group by s.staff_id
    ) a;
  end;

  return jsonb_build_object('list', v_list, 'followups', v_followups, 'requests', v_requests,
    'attendance', v_attendance);
end;
$function$;
revoke all on function public.dawaa_scorecard_facts_compute_v1(date, date) from public, anon, authenticated;

create table if not exists public.competition_scorecard_cache_v1 (
  p_start date not null,
  p_end date not null,
  computed_at timestamptz not null default now(),
  facts jsonb not null,
  primary key (p_start, p_end)
);
alter table public.competition_scorecard_cache_v1 enable row level security;
revoke all on public.competition_scorecard_cache_v1 from anon, authenticated;

create or replace function public.dawaa_scorecard_facts_fill_v1(p_start date, p_end date, p_max_age interval)
 returns jsonb
 language plpgsql
 volatile security definer
 set search_path to 'public', 'pg_catalog'
as $function$
#variable_conflict use_column
declare
  v_facts jsonb;
begin
  select c.facts into v_facts
  from public.competition_scorecard_cache_v1 c
  where c.p_start = $1 and c.p_end = $2
    and c.computed_at > now() - p_max_age
    and c.computed_at > coalesce((select max(s.created_at) from public.sales_invoices s), '-infinity');
  if v_facts is null then
    v_facts := public.dawaa_scorecard_facts_compute_v1(p_start, p_end);
    insert into public.competition_scorecard_cache_v1(p_start, p_end, computed_at, facts)
    values (p_start, p_end, now(), v_facts)
    on conflict on constraint competition_scorecard_cache_v1_pkey do update set computed_at = excluded.computed_at, facts = excluded.facts;
    delete from public.competition_scorecard_cache_v1 where computed_at < now() - interval '2 days';
  end if;
  return v_facts;
end;
$function$;
revoke all on function public.dawaa_scorecard_facts_fill_v1(date, date, interval) from public, anon, authenticated;

create or replace function public.get_doctor_competition_scorecard_facts_v1(p_start date, p_end date)
 returns jsonb
 language plpgsql
 volatile security definer
 set search_path to 'public', 'pg_catalog'
as $function$
declare
  v_full_attendance boolean := coalesce(public.dawaa_current_actor_can(array['view_attendance_leaves', 'view_schedule', 'manage_payroll']), false);
  v_facts jsonb;
begin
  if public.dawaa_current_staff_account_id_strict() is null then
    raise exception 'scorecard_not_authorized' using errcode = '42501';
  end if;
  if p_start is null or p_end is null or p_end < p_start or p_end - p_start > 100 then
    raise exception 'scorecard_invalid_range' using errcode = '22023';
  end if;
  v_facts := public.dawaa_scorecard_facts_fill_v1(p_start, p_end, interval '30 minutes');
  if not v_full_attendance then
    v_facts := jsonb_set(v_facts, '{attendance}', (
      select coalesce(jsonb_agg(e || '{"on_time_days": null, "late_minutes": null, "under_review_days": null}'::jsonb), '[]'::jsonb)
      from jsonb_array_elements(coalesce(v_facts->'attendance', '[]'::jsonb)) e));
  end if;
  return v_facts;
end;
$function$;
grant execute on function public.get_doctor_competition_scorecard_facts_v1(date, date) to anon, authenticated, service_role;

-- The job also refreshes the running cycle's scorecard (cycle start to the competition anchor).
create or replace function public.dawaa_warm_competition_caches_v1()
 returns void
 language plpgsql
 volatile security definer
 set search_path to 'public', 'pg_catalog'
as $function$
declare
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  v_cycle date;
  v_anchor date;
  v_ignored jsonb;
begin
  v_cycle := case when extract(day from v_today) >= 26
                  then date_trunc('month', v_today)::date + 25
                  else (date_trunc('month', v_today) - interval '1 month')::date + 25 end;
  v_anchor := case when v_today - 1 < v_cycle then v_today else v_today - 1 end;
  v_ignored := public.dawaa_competition_incentives_fill_v1(v_cycle, v_today, '', interval '45 minutes');
  if v_today - 1 >= v_cycle then
    v_ignored := public.dawaa_competition_incentives_fill_v1(v_cycle, v_today - 1, '', interval '45 minutes');
  end if;
  v_ignored := public.dawaa_design_pack_fill_v1((v_cycle - interval '1 month')::date, v_anchor, null, interval '45 minutes');
  v_ignored := public.dawaa_scorecard_facts_fill_v1(v_cycle, v_anchor, interval '15 minutes');
end;
$function$;
revoke all on function public.dawaa_warm_competition_caches_v1() from public, anon, authenticated;
