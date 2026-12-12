-- «أداء ومنافسة الدكاترة» waits about 9 s on its points (get_doctor_competition_design_pack_v1): the cycle's
-- sales by doctor, by hour and the customer requests. For a reader who sees every branch the answer is kept
-- for an hour and dropped once a newer sales file or customer request is saved. Everyone else computes live,
-- exactly as before, under their own row-level security.

-- The former body, unchanged, under a new name.
CREATE OR REPLACE FUNCTION public.dawaa_design_pack_compute_v1(p_start date, p_end date, p_branch text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_catalog'
 SET jit TO 'off'
AS $function$
declare
  v_branch text := nullif(btrim(coalesce(p_branch, '')), '');
  v_sales jsonb;
  v_hours jsonb;
  v_requests jsonb;
  v_last_sale date;
  v_last_import timestamptz;
begin
  if p_start is null or p_end is null or p_end < p_start or p_end - p_start > 100 then
    raise exception 'design_pack_invalid_range' using errcode = '22023';
  end if;
  if v_branch in ('الكل', 'كل الفروع') then
    v_branch := null;
  end if;

  with base as materialized (
    select v.sale_date as sale_day, v.created_at,
           coalesce(nullif(btrim(v.branch), ''), 'غير محدد') as branch,
           coalesce(nullif(btrim(v.seller_name), ''), nullif(btrim(v.staff_name), ''), nullif(btrim(v.normalized_seller_name), '')) as seller,
           nullif(v.staff_id, '') as staff_id,
           extract(hour from v.invoice_datetime at time zone 'Africa/Cairo')::int as sale_hour,
           coalesce(nullif(v.net_total, 0), nullif(v.net_amount, 0), nullif(v.discounted_amount, 0),
                    nullif(v.total_amount, 0), nullif(v.amount, 0), 0)::numeric as amount
    from public.dawaa_sales_invoices_dashboard_v1 v
    where v.invoice_date >= p_start and v.invoice_date < (p_end + 1)::timestamp
      and (v_branch is null or v.branch = v_branch)
  ), sales_rows as (
    select sale_day, branch, seller, staff_id, sum(amount) as sales, count(*) as invoices
    from base where seller ~ '^\s*د([/\.\s]|$)'
    group by 1, 2, 3, 4
  ), hour_rows as (
    select sale_day, branch, sale_hour, count(*) as invoices
    from base where sale_hour is not null
    group by 1, 2, 3
  )
  select
    (select coalesce(jsonb_agg(jsonb_build_object('day', sale_day, 'branch', branch,
      'seller', seller, 'staff_id', staff_id, 'sales', round(sales, 2), 'invoices', invoices)), '[]'::jsonb)
     from sales_rows),
    (select coalesce(jsonb_agg(jsonb_build_object('day', sale_day, 'branch', branch,
      'hour', sale_hour, 'invoices', invoices)), '[]'::jsonb) from hour_rows),
    max(sale_day), max(created_at)
  into v_sales, v_hours, v_last_sale, v_last_import
  from base;

  select coalesce(jsonb_agg(jsonb_build_object('day', q.request_day, 'branch', q.branch, 'staff_id', q.staff_id, 'name', q.staff_name,
           'requests', q.requests, 'fulfilled', q.fulfilled)), '[]'::jsonb)
    into v_requests
  from (
    select (r.created_at at time zone 'Africa/Cairo')::date as request_day,
           r.branch,
           r.primary_responsible_id::text as staff_id,
           r.primary_responsible_name as staff_name,
           count(*) as requests,
           count(*) filter (where r.status in ('delivered', 'available')) as fulfilled
    from public.customer_requests r
    where r.created_at >= (p_start::timestamp at time zone 'Africa/Cairo')
      and r.created_at < ((p_end + 1)::timestamp at time zone 'Africa/Cairo')
      and coalesce(r.status, '') <> 'cancelled'
      and (v_branch is null or public.dawaa_customer_request_branch_key(r.branch) = public.dawaa_customer_request_branch_key(v_branch))
    group by 1, 2, 3, 4
  ) q;

  return jsonb_build_object('sales', v_sales, 'hours', v_hours, 'requests', v_requests,
    'last_sale_date', v_last_sale, 'last_import_at', v_last_import);
end;
$function$;

create table if not exists public.competition_design_pack_cache_v1 (
  p_start date not null,
  p_end date not null,
  branch text not null,
  computed_at timestamptz not null default now(),
  pack jsonb not null,
  primary key (p_start, p_end, branch)
);
alter table public.competition_design_pack_cache_v1 enable row level security;
revoke all on public.competition_design_pack_cache_v1 from anon, authenticated;

create or replace function public.dawaa_design_pack_cached_v1(p_start date, p_end date, p_branch text)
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
  -- Only a reader who sees every branch's customer requests gets the shared answer.
  if public.dawaa_customer_request_read_scope_v1('view_customer_requests') is distinct from '__all_branches__' then
    raise exception 'design_pack_cache_not_authorized' using errcode = '42501';
  end if;
  if v_key in ('الكل', 'كل الفروع') then v_key := ''; end if;

  select c.pack into v_pack
  from public.competition_design_pack_cache_v1 c
  where c.p_start = $1 and c.p_end = $2 and c.branch = v_key
    and c.computed_at > now() - interval '1 hour'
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
revoke all on function public.dawaa_design_pack_cached_v1(date, date, text) from public;
grant execute on function public.dawaa_design_pack_cached_v1(date, date, text) to anon, authenticated, service_role;

-- Same name and arguments the page calls; still runs as the caller.
create or replace function public.get_doctor_competition_design_pack_v1(p_start date, p_end date, p_branch text default null)
 returns jsonb
 language plpgsql
 volatile
 set search_path to 'public', 'pg_catalog'
as $function$
begin
  if public.dawaa_customer_request_read_scope_v1('view_customer_requests') = '__all_branches__' then
    return public.dawaa_design_pack_cached_v1(p_start, p_end, p_branch);
  end if;
  return public.dawaa_design_pack_compute_v1(p_start, p_end, p_branch);
end;
$function$;
grant execute on function public.dawaa_design_pack_compute_v1(date, date, text) to anon, authenticated, service_role;
grant execute on function public.get_doctor_competition_design_pack_v1(date, date, text) to anon, authenticated, service_role;
