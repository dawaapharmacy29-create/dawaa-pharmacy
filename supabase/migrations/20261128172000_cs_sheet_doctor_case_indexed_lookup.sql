do $migration$
declare
  v_before text := pg_get_functiondef('public.dawaa_cs_daily_tasks_submit_v1(jsonb)'::regprocedure);
  v_after text;
begin
  v_after := replace(v_before,
    $old$from public.sales_invoices v where btrim(v.customer_code) = v_code and v.branch = v_branch;$old$,
    $new$from public.sales_invoices v where nullif(btrim(v.customer_code), '') = v_code and v.branch = v_branch;$new$);
  if v_before = v_after then
    if strpos(v_before, $new$from public.sales_invoices v where nullif(btrim(v.customer_code), '') = v_code and v.branch = v_branch;$new$) > 0 then
      return;
    end if;
    raise exception 'Customer service sheet lookup no longer matches expected definition';
  end if;
  execute v_after;
end
$migration$;
