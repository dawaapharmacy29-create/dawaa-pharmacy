-- Keep the most recently closed payroll cycle warm for corrections and finalization.
-- Stagger it from the existing open-cycle job, which starts at minute 2 every 10 minutes.
select cron.schedule(
  'payroll-list-lines-cache-previous-20min',
  '7,27,47 * * * *',
  $job$
  select public.refresh_payroll_list_lines_cache_v1(
    to_char(((now() at time zone 'Africa/Cairo')::date + 6) - interval '1 month', 'YYYY-MM')
  );
  $job$
);
