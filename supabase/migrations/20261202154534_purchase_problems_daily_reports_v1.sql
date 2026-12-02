-- تقرير مشاكل المشتريات والتحويلات بيتحفظ كل ساعة في جدول purchase_problems_daily_reports
-- (صف لكل يوم: الأرقام، المشاكل، ونص التقرير جاهز)، عشان أي أداة متصلة بالتطبيق (زي انستينكت) تلاقيه وتقراه
-- من غير ما حد يفتح الصفحة.
-- ١) جسم التقرير اتنقل لـ dawaa_purchase_problems_day_core_v1 (داخلي)، والدالة اللي الصفحة بتنادي عليها
--    بتتأكد من الصلاحية وبعدين تناديه، فالنتيجة واحدة في الصفحة والجدول.

do $do$
declare
  d text := pg_get_functiondef('public.dawaa_purchase_problems_day_v1(date)'::regprocedure);
begin
  if position('perform public.purchase_review_actor_v1();' in d) = 0 then
    raise exception 'dawaa_purchase_problems_day_v1 changed shape; update this migration';
  end if;
  d := replace(d, 'public.dawaa_purchase_problems_day_v1(', 'public.dawaa_purchase_problems_day_core_v1(');
  d := replace(d, 'perform public.purchase_review_actor_v1();', '');
  execute d;
end;
$do$;

revoke all on function public.dawaa_purchase_problems_day_core_v1(date) from public, anon, authenticated;

create or replace function public.dawaa_purchase_problems_day_v1(p_day date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_catalog'
as $function$
begin
  perform public.purchase_review_actor_v1();
  return public.dawaa_purchase_problems_day_core_v1(p_day);
end;
$function$;

grant execute on function public.dawaa_purchase_problems_day_v1(date) to anon, authenticated;

-- ٢) الجدول: صف لكل يوم (اليوم = الفترة من ٩ الصبح اليوم اللي قبله لـ ٩ الصبح اليوم ده).
create table if not exists public.purchase_problems_daily_reports (
  day date primary key,
  period_from timestamp not null,
  period_to timestamp not null,
  problems_count integer not null default 0,
  problem_money numeric not null default 0,
  summary jsonb not null default '{}'::jsonb,
  report jsonb not null default '{}'::jsonb,
  report_text text not null default '',
  updated_at timestamptz not null default now()
);

comment on table public.purchase_problems_daily_reports is
  'تقرير مشاكل المشتريات والتحويلات اليومي (صيدليات دواء): صف لكل يوم، الفترة من ٩ الصبح اليوم اللي قبله لـ ٩ الصبح. report_text هو التقرير مكتوب جاهز للقراية. بيتحدث كل ساعة.';
comment on column public.purchase_problems_daily_reports.report_text is
  'التقرير كنص عربي جاهز: الأرقام، وكل مشكلة بفرعها ورقمها واللي سجلها وإيه المطلوب.';

alter table public.purchase_problems_daily_reports enable row level security;

drop policy if exists purchase_problems_daily_reports_read on public.purchase_problems_daily_reports;
create policy purchase_problems_daily_reports_read on public.purchase_problems_daily_reports
  for select to anon, authenticated
  using (exists (
    select 1 from public.staff_accounts sa
    where sa.id = public.dawaa_current_staff_account_id_strict()
      and sa.active is true and sa.can_login is true
      and lower(btrim(coalesce(sa.role, ''))) in ('general_manager', 'admin', 'executive_manager')));

revoke all on public.purchase_problems_daily_reports from anon, authenticated;
grant select on public.purchase_problems_daily_reports to anon, authenticated;

