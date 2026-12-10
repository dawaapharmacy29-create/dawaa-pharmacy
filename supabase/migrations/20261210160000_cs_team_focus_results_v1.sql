-- فريق خدمة العملاء: مهام أقل وأهم، الرسالة محاولة مش «خلصت»، المسابقة للفريق الحالي، و«نتيجتي» لكل واحدة.
-- (صاحب الصيدلية 2026-12-10)
--  * حد أقصى ٦٠ مهمة في اليوم لكل واحدة (member_daily_max)، بالأهمية: شكاوي ← حالات الدكاترة ← متابعات ميعادها جه ←
--    عملاء جداد ← حضانة ← طلبات ← اطمئنان بعد فاتورة ← اختفى. حالات الدكاترة والشكاوي عمرها ما بتتشال.
--    اللي بيتشال بيرجع لوحده الأيام الجاية (المتابعة والعميل الجديد والحضانة والطلبات بيتلقطوا تاني).
--  * «منتظم ميعاده جه» و«شراه قلّ» مابقوش مكالمات جديدة: اللي ماتكلموش اشتروا زي اللي اتكلموا أو أكتر.
--  * «مردش واتبعتله رسالة» محاولة: بترجع بعد يومين لحد ٣ محاولات، زي «مردش».
--  * dawaa_cs_my_results_v1: نتيجة كل واحدة بجد (مين رجع اشترى بعد مكالمتها قصاد اللي ماحدش كلمه).

alter table public.customer_service_daily_task_settings
  add column if not exists member_daily_max integer not null default 60;

alter table public.cs_skipped_calls_v1 drop constraint if exists cs_skipped_calls_v1_why_check;
alter table public.cs_skipped_calls_v1 add constraint cs_skipped_calls_v1_why_check
  check (why = any (array['came_back', 'resting', 'lead_owned', 'over_cap', 'dropped_source']));

create or replace function public.dawaa_cs_task_next_date_v1(p_source text, p_result text, p_attempt integer, p_day date)
 returns date
 language sql
 immutable
as $function$
  select case
    when p_result = 'no_answer' then case when coalesce(p_attempt, 1) < 3 then p_day + 1 end
    when p_result in ('wrong_number', 'not_needed') then null
    when p_result = 'complaint' then p_day + 1
    when p_result in ('will_buy', 'wants_item', 'branch_notified') then p_day + 2
    when p_result = 'registered' and p_source = 'new_customer' then p_day + 7
    -- رسالة من غير ما يرد = محاولة: بعد يومين، لحد ٣ محاولات.
    when p_result = 'message_sent' then case when coalesce(p_attempt, 1) < 3 then p_day + 2 end
    when p_result = 'done_ok' and p_source = 'declining' then p_day + 14
    when p_result = 'done_ok' and p_source = 'lost' then p_day + 30
    when p_result = 'done_ok' and p_source = 'request' then p_day + 2
    else null end;
$function$;

create or replace function public.dawaa_cs_daily_cap_apply_v1(p_day date default null)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'pg_catalog'
as $function$
declare
  v_day date := coalesce(p_day, (now() at time zone 'Africa/Cairo')::date);
  s public.customer_service_daily_task_settings;
  v_max integer;
  v jsonb;
begin
  perform public.dawaa_cs_tasks_actor_v1(false);
  select * into s from public.customer_service_daily_task_settings where id = 1;
  v_max := greatest(coalesce(s.member_daily_max, 60), 10);
  drop table if exists pg_temp.cs_cap_cut;

  create temporary table cs_cap_cut on commit drop as
  with t as (
    select q.*,
           q.result is null and q.status = 'not_started'
             and q.source <> 'doctor_case' and not coalesce((q.metadata->>'complaint')::boolean, false)
             and not exists (select 1 from public.customer_service_followup_events e where e.queue_item_id = q.id) as cuttable,
           q.source in ('regular_due', 'declining') and not (q.metadata ? 'carried_from') as dropped
    from public.customer_service_daily_queue_items q
    where q.queue_date = v_day and q.assigned_staff_id is not null
      and q.assigned_staff_id is distinct from s.lead_staff_account_id
  ), ranked as (
    select t.*,
           row_number() over (
             partition by t.assigned_staff_id
             order by (not t.cuttable) desc,
                      coalesce((t.metadata->>'complaint')::boolean, false) desc,
                      (t.metadata ? 'carried_from') desc,
                      case t.source when 'new_customer' then 1 when 'uncoded_note' then 1 when 'incubation' then 2
                                    when 'request' then 3 when 'big_invoice' then 4 else 5 end,
                      coalesce((t.metadata->>'value')::numeric, 0) desc, t.id) as rn
    from t where not (t.dropped and t.cuttable)
  )
  select t.id, t.branch, nullif(btrim(t.customer_code), '') as code, t.source, 'dropped_source'::text as why
  from t where t.dropped and t.cuttable
  union all
  select r.id, r.branch, nullif(btrim(r.customer_code), ''), r.source, 'over_cap'
  from ranked r where r.cuttable and r.rn > v_max;

  insert into public.cs_skipped_calls_v1 (queue_date, branch, code, source, why)
  select v_day, c.branch, c.code, c.source, c.why from cs_cap_cut c where c.code is not null
  on conflict (queue_date, branch, code, source) do update set why = excluded.why;
  delete from public.customer_service_daily_queue_items q using cs_cap_cut c where q.id = c.id;

  select coalesce(jsonb_object_agg(why, n), '{}'::jsonb) into v
  from (select why, count(*) as n from cs_cap_cut group by 1) z;
  return v || jsonb_build_object('max', v_max);
end;
$function$;


