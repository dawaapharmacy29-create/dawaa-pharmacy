-- Stage 1 of trimming the integration workload (owner decision, 9/12/2026).
--
-- The database ran out of its Disk IO budget. The integrations ran about 2,100 times a day for an app that a
-- three-person team uses, mostly in the morning:
--   * delivery invoice export: every minute, around the clock (1,440 runs, ~4,200 API calls a day);
--   * Dawaa Bills (Lovable) treasury and collections: every 15 minutes, re-reading the whole ledger each time;
--   * Dawaa Bills riders' trips and stops: every 15 minutes, read by nothing in the app or the database;
--   * rider fingerprint days pushed to the delivery app every 15 minutes, which the owner does not want;
--   * Base44 purchases: every 15 minutes plus an hourly full read, while the purchases the team works on
--     now come from the ePlus Excel upload (purchase_review_*). Stage 1b moves the remaining readers off
--     Base44 and stops this sync; until then it runs twice a day.
--
-- New cadence (Cairo time; pg_cron runs in GMT here, so each job is scheduled at both the winter and the summer
-- UTC hour and acts only in the intended Cairo hour through dawaa_cairo_hour_in_v1):
--   * delivery: a cheap check every 5 minutes that calls the delivery bridge only when an invoice upload left
--     unexported changes (after a 3-minute quiet window), plus a daily run at 09:00 and a «sync now» RPC;
--   * treasury and collections: 02:00 and 14:00;
--   * Base44 purchases (until stage 1b): 02:00 and 14:00;
--   * shift handovers: hourly from 09:00 to 01:00.

-- 0. Cairo-hour guard for cron commands -------------------------------------------------------------------
create or replace function public.dawaa_cairo_hour_in_v1(p_hours integer[])
returns boolean
language sql
stable
set search_path = ''
as $$
  select extract(hour from now() at time zone 'Africa/Cairo')::integer = any (p_hours);
$$;
revoke all on function public.dawaa_cairo_hour_in_v1(integer[]) from public, anon, authenticated;
grant execute on function public.dawaa_cairo_hour_in_v1(integer[]) to service_role;

-- 1. Delivery invoice export: after uploads, at 09:00, and on request ----------------------------------------
-- An upload arrives as many statements; a 3-minute quiet window lets it finish before the whole cycle is sent.
create or replace function public.queue_delivery_invoice_export_v1()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare v_open date := public.delivery_invoice_open_cycle_v1(); v_start date; v_dirty boolean;
begin
  foreach v_start in array array[v_open, (v_open - interval '1 month')::date] loop
    if tg_op = 'INSERT' then
      select exists(select 1 from new_invoices where sale_date >= v_start and sale_date < (v_start + interval '1 month')::date) into v_dirty;
    elsif tg_op = 'DELETE' then
      select exists(select 1 from old_invoices where sale_date >= v_start and sale_date < (v_start + interval '1 month')::date) into v_dirty;
    else
      select exists(select 1 from new_invoices where sale_date >= v_start and sale_date < (v_start + interval '1 month')::date)
          or exists(select 1 from old_invoices where sale_date >= v_start and sale_date < (v_start + interval '1 month')::date)
        into v_dirty;
    end if;
    if v_dirty then
      insert into public.delivery_invoice_export_jobs(period_start) values (v_start)
      on conflict (period_start) do update
        set revision = delivery_invoice_export_jobs.revision + 1, changed_at = now(), due_at = now() + interval '3 minutes';
    end if;
  end loop;
  return null;
end;
$$;

-- Runs every 5 minutes; reads one small table and calls the delivery bridge only when there is work.
create or replace function public.dispatch_delivery_invoice_sync_due_v1()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_open date := public.delivery_invoice_open_cycle_v1();
  v_local timestamp := now() at time zone 'Africa/Cairo';
begin
  -- Daily run: the 1-day catch-up and a fresh riders' snapshot for the owner's morning review.
  if extract(hour from v_local) = 9 and extract(minute from v_local) < 5 then
    perform public.dispatch_delivery_invoice_sync_v1();
    return 'daily';
  end if;
  if exists (
    select 1 from public.delivery_invoice_export_jobs j
    where j.period_start in (v_open, (v_open - interval '1 month')::date)
      and j.revision > j.processed_revision
      and j.due_at <= now()
      and (j.lease_until is null or j.lease_until < now())
  ) then
    perform public.dispatch_delivery_invoice_sync_v1();
    return 'changed';
  end if;
  return 'idle';
