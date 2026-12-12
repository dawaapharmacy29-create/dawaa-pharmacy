CREATE OR REPLACE FUNCTION public.refresh_app_data_health_v2()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  r jsonb;
begin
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

CREATE OR REPLACE FUNCTION public.get_app_data_health_v2()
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
  select payload, computed_at
  into r, t
  from public.app_data_health_cache
  where cache_key = 'main';

  -- Bootstrap only: normal interactive reads never invoke the expensive compute.
  if r is null then
    return public.refresh_app_data_health_v2();
  end if;

  age_seconds := extract(epoch from (now() - t))::int;

  return r || jsonb_build_object(
    'cache_age_seconds', age_seconds,
    'cached', true,
    'stale', age_seconds > 3600
  );
end;
$function$;
