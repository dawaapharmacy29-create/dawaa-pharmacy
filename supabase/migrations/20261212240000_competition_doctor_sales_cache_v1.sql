-- «أداء ومنافسة الدكاترة» reads get_competition_doctor_sales_v1 four times per open (the cycle and the cycle
-- before, for the ranking and for the points). Usually 2 s each, but when the database is busy they pass the
-- page's own timeout and it falls back to paging raw invoices, which adds more load. The answer is the same
-- for every reader, so it is kept per range for an hour and dropped once a newer sales file is saved; the
-- 10-minute competition job refreshes every range a page asked for in the last day.

-- The former body, unchanged, under a new name.
CREATE OR REPLACE FUNCTION public.dawaa_competition_doctor_sales_compute_v1(p_start date, p_end date, p_branch text DEFAULT NULL::text)
 RETURNS TABLE(doctor_name text, branch text, sales_total numeric, invoices_count bigint, avg_invoice numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
with existing as (
 select * from public.get_competition_doctor_sales_unmerged_v1(p_start,p_end,p_branch)
), aliases as (
 select s.id staff_id,btrim(s.name) official_name,public.normalize_cs_identity_name(s.name) norm from public.staff s where coalesce(s.active,true)
 union
 select s.id,btrim(s.name),public.normalize_cs_identity_name(a.alias_name)
 from public.staff_identity_aliases a join public.staff s on s.id=a.staff_id where a.active is true and coalesce(s.active,true)
), unique_names as (
 select norm,min(official_name) official_name from aliases
 where norm<>'' group by norm having count(distinct staff_id)=1
), unified as (
 select coalesce(u.official_name,e.doctor_name) as canonical_name,e.branch,e.sales_total,e.invoices_count from existing e
 left join unique_names u on u.norm=public.normalize_cs_identity_name(e.doctor_name)
)
select canonical_name,unified.branch,sum(sales_total)::numeric,sum(invoices_count)::bigint,
(sum(sales_total)/nullif(sum(invoices_count),0))::numeric
from unified group by canonical_name,unified.branch order by sum(sales_total) desc;
$function$;
revoke all on function public.dawaa_competition_doctor_sales_compute_v1(date, date, text) from public, anon, authenticated;

create table if not exists public.competition_doctor_sales_cache_v1 (
  p_start date not null,
  p_end date not null,
  branch text not null,
  computed_at timestamptz not null default now(),
  last_read_at timestamptz not null default now(),
  rows jsonb not null,
  primary key (p_start, p_end, branch)
);
alter table public.competition_doctor_sales_cache_v1 enable row level security;
revoke all on public.competition_doctor_sales_cache_v1 from anon, authenticated;

create or replace function public.dawaa_competition_doctor_sales_fill_v1(p_start date, p_end date, p_branch text, p_max_age interval, p_read boolean)
 returns jsonb
 language plpgsql
 volatile security definer
 set search_path to 'public', 'pg_catalog'
as $function$
#variable_conflict use_column
declare
  v_key text := coalesce(p_branch, '');
  v_rows jsonb;
begin
  select c.rows into v_rows
  from public.competition_doctor_sales_cache_v1 c
  where c.p_start = $1 and c.p_end = $2 and c.branch = v_key
    and c.computed_at > now() - p_max_age
    and c.computed_at > coalesce((select max(s.created_at) from public.sales_invoices s), '-infinity');
  if v_rows is null then
    select coalesce(jsonb_agg(to_jsonb(x) order by x.sales_total desc), '[]'::jsonb) into v_rows
    from public.dawaa_competition_doctor_sales_compute_v1(p_start, p_end, p_branch) x;
    insert into public.competition_doctor_sales_cache_v1(p_start, p_end, branch, computed_at, last_read_at, rows)
    values (p_start, p_end, v_key, now(), case when p_read then now() else '-infinity'::timestamptz end, v_rows)
    on conflict on constraint competition_doctor_sales_cache_v1_pkey do update
      set computed_at = excluded.computed_at, rows = excluded.rows,
          last_read_at = case when p_read then now() else competition_doctor_sales_cache_v1.last_read_at end;
    delete from public.competition_doctor_sales_cache_v1 where last_read_at < now() - interval '2 days';
  elsif p_read then
    update public.competition_doctor_sales_cache_v1 c set last_read_at = now()
    where c.p_start = $1 and c.p_end = $2 and c.branch = v_key and c.last_read_at < now() - interval '10 minutes';
  end if;
  return v_rows;
end;
$function$;
revoke all on function public.dawaa_competition_doctor_sales_fill_v1(date, date, text, interval, boolean) from public, anon, authenticated;

create or replace function public.get_competition_doctor_sales_v1(p_start date, p_end date, p_branch text default null)
 returns table(doctor_name text, branch text, sales_total numeric, invoices_count bigint, avg_invoice numeric)
 language plpgsql
 volatile security definer
 set search_path to 'public', 'pg_catalog'
as $function$
#variable_conflict use_column
declare
  -- No sales exist after today, so every later end day gives the same answer.
  v_end date := least(p_end, (now() at time zone 'Africa/Cairo')::date);
  v_rows jsonb;
begin
  if p_start is null or p_end is null or p_end - p_start > 400 or v_end < p_start then
    return query select * from public.dawaa_competition_doctor_sales_compute_v1(p_start, p_end, p_branch);
    return;
  end if;
  v_rows := public.dawaa_competition_doctor_sales_fill_v1(p_start, v_end, p_branch, interval '1 hour', true);
  return query
  select e.j->>'doctor_name', e.j->>'branch', (e.j->>'sales_total')::numeric,
         (e.j->>'invoices_count')::bigint, (e.j->>'avg_invoice')::numeric
  from jsonb_array_elements(v_rows) with ordinality as e(j, n)
  order by e.n;
end;
$function$;
grant execute on function public.get_competition_doctor_sales_v1(date, date, text) to anon, authenticated, service_role;

-- The 10-minute job also refreshes every doctor-sales range a page read in the last day.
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
  r record;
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
  for r in
    select c.p_start, c.p_end, c.branch from public.competition_doctor_sales_cache_v1 c
    where c.last_read_at > now() - interval '1 day' and c.p_end >= v_today - 40
    order by c.last_read_at desc limit 12
  loop
    v_ignored := public.dawaa_competition_doctor_sales_fill_v1(r.p_start, r.p_end, nullif(r.branch, ''), interval '45 minutes', false);
  end loop;
end;
$function$;
revoke all on function public.dawaa_warm_competition_caches_v1() from public, anon, authenticated;