end;
$$;
revoke all on function public.dispatch_delivery_invoice_sync_due_v1() from public, anon, authenticated;
grant execute on function public.dispatch_delivery_invoice_sync_due_v1() to service_role;

-- «زامن دلوقتي» on the invoices page: same managers who can read the sync status.
create or replace function public.request_delivery_invoice_sync_now_v1()
returns jsonb
language plpgsql
volatile
security definer
set search_path = 'public', 'pg_catalog'
as $$
declare
  v_open date := public.delivery_invoice_open_cycle_v1();
  j public.delivery_invoice_export_jobs;
begin
  perform public.gm_daily_review_actor_v1();
  select * into j from public.delivery_invoice_export_jobs where period_start = v_open for update;
  if found and j.lease_until is not null and j.lease_until > now() then
    return jsonb_build_object('status', 'running');
  end if;
  if found and j.revision = j.processed_revision and j.last_success_at > now() - interval '2 minutes' then
    return jsonb_build_object('status', 'fresh', 'last_success_at', j.last_success_at);
  end if;
  insert into public.delivery_invoice_export_jobs(period_start) values (v_open)
  on conflict (period_start) do update
    set revision = delivery_invoice_export_jobs.revision + 1, changed_at = now(), due_at = now();
  perform public.dispatch_delivery_invoice_sync_v1();
  return jsonb_build_object('status', 'started');
end;
$$;
revoke all on function public.request_delivery_invoice_sync_now_v1() from public;
grant execute on function public.request_delivery_invoice_sync_now_v1() to anon, authenticated, service_role;

select cron.unschedule(jobid) from cron.job
 where jobname in ('delivery-invoice-auto-match-minute', 'delivery-invoice-sync-due-5min');
select cron.schedule('delivery-invoice-sync-due-5min', '*/5 * * * *',
  'select public.dispatch_delivery_invoice_sync_due_v1();');

-- 2. Dawaa Bills (Lovable): treasury and collections at 02:00 and 14:00 --------------------------------------
select cron.unschedule(jobid) from cron.job where jobname = 'dawaa-base44-accountant-sync';
select cron.schedule('dawaa-base44-accountant-sync', '4 0,1,11,12 * * *', $$
  select case when public.dawaa_cairo_hour_in_v1(array[2, 14]) then net.http_post(
    url := 'https://jkjqeqkshllustwlzzbf.supabase.co/functions/v1/base44-accountant-sync',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body := '{}'::jsonb
  ) end;
$$);

select cron.unschedule(jobid) from cron.job where jobname = 'dawaa-base44-bills-ops-sync';
select cron.schedule('dawaa-base44-bills-ops-sync', '11 0,1,11,12 * * *', $$
  select case when public.dawaa_cairo_hour_in_v1(array[2, 14]) then net.http_post(
    url := 'https://jkjqeqkshllustwlzzbf.supabase.co/functions/v1/base44-bills-ops-sync',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body := '{}'::jsonb
  ) end;
$$);

-- 3. Riders' trips and stops from Dawaa Bills: removed ------------------------------------------------------
-- Nothing reads them. The signature stays so the deployed edge function keeps working until it is redeployed
-- without the trips; any trips or stops it still sends are ignored.
create or replace function public.import_base44_bills_ops_v1(p_batches jsonb, p_trips jsonb, p_stops jsonb)
returns jsonb
language plpgsql
security definer
set search_path = 'public', 'pg_catalog'
as $$
declare
  v_batches integer := 0;
begin
  if jsonb_typeof(p_batches) is distinct from 'array' then
    raise exception 'records_must_be_array';
  end if;

  -- An empty answer never wipes the ledger.
  if jsonb_array_length(p_batches) > 0 then
    insert into public.bills_collection_batches as b (base44_id, sequence, action, actor_name, recorded_at, events, synced_at)
    select r->>'id', (r->>'sequence')::integer, r->>'action', r->>'actor_name', nullif(r->>'recorded_at', '')::timestamptz,
           coalesce(nullif(r->>'events_json', '')::jsonb, '[]'::jsonb), now()
    from jsonb_array_elements(p_batches) r
    where r->>'id' is not null and r->>'sequence' ~ '^[0-9]+$' and not coalesce((r->>'is_sample')::boolean, false)
    on conflict (base44_id) do update set sequence = excluded.sequence, action = excluded.action,
      actor_name = excluded.actor_name, recorded_at = excluded.recorded_at, events = excluded.events, synced_at = now();
    get diagnostics v_batches = row_count;
    delete from public.bills_collection_batches b
     where not exists (select 1 from jsonb_array_elements(p_batches) r
                        where r->>'id' = b.base44_id and not coalesce((r->>'is_sample')::boolean, false));
  end if;

  return jsonb_build_object('batches', v_batches);
