-- شراء تحويل متكرر: لو شراءين (أو أكتر) كل واحد فيهم مطابق لوحده لنفس فاتورة البيع بالكامل، يبقى التحويل
-- اتسجل شراء مرتين (زي 13310 و13312 في الشامي على بيع 85129). قبل كده الاتنين كانوا بيبانوا «مطابق»،
-- ولما الفريق يعتمد التاني كان بيشيل اعتماد الأول (البيع الواحد ليه شراء واحد).
-- دلوقتي بيبانوا «شراء تحويل متكرر محتمل» في التقرير ومش بيتعمدوا تلقائي.
-- وكمان الاعتماد التلقائي وحفظ التقرير بقوا كل ١٠ دقايق بدل كل ساعة، عشان أول ما المشتريات تترفع يتعمد المطابق.

do $do$
declare
  d text := pg_get_functiondef('public.dawaa_transfer_match_v1(timestamp, timestamp)'::regprocedure);
  v_old text := $x$      else 'matched'$x$;
  v_new text := $x$      when q.how in ('single', 'multi') and exists (
             select 1 from tq2 o
             where (o.store, o.serial) <> (q.store, q.serial) and o.sale_branch = q.sale_branch
               and o.how in ('single', 'multi') and o.sale_list && q.sale_list) then 'dup_purchase'
      else 'matched'$x$;
begin
  if position(v_old in d) = 0 or position('dup_purchase' in d) > 0 then
    raise exception 'dawaa_transfer_match_v1 changed shape; update this migration';
  end if;
  execute replace(d, v_old, v_new);
end;
$do$;

do $do$
declare
  d text := pg_get_functiondef('public.dawaa_purchase_problems_day_core_v1(date)'::regprocedure);
  v_list text := $x$('no_sale', 'partial', 'qty', 'sale_zero', 'money', 'saved_problem')$x$;
  v_case text := $x$             when 'saved_problem' then 'الفريق سجلها مشكلة'$x$;
begin
  if position(v_list in d) = 0 or position(v_case in d) = 0 or position('dup_purchase' in d) > 0 then
    raise exception 'dawaa_purchase_problems_day_core_v1 changed shape; update this migration';
  end if;
  d := replace(d, v_list, $x$('no_sale', 'partial', 'qty', 'sale_zero', 'money', 'dup_purchase', 'saved_problem')$x$);
  d := replace(d, v_case, $x$             when 'dup_purchase' then 'نفس فاتورة البيع ' || t.sale_invoice || ' متربطة كمان بشراء '
               || coalesce((select string_agg(o.serial, ' و' order by o.serial) from tr o
                             where o.serial <> t.serial and o.sale_branch = t.sale_branch
                               and o.sale_invoices && t.sale_invoices), 'تاني')
               || ' — غالبًا التحويل اتسجل شراء مرتين'
$x$ || v_case);
  execute d;
end;
$do$;

revoke all on function public.dawaa_purchase_problems_day_core_v1(date) from public, anon, authenticated;
revoke all on function public.dawaa_transfer_match_v1(timestamp, timestamp) from public, anon, authenticated;

do $do$
declare
  d text := pg_get_functiondef('public.dawaa_purchase_problems_report_text_v1(jsonb)'::regprocedure);
  v_old text := $x$    ('dup_sale', 'بيع تحويل متكرر محتمل',$x$;
begin
  if position(v_old in d) = 0 or position('dup_purchase' in d) > 0 then
    raise exception 'dawaa_purchase_problems_report_text_v1 changed shape; update this migration';
  end if;
  execute replace(d, v_old, $x$    ('dup_purchase', 'شراء تحويل متكرر محتمل', 'امسح الشراء الزيادة أو صحح ربطه بالبيع الصح', 6),
$x$ || v_old);
end;
$do$;

revoke all on function public.dawaa_purchase_problems_report_text_v1(jsonb) from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'dawaa-transfer-auto-approve-v1';
select cron.schedule('dawaa-transfer-auto-approve-v1', '*/10 * * * *',
  'select public.dawaa_cs_transfer_auto_approve_recent_v1();');

select cron.unschedule(jobid) from cron.job where jobname = 'dawaa-purchase-problems-store-v1';
select cron.schedule('dawaa-purchase-problems-store-v1', '3-59/10 * * * *',
  'select public.dawaa_purchase_problems_store_v1();');

select public.dawaa_purchase_problems_store_v1(d::date)
from generate_series((now() at time zone 'Africa/Cairo')::date - 13,
                     (now() at time zone 'Africa/Cairo')::date, interval '1 day') d;
