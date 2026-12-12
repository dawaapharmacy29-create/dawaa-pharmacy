-- The first open after a sales file recomputed both competition caches inside the page's own request. With the
-- data cold and the page's other heavy reads running at the same time that took over 15 s, the anon statement
-- timeout cut it, nothing was saved and every open stayed slow. A job now refills them every 10 minutes when
-- they are older than 45 minutes or older than the newest sales file / customer request, so a reader finds them
-- ready. The readers still fall back to computing when the job has not run yet.

create or replace function public.dawaa_competition_incentives_fill_v1(p_start date, p_end date, p_key text, p_max_age interval)
 returns jsonb
 language plpgsql
 volatile security definer
 set search_path to 'public', 'pg_catalog'
as $function$
#variable_conflict use_column
declare
  v_rows jsonb;
begin
  select c.rows into v_rows
  from public.competition_incentive_cache_v1 c
  where c.p_start = $1 and c.p_end = $2 and c.branch = $3
    and c.computed_at > now() - p_max_age
    and c.computed_at > coalesce((select max(s.created_at) from public.sales_invoices s), '-infinity');
  if v_rows is null then
    select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) into v_rows
    from public.dawaa_competition_incentives_compute_v1(p_start, p_end, nullif(p_key, ''), 'ALL') x;
    insert into public.competition_incentive_cache_v1(p_start, p_end, branch, computed_at, rows)
    values (p_start, p_end, p_key, now(), v_rows)
    on conflict on constraint competition_incentive_cache_v1_pkey do update set computed_at = excluded.computed_at, rows = excluded.rows;
    delete from public.competition_incentive_cache_v1 where computed_at < now() - interval '2 days';
  end if;
  return v_rows;
end;
$function$;
revoke all on function public.dawaa_competition_incentives_fill_v1(date, date, text, interval) from public, anon, authenticated;

create or replace function public.get_doctor_competition_invoice_incentives_v1(p_start date, p_end date, p_branch text default null)
 returns table(staff_id text, branch text, list_units numeric, stagnant_units numeric, incentive_egp numeric)
 language plpgsql
 volatile security definer
 set search_path to 'public', 'pg_catalog'
as $function$
#variable_conflict use_column
declare
  v_scope text := public.dawaa_current_sales_invoice_scope_v1(array[
    'view_dashboard', 'view_sales', 'view_invoice_import', 'view_all_invoices',
    'import_sales_invoices', 'view_quarterly_incentives', 'view_points'
  ]);
  v_branch text := nullif(btrim(p_branch), '');
  -- No sales exist after today, so every later end day gives the same answer.
  v_end date := least(p_end, (now() at time zone 'Africa/Cairo')::date);
  v_rows jsonb;
begin
  if p_start is null or p_end is null or p_end < p_start or p_end - p_start > 100 then
    raise exception 'invoice_incentive_invalid_range' using errcode = '22023';
  end if;
  if v_scope is null or v_scope = 'NONE' then
    raise exception 'invoice_incentive_not_authorized' using errcode = '42501';
  end if;
  if v_scope <> 'ALL' then
    if v_branch is not null and public.dawaa_customer_request_branch_key(v_branch)
        is distinct from public.dawaa_customer_request_branch_key(v_scope) then
      return;
    end if;
    return query select * from public.dawaa_competition_incentives_compute_v1(p_start, p_end, v_scope, v_scope);
    return;
  end if;

  v_rows := public.dawaa_competition_incentives_fill_v1(p_start, v_end, coalesce(v_branch, ''), interval '1 hour');
  return query
  select r.staff_id, r.branch, r.list_units, r.stagnant_units, r.incentive_egp
  from jsonb_to_recordset(v_rows) as r(staff_id text, branch text, list_units numeric, stagnant_units numeric, incentive_egp numeric);
end;
$function$;
grant execute on function public.get_doctor_competition_invoice_incentives_v1(date, date, text) to anon, authenticated, service_role;

create or replace function public.dawaa_design_pack_fill_v1(p_start date, p_end date, p_branch text, p_max_age interval)
 returns jsonb
 language plpgsql
 volatile security definer
 set search_path to 'public', 'pg_catalog'
as $function$
#variable_conflict use_column
declare
  v_key text := coalesce(nullif(btrim(coalesce(p_branch, '')), ''), '');
  v_pack jsonb;
begin
  if v_key in ('الكل', 'كل الفروع') then v_key := ''; end if;
  select c.pack into v_pack
  from public.competition_design_pack_cache_v1 c
  where c.p_start = $1 and c.p_end = $2 and c.branch = v_key
    and c.computed_at > now() - p_max_age
    and c.computed_at > coalesce((select max(s.created_at) from public.sales_invoices s), '-infinity')
    and c.computed_at > coalesce((select greatest(max(r.created_at), max(r.updated_at)) from public.customer_requests r), '-infinity');
  if v_pack is null then
    v_pack := public.dawaa_design_pack_compute_v1(p_start, p_end, p_branch);
    insert into public.competition_design_pack_cache_v1(p_start, p_end, branch, computed_at, pack)
    values (p_start, p_end, v_key, now(), v_pack)
    on conflict on constraint competition_design_pack_cache_v1_pkey do update set computed_at = excluded.computed_at, pack = excluded.pack;
    delete from public.competition_design_pack_cache_v1 where computed_at < now() - interval '2 days';
  end if;
  return v_pack;
end;
$function$;
revoke all on function public.dawaa_design_pack_fill_v1(date, date, text, interval) from public, anon, authenticated;

create or replace function public.dawaa_design_pack_cached_v1(p_start date, p_end date, p_branch text)
 returns jsonb
 language plpgsql
 volatile security definer
 set search_path to 'public', 'pg_catalog'
as $function$
begin
  -- Only a reader who sees every branch's customer requests gets the shared answer.
  if public.dawaa_customer_request_read_scope_v1('view_customer_requests') is distinct from '__all_branches__' then
    raise exception 'design_pack_cache_not_authorized' using errcode = '42501';
  end if;
  return public.dawaa_design_pack_fill_v1(p_start, p_end, p_branch, interval '1 hour');
end;
$function$;

-- The keys the page and the home card ask for: the running cycle up to today and up to yesterday for the item
-- incentives, and the points from the previous cycle's start to the competition anchor (yesterday, or today on
-- a cycle's first day). Cycles start on the 26th.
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
end;
$function$;
revoke all on function public.dawaa_warm_competition_caches_v1() from public, anon, authenticated;

-- 07:00–00:59 Cairo.
select cron.schedule('dawaa-warm-competition-caches-v1', '*/10 5-22 * * *', 'select public.dawaa_warm_competition_caches_v1();');