end;
$$;
revoke all on function public.import_base44_bills_ops_v1(jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.import_base44_bills_ops_v1(jsonb, jsonb, jsonb) to service_role;

drop table if exists public.bills_trip_stops;
drop table if exists public.bills_trips;

-- 4. Rider fingerprint days to the delivery app: stopped ----------------------------------------------------
-- The delivery app is used only for the two-way orders/errands matching.
select cron.unschedule(jobid) from cron.job where jobname = 'push-rider-fingerprint-days-15min';
drop function if exists public.push_rider_fingerprint_days_v1();

-- 5. Base44 purchases: twice a day until stage 1b retires it ------------------------------------------------
select cron.unschedule(jobid) from cron.job
 where jobname in ('dawaa-base44-purchase-invoice-sync', 'dawaa-base44-purchase-invoice-full-sync',
                   'dawaa-promote-matched-purchase-invoices');
select cron.schedule('dawaa-base44-purchase-invoice-full-sync', '27 0,1,11,12 * * *', $$
  select case when public.dawaa_cairo_hour_in_v1(array[2, 14]) then net.http_post(
    url := 'https://jkjqeqkshllustwlzzbf.supabase.co/functions/v1/base44-purchase-invoice-sync',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body := '{"full": true}'::jsonb
  ) end;
$$);
select cron.schedule('dawaa-promote-matched-purchase-invoices', '50 0,1,11,12 * * *', $$
  select case when public.dawaa_cairo_hour_in_v1(array[2, 14]) then public.promote_matched_purchase_invoices_v1() end;
$$);

-- 6. Shift handovers: hourly from 09:00 to 01:00 ------------------------------------------------------------
select cron.unschedule(jobid) from cron.job where jobname = 'dawaa-base44-shift-delivery-sync';
select cron.schedule('dawaa-base44-shift-delivery-sync', '8 * * * *', $$
  select case when public.dawaa_cairo_hour_in_v1(array[9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 0, 1])
    then net.http_post(
      url := 'https://jkjqeqkshllustwlzzbf.supabase.co/functions/v1/base44-shift-delivery-sync',
      headers := '{"Content-Type": "application/json"}'::jsonb,
      body := '{}'::jsonb
    ) end;
$$);

-- 7. Sync alerts: the Base44 purchases stream no longer runs every 15 minutes -------------------------------
-- Its 25-minute threshold would raise a false critical alert all day. Customer orders and biometrics keep
-- their rules; the evaluator runs every 15 minutes instead of every 5.
create or replace function public.evaluate_integration_sync_alerts_v1()
returns jsonb
language plpgsql
security definer
set search_path = 'public', 'pg_catalog'
as $$
declare
  v_now timestamptz := now();
  v_customer_last timestamptz;
  v_bio_last timestamptz;
  v_customer_pending int := 0;
  v_customer_failed int := 0;
  v_minutes numeric;
  v_opened int := 0;
  v_status text;
begin
  select greatest(
      max(cr.source_last_seen_at),
      (select max(i.received_at) from public.customer_request_sync_inbox i where i.source_system='dawaawael' and i.source_entity='CustomerOrder'),
      (select max(i.processed_at) from public.customer_request_sync_inbox i where i.source_system='dawaawael' and i.source_entity='CustomerOrder')
    ),
    (select count(*)::int from public.customer_request_sync_inbox i where i.source_system='dawaawael' and i.source_entity='CustomerOrder' and i.processing_status in ('received','pending','processing')),
    (select count(*)::int from public.customer_request_sync_inbox i where i.source_system='dawaawael' and i.source_entity='CustomerOrder' and i.processing_status in ('conflict','rejected','failed'))
  into v_customer_last,v_customer_pending,v_customer_failed
  from public.customer_requests cr
  where cr.source_system='dawaawael' and cr.source_entity='CustomerOrder';

  select max(coalesce(last_success_at,last_seen_at,last_request_at))
  into v_bio_last
  from public.biometric_api_clients
  where active=true
    and provider in ('zk_shami_direct_bridge','zk_shokry_direct_bridge');

  v_minutes := case when v_customer_last is null then null else extract(epoch from(v_now-v_customer_last))/60 end;
  v_status := case
    when v_customer_failed>0 then 'delayed'
    when v_customer_pending>0 and v_minutes is null then 'delayed'
    when v_customer_pending>0 and v_minutes>60 then 'offline'
    when v_customer_pending>0 and v_minutes>20 then 'delayed'
    else 'healthy' end;

  if v_status in ('delayed','offline') then
    insert into public.sync_health_alerts(detected_at,sync_name,last_activity_at,minutes_stale,resolved,severity,details)
    values(v_now,'customer_orders',v_customer_last,v_minutes,false,
      case when v_status='offline' then 'critical' else 'warning' end,
      jsonb_build_object(
        'status',v_status,'source','dawaawael.CustomerOrder',
        'pending',v_customer_pending,'failed',v_customer_failed,
        'reason',case when v_customer_failed>0 then 'failed_inbox_events' else 'stale_pending_events' end
      ))
    on conflict(sync_name) where resolved=false do update
      set last_activity_at=excluded.last_activity_at,
          minutes_stale=excluded.minutes_stale,
          severity=excluded.severity,
          details=excluded.details;
    v_opened:=v_opened+1;
  else
    update public.sync_health_alerts
    set resolved=true,resolved_at=v_now
    where sync_name='customer_orders' and resolved=false;
  end if;

  update public.sync_health_alerts
  set resolved=true,resolved_at=v_now
  where sync_name='purchase_invoices' and resolved=false;

  v_minutes := case when v_bio_last is null then null else extract(epoch from(v_now-v_bio_last))/60 end;
  v_status := case
    when v_minutes is null then 'unknown'
    when v_minutes<=25 then 'healthy'
    when v_minutes<=60 then 'delayed'
    else 'offline' end;

  if v_status in ('delayed','offline','unknown') then
    insert into public.sync_health_alerts(detected_at,sync_name,last_activity_at,minutes_stale,resolved,severity,details)
    values(v_now,'biometrics',v_bio_last,v_minutes,false,
      case when v_status='offline' or v_status='unknown' then 'critical' else 'warning' end,
      jsonb_build_object(
        'status',v_status,
        'source','zk_direct_bridges',
        'threshold_minutes',25,
        'offline_after_minutes',60
      ))
    on conflict(sync_name) where resolved=false do update
      set last_activity_at=excluded.last_activity_at,
          minutes_stale=excluded.minutes_stale,
          severity=excluded.severity,
          details=excluded.details;
    v_opened:=v_opened+1;
  else
    update public.sync_health_alerts
    set resolved=true,resolved_at=v_now
    where sync_name='biometrics' and resolved=false;
  end if;

  delete from public.sync_health_alerts
  where sync_name='biometrics'
    and resolved=true
    and detected_at<v_now-interval '7 days';

  return jsonb_build_object('checked_at',v_now,'streams_needing_attention',v_opened);
end;
$$;
revoke all on function public.evaluate_integration_sync_alerts_v1() from public, anon, authenticated;
grant execute on function public.evaluate_integration_sync_alerts_v1() to service_role;

select cron.alter_job(jobid, schedule := '1-59/15 * * * *')
  from cron.job where jobname = 'dawaa_integration_sync_alerts_v1';

-- 8. Owner's daily review: freshness that matches the new cadence -------------------------------------------
-- Was «synced in the last hour» for purchases, shifts and delivery. Now: purchases within 13 hours (twice a
-- day), shifts within 9 hours (hourly from 09:00 to 01:00), delivery snapshot fetched today (09:00 run, after
-- uploads, or «sync now»). Everything else is unchanged from the live definition.
create or replace function public.get_gm_daily_review_v1()
returns jsonb
language plpgsql
stable
security definer
set search_path = 'public', 'pg_catalog'
as $function$
declare
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  v_yesterday date := v_today - 1;
  v_cycle_start date;
  v_cycle_end date;
  v_items jsonb := '[]'::jsonb;
  v_detail jsonb;
  v_ok boolean;
  v_n integer;
  v_m integer;
  v_synced timestamptz;
begin
  perform public.gm_daily_review_actor_v1();
  v_cycle_start := case when extract(day from v_today) >= 26
    then make_date(extract(year from v_today)::int, extract(month from v_today)::int, 26)
    else (date_trunc('month', v_today) - interval '1 month')::date + 25 end;
  v_cycle_end := (v_cycle_start + interval '1 month')::date - 1;

  select jsonb_agg(jsonb_build_object('branch', b.k, 'last_day', x.last_day, 'uploaded_at', x.uploaded_at) order by b.k),
         bool_and(coalesce((x.uploaded_at at time zone 'Africa/Cairo')::date >= v_today, false))
    into v_detail, v_ok
  from (values ('shokry', 'فرع شكري'), ('elshamy', 'فرع الشامي')) b(k, name)
  left join lateral (
    select max((si.invoice_date at time zone 'Africa/Cairo')::date) last_day, max(si.created_at) uploaded_at
    from public.sales_invoices si
    where si.branch = b.name and si.invoice_date >= v_today - 10
  ) x on true;
  v_items := v_items || jsonb_build_object('key', 'sales_upload', 'kind', 'auto', 'ok', v_ok, 'detail', v_detail);

  select jsonb_agg(jsonb_build_object('branch', b.k, 'pending', coalesce(x.pending, 0),
           'missing', coalesce(x.missing, 0), 'late', coalesce(x.late, 0)) order by b.k),
         bool_and(coalesce(x.pending, 0) = 0)
    into v_detail, v_ok
  from (values ('shokry'), ('elshamy')) b(k)
  left join lateral (
    select count(*) filter (where a.status = 'pending_review') pending,
           count(*) filter (where a.missing_punch) missing,
           count(*) filter (where coalesce(a.late_minutes, 0) > 15) late
    from public.attendance_daily_summary a
    where a.attendance_date = v_yesterday and public.dawaa_customer_request_branch_key(a.branch) = b.k
  ) x on true;
  v_items := v_items || jsonb_build_object('key', 'attendance', 'kind', 'auto', 'ok', v_ok, 'detail', v_detail,
    'data_day', v_yesterday);

  select jsonb_agg(jsonb_build_object('branch', b.k, 'checks_done', coalesce(x.checks, 0), 'checks_total', 4,
           'issues', coalesce(x.issues, 0)) order by b.k),
         bool_and(coalesce(x.checks, 0) >= 4)
    into v_detail, v_ok
  from (values ('shokry'), ('elshamy')) b(k)
  left join lateral (
    select count(*) filter (where m.item_key in ('cash_reconciliation', 'appearance_cleanliness', 'shelves_fridge', 'stories_upload')) checks,
           count(*) filter (where m.state = 'issue') issues
    from public.branch_manager_agenda_marks m
    where m.branch_key = b.k and m.agenda_day = v_yesterday
  ) x on true;
  v_items := v_items || jsonb_build_object('key', 'managers', 'kind', 'auto', 'ok', v_ok, 'detail', v_detail,
    'data_day', v_yesterday);

  select jsonb_agg(jsonb_build_object('branch', b.k, 'ratings', coalesce(x.n, 0), 'last_day', x.last_day) order by b.k),
         bool_and(coalesce(x.n, 0) > 0)
    into v_detail, v_ok
  from (values ('shokry'), ('elshamy')) b(k)
  left join lateral (
    select count(*) filter (where c.rating_date = v_yesterday) n, max(c.rating_date) last_day
    from public.cleaning_daily_ratings c
    where public.dawaa_customer_request_branch_key(c.branch) = b.k
  ) x on true;
  v_items := v_items || jsonb_build_object('key', 'cleaning', 'kind', 'auto', 'ok', v_ok, 'detail', v_detail,
    'data_day', v_yesterday);

  select jsonb_agg(jsonb_build_object('branch', b.k, 'status', coalesce(case
             when x.status in ('planned', 'counting') and x.due_date < v_today then 'late' else x.status end, 'not_planned'),
           'due_date', x.due_date) order by b.k),
         bool_and(x.status is not null and not (x.status in ('planned', 'counting') and x.due_date < v_today)
                  and x.status <> 'submitted')
    into v_detail, v_ok
  from (values ('shokry'), ('elshamy')) b(k)
  left join lateral (
    select s.status, s.due_date
    from public.inventory_count_sessions s
    where s.count_type = 'weekly_items' and public.dawaa_customer_request_branch_key(s.branch) = b.k
      and s.week_start <= v_today and s.week_start > v_today - 7
    order by s.week_start desc
    limit 1
  ) x on true;
  v_items := v_items || jsonb_build_object('key', 'inventory', 'kind', 'auto', 'ok', coalesce(v_ok, false), 'detail', v_detail);

  select max(l.ran_at) into v_synced from public.base44_sync_run_log l
   where coalesce(l.source, 'purchase_invoices') = 'purchase_invoices' and l.status = 'success';
  select jsonb_agg(jsonb_build_object('branch', b.k, 'pending', coalesce(x.pending, 0), 'value', coalesce(x.value, 0),
           'oldest', x.oldest, 'yesterday', coalesce(x.yesterday, 0)) order by b.k),
         bool_and(coalesce(x.pending, 0) = 0)
    into v_detail, v_ok
  from (values ('shokry', 'فرع شكري'), ('elshamy', 'فرع الشامي')) b(k, name)
  left join lateral (
    select count(*) filter (where p.base44_status = 'انتظار المراجعة' and p.invoice_date < v_today) pending,
           sum(p.total_value) filter (where p.base44_status = 'انتظار المراجعة' and p.invoice_date < v_today) value,
           min(p.invoice_date) filter (where p.base44_status = 'انتظار المراجعة' and p.invoice_date < v_today) oldest,
           count(*) filter (where p.invoice_date = v_yesterday) yesterday
    from public.base44_purchase_invoice_sync p
    where p.branch = b.name and p.invoice_date >= v_today - 45 and p.invoice_date <= v_today
      and (p.base44_missing_at is null or p.synced_at > p.base44_missing_at)
  ) x on true;
  v_items := v_items || jsonb_build_object('key', 'purchases_handover', 'kind', 'external',
    'ok', coalesce(v_ok and v_synced > now() - interval '13 hours', false),
    'detail', jsonb_build_object('branches', v_detail, 'synced_at', v_synced));

  select max(l.ran_at) into v_synced from public.base44_sync_run_log l
   where l.source = 'shift_deliveries' and l.status = 'success';
  select jsonb_agg(jsonb_build_object('branch', b.k,
           'yesterday_done', (select count(distinct h.shift_type) from public.shift_handovers h
                               where h.branch = b.name and h.shift_date = v_yesterday and not h.is_archived),
           'missing', coalesce(m.missing, '[]'::jsonb)) order by b.k),
         bool_and(m.missing is null)
    into v_detail, v_ok
  from (values ('shokry', 'فرع شكري'), ('elshamy', 'فرع الشامي')) b(k, name)
  left join lateral (
    select jsonb_agg(jsonb_build_object('day', s.shift_date, 'shift', s.shift_type, 'due_at', s.due_at,
             'doctors', public.shift_on_duty_doctors_v1(s.branch, s.due_at - interval '2 hours'))
             order by s.due_at) missing
    from public.shift_handover_due_v1(now()) s
    where s.branch = b.name and not s.closed
  ) m on true;
  v_items := v_items || jsonb_build_object('key', 'shifts', 'kind', 'auto',
    'ok', coalesce(v_ok and v_synced > now() - interval '9 hours', false),
    'detail', jsonb_build_object('branches', v_detail, 'synced_at', v_synced), 'data_day', v_yesterday);

  select s.snapshot, s.fetched_at into v_detail, v_synced
  from public.delivery_daily_review_snapshot s where s.id = 1;
  v_ok := v_detail is not null and (v_detail->>'day')::date = v_today
    and not exists (select 1 from jsonb_array_elements(v_detail->'branches') b
                    where coalesce((b->>'pending_errands')::int, 0) > 0 or coalesce((b->>'stuck')::int, 0) > 0);
  v_items := v_items || jsonb_build_object('key', 'delivery', 'kind', 'external',
    'ok', coalesce(v_ok and (v_synced at time zone 'Africa/Cairo')::date = v_today, false),
    'detail', jsonb_build_object('branches', coalesce(v_detail->'branches', '[]'::jsonb), 'synced_at', v_synced,
      'cycle_start', v_detail->'cycle_start',
      'invoice_sync', (select jsonb_build_object('last_success_at', j.last_success_at, 'last_error', j.last_error,
                              'last_result', j.last_result)
                       from public.delivery_invoice_export_jobs j where j.period_start = v_cycle_start)),
    'data_day', v_yesterday);

  select jsonb_agg(jsonb_build_object('branch', b.k, 'state', m.state, 'note', m.note, 'marked_at', m.marked_at,
           'marked_by', sa.name) order by b.k),
         bool_and(coalesce(m.state = 'done', false))
    into v_detail, v_ok
  from (values ('shokry'), ('elshamy')) b(k)
  left join public.branch_manager_agenda_marks m
    on m.branch_key = b.k and m.agenda_day = v_today and m.item_key = 'stories_upload'
  left join public.staff_accounts sa on sa.id = m.staff_account_id;
  v_items := v_items || jsonb_build_object('key', 'stories', 'kind', 'auto', 'ok', coalesce(v_ok, false),
    'detail', v_detail, 'data_day', v_today);

  select count(*) into v_n from public.customer_requests cr
   where cr.status not in ('delivered', 'closed', 'cancelled', 'not_available')
     and cr.created_at >= (v_cycle_start::timestamp at time zone 'Africa/Cairo')
     and cr.created_at < now() - interval '24 hours';
  select count(*) into v_m from public.sales_invoices si
   where si.invoice_date >= v_yesterday and si.invoice_date < v_yesterday + 1
     and coalesce(si.net_amount, si.net_total, si.amount) >= 500;
  with inv as (
    select replace(coalesce(nullif(s.branch_name, ''), s.branch), 'فرع ', '') b, s.customer_code code, s.sale_date
    from public.sales_invoices s
    where s.sale_date between v_cycle_start and v_yesterday
      and s.import_validation_status = 'valid' and s.save_status = 'تم حفظها'
  ), coded as (
    select b, code, min(sale_date) first_day from inv
    where nullif(btrim(code), '') is not null group by 1, 2
  ), fresh as (
    select c.* from coded c
    where not exists (select 1 from public.sales_invoices p where p.customer_code = c.code
                        and p.invoice_date < (v_cycle_start::timestamp at time zone 'Africa/Cairo'))
  )
  select jsonb_agg(jsonb_build_object(
           'branch', b.k,
           'new_yesterday', (select count(*) from fresh f where f.b = b.name and f.first_day = v_yesterday),
           'new_cycle', (select count(*) from fresh f where f.b = b.name),
           'buyers_yesterday', (select count(distinct i.code) from inv i where i.b = b.name and i.sale_date = v_yesterday
                                  and nullif(btrim(i.code), '') is not null),
           'invoices_yesterday', (select count(*) from inv i where i.b = b.name and i.sale_date = v_yesterday),
           'coded_invoices_yesterday', (select count(*) from inv i where i.b = b.name and i.sale_date = v_yesterday
                                          and nullif(btrim(i.code), '') is not null),
           'buyers_cycle', (select count(distinct i.code) from inv i where i.b = b.name and nullif(btrim(i.code), '') is not null))
         order by b.k)
    into v_detail
  from (values ('shokry', 'شكري'), ('elshamy', 'الشامي')) b(k, name);
  v_items := v_items || jsonb_build_object('key', 'customers', 'kind', 'auto', 'ok', v_n = 0,
    'detail', jsonb_build_object('open_requests', v_n, 'big_customers_yesterday', v_m, 'branches', v_detail,
      'cycle_start', v_cycle_start, 'cycle_end', v_cycle_end,
      'days_done', greatest(v_yesterday - v_cycle_start + 1, 0), 'cycle_days', v_cycle_end - v_cycle_start + 1),
    'data_day', v_yesterday);

  select jsonb_agg(i || jsonb_build_object(
           'state', m.state, 'note', m.note, 'marked_at', m.marked_at, 'marked_by', sa.name,
           'done', m.state is not null or (i->>'ok')::boolean)
         order by o.ord)
    into v_items
  from jsonb_array_elements(v_items) with ordinality o(i, ord)
  left join public.gm_daily_review_marks m on m.review_day = v_today and m.item_key = o.i->>'key'
  left join public.staff_accounts sa on sa.id = m.staff_account_id;

  return jsonb_build_object(
    'day', v_today,
    'yesterday', v_yesterday,
    'items', v_items,
    'done', (select count(*) from jsonb_array_elements(v_items) e where (e->>'done')::boolean),
    'total', jsonb_array_length(v_items),
    'history', (select coalesce(jsonb_agg(jsonb_build_object('day', g.d::date,
                  'marked', (select count(*) from public.gm_daily_review_marks m where m.review_day = g.d::date))
                  order by g.d desc), '[]'::jsonb)
                from generate_series(v_today - 13, v_today, interval '1 day') g(d))
  );
end;
$function$;
