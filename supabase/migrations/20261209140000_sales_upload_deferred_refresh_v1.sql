-- Stage 2 of trimming the database workload (owner decision, 9/12/2026): work that follows a sales upload runs once
-- the upload is done, and caches built from sales refresh only when sales changed.
--
-- Measured on 8-9/12 (Disk IO budget exhausted, cron jobs failing with "job startup timeout" in the morning):
--   * every write to sales_invoices re-armed the customers' monthly performance snapshot, checked every 5 minutes:
--     12 full rebuilds a day of 2-6 minutes each (one cancelled at its 6-minute limit), several during the upload;
--   * the importer updates existing invoices one row at a time, and each of those statements refreshed the
--     customer's metrics and daily follow-ups synchronously (122 updates this morning, 1.9 s each);
--   * the doctors' list-incentive payroll cache was recomputed every 10 minutes (and the previous cycle every
--     30), whether or not any sale had changed: ~1,340 s a day;
--   * the inventory sales rebuild ran every hour whatever happened;
--   * the data-health snapshot was recomputed every 30 minutes (16 s each) for a page read a few times a day;
--   * the attendance dirty queue was polled every 2 minutes.
--
-- After this migration:
--   * sales_invoices and sales_invoice_items_v21 writes only mark app_refresh_flags rows (one small update a
--     statement) and queue customer codes;
--   * the monthly snapshot rebuilds once an upload has been quiet for 20 minutes, at most once every 3 hours;
--   * customer metrics and daily follow-ups refresh from the queue every 5 minutes (updates and deletes now
--     queue like inserts already did);
--   * the payroll list-lines cache and the inventory sales rebuild run only after sales changed (and the upload
--     went quiet for 10 minutes), with a safety refresh every 2 h / 12 h / 6 h for changes that do not come
--     from sales (lists, rates);
--   * data health every 3 hours; attendance queue every 5 minutes.

-- 0. Change marks --------------------------------------------------------------------------------------------
insert into public.app_refresh_flags (flag_key, is_pending, last_triggered_at)
values ('payroll_list_lines', true, now()), ('payroll_list_lines_prev', true, now()), ('inventory_sales', true, now())
on conflict (flag_key) do nothing;

-- Due when the data changed since the last run and the writes stopped p_quiet ago, or the last run is older
-- than p_max_age. seen is the change mark observed now; pass it to dawaa_refresh_done_v1.
create or replace function public.dawaa_refresh_due_v1(
  p_key text, p_max_age interval, p_quiet interval, out due boolean, out seen timestamptz)
language sql
stable
set search_path = ''
as $$
  select coalesce(
           (f.is_pending and coalesce(f.last_triggered_at, '-infinity') <= now() - p_quiet)
             or coalesce(f.last_completed_at, '-infinity') < now() - p_max_age,
           true),
         f.last_triggered_at
  from (select 1) one
  left join public.app_refresh_flags f on f.flag_key = p_key;
$$;
revoke all on function public.dawaa_refresh_due_v1(text, interval, interval) from public, anon, authenticated;

-- A write that lands while the refresh runs moves last_triggered_at, so the flag stays pending for next time.
create or replace function public.dawaa_refresh_done_v1(p_key text, p_seen timestamptz)
returns void
language sql
set search_path = ''
as $$
  update public.app_refresh_flags
     set is_pending = last_triggered_at is distinct from p_seen,
         last_completed_at = now(),
         updated_at = now()
   where flag_key = p_key;
$$;
revoke all on function public.dawaa_refresh_done_v1(text, timestamptz) from public, anon, authenticated;

-- Statement-level, as before: the three cache tables are cleared and every sales-derived cache is marked.
create or replace function public.dawaa_invalidate_customer_sales_caches_v1()
returns trigger
language plpgsql
security definer
set search_path = public, pg_catalog
as $function$
begin
  -- These are cache tables and must be fully invalidated after sales invoice changes.
  -- Keep an explicit WHERE clause so the database safe-delete guard accepts the intentional full-cache clear.
  delete from public.customer_service_analytics_cache_v1 where true;
  delete from public.customer_service_top50_cache where true;
  delete from public.dawaa_customer_intelligence_cache_v1 where true;

  update public.app_refresh_flags
     set is_pending = true,
         last_triggered_at = now(),
         updated_at = now()
   where flag_key in ('monthly_performance', 'payroll_list_lines', 'payroll_list_lines_prev', 'inventory_sales');

  return null;