-- بناء المهام: «رسالة» بتزوّد رقم المحاولة، اللي اختفوا بس من البروفايل، والحد الأقصى في الآخر.
CREATE OR REPLACE FUNCTION public.dawaa_cs_daily_tasks_build_v1(p_date date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'pg_catalog'
AS $function$
declare
  a public.staff_accounts;
  v_day date := coalesce(p_date, (now() at time zone 'Africa/Cairo')::date);
  v_yesterday date;
  s public.customer_service_daily_task_settings;
  v_on_duty integer;
  v_pooled boolean;
  v_y_from timestamptz;
  v_y_to timestamptz;
  v_counts jsonb;
  v_lead text;
  v_lead_cap integer;
  v_pass integer;
begin
  a := public.dawaa_cs_tasks_actor_v1(false);
  if v_day <> (now() at time zone 'Africa/Cairo')::date then raise exception 'بناء المهام لليوم الحالي فقط'; end if;
  v_yesterday := v_day - 1;
  v_y_from := v_yesterday::timestamp at time zone 'Africa/Cairo';
  v_y_to := v_day::timestamp at time zone 'Africa/Cairo';
  drop table if exists pg_temp.cs_y, pg_temp.cs_m, pg_temp.cs_cap, pg_temp.cs_rest;

  select * into s from public.customer_service_daily_task_settings where id = 1;
  select sa.id::text into v_lead from public.staff_accounts sa
  where sa.id::text = s.lead_staff_account_id and coalesce(sa.active, false) and coalesce(sa.can_login, false);
  v_lead_cap := case when v_lead is null then 0 else coalesce(s.lead_daily_cap, 10) end;

  create temporary table cs_m (branch text, member text, ord integer, owner boolean) on commit drop;
  with duty as (
    select m->>'staff_account_id' as member, ord, public.dawaa_cs_member_branch_v1(m, v_day) as home
    from jsonb_array_elements(coalesce(s.members, '[]'::jsonb)) with ordinality as t(m, ord)
    join public.staff_accounts sa on sa.id::text = m->>'staff_account_id' and coalesce(sa.active, false)
    where not coalesce((m->>'on_leave')::boolean, false) and nullif(m->>'staff_account_id', '') is not null
      and m->>'staff_account_id' is distinct from v_lead
  )
  insert into cs_m
  select b.branch, d.member, d.ord::integer, d.home = b.branch
  from duty d cross join (values ('فرع شكري'), ('فرع الشامي')) as b(branch)
  where d.home is null or d.home = b.branch;
  select count(distinct member) into v_on_duty from cs_m;
  v_pooled := (select count(distinct branch) from cs_m) < 2;
  if v_pooled then
    delete from cs_m;
    insert into cs_m
    select b.branch, m->>'staff_account_id', ord::integer, false
    from jsonb_array_elements(coalesce(s.members, '[]'::jsonb)) with ordinality as t(m, ord)
    join public.staff_accounts sa on sa.id::text = m->>'staff_account_id' and coalesce(sa.active, false)
    cross join (values ('فرع شكري'), ('فرع الشامي')) as b(branch)
    where not coalesce((m->>'on_leave')::boolean, false) and nullif(m->>'staff_account_id', '') is not null
      and m->>'staff_account_id' is distinct from v_lead;
  end if;

  create temporary table cs_cap on commit drop as
  select b.branch,
         (case when v_pooled then ceil(coalesce(s.daily_cap, 25) * greatest(v_on_duty, 1) / 2.0)
               else coalesce(s.daily_cap, 25) * ((select count(*) from cs_m m where m.branch = b.branch and m.owner)
                                                 + (select count(*) from cs_m m where m.branch = b.branch and not m.owner) / 2.0)
          end)::integer as cap
  from (values ('فرع شكري'), ('فرع الشامي')) as b(branch);

  create temporary table cs_rest on commit drop as
  select distinct q.branch, substr(q.customer_key, 3) as code
  from public.customer_service_daily_queue_items q
  where q.customer_key like 'c:%' and q.queue_date between v_day - 7 and v_day - 1 and q.result is not null
  union
  select p.branch, p.code from public.cs_customer_profile_v1 p
  where p.no_answer_streak >= 3 and p.last_contact_day >= v_day - 30;

  insert into public.customer_service_daily_queue_items
    (queue_date, branch, customer_key, customer_id, customer_code, customer_name, customer_phone, source, priority, reason,
     status, next_followup_date, assigned_staff_id, attempt_no, created_by, created_by_name, metadata)
  select v_day, q.branch, q.customer_key, q.customer_id, q.customer_code, q.customer_name, q.customer_phone, q.source, '1',
         'متابعة: ' || coalesce(public.dawaa_cs_task_result_label_v1(q.result), '') ||
           coalesce(' — ' || nullif(q.result_note, ''), ''),
         'not_started', null,
         case when q.assigned_staff_id = v_lead
                or exists (select 1 from cs_m m where m.branch = q.branch and m.member = q.assigned_staff_id)
              then q.assigned_staff_id end,
         case when q.result in ('no_answer', 'message_sent') then q.attempt_no + 1 else 1 end,
         a.id::text, coalesce(a.name, a.username),
         q.metadata || jsonb_build_object('carried_from', q.id, 'carried_from_date', q.queue_date,
                                          'complaint', coalesce(q.outcome = 'complaint', false))
  from (
    select distinct on (branch, customer_key) *
    from public.customer_service_daily_queue_items
    where queue_date between v_day - 60 and v_day - 1 and result is not null
    order by branch, customer_key, queue_date desc
  ) q
  where q.next_followup_date is not null and q.next_followup_date <= v_day
  on conflict (queue_date, branch, customer_key) do nothing;

  -- incubation retry cap: at most 20 carried incubation calls a day per branch, oldest first; the rest wait.
  delete from public.customer_service_daily_queue_items x
  using (
    select q.id, row_number() over (partition by q.branch
                                    order by (q.result is not null) desc, q.metadata->>'carried_from_date', q.id) as rn
    from public.customer_service_daily_queue_items q
    where q.queue_date = v_day and q.source = 'incubation' and q.metadata ? 'carried_from'
  ) r
  where x.id = r.id and r.rn > 20 and x.result is null;

  create temporary table cs_y on commit drop as
  select y.branch, y.raw, btrim(y.raw) as code, y.net, li.customer_name as name, li.phone
  from (
    select v.branch, v.customer_code as raw, sum(coalesce(v.net_amount, v.total_amount, 0)) as net
    from public.dawaa_sales_invoices_dashboard_v1 v
    where v.invoice_date >= v_y_from and v.invoice_date < v_y_to
      and v.branch in ('فرع شكري', 'فرع الشامي')
      and nullif(btrim(v.customer_code), '') is not null and btrim(v.customer_code) <> '7'
    group by 1, 2
  ) y
  join (
    select distinct on (o.branch, o.customer_code) o.branch, o.customer_code, o.customer_name,
           nullif(regexp_replace(coalesce(nullif(o.whatsapp_phone, ''), nullif(o.customer_phone, ''), o.phone, ''), '\D', '', 'g'), '') as phone,
           coalesce(o.customer_name, '') !~ '(صيدلي|مستشف|مصنع|شرك|دواء |عياد|مركز|معمل|مستوصف)'
             and coalesce(o.invoice_category, '') not like 'internal%'
             and coalesce(o.customer_type, '') <> 'internal_account' as is_person
    from public.sales_invoices o
    where o.branch in ('فرع شكري', 'فرع الشامي') and o.invoice_date >= v_y_from and o.invoice_date < v_y_to
    order by o.branch, o.customer_code, o.invoice_date desc
  ) li on li.branch = y.branch and li.customer_code = y.raw
  where li.is_person;

  insert into public.customer_service_daily_queue_items
    (queue_date, branch, customer_key, customer_code, customer_name, customer_phone, source, priority, reason, status,
     created_by, created_by_name, metadata)
  select v_day, y.branch, 'c:' || y.code, y.code, coalesce(nullif(y.name, ''), y.code), y.phone, 'new_customer', '2',
         'أول شرا امبارح بـ ' || round(y.net) || ' ج: سجّله على التليفون وابعت الترحيب', 'not_started',
         a.id::text, coalesce(a.name, a.username), jsonb_build_object('value', round(y.net), 'stage', 'new')
  from cs_y y
  where not exists (
    select 1 from public.sales_invoices o
    where o.customer_code = y.raw and o.branch in ('فرع شكري', 'فرع الشامي') and o.invoice_date < v_y_from
  )
  on conflict (queue_date, branch, customer_key) do nothing;

  -- أيام من غير شيت (الجمعة) أو ملف مبيعات متأخر: العميل الجديد من آخر أسبوع اللي ماتعملوش أي مهمة.
  insert into public.customer_service_daily_queue_items
    (queue_date, branch, customer_key, customer_code, customer_name, customer_phone, source, priority, reason, status,
     created_by, created_by_name, metadata)
  select distinct on (btrim(f.customer_code))
         v_day, f.branch, 'c:' || btrim(f.customer_code), btrim(f.customer_code),
         coalesce(nullif(f.customer_name, ''), btrim(f.customer_code)),
         nullif(regexp_replace(coalesce(nullif(f.whatsapp_phone, ''), nullif(f.customer_phone, ''), f.phone, ''), '\D', '', 'g'), ''),
         'new_customer', '2',
         'أول شرا يوم ' || to_char((f.invoice_date at time zone 'Africa/Cairo')::date, 'DD/MM') || ' بـ ' ||
           round(coalesce(f.net_amount, f.total_amount, 0)) || ' ج: سجّله على التليفون وابعت الترحيب',
         'not_started', a.id::text, coalesce(a.name, a.username),
         jsonb_build_object('value', round(coalesce(f.net_amount, f.total_amount, 0)), 'stage', 'new', 'late', true)
  from public.sales_invoices f
  where f.branch in ('فرع شكري', 'فرع الشامي')
    and f.invoice_date >= v_y_from - interval '6 days' and f.invoice_date < v_y_from
    and nullif(btrim(f.customer_code), '') is not null and btrim(f.customer_code) <> '7'
    and coalesce(f.customer_name, '') !~ '(صيدلي|مستشف|مصنع|شرك|دواء |عياد|مركز|معمل|مستوصف)'
    and coalesce(f.invoice_category, '') not like 'internal%'
    and coalesce(f.customer_type, '') <> 'internal_account'
    and not exists (select 1 from public.sales_invoices o
                    where o.customer_code = f.customer_code and o.branch in ('فرع شكري', 'فرع الشامي')
                      and o.invoice_date < f.invoice_date)
    and not exists (select 1 from public.customer_service_daily_queue_items q
                    where q.customer_code = btrim(f.customer_code)
                      and q.queue_date >= (f.invoice_date at time zone 'Africa/Cairo')::date)
  order by btrim(f.customer_code), f.invoice_date
  on conflict (queue_date, branch, customer_key) do nothing;

  insert into public.customer_service_daily_queue_items
    (queue_date, branch, customer_key, customer_code, customer_name, customer_phone, source, priority, reason, status,
     created_by, created_by_name, metadata)
  select v_day, y.branch, 'c:' || y.code, y.code, coalesce(nullif(y.name, ''), y.code), coalesce(y.phone, p.phone),
         'big_invoice', '3',
         case when p.tier = 'A' then 'عميل مهم — ' else '' end ||
           'اشترى امبارح بـ ' || round(y.net) || ' ج: اطمّن عليه واسأله عن الخدمة', 'not_started',
         a.id::text, coalesce(a.name, a.username),
         jsonb_build_object('value', round(y.net), 'tier', p.tier, 'stage', p.stage, 'health', p.health)
  from cs_y y
  join public.cs_customer_profile_v1 p on p.branch = y.branch and p.code = y.code and p.tier in ('A', 'B')
  where y.net >= s.big_invoice_min
    and not exists (select 1 from cs_rest r where r.branch = y.branch and r.code = y.code)
  order by y.net desc
  on conflict (queue_date, branch, customer_key) do nothing;

  insert into public.customer_service_daily_queue_items
    (queue_date, branch, customer_key, customer_code, customer_name, customer_phone, source, priority, reason, status,
     created_by, created_by_name, metadata)
  select v_day, r.branch, 'r:' || r.id, nullif(btrim(r.customer_code), ''), coalesce(nullif(r.customer_name, ''), 'عميل'),
         nullif(regexp_replace(coalesce(r.customer_phone, ''), '\D', '', 'g'), ''), 'request', '4',
         case when r.status = 'available' then 'الصنف اتوفر: بلّغ الفرع يكلم العميل ويعمل الأوردر — '
              else 'طلب مفتوح من ' || to_char(r.created_at at time zone 'Africa/Cairo', 'DD/MM') || ': تابع توفيره — ' end
           || coalesce(r.medicine_name, ''),
         'not_started', a.id::text, coalesce(a.name, a.username), jsonb_build_object('request_id', r.id, 'request_status', r.status)
  from (
    select r.*, row_number() over (partition by r.branch order by (r.status = 'available') desc, r.created_at desc) as rn
    from public.customer_requests r
    where r.branch in ('فرع شكري', 'فرع الشامي')
      and ((r.status = 'available' and r.created_at >= now() - interval '45 days')
           or (r.status in ('new', 'searching_suppliers', 'sourcing')
               and r.created_at < now() - interval '2 days' and r.created_at >= now() - interval '10 days'))
      and not exists (
        select 1 from public.customer_service_daily_queue_items x
        where x.branch = r.branch and x.customer_key = 'r:' || r.id
          and x.queue_date between v_day - 45 and v_day - 1
      )
  ) r
  join cs_cap c on c.branch = r.branch
  where r.rn <= greatest(3, ceil(c.cap * 0.25))
  on conflict (queue_date, branch, customer_key) do nothing;

  -- 4b. Group requests: asked in the WhatsApp group 3–10 days ago, still open, and no purchase since. One call each,
  --     at most a quarter of each branch's capacity; the branch's tier A customers go to the lead within her share.
  insert into public.customer_service_daily_queue_items
    (queue_date, branch, customer_key, customer_code, customer_name, customer_phone, source, priority, reason, status,
     created_by, created_by_name, metadata)
  select v_day, g.branch,
         case when g.code is not null then 'c:' || g.code else 'p:' || right(g.phone, 10) end,
         g.code, coalesce(nullif(g.customer_name, ''), cust.name, g.code, g.phone),
         coalesce(g.phone, nullif(regexp_replace(coalesce(cust.phone, ''), '\D', '', 'g'), ''), p.phone),
         'request', '4',
         case when p.tier = 'A' then 'عميل مهم — ' else '' end ||
         'طلب في الجروب يوم ' || to_char(g.request_day, 'DD/MM') || ' ومااشتراش بعده: الصنف وصله؟ لقاه بره؟ لسه محتاجه؟ — ' ||
         left(coalesce(
           (select string_agg(coalesce(i->>'name', '') || coalesce(' × ' || nullif(i->>'qty', ''), ''), '، ')
            from jsonb_array_elements(case when jsonb_typeof(g.items) = 'array' then g.items else '[]'::jsonb end) i
            where nullif(btrim(i->>'name'), '') is not null),
           g.details, 'الطلب'), 200),
         'not_started', a.id::text, coalesce(a.name, a.username),
         jsonb_build_object('group_followup', g.fingerprint, 'request_day', g.request_day, 'tier', p.tier,
                            'stage', p.stage)
  from (
    select g.*, nullif(btrim(g.customer_code), '') as code,
           nullif(right(regexp_replace(coalesce(g.customer_phone, ''), '\D', '', 'g'), 11), '') as phone,
           row_number() over (partition by g.branch order by g.sent_at desc) as rn
    from public.customer_request_group_log_v1 g
    where g.branch in ('فرع شكري', 'فرع الشامي')
      and g.status in ('new', 'sourcing') and g.bought_at is null
      and g.request_day between v_day - 10 and v_day - 3
      and (nullif(btrim(g.customer_code), '') is not null or nullif(g.customer_phone, '') is not null)
      and not exists (select 1 from public.customer_service_daily_queue_items x
                      where x.metadata->>'group_followup' = g.fingerprint)
  ) g
  left join lateral public.dawaa_cs_customer_by_code_v1(g.code, g.branch) cust on g.code is not null
  left join public.cs_customer_profile_v1 p on p.branch = g.branch and p.code = g.code
  join cs_cap c on c.branch = g.branch
  where g.rn <= greatest(3, ceil(c.cap * 0.25))
    and coalesce(p.no_answer_streak, 0) < 3
  on conflict (queue_date, branch, customer_key) do nothing;

  if v_lead is not null and v_lead_cap > 0 then
    update public.customer_service_daily_queue_items q
       set assigned_staff_id = v_lead, metadata = q.metadata || jsonb_build_object('lead', true)
    from (
      select x.id, row_number() over (order by x.created_at, x.id) as rn
      from public.customer_service_daily_queue_items x
      where x.queue_date = v_day and x.metadata ? 'group_followup' and x.metadata->>'tier' = 'A'
        and x.assigned_staff_id is null and x.result is null
    ) t
    where q.id = t.id
      and t.rn <= greatest(0, v_lead_cap - (select count(*) from public.customer_service_daily_queue_items
                                            where queue_date = v_day and assigned_staff_id = v_lead));
  end if;

  -- 4c. Incubation calls: the first call with the offer, then a call at 30 and 60 days while he has not bought.
  --     Up to 10 a day per branch; a member with a call in the last 7 days waits (no-answers are carried as usual).
  perform public.dawaa_cs_incubation_refresh_v1();
  insert into public.customer_service_daily_queue_items
    (queue_date, branch, customer_key, customer_code, customer_name, customer_phone, source, priority, reason, status,
     created_by, created_by_name, metadata)
  select v_day, m.branch, 'c:' || m.code, m.code, coalesce(m.name, m.code), m.phone, 'incubation', '3',
         case when m.tier = 'A' then 'عميل مهم — ' else '' end ||
         'حضانة (مكالمة ' || m.touch || ' من ٣): ' ||
         case when m.touch = 1 then 'رجّعه بالعرض ده: ' || coalesce(m.offer_text, '') || '. اسأله ليه بطّل. ' || coalesce(m.entry_note, '')
              else 'مارجعش يشتري من ساعة ما كلمناه. فكّره بالعرض: ' || coalesce(m.offer_text, '') end,
         'not_started', a.id::text, coalesce(a.name, a.username),
         jsonb_build_object('incubation', m.id, 'touch', m.touch, 'tier', m.tier, 'segment', m.segment)
  from (
    select m.*, row_number() over (partition by m.branch order by m.touch, (m.tier = 'A') desc, m.baseline_month desc) as rn
    from (
      select m.*,
             case when m.answered_calls = 0 and m.attempts < 4 then 1
                  when m.answered_calls = 1 and m.first_buy_after is null and v_day >= m.started_on + 30 then 2
                  when m.answered_calls = 2 and m.first_buy_after is null and v_day >= m.started_on + 60 then 3
             end as touch
      from public.cs_incubation_members_v1 m
      where m.arm = 'incubate' and m.status = 'active' and v_day between m.started_on and m.ends_on and m.phone is not null
        and not exists (select 1 from public.customer_service_daily_queue_items x
                        where x.metadata->>'incubation' = m.id::text and x.queue_date >= v_day - 7)
    ) m
    where m.touch is not null
  ) m
  where m.rn <= 10
  on conflict (queue_date, branch, customer_key) do nothing;

  if v_lead is not null and v_lead_cap > 0 then
    update public.customer_service_daily_queue_items q
       set assigned_staff_id = v_lead, metadata = q.metadata || jsonb_build_object('lead', true)
    from (
      select x.id, row_number() over (order by x.created_at, x.id) as rn
      from public.customer_service_daily_queue_items x
      where x.queue_date = v_day and x.metadata ? 'incubation' and x.metadata->>'tier' = 'A'
        and x.assigned_staff_id is null and x.result is null
    ) t
    where q.id = t.id
      and t.rn <= greatest(0, v_lead_cap - (select count(*) from public.customer_service_daily_queue_items
                                            where queue_date = v_day and assigned_staff_id = v_lead));
  end if;

  if v_lead is not null and v_lead_cap > 0 then
    insert into public.customer_service_daily_queue_items
      (queue_date, branch, customer_key, customer_code, customer_name, customer_phone, source, priority, reason, status,
       assigned_staff_id, created_by, created_by_name, metadata)
    select v_day, p.branch, 'c:' || p.code, p.code, coalesce(p.name, p.code), p.phone,
           case p.stage when 'at_risk' then 'declining' else 'lost' end,
           case p.stage when 'at_risk' then '6' else '7' end,
           'عميل مهم — ' ||
           case
             when p.stage = 'at_risk' and p.med_gap between 3 and 45 and p.since > p.med_gap + 5 then
                  'ميعاده عدّى: بيرجع كل ' || round(p.med_gap) || ' يوم وآخر شرا من ' || p.since || ' يوم. اعرف السبب'
             when p.stage = 'at_risk' then
                  'صرف آخر ٣٠ يوم ' || round(p.spend_30) || ' ج مقابل ' || round(p.avg_month_prev) || ' ج في الشهر عادة. اعرف السبب'
             else 'مااشتراش من ' || p.since || ' يوم (اشترى بـ ' || round(p.spend_365) || ' ج في السنة). اعرف السبب'
           end,
           'not_started', v_lead, a.id::text, coalesce(a.name, a.username),
           jsonb_build_object('value', round(p.spend_365), 'tier', p.tier, 'stage', p.stage, 'health', p.health,
                              'last_day', p.last_day, 'lead', true)
    from public.cs_customer_profile_v1 p
    where p.tier = 'A' and p.stage in ('at_risk', 'lapsed') and p.is_person and p.phone is not null
        and not exists (select 1 from public.cs_incubation_members_v1 im
                        where im.branch = p.branch and im.code = p.code and im.ends_on >= v_day)
      and not exists (select 1 from cs_rest r where r.branch = p.branch and r.code = p.code)
      and not exists (select 1 from public.customer_service_daily_queue_items x
                      where x.queue_date = v_day and x.branch = p.branch and x.customer_key = 'c:' || p.code)
    order by ln(greatest(p.spend_365, 1) + 1)
             * (case when p.med_gap > 0 then least(2, greatest(0.5, p.since / p.med_gap)) else 1 end) desc
    limit greatest(0, v_lead_cap - (select count(*) from public.customer_service_daily_queue_items
                                    where queue_date = v_day and assigned_staff_id = v_lead))
    on conflict (queue_date, branch, customer_key) do nothing;
  end if;

  -- منتظم ميعاده جه وشراه قلّ مابقوش مكالمات جديدة (بيشتروا لوحدهم)؛ اللي اختفوا بس، وفي حدود خُمس الأماكن.
  for v_pass in 1..1 loop
  insert into public.customer_service_daily_queue_items
    (queue_date, branch, customer_key, customer_code, customer_name, customer_phone, source, priority, reason, status,
     created_by, created_by_name, metadata)
  select v_day, p.branch, 'c:' || p.code, p.code, coalesce(p.name, p.code), p.phone,
         case p.stage when 'due' then 'regular_due' when 'at_risk' then 'declining' else 'lost' end,
         case p.stage when 'due' then '5' when 'at_risk' then '6' else '7' end,
         case when p.tier = 'A' then 'عميل مهم — ' else '' end ||
         case
           when p.stage = 'due' then 'بيرجع كل ' || round(p.med_gap) || ' يوم وآخر شرا من ' || p.since ||
                ' يوم: فكّره بعلاجه واعرض نجهزله الطلب'
           when p.stage = 'at_risk' and p.med_gap between 3 and 45 and p.since > p.med_gap + 5 then
                'ميعاده عدّى: بيرجع كل ' || round(p.med_gap) || ' يوم وآخر شرا من ' || p.since || ' يوم. اعرف السبب'
           when p.stage = 'at_risk' then
                'صرف آخر ٣٠ يوم ' || round(p.spend_30) || ' ج مقابل ' || round(p.avg_month_prev) || ' ج في الشهر عادة. اعرف السبب'
           else 'مااشتراش من ' || p.since || ' يوم (اشترى بـ ' || round(p.spend_365) || ' ج في السنة). اعرف السبب'
         end,
         'not_started', a.id::text, coalesce(a.name, a.username),
         jsonb_build_object('value', round(p.spend_365), 'tier', p.tier, 'stage', p.stage, 'health', p.health,
                            'last_day', p.last_day, 'score', round(p.score::numeric, 2))
  from (
    select p.*, sl.slots,
           row_number() over (partition by p.branch order by p.score desc) as rn,
           row_number() over (partition by p.branch, p.stage order by p.score desc) as rs
    from (
      select p.*,
             (case p.tier when 'A' then 3 when 'B' then 2 else 1 end)
             * ln(greatest(p.spend_365, 1) + 1)
             * (case when p.med_gap > 0 then least(2, greatest(0.5, p.since / p.med_gap)) else 1 end) as score
      from public.cs_customer_profile_v1 p
      where p.stage = 'lapsed' and p.is_person and p.phone is not null
        and not exists (select 1 from public.cs_incubation_members_v1 im
                        where im.branch = p.branch and im.code = p.code and im.ends_on >= v_day)
        and not exists (select 1 from cs_rest r where r.branch = p.branch and r.code = p.code)
        and not exists (select 1 from public.customer_service_daily_queue_items x
                        where x.queue_date = v_day and x.branch = p.branch and x.customer_key = 'c:' || p.code)
    ) p
    join (
      select c.branch, greatest(0, c.cap - (select count(*) from public.customer_service_daily_queue_items q
                                            where q.queue_date = v_day and q.branch = c.branch
                                            and q.assigned_staff_id is distinct from v_lead))::integer as slots
      from cs_cap c
    ) sl on sl.branch = p.branch
  ) p
  where case when v_pass = 1 then p.rs <= ceil(p.slots * case p.stage when 'lapsed' then 0.2 else 0.4 end)
             else p.rn <= p.slots end
    and p.slots > 0
  on conflict (queue_date, branch, customer_key) do nothing;
  end loop;

  update public.customer_service_daily_queue_items q
     set customer_phone = p.phone
  from (
    select distinct on (q2.id) q2.id,
           nullif(regexp_replace(coalesce(nullif(c.normalized_phone, ''), nullif(c.whatsapp_phone, ''), nullif(c.phone, ''),
                  nullif(c.mobile, ''), nullif(c.customer_phone, ''), ''), '\D', '', 'g'), '') as phone
    from public.customer_service_daily_queue_items q2
    join public.customers c
      on btrim(coalesce(c.effective_customer_code, c.customer_code, c.code, '')) = q2.customer_code
     and btrim(coalesce(c.effective_customer_code, c.customer_code, c.code, '')) <> ''
     and (coalesce(c.effective_branch, c.branch, c.branch_name) is null or coalesce(c.effective_branch, c.branch, c.branch_name) = q2.branch)
    where q2.queue_date = v_day and nullif(q2.customer_phone, '') is null and q2.customer_code is not null
    order by q2.id, (coalesce(c.effective_branch, c.branch, c.branch_name) is null)
  ) p
  where q.id = p.id and p.phone is not null;

  if v_lead is not null and v_lead_cap > 0 then
    with mine as (
      select count(*) as n from public.customer_service_daily_queue_items
      where queue_date = v_day and assigned_staff_id = v_lead
    ), pick as (
      select q.id,
             row_number() over (order by coalesce((q.metadata->>'complaint')::boolean, false) desc,
                                         coalesce((q.metadata->>'value')::numeric, 0) desc, q.id) as rn
      from public.customer_service_daily_queue_items q
      where q.queue_date = v_day and q.result is null and q.assigned_staff_id is null
        and (coalesce((q.metadata->>'complaint')::boolean, false)
             or (q.metadata->>'tier' = 'A' and q.source in ('declining', 'lost')))
    )
    update public.customer_service_daily_queue_items q
       set assigned_staff_id = v_lead
    from pick p, mine m
    where q.id = p.id and p.rn <= greatest(0, v_lead_cap - m.n);
  end if;

  with pending as (
    select q.id, q.branch,
           row_number() over (partition by q.branch order by q.priority, coalesce((q.metadata->>'value')::numeric, 0) desc, q.id) as rn
    from public.customer_service_daily_queue_items q
    where q.queue_date = v_day and q.result is null
      and q.assigned_staff_id is distinct from v_lead
      and not exists (select 1 from cs_m m where m.branch = q.branch and m.member = q.assigned_staff_id)
  ), load as (
    select m.branch, m.member, m.ord,
           (select count(*) from public.customer_service_daily_queue_items x
            where x.queue_date = v_day and x.assigned_staff_id = m.member
              and exists (select 1 from cs_m m2 where m2.branch = x.branch and m2.member = m.member)) as n
    from cs_m m
  ), slots as (
    select branch, member, row_number() over (partition by branch order by n, ord) - 1 as slot,
           count(*) over (partition by branch) as k
    from load
  )
  update public.customer_service_daily_queue_items q
     set assigned_staff_id = sl.member
  from pending p
  join slots sl on sl.branch = p.branch and sl.slot = (p.rn - 1) % sl.k
  where q.id = p.id;

  -- smart skip: follow-ups that came back, keep not answering, or belong to the lead.
  perform public.dawaa_cs_smart_skip_v1(v_day);

  -- excluded customers: internal accounts under a person's name never become calls.
  delete from public.customer_service_daily_queue_items q
   using public.cs_excluded_customers_v1 x
   where q.queue_date = v_day and q.result is null and x.branch = q.branch and x.code = btrim(q.customer_code);

  -- حد أقصى لكل واحدة في اليوم، بالأهمية.
  perform public.dawaa_cs_daily_cap_apply_v1(v_day);

  select jsonb_object_agg(source, n) into v_counts
  from (select source, count(*) as n from public.customer_service_daily_queue_items where queue_date = v_day group by 1) t;

  return jsonb_build_object('date', v_day, 'counts', coalesce(v_counts, '{}'::jsonb), 'members', v_on_duty,
    'pooled', v_pooled,
    'lead', v_lead,
    'lead_tasks', (select count(*) from public.customer_service_daily_queue_items where queue_date = v_day and assigned_staff_id = v_lead),
    'branches', (select jsonb_object_agg(c.branch, jsonb_build_object('cap', c.cap,
                   'members', (select coalesce(jsonb_agg(coalesce(sa.name, m.member) order by m.ord), '[]'::jsonb)
                               from cs_m m left join public.staff_accounts sa on sa.id::text = m.member
                               where m.branch = c.branch)))
                 from cs_cap c),
    'yesterday_invoices', (select count(*) from public.sales_invoices where invoice_date >= v_y_from and invoice_date < v_y_to));
end;
$function$;

-- المسابقة: الدورة الحالية للفريق اللي في الإعدادات بس.
CREATE OR REPLACE FUNCTION public.dawaa_cs_competition_v1(p_cycle_start date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'pg_catalog'
AS $function$
declare
  a public.staff_accounts;
  s public.customer_service_daily_task_settings;
  v_manage boolean;
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  v_from date := public.dawaa_cs_cycle_start_v1(coalesce(p_cycle_start, (now() at time zone 'Africa/Cairo')::date));
  v_to date;
  v_upto date;
  t jsonb;
  v_internal text[] := array['5', '10', '20', '54', '170', '4902', '12820'];
  v_members jsonb;
  v_branches jsonb;
  v_coupons jsonb;
  v_team jsonb;
begin
  a := public.dawaa_cs_tasks_actor_v1(false);
  v_manage := coalesce(public.dawaa_current_actor_can(array['customer_service_daily_tasks_manage']), false);
  select * into s from public.customer_service_daily_task_settings where id = 1;
  t := s.competition_targets;
  v_to := (v_from + interval '1 month' - interval '1 day')::date;
  v_upto := least(v_to, v_today);

  drop table if exists cs_q, cs_c, cs_m, cs_k;

  create temp table cs_q on commit drop as
  select q.id, q.queue_date, q.branch, q.source, q.customer_code, q.assigned_staff_id as member, q.result, q.reach,
         q.outcome, q.reason_code,
         coalesce(q.reach = 'answered' or (q.reach is null and q.result in
           ('done_ok', 'will_buy', 'wants_item', 'branch_notified', 'complaint', 'not_needed', 'registered')), false) as answered
  from public.customer_service_daily_queue_items q
  where q.queue_date between v_from and v_upto and q.assigned_staff_id is not null and q.status <> 'archived'
    and q.source <> 'doctor_case';

  create temp table cs_c on commit drop as
  select distinct on (x.branch, x.customer_code) x.member, x.branch, x.customer_code, x.source, x.d, x.answered
  from (
    select member, branch, customer_code, source, queue_date as d, answered
    from cs_q where customer_code is not null and not (customer_code = any (v_internal)) and result is not null
  ) x
  order by x.branch, x.customer_code, x.answered desc, x.d desc;

  create temp table cs_m on commit drop as
  select c.*,
         exists (select 1 from public.sales_invoices v where v.customer_code = c.customer_code and v.branch = c.branch
                 and v.invoice_date >= (c.d::timestamp at time zone 'Africa/Cairo')
                 and v.invoice_date < ((c.d + 14)::timestamp at time zone 'Africa/Cairo')) as bought14,
         exists (select 1 from public.sales_invoices v where v.customer_code = c.customer_code and v.branch = c.branch
                 and v.invoice_date >= (c.d::timestamp at time zone 'Africa/Cairo')
                 and v.invoice_date < ((c.d + 30)::timestamp at time zone 'Africa/Cairo')) as bought30,
         (select coalesce(sum(coalesce(v.net_amount, v.total_amount, 0)), 0) from public.sales_invoices v
           where v.customer_code = c.customer_code and v.branch = c.branch
             and v.invoice_date >= (c.d::timestamp at time zone 'Africa/Cairo')
             and v.invoice_date < ((c.d + 30)::timestamp at time zone 'Africa/Cairo')) as after30,
         (select coalesce(sum(coalesce(v.net_amount, v.total_amount, 0)), 0) / 5.0 from public.sales_invoices v
           where v.customer_code = c.customer_code and v.branch = c.branch
             and v.invoice_date >= ((c.d - 150)::timestamp at time zone 'Africa/Cairo')
             and v.invoice_date < (c.d::timestamp at time zone 'Africa/Cairo')) as usual,
         c.d + 29 > v_today as pending
  from cs_c c;

  create temp table cs_k on commit drop as
  select c.id, c.issued_by as member, c.branch, c.customer_code, c.customer_name, c.kind, c.amount, c.issued_on,
         c.expires_on, c.issued_by_name, st.status, st.cost, st.committed, st.used_on, st.used_discount, st.used_net,
         case when st.status = 'used' then least(greatest(coalesce(m.after30 - m.usual, 0), 0), 3000) else 0 end as extra
  from public.dawaa_cs_coupon_states_v1(v_from, v_to) st
  join public.customer_service_coupons c on c.id = st.id
  left join cs_m m on m.branch = c.branch and m.customer_code = c.customer_code;

  select coalesce(jsonb_agg(row_to_json(b)::jsonb order by b.branch), '[]'::jsonb) into v_branches from (
    select br.branch, s.credit_budget as budget, s.coupon_cap as cap, s.coupon_days as days,
           coalesce(sum(k.cost), 0) as used, coalesce(sum(k.committed) - sum(k.cost), 0) as active,
           greatest(s.credit_budget - coalesce(sum(k.committed), 0), 0) as remaining,
           count(k.id) filter (where k.status <> 'cancelled') as issued,
           count(k.id) filter (where k.status = 'used') as used_n,
           count(k.id) filter (where k.status = 'review') as review_n,
           coalesce(sum(k.extra), 0) as extra
    from (values ('فرع الشامي'), ('فرع شكري')) br(branch)
    left join cs_k k on k.branch = br.branch
    group by br.branch
  ) b;

  select coalesce(jsonb_agg(row_to_json(r)::jsonb order by r.score desc), '[]'::jsonb) into v_members from (
    select x.*,
           round(x.p_returned + x.p_new + x.p_uplift + x.p_credit + x.p_work, 1) as score,
           (x.completion >= 0.7 and x.work_days >= 15) as eligible
    from (
      select w.*,
             round(least(case when w.reached_back > 0 and w.t_returned > 0
                        then (w.returned::numeric / w.reached_back) / w.t_returned else 0 end, 1.2) * 25, 1) as p_returned,
             round(least(case when w.new_n > 0 and w.t_new > 0
                        then (w.new_back::numeric / w.new_n) / w.t_new else 0 end, 1.2) * 15, 1) as p_new,
             round(coalesce(least(w.uplift / nullif((t->>'uplift')::numeric, 0), 1.2), 0) * 35, 1) as p_uplift,
             round(15 * (0.6 * coalesce(least(case when w.coupon_cost > 0
                                   then (w.coupon_extra / w.coupon_cost) / nullif((t->>'roi')::numeric, 0) else 0 end, 1.2), 0)
                   + 0.4 * case when w.budget_use >= 0.6 then 1 else w.budget_use / 0.6 end), 1) as p_credit,
             round(4 * coalesce(least(w.completion / nullif((t->>'completion')::numeric, 0), 1.2), 0)
               + 3 * w.upload_rate + 3 * w.reason_rate, 1) as p_work
      from (
        select mb.member as staff_account_id, sa.name, mb.branch,
               coalesce((t->'returned'->>mb.branch)::numeric, 0.15) as t_returned,
               coalesce((t->'new_second'->>mb.branch)::numeric, 0.4) as t_new,
               (select count(*) from cs_m m where m.member = mb.member and m.source in ('lost', 'declining') and m.answered) as reached_back,
               (select count(*) from cs_m m where m.member = mb.member and m.source in ('lost', 'declining') and m.answered and m.bought14) as returned,
               (select count(*) from cs_m m where m.member = mb.member and m.source = 'new_customer') as new_n,
               (select count(*) from cs_m m where m.member = mb.member and m.source = 'new_customer' and m.bought30) as new_back,
               (select coalesce(round(sum(least(greatest(m.after30 - m.usual, 0), 3000))), 0) from cs_m m where m.member = mb.member and m.answered) as uplift,
               (select count(*) from cs_m m where m.member = mb.member and m.answered and m.pending) as uplift_pending,
               (select count(*) from cs_m m where m.member = mb.member and m.answered and m.after30 > m.usual) as spent_more,
               (select coalesce(sum(k.cost), 0) from cs_k k where k.member = mb.member) as coupon_cost,
               (select coalesce(sum(k.extra), 0) from cs_k k where k.member = mb.member) as coupon_extra,
               (select count(*) from cs_k k where k.member = mb.member and k.status <> 'cancelled') as coupons_issued,
               (select count(*) from cs_k k where k.member = mb.member and k.status = 'used') as coupons_used,
               least(coalesce((select sum(case when v_to <= v_today then k.cost else k.committed end) from cs_k k where k.member = mb.member), 0)
                     / nullif(s.credit_budget, 0), 1) as budget_use,
               mb.tasks, mb.done, mb.answered_n,
               coalesce(mb.done::numeric / nullif(mb.tasks, 0), 0) as completion,
               mb.work_days,
               coalesce(mb.upload_days::numeric / nullif(mb.work_days, 0), 0) as upload_rate,
               case when mb.need_reason > 0 then mb.with_reason::numeric / mb.need_reason
                    when mb.done > 0 then 1 else 0 end as reason_rate
        from (
          select q.member,
                 mode() within group (order by q.branch) as branch,
                 count(*) as tasks,
                 count(*) filter (where q.result is not null) as done,
                 count(*) filter (where q.answered) as answered_n,
                 count(distinct q.queue_date) as work_days,
                 count(distinct q.queue_date) filter (where q.result is not null) as upload_days,
                 count(*) filter (where q.answered and (q.source in ('lost', 'declining') or q.outcome in ('complaint', 'not_needed'))) as need_reason,
                 count(*) filter (where q.answered and (q.source in ('lost', 'declining') or q.outcome in ('complaint', 'not_needed'))
                                    and q.reason_code is not null) as with_reason
          from cs_q q
          -- الدورة الحالية: الفريق اللي في الإعدادات بس (اللي ساب الشغل والمسئولة برّه)؛ الدورات اللي فاتت زي ما هي.
          where v_to < v_today
             or q.member in (select m->>'staff_account_id' from jsonb_array_elements(coalesce(s.members, '[]'::jsonb)) m
                             where m->>'staff_account_id' is distinct from s.lead_staff_account_id)
          group by q.member
        ) mb
        left join public.staff_accounts sa on sa.id::text = mb.member
      ) w
    ) x
  ) r;

  select coalesce(jsonb_agg(jsonb_build_object('branch', br.branch, 'now', n.now_n, 'start', n.start_n) order by br.branch), '[]'::jsonb)
    into v_team
  from (values ('فرع الشامي'), ('فرع شكري')) br(branch)
  cross join lateral (
    select count(distinct v.customer_code) filter (where v.invoice_date >= ((v_upto - 29)::timestamp at time zone 'Africa/Cairo')) as now_n,
           count(distinct v.customer_code) filter (where v.invoice_date < (v_from::timestamp at time zone 'Africa/Cairo')) as start_n
    from public.sales_invoices v
    where v.branch = br.branch
      and v.invoice_date >= ((least(v_from, v_upto - 29) - 30)::timestamp at time zone 'Africa/Cairo')
      and v.invoice_date < ((v_upto + 1)::timestamp at time zone 'Africa/Cairo')
      and (v.invoice_date >= ((v_upto - 29)::timestamp at time zone 'Africa/Cairo')
           or (v.invoice_date < (v_from::timestamp at time zone 'Africa/Cairo')
               and v.invoice_date >= ((v_from - 30)::timestamp at time zone 'Africa/Cairo')))
      and nullif(v.customer_code, '') is not null and not (v.customer_code = any (v_internal))
  ) n;

  if v_manage then
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', k.id, 'branch', k.branch, 'customer_code', k.customer_code, 'customer_name', k.customer_name,
             'kind', k.kind, 'amount', k.amount, 'issued_on', k.issued_on, 'expires_on', k.expires_on,
             'issued_by_name', k.issued_by_name, 'status', k.status, 'used_on', k.used_on,
             'used_discount', k.used_discount, 'used_net', k.used_net, 'extra', k.extra)
           order by (k.status = 'review') desc, k.issued_on desc), '[]'::jsonb)
      into v_coupons from cs_k k;
  end if;

  return jsonb_build_object(
    'cycle_start', v_from, 'cycle_end', v_to, 'as_of', v_upto, 'can_manage', v_manage, 'targets', t,
    'members', v_members, 'branches', v_branches, 'team', v_team, 'coupons', v_coupons);
