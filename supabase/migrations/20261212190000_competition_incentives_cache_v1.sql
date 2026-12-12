-- «أداء ومنافسة الدكاترة» and the home competition card read get_doctor_competition_invoice_incentives_v1 two to
-- three times per open. Each read rebuilds the item incentives from the sales lines: 4 s with the data in memory,
-- up to 30 s cold. The answer only changes with a new sales upload, so the all-branches answer is kept for an hour
-- and dropped as soon as a newer sales file is saved. Branch-scoped callers still compute live.

create table if not exists public.competition_incentive_cache_v1 (
  p_start date not null,
  p_end date not null,
  branch text not null,
  computed_at timestamptz not null default now(),
  rows jsonb not null,
  primary key (p_start, p_end, branch)
);
alter table public.competition_incentive_cache_v1 enable row level security;
revoke all on public.competition_incentive_cache_v1 from anon, authenticated;

create or replace function public.dawaa_competition_incentives_compute_v1(p_start date, p_end date, p_branch text, p_scope text)
 returns table(staff_id text, branch text, list_units numeric, stagnant_units numeric, incentive_egp numeric)
 language sql
 stable security definer
 set search_path to 'public', 'pg_catalog'
as $function$
  select l.seller_id, l.branch,
         coalesce(sum(l.units) filter (where l.kind = 'list'), 0),
         coalesce(sum(l.units) filter (where l.kind = 'stagnant'), 0),
         sum(l.units * l.rate)
  from public.get_list_incentive_invoice_lines_v1(p_start, p_end, p_branch) l
  where l.attribution = 'eligible'
    and (p_scope = 'ALL' or (
      exists (select 1 from public.sales_invoices h
              where h.id = l.invoice_id and h.sale_date = l.sale_date and h.branch = p_scope)
      and exists (select 1 from public.sales_invoice_items_v21 i
                  where i.invoice_id = l.invoice_id and i.line_no = l.line_no
                    and btrim(i.product_code) = l.product_code and i.branch = p_scope)
    ))
  group by l.seller_id, l.branch;
$function$;
revoke all on function public.dawaa_competition_incentives_compute_v1(date, date, text, text) from public, anon, authenticated;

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
  v_key text;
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

  v_key := coalesce(v_branch, '');
  select c.rows into v_rows
  from public.competition_incentive_cache_v1 c
  where c.p_start = $1 and c.p_end = v_end and c.branch = v_key
    and c.computed_at > now() - interval '1 hour'
    and c.computed_at > coalesce((select max(s.created_at) from public.sales_invoices s), '-infinity');
  if v_rows is null then
    select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) into v_rows
    from public.dawaa_competition_incentives_compute_v1(p_start, v_end, v_branch, 'ALL') x;
    insert into public.competition_incentive_cache_v1(p_start, p_end, branch, computed_at, rows)
    values (p_start, v_end, v_key, now(), v_rows)
    on conflict on constraint competition_incentive_cache_v1_pkey do update set computed_at = excluded.computed_at, rows = excluded.rows;
    delete from public.competition_incentive_cache_v1 where computed_at < now() - interval '2 days';
  end if;

  return query
  select r.staff_id, r.branch, r.list_units, r.stagnant_units, r.incentive_egp
  from jsonb_to_recordset(v_rows) as r(staff_id text, branch text, list_units numeric, stagnant_units numeric, incentive_egp numeric);
end;
$function$;
grant execute on function public.get_doctor_competition_invoice_incentives_v1(date, date, text) to anon, authenticated, service_role;
