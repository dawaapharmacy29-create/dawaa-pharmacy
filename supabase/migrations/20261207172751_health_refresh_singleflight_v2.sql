set local lock_timeout = '1500ms';
set local statement_timeout = '10s';
do $guard$
begin
  if md5(pg_get_functiondef('public.refresh_app_data_health_v2()'::regprocedure)) <> 'badd638dbaca2e24fdfd60149dd4131e'
    or md5(pg_get_functiondef('public.get_app_data_health_v2()'::regprocedure)) <> '128eb8695fb4dc3295708889757697c7' then
    raise exception 'health_refresh_definition_changed';
  end if;
  if exists(select 1 from cron.job_run_details where jobid=93 and status in ('running','starting','connecting')) then
    raise exception 'health_refresh_cron_in_progress';
  end if;
  if not pg_try_advisory_xact_lock(hashtextextended('dawaa.app_data_health.refresh.v2',0)) then
    raise exception 'health_refresh_busy';
  end if;
end
$guard$;
-- Review-only candidate; preserve current calculation and snapshot freshness contract.
CREATE OR REPLACE FUNCTION public.refresh_app_data_health_v2()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  r jsonb;
  t timestamptz;
  age_seconds integer;
begin
  -- Only one database-wide health recomputation at a time. Never queue readers.
  if not pg_try_advisory_xact_lock(hashtextextended('dawaa.app_data_health.refresh.v2', 0)) then
    select payload, computed_at into r, t
    from public.app_data_health_cache where cache_key = 'main';
    if r is null then
      raise exception 'app_data_health_refresh_busy' using errcode = '55P03';
    end if;
    age_seconds := greatest(0, extract(epoch from (now() - t))::int);
    return r || jsonb_build_object(
      'cache_age_seconds', age_seconds, 'cached', true, 'stale', age_seconds > 3600);
  end if;
  r := public.compute_app_data_health_v2();

  insert into public.app_data_health_cache(cache_key, payload, computed_at)
  values ('main', r, now())
  on conflict (cache_key)
  do update set
    payload = excluded.payload,
    computed_at = excluded.computed_at;

  return r || jsonb_build_object('cache_age_seconds', 0, 'cached', false, 'stale', false);
end;
$function$;