end;
$function$;

-- The invoice lines feed the payroll list lines and the inventory sales, not the monthly snapshot.
create or replace function public.dawaa_mark_sales_items_changed_v1()
returns trigger
language plpgsql
security definer
set search_path = public, pg_catalog
as $function$
begin
  update public.app_refresh_flags
     set is_pending = true,
         last_triggered_at = now(),
         updated_at = now()
   where flag_key in ('payroll_list_lines', 'payroll_list_lines_prev', 'inventory_sales');
  return null;
end;
$function$;
revoke all on function public.dawaa_mark_sales_items_changed_v1() from public, anon, authenticated;

drop trigger if exists zz_sales_invoice_items_mark_changed_v1 on public.sales_invoice_items_v21;
create trigger zz_sales_invoice_items_mark_changed_v1
  after insert or update or delete on public.sales_invoice_items_v21
  for each statement execute function public.dawaa_mark_sales_items_changed_v1();

-- 1. Customer metrics and daily follow-ups: queue on update and delete too ---------------------------------
create or replace function public.refresh_customer_metrics_after_sales_invoice_update_v1()
returns trigger
language plpgsql
security definer
set search_path = public, pg_catalog
as $function$
begin
  if not exists (
    select 1 from new_rows n full join old_rows o using (id)
    where n.id is null or o.id is null
       or (to_jsonb(n) - 'staff_id' - 'updated_at')
          is distinct from (to_jsonb(o) - 'staff_id' - 'updated_at')
  ) then
    return null;
  end if;
  insert into public.customer_metrics_dirty_queue_v1 (customer_code)
  select code from (
    select btrim(customer_code) code from new_rows where nullif(btrim(customer_code), '') is not null
    union
    select btrim(customer_code) code from old_rows where nullif(btrim(customer_code), '') is not null
  ) s
  on conflict (customer_code) do nothing;
  return null;
end;
$function$;

create or replace function public.refresh_customer_metrics_after_sales_invoice_delete_v1()
returns trigger
language plpgsql
security definer
set search_path = public, pg_catalog
as $function$
begin
  insert into public.customer_metrics_dirty_queue_v1 (customer_code)
  select distinct btrim(customer_code)
  from old_rows
  where nullif(btrim(customer_code), '') is not null
  on conflict (customer_code) do nothing;
  return null;
end;
$function$;

-- The queue now carries the follow-up refresh the update/delete triggers did inline (inserts gain it too).
drop trigger if exists zz_sales_invoices_refresh_followup_metrics_update_v2 on public.sales_invoices;
drop trigger if exists zz_sales_invoices_refresh_followup_metrics_delete_v2 on public.sales_invoices;

create or replace function public.process_customer_metrics_dirty_queue_v1(p_limit integer default 150)
returns integer
language plpgsql
security definer
set search_path = public, pg_catalog
as $function$
declare
  v_codes text[];
  v_count integer;
begin
  if p_limit is null or p_limit < 1 or p_limit > 500 then
    raise exception 'p_limit must be between 1 and 500';
  end if;

  select array_agg(customer_code)
  into v_codes
  from (
    select customer_code
    from public.customer_metrics_dirty_queue_v1
    order by queued_at, customer_code
    limit p_limit
    for update skip locked
  ) pending;

  v_count := coalesce(cardinality(v_codes), 0);
  if v_count = 0 then
    return 0;
  end if;

  perform public.refresh_customer_metrics_for_codes_v1(v_codes);
  perform public.refresh_daily_followup_customer_metrics_for_codes_v2(v_codes);
  delete from public.customer_metrics_dirty_queue_v1
  where customer_code = any(v_codes);
  return v_count;
end;
$function$;

