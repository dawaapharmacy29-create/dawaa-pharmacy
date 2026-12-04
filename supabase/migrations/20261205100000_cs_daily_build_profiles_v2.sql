-- Owner 2026-12-04, customer service phase 1: the daily sheet is built from the customer profile
-- (cs_customer_profile_v1) as one ranked list per branch, with contact limits, and the important customers go to
-- the customer service lead (د علياء) instead of the team.
--
-- What changed from the 2026-11-21 build:
--   * Regulars due / at risk / away come from the nightly profile (no invoice scan at build time), ranked by
--     value × risk × timing in one list, so free slots go to the most important customer whatever his stage.
--   * Customers away for over 120 days are left for the incubation (phase 2).
--   * Contact limits: nobody is called twice in 7 days, and a customer who did not answer 3 times in a row rests
--     30 days. Carried follow-ups and new customers are exempt.
--   * A big invoice yesterday makes a task only for customers in the branch's top 30% (tier A/B) or new ones.
--   * The lead gets her own share on top of the team's: tier A customers at risk or away, then complaints carried
--     over (up to lead_daily_cap a day).
--   * Every task carries its tier, stage and health in metadata.

alter table public.customer_service_daily_task_settings
  add column if not exists lead_staff_account_id text,
  add column if not exists lead_daily_cap integer not null default 10 check (lead_daily_cap between 0 and 60);

-- د علياء leads customer service (owner 2026-12-03). 25 tasks a day per member: the team closed about a third of
-- 45 in November, so the sheet now holds what can really be done.
update public.customer_service_daily_task_settings
set lead_staff_account_id = coalesce(lead_staff_account_id, '6e7d3c6d-b643-4f95-94a6-c7e49ce0292b'),
    daily_cap = least(daily_cap, 25),
    updated_at = now(), updated_by = 'migration'
where id = 1;

create or replace function public.dawaa_cs_daily_tasks_build_v1(p_date date default null)
returns jsonb
language plpgsql security definer
set search_path = public, auth, pg_catalog
as $$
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
  -- The lead counts only while her account is active.
  select sa.id::text into v_lead from public.staff_accounts sa
  where sa.id::text = s.lead_staff_account_id and coalesce(sa.active, false) and coalesce(sa.can_login, false);
  v_lead_cap := case when v_lead is null then 0 else coalesce(s.lead_daily_cap, 10) end;

  -- Who serves which branch today.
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

  -- The team's capacity per branch (the lead's share comes on top, in 5a).
  create temporary table cs_cap on commit drop as
  select b.branch,
         (case when v_pooled then ceil(coalesce(s.daily_cap, 25) * greatest(v_on_duty, 1) / 2.0)
               else coalesce(s.daily_cap, 25) * ((select count(*) from cs_m m where m.branch = b.branch and m.owner)
                                                 + (select count(*) from cs_m m where m.branch = b.branch and not m.owner) / 2.0)
          end)::integer as cap
  from (values ('فرع شكري'), ('فرع الشامي')) as b(branch);

  -- Customers resting: called in the last 7 days, or 3 no-answers in a row in the last 30 days.
  create temporary table cs_rest on commit drop as
  select distinct q.branch, substr(q.customer_key, 3) as code
  from public.customer_service_daily_queue_items q
  where q.customer_key like 'c:%' and q.queue_date between v_day - 7 and v_day - 1 and q.result is not null
  union
  select p.branch, p.code from public.cs_customer_profile_v1 p
  where p.no_answer_streak >= 3 and p.last_contact_day >= v_day - 30;

  -- 1. Follow-ups that fall due today (carried with their source and attempt; the assignee stays when she still
  --    serves that branch, or is the lead).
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
         case when q.result = 'no_answer' then q.attempt_no + 1 else 1 end,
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

  -- Customer days for yesterday; name, phone and the individual-customer check come from each customer's latest
  -- invoice (pharmacies, hospitals, companies and internal accounts are left to the managers).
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

  -- 2. New customers: first invoice in the branch was yesterday.
  insert into public.customer_service_daily_queue_items
    (queue_date, branch, customer_key, customer_code, customer_name, customer_phone, source, priority, reason, status,
     created_by, created_by_name, metadata)
  select v_day, y.branch, 'c:' || y.code, y.code, coalesce(nullif(y.name, ''), y.code), y.phone, 'new_customer', '2',
         'أول شرا امبارح بـ ' || round(y.net) || ' ج: سجّله على التليفون وابعت الترحيب', 'not_started',
         a.id::text, coalesce(a.name, a.username), jsonb_build_object('value', round(y.net), 'stage', 'new')
  from cs_y y
  where not exists (
    select 1 from public.sales_invoices o
    where o.customer_code = y.raw and o.branch = y.branch and o.invoice_date < v_y_from
  )
  on conflict (queue_date, branch, customer_key) do nothing;

  -- 3. A check-in after a big invoice yesterday, only for the branch's important customers (tier A/B).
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

  -- 4. Customer requests: the item arrived, or the request has sat open 2–10 days. Each request comes in once, and
  --    requests take at most a quarter of each branch's capacity.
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

  -- 5a. The lead's own share, taken before the team's list so carried follow-ups never crowd it out: the most
  --     valuable tier A customers at risk or away, across both branches.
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
      and not exists (select 1 from cs_rest r where r.branch = p.branch and r.code = p.code)
      and not exists (select 1 from public.customer_service_daily_queue_items x
                      where x.queue_date = v_day and x.branch = p.branch and x.customer_key = 'c:' || p.code)
    order by ln(greatest(p.spend_365, 1) + 1)
             * (case when p.med_gap > 0 then least(2, greatest(0.5, p.since / p.med_gap)) else 1 end) desc
    limit greatest(0, v_lead_cap - (select count(*) from public.customer_service_daily_queue_items
                                    where queue_date = v_day and assigned_staff_id = v_lead))
    on conflict (queue_date, branch, customer_key) do nothing;
  end if;

  -- 5. What is left of each branch's capacity, from the profile, ranked by
  --    value (tier and yearly spend) × timing (how far past his usual day).
  --    Pass 1 keeps a mix: 40% due (refill reminders), 40% at risk, 20% away. Pass 2 gives any slot still free to the
  --    highest score left, whatever the stage.
  for v_pass in 1..2 loop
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

  -- Fill missing phones from the customer master.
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

  -- 6. The lead's share: complaints carried over, then tier A customers at risk or away, highest value first.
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

  -- Give each branch's open tasks to the members serving that branch, the least loaded first. Tasks that already have
  -- a result, and the lead's, keep their assignee.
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
grant execute on function public.dawaa_cs_daily_tasks_build_v1(date) to anon, authenticated;

