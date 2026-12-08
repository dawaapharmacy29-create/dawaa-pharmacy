-- زرار «اقفلي الشكوى» كان بيظهر بعد أي نتيجة للفريق، حتى «اتبعتت رسالة» و«اتبلغ الفرع» (محدش كلّم العميل فعلًا)،
-- واتقفلت كده شكوى العميل 1923. دلوقتي complaint_team فيها talked = العميل رد واتكلم (اتكلم وتمام / هيشتري)،
-- والكارت بيعرض زرار القفل بس لما talked.
do $$
declare
  d text := pg_get_functiondef('public.dawaa_cs_lead_customers_v1()'::regprocedure);
  a text := E'''complaint_team'', (select jsonb_build_object(''day'', q.queue_date, ''result'', public.dawaa_cs_task_result_label_v1(q.result),';
begin
  if position('''talked''' in d) > 0 then return; end if;
  if position(a in d) = 0 then raise exception 'anchor missing in lead customers'; end if;
  execute replace(d, a, a || E' ''talked'', q.result in (''done_ok'', ''will_buy''),');
end $$;
