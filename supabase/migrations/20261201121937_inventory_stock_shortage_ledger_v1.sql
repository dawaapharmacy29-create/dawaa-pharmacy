-- Draft ledger for confirmed physical stock shortages, not expiry redistribution.
-- No automatic write to payroll or existing manually entered branch_cycle_losses_v1.
-- The import/review transaction must populate cases from complete B-Connect evidence.
create table if not exists public.inventory_stock_shortage_cases (
  id uuid primary key default gen_random_uuid(),
  branch_key text not null check(branch_key in ('shokry','elshamy')),
  product_code text not null check(btrim(product_code)<>''),
  item_name text not null,
  unit text not null check(btrim(unit)<>''),
  count_source_ref text not null check(btrim(count_source_ref)<>''),
  counted_at timestamptz not null,
  cycle_start date generated always as (
    (((counted_at at time zone 'Africa/Cairo')::date - 25) - (extract(day from ((counted_at at time zone 'Africa/Cairo')::date - 25))::integer - 1)) + 25
  ) stored,
  expected_qty numeric not null check(expected_qty>=0),
  actual_qty numeric not null check(actual_qty>=0 and actual_qty<expected_qty),
  shortage_qty numeric generated always as (expected_qty-actual_qty) stored,
  unit_value numeric check(unit_value>0),
  valuation_ref text,
  shortage_value numeric generated always as (round((expected_qty-actual_qty)*unit_value,2)) stored,
  status text not null default 'pending' check(status in ('pending','approved','reconciled','voided')),
  evidence_ref text not null check(btrim(evidence_ref)<>''),
  approved_by uuid references public.staff_accounts(id),
  approved_at timestamptz,
  resolution_ref text,
  created_at timestamptz not null default now(),
  unique(branch_key,product_code,count_source_ref),
  check(status not in ('approved','reconciled') or
    (unit_value is not null and nullif(btrim(valuation_ref),'') is not null and approved_by is not null and approved_at is not null)),
  check(status not in ('reconciled','voided') or nullif(btrim(resolution_ref),'') is not null)
);
-- A repeat count of the same unresolved deficit is evidence for the original case,
-- not a new charge; after reconciliation a new independent loss may be recorded.
create unique index if not exists inventory_stock_shortage_open_code_uidx
on public.inventory_stock_shortage_cases(branch_key,product_code)
where status in ('pending','approved');
create index if not exists inventory_stock_shortage_cycle_idx
on public.inventory_stock_shortage_cases(cycle_start,branch_key);
alter table public.inventory_stock_shortage_cases enable row level security;
revoke all on public.inventory_stock_shortage_cases from public,anon,authenticated;

-- Preview only. The existing manual losses and imported approved total are separate
-- until an explicit, deduplicated cycle settlement is approved. Do not sum blindly.
create or replace function public.preview_inventory_cycle_shortages_v1(p_cycle_start date)
returns table(branch_key text,confirmed_value numeric,confirmed_cases bigint,pending_cases bigint,existing_manual_value numeric)
language plpgsql stable security definer set search_path=public,pg_catalog as $$
begin
  if public.dawaa_current_staff_account_id_strict() is null or not coalesce(public.dawaa_actor_is_top_management_v1(),false) then
    raise exception 'not_authorized' using errcode='42501';
  end if;
  if p_cycle_start is null or extract(day from p_cycle_start)<>26 then raise exception 'invalid_cycle'; end if;
  return query
    with t as (
      select c.branch_key,
        coalesce(sum(c.shortage_value) filter(where c.status in ('approved','reconciled')),0) amount,
        count(*) filter(where c.status in ('approved','reconciled')) confirmed,
        count(*) filter(where c.status='pending') pending
      from public.inventory_stock_shortage_cases c where c.cycle_start=p_cycle_start group by c.branch_key
    )
    select b.key,coalesce(t.amount,0),coalesce(t.confirmed,0),coalesce(t.pending,0),l.stock_shortage
    from (values('shokry'),('elshamy')) b(key)
    left join t on t.branch_key=b.key
    left join public.branch_cycle_losses_v1 l on l.branch_key=b.key and l.cycle_start=p_cycle_start;
end; $$;
revoke all on function public.preview_inventory_cycle_shortages_v1(date) from public,anon,authenticated;
grant execute on function public.preview_inventory_cycle_shortages_v1(date) to anon,authenticated;