-- ٣) نص التقرير (نفس ترتيب «انسخ التقرير» في الصفحة).
create or replace function public.dawaa_purchase_problems_report_text_v1(r jsonb)
returns text
language sql
immutable
set search_path to 'public', 'pg_catalog'
as $function$
  with
  k(kind, label, todo, ord) as (values
    ('no_sale', 'تحويل وصل ومفيش بيع قصاده', 'الفرع التاني يسجل البيع لكود الفرع، أو الشراء اتسجل غلط', 1),
    ('no_purchase', 'بيع تحويل ومفيش شراء قصاده', 'الفرع اللي استلم يسجل الشراء، أو البيع اتعمل لكود الفرع بالغلط', 2),
    ('sale_zero', 'بيع التحويل متسجل بصفر', 'فاتورة البيع لازم تتعدل بقيمة الأصناف', 3),
    ('qty', 'كمية مختلفة بين البيع والشراء', 'صحح الكمية في الفاتورة الغلط', 4),
    ('buy_over_sell', 'سعر الشراء أعلى من سعر البيع', 'سعر الشراء اتكتب غلط أو سعر البيع محتاج يتحدث', 5),
    ('dup_supplier_no', 'رقم فاتورة المورد متكرر', 'ممكن تكون الفاتورة اتسجلت مرتين', 6),
    ('dup_sale', 'بيع تحويل متكرر محتمل', 'اتأكد إن الفاتورتين مش نفس التحويل اتسجل مرتين', 7),
    ('money', 'قيمة البيع مختلفة عن الشراء', 'راجع الأسعار في الفاتورتين', 8),
    ('partial', 'أصناف البيع مش هي أصناف الشراء', 'افتح التحويلات واربطهم بإيدك أو سجل المشكلة', 9),
    ('price_up', 'سعر زاد أكتر من ١٠٪ عن آخر شراء', 'اتأكد من السعر مع المورد', 10),
    ('lines_total', 'إجمالي الفاتورة مش بيساوي أصنافها', 'صنف ناقص أو سعر غلط في الفاتورة', 11),
    ('non_positive', 'فاتورة بصفر أو بالسالب', 'راجع الفاتورة', 12),
    ('saved_problem', 'الفريق سجلها مشكلة', 'تابع إنها اتصلحت', 13)),
  n as (
    select
      coalesce((x->>'transfers')::numeric, 0) transfers,
      coalesce((x->>'transfers_matched')::numeric, 0) + coalesce((x->>'transfers_auto_approved')::numeric, 0) auto,
      coalesce((x->>'transfers_approved')::numeric, 0) - coalesce((x->>'transfers_auto_approved')::numeric, 0) team,
      coalesce((x->>'transfers_with_problems')::numeric, 0) t_bad,
      coalesce((x->>'transfers_no_details')::numeric, 0) t_nod,
      coalesce((x->>'sales_without_purchase')::numeric, 0) swp,
      coalesce((x->>'duplicate_sales')::numeric, 0) dups,
      coalesce((x->>'purchases')::numeric, 0) purchases,
      coalesce((x->>'purchases_with_problems')::numeric, 0) p_bad,
      coalesce((x->>'purchases_approved')::numeric, 0) p_ok,
      coalesce((x->>'problem_money')::numeric, 0) money,
      coalesce((x->>'older_open')::numeric, 0) older
    from (select coalesce(r->'summary', '{}'::jsonb) x) s
  ),
  it as (
    select i, coalesce(k.label, i->>'kind') label, coalesce(k.todo, '') todo, coalesce(k.ord, 99) ord, i->>'kind' kind
    from jsonb_array_elements(coalesce(r->'items', '[]'::jsonb)) i
    left join k on k.kind = i->>'kind'
  ),
  g as (
    select ord, kind,
      '■ ' || label || ' (' || count(*) || ') — ' || todo || E'\n' ||
      string_agg('- ' || coalesce(i->>'branch', '') || ' · ' ||
                 case i->>'area' when 'transfer' then 'تحويل ' else 'شراء ' end || coalesce(i->>'serial', '') ||
                 ' · ' || round(coalesce((i->>'net')::numeric, 0)) || ' ج' ||
                 coalesce(' · ' || nullif(i->>'entered_by', ''), '') || ': ' || coalesce(i->>'detail', ''),
                 E'\n' order by i->>'at') block
    from it
    group by ord, kind, label, todo
  ),
  ppl as (
    select string_agg(name || ' ' || c, '، ' order by c desc, name) t
    from (select coalesce(nullif(btrim(coalesce(i->>'entered_by', i->>'sale_seller')), ''), 'مش معروف') name,
                 count(*) c
            from it group by 1) z
  ),
  old as (
    select string_agg('- ' || coalesce(o->>'branch', '') || ' · ' ||
                      case o->>'area' when 'transfer' then 'تحويل' else 'شراء' end ||
                      coalesce(' ' || nullif(o->>'serial', ''), '') ||
                      coalesce(' · ' || left(o->>'at', 10), '') ||
                      coalesce(': ' || nullif(o->>'note', ''), ''),
                      E'\n' order by o->>'at') t
    from jsonb_array_elements(coalesce(r->'older', '[]'::jsonb)) o
  )
  select concat_ws(E'\n',
    'تقرير مشاكل المشتريات والتحويلات — ' || (r->>'day'),
    'الفترة: من ' || replace(left(r->>'from', 16), 'T', ' ') || ' لـ ' || replace(left(r->>'to', 16), 'T', ' '),
    '',
    'التحويلات: ' || n.transfers || ' · مطابقة تلقائي ' || n.auto ||
      ' (' || case when n.transfers > 0 then round(n.auto * 100 / n.transfers) else 0 end || '٪)' ||
      ' · معتمدة من الفريق ' || n.team || ' · فيها مشاكل ' || n.t_bad ||
      case when n.t_nod > 0 then ' · من غير تفاصيل أصناف ' || n.t_nod else '' end,
    case when n.swp > 0 or n.dups > 0
         then 'بيع تحويل من غير شراء: ' || n.swp || ' · بيع متكرر محتمل: ' || n.dups end,
    'المشتريات العادية: ' || n.purchases || ' · فيها مشاكل ' || n.p_bad || ' · معتمدة من الفريق ' || n.p_ok,
    'قيمة الفواتير اللي فيها مشاكل: ' || round(n.money) || ' ج',
    case when n.older > 0 then 'مشاكل مفتوحة من أيام قبل كده: ' || n.older end,
    case when not exists (select 1 from it) then E'\nمفيش مشاكل جديدة في الفترة دي.' end,
    (select E'\n' || string_agg(block, E'\n\n' order by ord, kind) from g),
    (select E'\nالمشاكل حسب اللي سجل الفاتورة: ' || t from ppl where t is not null),
    (select E'\n■ مشاكل مفتوحة من قبل كده\n' || t from old where t is not null))
  from n;
