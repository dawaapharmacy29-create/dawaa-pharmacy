-- Quantity evidence is restricted to the management error report.
create or replace function public.dawaa_cs_quantity_evidence_v1(e public.cs_purchase_doctor_errors)
returns jsonb language plpgsql stable set search_path = public, pg_catalog as $$
declare
  c public.cs_transfer_checks;
  v_branch text;
  v_sales text[];
  v_purchase jsonb := '[]';
  v_sale jsonb := '[]';
  v_comparable boolean := false;
begin
  if e.kind <> 'transfer' or not ('qty' = any(e.problems)) then return null; end if;

  if split_part(e.ref, '|', 1) = 'sale' then
    v_branch := split_part(e.ref, '|', 2);
    v_sales := array[split_part(e.ref, '|', 3)];
  else
    select * into c from public.cs_transfer_checks
    where purchase_store = split_part(e.ref, '|', 1)
      and purchase_serial = split_part(e.ref, '|', 2)
      and receiving_branch = e.branch;
    v_branch := c.sale_branch;
    v_sales := array_remove(array_prepend(c.sale_invoice, c.extra_sales), null);
    select coalesce(jsonb_agg(jsonb_build_object('code', l.code, 'name', l.name, 'qty', l.qty)
                              order by l.line_no), '[]')
      into v_purchase
    from public.purchase_review_invoice_lines l
    join public.purchase_review_invoices i using (store, serial)
    where i.store = split_part(e.ref, '|', 1) and i.serial = split_part(e.ref, '|', 2)
      and i.branch = e.branch and i.invoice_day = e.invoice_day;

    v_comparable := cardinality(v_sales) = 1 and not exists (
      select 1 from public.cs_transfer_checks other
      where other.id <> c.id and other.sale_branch = c.sale_branch
        and (other.sale_invoice = c.sale_invoice or c.sale_invoice = any(other.extra_sales))
    );
  end if;

  with candidates as (
    select s.id, s.invoice_number, count(*) over (partition by s.invoice_number) as matches
    from public.sales_invoices s
    where s.branch = v_branch and s.invoice_number = any(v_sales)
      and s.customer_code = public.dawaa_cs_transfer_customer_code_v1(public.dawaa_cs_other_branch_v1(v_branch))
      and s.invoice_date >= ((e.invoice_day - 1)::timestamp at time zone 'Africa/Cairo')
      and s.invoice_date < ((e.invoice_day + 2)::timestamp at time zone 'Africa/Cairo')
  )
  select coalesce(jsonb_agg(jsonb_build_object('code', it.product_code, 'name', it.product_name,
                          'qty', it.quantity) order by candidate.invoice_number, it.line_no), '[]')
    into v_sale
  from candidates candidate join public.sales_invoice_items_v21 it on it.invoice_id = candidate.id
  where candidate.matches = 1;

  return jsonb_build_object('purchase', v_purchase, 'sale', v_sale,
    'comparable', coalesce(v_comparable, false) and jsonb_array_length(v_purchase) > 0
      and jsonb_array_length(v_sale) > 0);
end;
$$;
revoke all on function public.dawaa_cs_quantity_evidence_v1(public.cs_purchase_doctor_errors)
  from public, anon, authenticated;

create or replace function public.dawaa_cs_doctor_errors_v3(p_from date default null, p_to date default null)
returns jsonb language plpgsql stable security definer set search_path = public, pg_catalog as $$
declare
  report jsonb := public.dawaa_cs_doctor_errors_v2(p_from, p_to);
begin
  return jsonb_set(report, '{rows}', (
    select coalesce(jsonb_agg(
      case when e.kind = 'transfer' and 'qty' = any(e.problems)
        then r.row || jsonb_build_object('quantity_evidence', public.dawaa_cs_quantity_evidence_v1(e))
        else r.row end order by r.ordinality), '[]')
    from jsonb_array_elements(report->'rows') with ordinality r(row, ordinality)
    left join public.cs_purchase_doctor_errors e on e.id = (r.row->>'id')::uuid
  ));
end;
$$;
revoke all on function public.dawaa_cs_doctor_errors_v3(date, date) from public, anon, authenticated;
grant execute on function public.dawaa_cs_doctor_errors_v3(date, date) to anon, authenticated;

create or replace function public.dawaa_cs_doctor_error_decide_v3(
  p_id uuid, p_outcome text, p_staff_id uuid default null, p_note text default null, p_points numeric default null
)
returns jsonb language plpgsql security definer set search_path = public, pg_catalog as $$
declare
  v_problems text[];
begin
  perform public.purchase_review_actor_v1();
  select problems into v_problems from public.cs_purchase_doctor_errors where id = p_id for update;
  if not found then raise exception 'unknown_invoice'; end if;
  if p_outcome is distinct from 'dismissed' and not ('qty' = any(v_problems)) then
    raise exception 'quantity_deduction_only';
  end if;
  return public.dawaa_cs_doctor_error_decide_v2(p_id, p_outcome, p_staff_id, p_note, p_points);
end;
$$;
revoke all on function public.dawaa_cs_doctor_error_decide_v3(uuid, text, uuid, text, numeric) from public, anon, authenticated;
grant execute on function public.dawaa_cs_doctor_error_decide_v3(uuid, text, uuid, text, numeric) to anon, authenticated;
