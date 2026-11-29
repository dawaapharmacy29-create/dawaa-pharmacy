-- Payroll attendance comes from approved management attendance. Delivery shifts are diagnostic only.
do $migration$
declare
  v_old text;
  v_new text;
begin
  v_old := pg_get_functiondef('public.payroll_cycle_preflight_v3(text,text)'::regprocedure);
  v_new := replace(v_old,
    '          and coalesce(ds.app_attendance_open_shifts,0)=0 and coalesce(ds.app_attendance_review_shifts,0)=0', '');
  v_new := replace(v_new,
    $line$    union all select staff_id,'delivery_app_attendance_review','حضور تطبيق الدليفري يحتاج مراجعة' from evaluated where is_delivery and (app_open_shifts>0 or app_review_shifts>0)$line$, '');
  if strpos(v_new, 'and coalesce(ds.app_attendance_open_shifts,0)=0') > 0
     or strpos(v_new, 'delivery_app_attendance_review') > 0 then
    raise exception 'Unexpected payroll preflight definition';
  end if;
  if v_new <> v_old then execute v_new; end if;

  v_old := pg_get_functiondef('public.dawaa_delivery_financial_preview_v2(uuid,text)'::regprocedure);
  v_new := replace(v_old, 'if v_snap.app_attendance_days=0 and v_payroll_days=0 and',
                          'if v_payroll_days=0 and');
  if strpos(v_new, 'if v_payroll_days=0 and (v_snap.orders_total>0 or v_snap.trips_total>0)') = 0 then
    raise exception 'Unexpected delivery preview definition';
  end if;
  if v_new <> v_old then execute v_new; end if;
end;
$migration$;