$function$;

revoke all on function public.dawaa_purchase_problems_report_text_v1(jsonb) from public, anon, authenticated;

-- ٤) الحفظ: النهارده وامبارح (المشاكل بتتحل والاعتماد التلقائي بيكمل خلال اليوم).
create or replace function public.dawaa_purchase_problems_store_v1(p_day date default null)
returns integer
language plpgsql
security definer
set search_path to 'public', 'pg_catalog'
as $function$
declare
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  d date;
  r jsonb;
  v_n integer := 0;
begin
  foreach d in array case when p_day is null then array[v_today - 1, v_today] else array[p_day] end loop
    r := public.dawaa_purchase_problems_day_core_v1(d);
    insert into public.purchase_problems_daily_reports as t
      (day, period_from, period_to, problems_count, problem_money, summary, report, report_text, updated_at)
    values (d, (r->>'from')::timestamp, (r->>'to')::timestamp,
            jsonb_array_length(coalesce(r->'items', '[]'::jsonb)),
            coalesce((r->'summary'->>'problem_money')::numeric, 0), coalesce(r->'summary', '{}'::jsonb), r,
            public.dawaa_purchase_problems_report_text_v1(r), now())
    on conflict (day) do update set
      period_from = excluded.period_from, period_to = excluded.period_to,
      problems_count = excluded.problems_count, problem_money = excluded.problem_money,
      summary = excluded.summary, report = excluded.report,
      report_text = excluded.report_text, updated_at = excluded.updated_at;
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$function$;

revoke all on function public.dawaa_purchase_problems_store_v1(date) from public, anon, authenticated;

-- كل ساعة بعد الاعتماد التلقائي (اللي بيشتغل دقيقة ٥٠).
select cron.unschedule(jobid) from cron.job where jobname = 'dawaa-purchase-problems-store-v1';
select cron.schedule('dawaa-purchase-problems-store-v1', '57 * * * *',
  'select public.dawaa_purchase_problems_store_v1();');

-- آخر ١٤ يوم من الأول.
select public.dawaa_purchase_problems_store_v1(d::date)
from generate_series((now() at time zone 'Africa/Cairo')::date - 13,
                     (now() at time zone 'Africa/Cairo')::date, interval '1 day') d;
