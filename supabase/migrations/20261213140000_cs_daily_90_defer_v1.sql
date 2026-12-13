-- حد ٩٠ مهمة في اليوم لكل واحدة، والزيادة بتترحّل مش بتتشال (صاحب الصيدلية 2026-12-13).
-- اللي بيترحّل لأول يوم شغل بعده (من غير الجمعة): العملاء الجداد القدام المتأخرين، وميعاده جه، وشراه قلّ، واختفى،
-- والحضانة. اللي بيفضل في يومه دايمًا: حالات الدكاترة والشكاوي وفواتير الـ٥٠٠ وعملاء امبارح الجداد والطلبات.
-- اللي اترحّل قبل كده بيتقدّم في اليوم اللي بعده عشان مايفضلش يتأجل. البناء مابقاش يجيب عميل روتيني ليه مهمة
-- مترحّلة لقدام.

update public.customer_service_daily_task_settings set member_daily_max = 90 where id = 1;
alter table public.customer_service_daily_task_settings alter column member_daily_max set default 90;

CREATE OR REPLACE FUNCTION public.dawaa_cs_daily_tasks_build_v1(p_date date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'pg_catalog'
AS $$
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
  where m.rn <= greatest(0, 10 - (select count(*) from public.customer_service_daily_queue_items x
                                   where x.branch = m.branch and x.source = 'incubation' and x.queue_date >= v_day
                                     and not (x.metadata ? 'carried_from') and (x.result is null or x.queue_date = v_day)))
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
                      where x.queue_date >= v_day and x.branch = p.branch and x.customer_key = 'c:' || p.code)
    order by ln(greatest(p.spend_365, 1) + 1)
             * (case when p.med_gap > 0 then least(2, greatest(0.5, p.since / p.med_gap)) else 1 end) desc
    limit greatest(0, v_lead_cap - (select count(*) from public.customer_service_daily_queue_items
                                    where queue_date = v_day and assigned_staff_id = v_lead))
    on conflict (queue_date, branch, customer_key) do nothing;
  end if;

  -- منتظم ميعاده جه وشراه قلّ رجعوا (صاحب الصيدلية 2026-12-13)، ومعاهم اللي اختفوا: عدد ثابت لكل فرع (الحد اليومي لكل واحدة ×
  -- عددهم: ٤٠٪ ميعاده جه، ٤٠٪ شراه قلّ، ٢٠٪ اختفى)، مش اللي فاضل بعد حالات الدكاترة.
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
      where p.stage in ('due', 'at_risk', 'lapsed') and p.is_person and p.phone is not null
        and not exists (select 1 from public.cs_incubation_members_v1 im
                        where im.branch = p.branch and im.code = p.code and im.ends_on >= v_day)
        and not exists (select 1 from cs_rest r where r.branch = p.branch and r.code = p.code)
        and not exists (select 1 from public.customer_service_daily_queue_items x
                        where x.queue_date >= v_day and x.branch = p.branch and x.customer_key = 'c:' || p.code)
    ) p
    join (
      -- المفتوح منها (النهارده أو مترحّل لقدام) بيتحسب من الحصة، عشان إعادة البناء مايزوّدش ولا التأجيل يكوّم.
      select c.branch, greatest(0, c.cap - (select count(*) from public.customer_service_daily_queue_items q
                                            where q.branch = c.branch and q.source in ('regular_due', 'declining', 'lost')
                                              and q.assigned_staff_id is distinct from v_lead and q.queue_date >= v_day
                                              and (q.result is null or q.queue_date = v_day)))::integer as slots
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
$$;

create or replace function public.dawaa_cs_daily_cap_apply_v1(p_day date default null::date)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'pg_catalog'
as $$
declare
  v_day date := coalesce(p_day, (now() at time zone 'Africa/Cairo')::date);
  s public.customer_service_daily_task_settings;
  v_max integer;
  v_next date;
  v_moved integer;
begin
  perform public.dawaa_cs_tasks_actor_v1(false);
  select * into s from public.customer_service_daily_task_settings where id = 1;
  v_max := greatest(coalesce(s.member_daily_max, 90), 10);
  -- أول يوم شغل بعده: الجمعة مفيهاش شيت.
  v_next := v_day + case when extract(isodow from v_day + 1) = 5 then 2 else 1 end;

  with t as (
    select q.id,
           q.assigned_staff_id,
           -- اللي يستحمل يوم أو اتنين: العميل الجديد القديم المتأخر، والمكالمات الروتينية، والحضانة. اللي اتبدأ أو
           -- شكوى أو حالة دكتور أو فاتورة كبيرة أو عميل امبارح الجديد أو طلب، بيفضل في يومه.
           q.result is null and q.status = 'not_started'
             and not coalesce((q.metadata->>'complaint')::boolean, false)
             and not exists (select 1 from public.customer_service_followup_events e where e.queue_item_id = q.id)
             and (q.source in ('regular_due', 'declining', 'lost', 'incubation')
                  or (q.source = 'new_customer' and coalesce((q.metadata->>'late')::boolean, false))) as deferrable,
           q.metadata ? 'deferred_from' as was_deferred,
           case q.source when 'new_customer' then 1 when 'incubation' then 2 when 'regular_due' then 3
                         when 'declining' then 4 else 5 end as src_rank,
           coalesce((q.metadata->>'value')::numeric, 0) as val
    from public.customer_service_daily_queue_items q
    where q.queue_date = v_day and q.assigned_staff_id is not null
      and q.assigned_staff_id is distinct from s.lead_staff_account_id
  ), ranked as (
    select t.*,
           row_number() over (partition by t.assigned_staff_id
                              order by (not t.deferrable) desc, t.was_deferred desc, t.src_rank, t.val desc, t.id) as rn
    from t
  ), mv as (
    update public.customer_service_daily_queue_items q
       set queue_date = v_next,
           next_followup_date = case when q.next_followup_date is not null then greatest(q.next_followup_date, v_next) end,
           metadata = q.metadata || jsonb_build_object('deferred_from', coalesce(q.metadata->>'deferred_from', v_day::text)),
           updated_at = now()
      from ranked r
     where q.id = r.id and r.deferrable and r.rn > v_max
       and not exists (select 1 from public.customer_service_daily_queue_items x
                       where x.queue_date = v_next and x.branch = q.branch and x.customer_key = q.customer_key)
    returning 1
  )
  select count(*) into v_moved from mv;
  return jsonb_build_object('max', v_max, 'moved', v_moved, 'to', v_next);
end;
$$;

revoke all on function public.dawaa_cs_daily_tasks_build_v1(date) from public, anon, authenticated;
grant execute on function public.dawaa_cs_daily_tasks_build_v1(date) to anon, authenticated;
revoke all on function public.dawaa_cs_daily_cap_apply_v1(date) from public, anon, authenticated;
grant execute on function public.dawaa_cs_daily_cap_apply_v1(date) to anon, authenticated;
