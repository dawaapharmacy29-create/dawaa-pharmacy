CREATE OR REPLACE FUNCTION public.submit_purchase_return_v1(p_purchase_invoice_id uuid, p_return_reason text, p_items jsonb, p_notes text DEFAULT NULL::text, p_invoice_images text[] DEFAULT NULL::text[])
 RETURNS purchase_returns
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  v_account public.staff_accounts%rowtype;
  v_subject_id uuid;
  v_invoice public.purchase_invoices%rowtype;
  v_return_number text;
  v_total numeric := 0;
  v_row public.purchase_returns%rowtype;
begin
  select * into v_account from public.staff_accounts
  where id = public.dawaa_current_staff_account_id_strict()
    and coalesce(active,false) and coalesce(can_login,false);
  if not found then raise exception using errcode='42501', message='active staff actor required'; end if;

  v_subject_id := public.dawaa_current_staff_subject_uuid_v1();

  select * into v_invoice from public.purchase_invoices where id = p_purchase_invoice_id;
  if not found then raise exception using errcode='22023', message='purchase invoice not found'; end if;

  select coalesce(sum((item->>'total_value')::numeric), 0) into v_total
  from jsonb_array_elements(p_items) as item;

  v_return_number := 'RET-' || to_char(now(), 'YYYYMM') || '-' || lpad(nextval('public.purchase_return_number_seq')::text, 5, '0');

  insert into public.purchase_returns (
    return_number, purchase_invoice_id, invoice_number, supplier_id, supplier_name, branch,
    reported_by_staff_id, reported_by_name, return_reason, notes, invoice_images, items,
    total_returned_value, status, status_history
  ) values (
    v_return_number, v_invoice.id, coalesce(v_invoice.system_invoice_number, v_invoice.supplier_invoice_number),
    v_invoice.supplier_id, (select s.name from public.purchase_suppliers s where s.id=v_invoice.supplier_id), v_invoice.branch,
    v_subject_id, v_account.name, p_return_reason, p_notes, p_invoice_images, p_items,
    v_total, 'pending',
    jsonb_build_array(jsonb_build_object('status','pending','changed_by',v_account.name,'changed_at',now()))
  ) returning * into v_row;

  return v_row;
end;
$function$;