-- 2. Monthly performance snapshot: after the upload, at most once every 3 hours ---------------------------
create or replace function public.check_and_run_pending_monthly_refresh()
returns text
language plpgsql
security definer
set search_path = public
as $function$
declare
  f public.app_refresh_flags;
begin
  select * into f from public.app_refresh_flags where flag_key = 'monthly_performance';
  if not coalesce(f.is_pending, false) then
    return 'لا يوجد استيراد جديد — تخطي';
  end if;
  if f.last_triggered_at > now() - interval '20 minutes' then
    return 'الرفع لسه شغال — تخطي';
  end if;
  if f.last_completed_at > now() - interval '3 hours' then
    return 'اتحدث من أقل من 3 ساعات — تخطي';
  end if;

  perform public.refresh_customer_monthly_performance_cache();
  perform public.dawaa_refresh_done_v1('monthly_performance', f.last_triggered_at);

  return 'تم التحديث بعد استيراد جديد';
end;
$function$;

select cron.alter_job(jobid, schedule := '3-59/15 * * * *')
  from cron.job where jobname = 'dawaa-refresh-customer-monthly-performance';

-- 3. Doctors' list-incentive payroll lines: when sales changed --------------------------------------------
create or replace function public.dawaa_run_payroll_list_lines_due_v1(p_previous boolean default false)
returns text
language plpgsql
security definer
set search_path = public, pg_catalog
as $function$
declare
  v_key text := case when p_previous then 'payroll_list_lines_prev' else 'payroll_list_lines' end;
  d record;
  v_n integer;
begin
  select * into d from public.dawaa_refresh_due_v1(
    v_key, case when p_previous then interval '12 hours' else interval '2 hours' end, interval '10 minutes');
  if not d.due then
    return 'idle';
  end if;
  v_n := public.refresh_payroll_list_lines_cache_v1(case when p_previous
    then to_char(((now() at time zone 'Africa/Cairo')::date + 6) - interval '1 month', 'YYYY-MM') end);
  perform public.dawaa_refresh_done_v1(v_key, d.seen);
  return 'refreshed ' || v_n;
end;
$function$;
revoke all on function public.dawaa_run_payroll_list_lines_due_v1(boolean) from public, anon, authenticated;
grant execute on function public.dawaa_run_payroll_list_lines_due_v1(boolean) to service_role;

select cron.alter_job(jobid, command := 'select public.dawaa_run_payroll_list_lines_due_v1(false);')
  from cron.job where jobname = 'payroll-list-lines-cache-10min';
select cron.alter_job(jobid, schedule := '7 * * * *', command := 'select public.dawaa_run_payroll_list_lines_due_v1(true);')
  from cron.job where jobname = 'payroll-list-lines-cache-previous-20min';

-- 4. Inventory sales (last 5 days): when sales changed; the nightly 100-day rebuild stays ---------------
create or replace function public.dawaa_run_inventory_sales_due_v1()
returns text
language plpgsql
security definer
set search_path = public, pg_catalog
as $function$
declare
  d record;
  v_n integer;
begin
  select * into d from public.dawaa_refresh_due_v1('inventory_sales', interval '6 hours', interval '10 minutes');
  if not d.due then
    return 'idle';
  end if;
  v_n := public.dawaa_inventory_sales_rebuild_v1(((now() at time zone 'Africa/Cairo')::date - 5));
  perform public.dawaa_refresh_done_v1('inventory_sales', d.seen);
  return 'rebuilt ' || v_n;
end;
$function$;
revoke all on function public.dawaa_run_inventory_sales_due_v1() from public, anon, authenticated;
grant execute on function public.dawaa_run_inventory_sales_due_v1() to service_role;

select cron.alter_job(jobid, schedule := '25,55 * * * *', command := 'select public.dawaa_run_inventory_sales_due_v1();')
  from cron.job where jobname = 'dawaa_inventory_sales_hourly';

-- 5. Cadence of the rest -------------------------------------------------------------------------------------
select cron.alter_job(jobid, schedule := '17 */3 * * *')
  from cron.job where jobname = 'refresh-app-data-health-v2';
select cron.alter_job(jobid, schedule := '*/5 * * * *')
  from cron.job where jobname = 'attendance-dirty-queue-v1';