end;
$function$;

-- «نتيجتي»: الشغل والأثر لكل واحدة في الدورة دي. العضوة بتشوف نفسها؛ المسئولة والمدير بيشوفوا الفريق كله.
-- الأثر = العملاء اللي ردوا عليها ورجعوا اشتروا خلال أسبوعين، قصاد نسبة اللي رجعوا من غير ما حد يكلمهم.
create or replace function public.dawaa_cs_my_results_v1()
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'auth', 'pg_catalog'
as $function$
declare
  a public.staff_accounts;
  s public.customer_service_daily_task_settings;
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  v_from date;
  v_all boolean;
  v_base jsonb;
  v_members jsonb;
  v_internal text[] := array['5', '10', '20', '54', '170', '4902', '12820'];
begin
  a := public.dawaa_cs_tasks_actor_v1(false);
  select * into s from public.customer_service_daily_task_settings where id = 1;
  v_from := public.dawaa_cs_cycle_start_v1(v_today);
  v_all := a.id::text is not distinct from s.lead_staff_account_id
           or coalesce(public.dawaa_current_actor_can(array['customer_service_daily_tasks_manage']), false);
  drop table if exists pg_temp.cs_r_m, pg_temp.cs_r_q, pg_temp.cs_r_c;

  create temporary table cs_r_m on commit drop as
  select distinct on (x.member) x.member, x.ord from (
    select m->>'staff_account_id' as member, ord
    from jsonb_array_elements(coalesce(s.members, '[]'::jsonb)) with ordinality t(m, ord)
    where v_all or m->>'staff_account_id' = a.id::text
    union all
    select a.id::text, 0 where not v_all
  ) x where nullif(x.member, '') is not null
  order by x.member, x.ord;

  create temporary table cs_r_q on commit drop as
  select q.id, q.assigned_staff_id as member, q.queue_date as d, q.branch, nullif(btrim(q.customer_code), '') as code,
         q.source, q.result,
         case when q.source in ('new_customer', 'uncoded_note') then 'new'
              when q.source in ('incubation', 'lost') then 'back' end as grp,
         coalesce(q.reach = 'answered' or (q.reach is null and q.result in
           ('done_ok', 'will_buy', 'wants_item', 'branch_notified', 'complaint', 'not_needed', 'registered')), false) as answered
  from public.customer_service_daily_queue_items q
  where q.queue_date between v_from and v_today and q.status <> 'archived';

  -- عميل واحد بأحسن حالة ليه في الدورة: رد عليها، ولا اتعمل محاولة، ولا ماحدش كلمه.
  create temporary table cs_r_c on commit drop as
  select c.*,
         (select coalesce(sum(coalesce(nullif(v.net_amount, 0), nullif(v.net_total, 0), v.amount, 0)), 0)
          from public.sales_invoices v
          where v.customer_code = c.code and v.branch = c.branch
            and v.invoice_date >= (c.d::timestamp at time zone 'Africa/Cairo')
            and v.invoice_date < ((c.d + 15)::timestamp at time zone 'Africa/Cairo')) as value14
  from (
    select distinct on (q.branch, q.code, q.grp) q.member, q.branch, q.code, q.grp, q.d, q.answered,
           q.result is not null as touched
    from cs_r_q q
    where q.grp is not null and q.code is not null and not (q.code = any (v_internal))
    order by q.branch, q.code, q.grp, q.answered desc, (q.result is not null) desc, q.d
  ) c;

  select jsonb_object_agg(b.grp, jsonb_build_object('n', b.n, 'back', b.back,
           'rate', case when b.n > 0 then round(b.back::numeric / b.n, 3) end))
    into v_base
  from (select grp, count(*) as n, count(*) filter (where value14 > 0) as back
        from cs_r_c where not touched and d <= v_today - 7 group by grp) b;

  select coalesce(jsonb_agg(row_to_json(r)::jsonb order by r.ord), '[]'::jsonb) into v_members from (
    select m.member as staff_account_id, coalesce(sa.name, sa.username, 'عضو') as name, m.ord,
           (select jsonb_build_object(
              'tasks', count(*), 'answered', count(*) filter (where q.answered),
              'attempts', count(*) filter (where q.result is not null and not q.answered),
              'left', count(*) filter (where q.result is null))
            from cs_r_q q where q.member = m.member and q.d = v_today) as today,
           (select jsonb_build_object(
              'answered', count(*) filter (where q.answered),
              'attempts', count(*) filter (where q.result is not null and not q.answered),
              'doctor_cases', count(*) filter (where q.source = 'doctor_case' and q.result is not null),
              'days', count(distinct q.d) filter (where q.result is not null),
              'complaints', count(*) filter (where q.result = 'complaint'))
            from cs_r_q q where q.member = m.member) as work,
           (select coalesce(jsonb_object_agg(g.grp, jsonb_build_object(
                     'reached', g.reached, 'back', g.back, 'value', g.value,
                     'matured', g.matured, 'matured_back', g.matured_back,
                     'rate', case when g.matured > 0 then round(g.matured_back::numeric / g.matured, 3) end)), '{}'::jsonb)
            from (select c.grp, count(*) as reached, count(*) filter (where c.value14 > 0) as back,
                         round(sum(c.value14)) as value,
                         count(*) filter (where c.d <= v_today - 7) as matured,
                         count(*) filter (where c.d <= v_today - 7 and c.value14 > 0) as matured_back
                  from cs_r_c c where c.member = m.member and c.answered group by c.grp) g) as impact,
           (select count(*) from public.cs_purchase_checks pc
            where pc.checked_by::text = m.member and pc.checked_at >= (v_from::timestamp at time zone 'Africa/Cairo')) as purchases_checked,
           (select count(*) from public.cs_transfer_checks tc
            where tc.checked_by::text = m.member and tc.checked_at >= (v_from::timestamp at time zone 'Africa/Cairo')) as transfers_checked
    from cs_r_m m
    left join public.staff_accounts sa on sa.id::text = m.member
  ) r;

  return jsonb_build_object('cycle_start', v_from, 'today', v_today, 'all', v_all, 'me', a.id::text,
                            'baseline', coalesce(v_base, '{}'::jsonb), 'members', v_members,
                            'daily_max', coalesce(s.member_daily_max, 60));
end;
$function$;

revoke all on function public.dawaa_cs_my_results_v1() from public;
revoke all on function public.dawaa_cs_daily_cap_apply_v1(date) from public;
grant execute on function public.dawaa_cs_my_results_v1() to anon, authenticated;
grant execute on function public.dawaa_cs_daily_cap_apply_v1(date) to anon, authenticated;