-- Move one open task to a member or the lead (the lead's morning split of the day, e.g. a group follow-up that needs
-- a doctor). Management only.
create or replace function public.dawaa_cs_task_reassign_v1(p_id uuid, p_staff text)
returns void
language plpgsql security definer
set search_path = public, auth, pg_catalog
as $$
declare
  s public.customer_service_daily_task_settings;
begin
  perform public.dawaa_cs_tasks_actor_v1(true);
  select * into s from public.customer_service_daily_task_settings where id = 1;
  if p_staff is distinct from s.lead_staff_account_id
     and not exists (select 1 from jsonb_array_elements(coalesce(s.members, '[]'::jsonb)) m
                     where m->>'staff_account_id' = p_staff) then
    raise exception 'الموظف مش في فريق خدمة العملاء' using errcode = '22023';
  end if;
  update public.customer_service_daily_queue_items
     set assigned_staff_id = p_staff, updated_at = now()
   where id = p_id and result is null;
  if not found then raise exception 'المهمة مش موجودة أو اتقفلت' using errcode = 'P0002'; end if;
end;
$$;
revoke all on function public.dawaa_cs_task_reassign_v1(uuid, text) from public;
grant execute on function public.dawaa_cs_task_reassign_v1(uuid, text) to anon, authenticated;

-- The settings carry the lead and her daily share.
do $do$
declare v_def text; v_new text;
begin
  v_def := pg_get_functiondef('public.dawaa_cs_daily_tasks_settings_v1'::regproc);
  v_new := replace(v_def, $a$'daily_cap', s.daily_cap,$a$,
    $a$'daily_cap', s.daily_cap,
    'lead_staff_account_id', s.lead_staff_account_id,
    'lead_name', (select sa.name from public.staff_accounts sa where sa.id::text = s.lead_staff_account_id),
    'lead_daily_cap', s.lead_daily_cap,$a$);
  if v_new = v_def then raise exception 'settings anchor not found'; end if;
  execute v_new;
end $do$;

create or replace function public.dawaa_cs_lead_settings_save_v1(p_lead text, p_cap integer)
returns void
language plpgsql security definer
set search_path = public, auth, pg_catalog
as $$
begin
  perform public.dawaa_cs_tasks_actor_v1(true);
  if p_lead is not null and not exists (
    select 1 from public.staff_accounts where id::text = p_lead and coalesce(active, false) and coalesce(can_login, false)
  ) then
    raise exception 'الحساب مش موجود أو مقفول' using errcode = '22023';
  end if;
  update public.customer_service_daily_task_settings
     set lead_staff_account_id = nullif(p_lead, ''), lead_daily_cap = greatest(0, least(coalesce(p_cap, 10), 60)),
         updated_at = now(), updated_by = public.dawaa_current_staff_account_id_strict()::text
   where id = 1;
end;
$$;
revoke all on function public.dawaa_cs_lead_settings_save_v1(text, integer) from public;
grant execute on function public.dawaa_cs_lead_settings_save_v1(text, integer) to anon, authenticated;
