-- «تقرير دورة المشتريات» reads the ePlus uploads.
--
-- Both functions read purchase_invoices (the Base44 copy, retired 2026-12-09, last rows 2026-12-01 for الشامي and
-- 2026-12-08 for شكري) and purchase_returns (no row ever), so the cycle total stopped moving and the approved
-- returns were always 0. Purchases now come only from the ePlus files uploaded on /purchase-review:
--   * purchase_review_invoices: one row per purchase invoice; net is after returns, discount, expenses and tax.
--   * A return to the supplier is the return quantity on the invoice's own lines, so the returned value of an
--     invoice is gross - discount + expenses + tax - net (checked 2026-12-10 against sum(return_qty * buy_price) of
--     its lines: the same on every invoice of the cycle).
-- Invoices the reviewer excluded (purchase_review_invoice_flags.excluded) are left out.
-- Signatures and result columns are unchanged, so the page keeps working as it is.

create or replace function public.get_purchase_cycle_report_v2(
  p_reference_date date default (timezone('Africa/Cairo'::text, now()))::date,
  p_default_cycle_day integer default 10
)
returns table(branch text, invoice_count integer, gross_purchases numeric, approved_returns numeric, net_purchases numeric, avg_invoice_value numeric)
language sql
stable
security definer
set search_path to 'public', 'pg_catalog'
as $function$
  with bounds as (
    select case when extract(day from p_reference_date) >= p_default_cycle_day
      then make_date(extract(year from p_reference_date)::int, extract(month from p_reference_date)::int, p_default_cycle_day)
      else (make_date(extract(year from p_reference_date)::int, extract(month from p_reference_date)::int, p_default_cycle_day) - interval '1 month')::date
    end as cycle_start
  ),
  inv as (
    select i.branch,
           i.gross - i.discount + i.expenses + i.tax as before_returns,
           greatest(round(i.gross - i.discount + i.expenses + i.tax - i.net, 2), 0) as returned,
           i.net
    from public.purchase_review_invoices i
    cross join bounds b
    where i.invoice_day >= b.cycle_start
      and i.invoice_day < (b.cycle_start + interval '1 month')::date
      and not exists (
        select 1 from public.purchase_review_invoice_flags f
        where f.store = i.store and f.serial = i.serial and f.excluded
      )
  )
  select inv.branch,
         count(*)::int,
         round(sum(inv.before_returns), 2),
         round(sum(inv.returned), 2),
         round(sum(inv.net), 2),
         case when count(*) > 0 then round(sum(inv.net) / count(*), 2) else 0 end
  from inv
  where inv.branch in ('فرع شكري', 'فرع الشامي')
  group by inv.branch
  order by 1;
$function$;

-- ePlus carries the name of whoever entered the invoice, not a staff id: the name is linked to a staff row only
-- when exactly one active staff member has it.
create or replace function public.get_purchase_data_entry_leaderboard_v1(
  p_cycle_start_day integer default 10,
  p_reference_date date default (timezone('Africa/Cairo'::text, now()))::date
)
returns table(staff_id uuid, staff_name text, branch text, invoice_count integer, total_value numeric)
language sql
stable
security definer
set search_path to 'public', 'pg_catalog'
as $function$
  with bounds as (
    select case when extract(day from p_reference_date) >= p_cycle_start_day
      then make_date(extract(year from p_reference_date)::int, extract(month from p_reference_date)::int, p_cycle_start_day)
      else (make_date(extract(year from p_reference_date)::int, extract(month from p_reference_date)::int, p_cycle_start_day) - interval '1 month')::date
    end as cycle_start
  ),
  inv as (
    select coalesce(nullif(btrim(i.entered_by), ''), 'غير معروف') as entered_by, i.branch, i.net
    from public.purchase_review_invoices i
    cross join bounds b
    where i.invoice_day >= b.cycle_start
      and i.invoice_day < (b.cycle_start + interval '1 month')::date
      and not exists (
        select 1 from public.purchase_review_invoice_flags f
        where f.store = i.store and f.serial = i.serial and f.excluded
      )
  ),
  named as (
    select btrim(s.name) as name, (array_agg(s.id))[1] as id
    from public.staff s
    where coalesce(s.active, s.is_active, true)
    group by btrim(s.name)
    having count(*) = 1
  )
  select n.id, inv.entered_by, inv.branch, count(*)::int, round(sum(inv.net), 2)
  from inv
  left join named n on n.name = inv.entered_by
  group by n.id, inv.entered_by, inv.branch
  order by count(*) desc;
$function$;
