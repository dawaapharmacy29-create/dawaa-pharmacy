-- «عميل جديد» = أول شرا في الصيدلية كلها، مش في الفرع ده بس (2026-12-08).
-- كود العميل واحد في الفرعين (نفس الكود ونفس الاسم)، فعميل شكري اللي بيشتري مرة من الشامي كان بيطلع «جديد»
-- في شيت هبه (زي حماده الزير، ١٣٠ فاتورة في شكري). دلوقتي بيتشاف في الفرعين.
do $$
declare
  v_def text := pg_get_functiondef('public.dawaa_cs_daily_tasks_build_v1'::regproc);
  v_old text := 'where o.customer_code = y.raw and o.branch = y.branch and o.invoice_date < v_y_from';
  v_new text := 'where o.customer_code = y.raw and o.branch in (''فرع شكري'', ''فرع الشامي'') and o.invoice_date < v_y_from';
begin
  if position(v_new in v_def) > 0 then
    return;
  end if;
  if position(v_old in v_def) = 0 then
    raise exception 'anchor not found in dawaa_cs_daily_tasks_build_v1';
  end if;
  execute replace(v_def, v_old, v_new);
end $$;
