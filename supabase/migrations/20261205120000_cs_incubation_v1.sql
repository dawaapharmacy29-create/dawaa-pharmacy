-- Owner 2026-12-04, customer service phase 2: the incubation. Every month each branch takes a cohort of customers
-- who are slipping away (at risk, away 60–120 days, or gone up to a year), 100 to work on and 25 left alone as a
-- control group, for 3 months. Each gets an offer that fits what he buys (chronic treatment, mother and baby,
-- cosmetics, supplements, home care, acute), up to 3 calls that come into the daily sheet, and the answers (why he
-- left: travelled, treatment ended, another pharmacy, price…) are kept on him. Every night his purchases since he
-- joined are counted, so the owner sees at 30/60/90 days whether the incubated came back more than the control.

-- 1) What a product is, from its name (the products table has no categories).
create or replace function public.dawaa_cs_item_class_v1(p_name text)
returns text
language sql
immutable
set search_path to 'pg_catalog'
as $$
  select case
    when n ~ '(توصيل|كا+ش|cash|خدمة|delivery)' then 'service'
    when n ~ '(insulin|انسولين|lantus|novorapid|mixtard|humalog|levemir|tresiba|concor|diamicron|glucophage|cidophage|galvus|januvia|amaryl|plavix|aspirin protect|nevilob|inderal|vastarel|nitromak|lipitor|crestor|zyrovazet|atorva|rosuvast|erastapex|olmetec|olmesartan|daflon|doxium|mounjaro|ozempic|saxenda|trulicity|nebilet|candalkan|atacand|zetacole|ezetrol|jardiance|forxiga|xigduo|synjardy|amaryl|bisoprolol|carvedilol|dilatrend|micardis|cozaar|losartan|valsartan|eltroxine|euthyrox|sandimmun|cellcept|prograf|amlodipine|norvasc|tritace|capoten|exforge|co-?diovan|diovan|eltroxin|thyrox|colchicine|midodrine|epoetin|eprex|recormon|keppra|depakine|tegretol|lyrica|cipralex|lustral|xarelto|eliquis|marevan|lasix|aldactone|cordarone|nexium|controloc|pantoloc)' then 'chronic'
    when n ~ '(similac|bebelac|aptamil|novalac|s-?26|biomil|nan |nan$|hero baby|cerelac|blemil|molfix|pampers|huggies|bebem|fine baby|baby joy|pigeon|chicco|حفاض|حفاضات|لبن اطفال|baby)' then 'baby'
    when n ~ '(syringe|سرنج|cannula|كانيولا|محلول|sodium chloride|ringer|glucose|water for injection|nursing|gloves|جوانتي|بلاستر|plaster|قياس سكر|strips|albumin|infusion|catheter|قسطرة|cotton|قطن|gauze|شاش)' then 'home_care'
    when n ~ '(vitamin|vit |فيتامين|omega|calcium|cal mag|magnesium|zinc|zinctron|ferro|iron|limitless|osteocare|centrum|vidrop|d3|b12|depovit|milga|becozyme|b-? ?com|collagen|biotin|multi|supradyn|pharmaton|vitacid|ossofortin|cod liver|royal jelly|probiotic)' then 'supplement'
    when n ~ '(shampoo|شامبو|sunscreen|sun block|spf|serum|سيروم|cleanser|غسول|wash|vichy|roche|bioderma|eucerin|cetaphil|cerave|avene|garnier|nivea|loreal|dove|vaseline|بلسم|واقي|حمام كريم|فاتيكا|sofy|always|pads|tissue|مناديل|razor|امواس|deodor|perfume|makeup|kerella|starville|acnes|hair|skin|moistur|lip balm|lipstick|ماسك)' then 'cosmetic'
    else 'acute'
  end
  from (select lower(coalesce(p_name, '')) as n) x;
$$;

-- 2) The offer of each kind of customer. The owner edits them from the incubation tab; these are the starting values.
create table if not exists public.cs_incubation_offers_v1 (
  segment text primary key check (segment in ('chronic', 'baby', 'cosmetic', 'supplement', 'home_care', 'acute', 'general')),
  title text not null,
  offer_text text not null check (length(offer_text) between 3 and 300),
  discount_pct numeric not null default 0 check (discount_pct between 0 and 50),
  free_delivery boolean not null default false,
  gift text,
  updated_at timestamptz not null default now(),
  updated_by text
);
alter table public.cs_incubation_offers_v1 enable row level security;
revoke all on public.cs_incubation_offers_v1 from anon, authenticated;
insert into public.cs_incubation_offers_v1 (segment, title, offer_text, discount_pct, free_delivery, gift) values
  ('chronic', 'علاج شهري (مزمن)', 'خصم ١٠٪ على علاجه الشهري لمدة ٣ شهور + توصيل مجاني', 10, true, null),
  ('baby', 'أم وطفل', 'توصيل مجاني + هدية (باكيت حفاضات أو علبة لبن) مع تاني طلب', 0, true, 'باكيت حفاضات أو علبة لبن'),
  ('cosmetic', 'تجميل وعناية', 'خصم ١٠٪ على أول طلب + عينة هدية', 10, false, 'عينة'),
  ('supplement', 'فيتامينات ومكملات', 'خصم ١٠٪ على الفيتامينات والمكملات الشهر ده', 10, false, null),
  ('home_care', 'رعاية منزلية', 'توصيل مجاني وتمريض منزلي بسعر خاص', 0, true, null),
  ('acute', 'روشتات وأدوية عادية', 'توصيل مجاني لمدة شهر', 0, true, null),
  ('general', 'مش معروف بيشتري إيه', 'خصم ١٠٪ على أول طلب + توصيل مجاني', 10, true, null)
on conflict (segment) do nothing;

-- 3) The cohorts: one row per customer, branch and month he joined.
create table if not exists public.cs_incubation_members_v1 (
  id uuid primary key default gen_random_uuid(),
  cohort_month date not null,
  branch text not null,
  code text not null,
  name text,
  phone text,
  arm text not null check (arm in ('incubate', 'control')),
  entry_stage text not null,
  tier text not null,
  segment text not null,
  top_items text,
  offer_text text,
  entry_note text,
  baseline_month numeric not null default 0,   -- his usual month before he slipped
  last_day_before date,
  started_on date not null,
  ends_on date not null,
  status text not null default 'active' check (status in ('active', 'ended', 'closed', 'removed')),
  answered_calls integer not null default 0,
  attempts integer not null default 0,
  last_call_day date,
  last_outcome text,
  leave_reason text,
  leave_note text,
  first_buy_after date,
  visits_after integer not null default 0,
  spend_30 numeric not null default 0,
  spend_60 numeric not null default 0,
  spend_90 numeric not null default 0,
  refreshed_at timestamptz,
  created_by text,
  created_at timestamptz not null default now(),
  unique (cohort_month, branch, code)
);
create index if not exists cs_incubation_members_v1_live on public.cs_incubation_members_v1 (branch, code, ends_on);
alter table public.cs_incubation_members_v1 enable row level security;
revoke all on public.cs_incubation_members_v1 from anon, authenticated;

-- 4) Every night (and before each daily build): purchases since joining, the calls and their answers, and the status.
create or replace function public.dawaa_cs_incubation_refresh_v1()
returns integer
language plpgsql
security definer
set search_path to 'public', 'pg_catalog'
as $$
declare
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  v_n integer;
begin
  with live as (
    select m.id, m.branch, m.code, m.started_on
    from public.cs_incubation_members_v1 m
    where m.status in ('active', 'closed') and m.started_on <= v_today and m.ends_on >= v_today - 7
  ),
  buy as (
    select l.id, (v.invoice_date at time zone 'Africa/Cairo')::date as day, sum(coalesce(v.net_amount, v.total_amount, 0)) as net
    from live l
    join public.dawaa_sales_invoices_dashboard_v1 v
      on v.branch = l.branch and btrim(v.customer_code) = l.code
     and v.invoice_date >= l.started_on::timestamp at time zone 'Africa/Cairo'
     and v.invoice_date < (l.started_on + 90)::timestamp at time zone 'Africa/Cairo'
    group by 1, 2
  ),
  b as (
    select l.id, min(buy.day) as first_day, count(buy.day)::integer as visits,
           coalesce(sum(buy.net) filter (where buy.day < l.started_on + 30), 0) as s30,
           coalesce(sum(buy.net) filter (where buy.day < l.started_on + 60), 0) as s60,
           coalesce(sum(buy.net), 0) as s90
    from live l left join buy on buy.id = l.id
    group by l.id
  ),
  c as (
    select (q.metadata->>'incubation')::uuid as id,
           count(*) filter (where q.reach = 'answered'
                              or (q.reach is null and q.result in ('done_ok', 'will_buy', 'wants_item', 'branch_notified',
                                                                   'complaint', 'not_needed')))::integer as answered,
           count(*) filter (where q.result is not null)::integer as attempts,
           max(q.queue_date) as last_day,
           (array_agg(coalesce(q.outcome, q.result) order by q.queue_date desc) filter (where q.result is not null))[1] as last_outcome,
           (array_agg(q.reason_code order by q.queue_date desc) filter (where q.reason_code is not null and q.reason_code <> 'no_problem'))[1] as reason,
           (array_agg(q.result_note order by q.queue_date desc) filter (where nullif(btrim(q.result_note), '') is not null))[1] as note
    from public.customer_service_daily_queue_items q
    where q.metadata ? 'incubation' and q.queue_date >= v_today - 120
    group by 1
  )
  update public.cs_incubation_members_v1 m
     set first_buy_after = b.first_day, visits_after = b.visits,
         spend_30 = round(b.s30, 2), spend_60 = round(b.s60, 2), spend_90 = round(b.s90, 2),
         answered_calls = coalesce(c.answered, 0), attempts = coalesce(c.attempts, 0), last_call_day = c.last_day,
         last_outcome = c.last_outcome, leave_reason = coalesce(c.reason, m.leave_reason), leave_note = coalesce(c.note, m.leave_note),
         status = case
                    when m.status = 'active' and c.last_outcome = 'not_needed' and c.reason in ('moved_away', 'treatment_done') then 'closed'
                    when m.status in ('active', 'closed') and v_today > m.ends_on then 'ended'
                    else m.status
                  end,
         refreshed_at = now()
  from b left join c on c.id = b.id
  where m.id = b.id;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke all on function public.dawaa_cs_incubation_refresh_v1() from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'dawaa-cs-incubation-refresh-v1';
select cron.schedule('dawaa-cs-incubation-refresh-v1', '55 0 * * *', $cron$select public.dawaa_cs_incubation_refresh_v1();$cron$);

-- 5) Start this month's cohort of a branch: the customers come from the nightly profiles, 40% away 60–120 days,
--    35% at risk and 25% gone up to a year (tiers A and B), the most valuable first; one in five, at random, is
--    left alone as the control group. Nobody who was in a cohort in the last 3 months comes back in.
create or replace function public.dawaa_cs_incubation_start_v1(p_branch text, p_size integer default 100, p_control integer default 25)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'auth', 'pg_catalog'
as $$
declare
  a public.staff_accounts;
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  v_month date := date_trunc('month', (now() at time zone 'Africa/Cairo'))::date;
  v_total integer;
  v_n integer;
begin
  a := public.dawaa_cs_tasks_actor_v1(true);
  if p_branch not in ('فرع شكري', 'فرع الشامي') then raise exception 'الفرع غير معروف' using errcode = '22023'; end if;
  if coalesce(p_size, 0) not between 10 and 200 or coalesce(p_control, 0) not between 0 and 100 then
    raise exception 'العدد بين ١٠ و ٢٠٠، والمجموعة الضابطة بين ٠ و ١٠٠' using errcode = '22023';
  end if;
  if exists (select 1 from public.cs_incubation_members_v1 where cohort_month = v_month and branch = p_branch) then
    raise exception 'دفعة الشهر ده للفرع ده اتعملت قبل كده' using errcode = '23505';
  end if;
  v_total := p_size + p_control;

  drop table if exists pg_temp.cs_ic;
  create temporary table cs_ic on commit drop as
  select p.*,
         case when p.stage = 'lapsed' then 0.40 when p.stage = 'at_risk' then 0.35 else 0.25 end as share,
         row_number() over (partition by p.stage order by p.spend_365 desc) as rs
  from public.cs_customer_profile_v1 p
  where p.branch = p_branch and p.is_person and p.phone is not null and p.tier in ('A', 'B')
    and (p.stage in ('at_risk', 'lapsed') or (p.stage = 'lost' and p.since <= 365))
    and coalesce(p.no_answer_streak, 0) < 3
    and not exists (select 1 from public.cs_incubation_members_v1 m
                    where m.branch = p.branch and m.code = p.code and m.ends_on >= v_today - 90);

  drop table if exists pg_temp.cs_pick;
  create temporary table cs_pick on commit drop as
  select * from (
    select c.*, row_number() over (order by (c.rs <= ceil(v_total * c.share)) desc, c.spend_365 desc) as pick
    from cs_ic c
  ) x where x.pick <= v_total;

  -- What each one buys (the last year's sales lines in the branch; older customers may have none).
  drop table if exists pg_temp.cs_seg;
  create temporary table cs_seg on commit drop as
  with lines as (
    select btrim(s.customer_code) as code, s.product_code, s.product_name,
           public.dawaa_cs_item_class_v1(s.product_name) as cls,
           (s.invoice_date at time zone 'Africa/Cairo')::date as day,
           coalesce(s.line_total, s.unit_price, 0) as amount
    from public.sales_invoice_items_v21 s
    where s.branch = p_branch and btrim(s.customer_code) in (select code from cs_pick)
      and s.invoice_date >= now() - interval '365 days'
  ),
  rep as (  -- a product bought on 3 or more days is a regular treatment
    select code, product_code, max(product_name) as product_name, sum(amount) as amount
    from lines where cls <> 'service' group by 1, 2 having count(distinct day) >= 3
  ),
  cls as (
    select code, case when cls = 'acute' and product_code in (select r.product_code from rep r where r.code = lines.code)
                      then 'chronic' else cls end as cls, sum(amount) as amount
    from lines where cls <> 'service' group by 1, 2
  ),
  -- The kind of customer, by share of what he spent: a regular treatment or mother-and-baby items mark him even
  -- when acute items are most of the money.
  shares as (
    select code, sum(amount) as total,
           coalesce(sum(amount) filter (where cls = 'chronic'), 0) as chronic,
           coalesce(sum(amount) filter (where cls = 'baby'), 0) as baby,
           coalesce(sum(amount) filter (where cls = 'cosmetic'), 0) as cosmetic,
           coalesce(sum(amount) filter (where cls = 'supplement'), 0) as supplement,
           coalesce(sum(amount) filter (where cls = 'home_care'), 0) as home_care
    from cls group by 1
  )
  select x.code,
         (select case when sh.total is null or sh.total <= 0 then null
                      when sh.chronic >= 0.2 * sh.total then 'chronic'
                      when sh.baby >= 0.15 * sh.total then 'baby'
                      when sh.cosmetic >= 0.25 * sh.total then 'cosmetic'
                      when sh.supplement >= 0.25 * sh.total then 'supplement'
                      when sh.home_care >= 0.3 * sh.total then 'home_care'
                      else 'acute' end
          from shares sh where sh.code = x.code) as segment,
         (select string_agg(t.product_name, '، ') from (
            select l.product_name from lines l where l.code = x.code and l.cls <> 'service'
            group by l.product_name order by count(distinct l.day) desc, sum(l.amount) desc limit 3) t) as top_items
  from (select distinct code from cs_pick) x;

  insert into public.cs_incubation_members_v1
    (cohort_month, branch, code, name, phone, arm, entry_stage, tier, segment, top_items, offer_text, entry_note,
     baseline_month, last_day_before, started_on, ends_on, created_by)
  select v_month, p.branch, p.code, p.name, p.phone,
         case when p_control > 0 and (row_number() over (order by md5(p.code || v_month::text)))
                                     % greatest(1, round(v_total::numeric / p_control))::integer = 0
              then 'control' else 'incubate' end,
         p.stage, p.tier, coalesce(s.segment, 'general'), s.top_items, o.offer_text,
         case p.stage
           when 'at_risk' then 'بيقلّ: صرف آخر ٣٠ يوم ' || round(p.spend_30) || ' ج وهو عادة ' || round(p.avg_month_prev) || ' ج في الشهر'
           when 'lapsed' then 'مااشتراش من ' || p.since || ' يوم'
           else 'بطّل من ' || p.since || ' يوم'
         end || ' · صرف السنة ' || round(p.spend_365) || ' ج' || coalesce(' · كان بياخد: ' || s.top_items, ''),
         round(greatest(p.avg_month_prev, p.spend_365 / 12.0), 2), p.last_day, v_today, v_today + 90, a.name
  from cs_pick p
  left join cs_seg s on s.code = p.code
  left join public.cs_incubation_offers_v1 o on o.segment = coalesce(s.segment, 'general');
  get diagnostics v_n = row_count;

  -- The control arm is capped at what was asked (rounding can leave a few more).
  update public.cs_incubation_members_v1 m set arm = 'incubate'
  from (select id, row_number() over (order by md5(code)) as rn from public.cs_incubation_members_v1
        where cohort_month = v_month and branch = p_branch and arm = 'control') x
  where m.id = x.id and x.rn > p_control;

  return jsonb_build_object(
    'month', v_month, 'branch', p_branch, 'members', v_n,
    'arms', (select jsonb_object_agg(arm, n) from (select arm, count(*) n from public.cs_incubation_members_v1
                                                   where cohort_month = v_month and branch = p_branch group by arm) t),
    'segments', (select jsonb_object_agg(segment, n) from (select segment, count(*) n from public.cs_incubation_members_v1
                                                           where cohort_month = v_month and branch = p_branch group by segment) t));
end;
$$;

-- 6) The tab: the offers, the members, and the report (incubated against control at 30/60/90 days).
create or replace function public.dawaa_cs_incubation_v1(p_month date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'auth', 'pg_catalog'
as $$
declare
  a public.staff_accounts;
  v_today date := (now() at time zone 'Africa/Cairo')::date;
begin
  a := public.dawaa_cs_tasks_actor_v1(true);
  return jsonb_build_object(
    'today', v_today,
    'month', date_trunc('month', v_today)::date,
    'offers', (select coalesce(jsonb_agg(to_jsonb(o) order by array_position(array['chronic','baby','cosmetic','supplement','home_care','acute','general'], o.segment)), '[]'::jsonb)
               from public.cs_incubation_offers_v1 o),
    'cohorts', (
      select coalesce(jsonb_agg(row_to_json(t)::jsonb order by t.cohort_month desc, t.branch, t.arm), '[]'::jsonb)
      from (
        select m.cohort_month, m.branch, m.arm, count(*) as members,
               min(m.started_on) as started_on,
               count(*) filter (where m.first_buy_after is not null) as returned,
               count(*) filter (where m.visits_after >= 2) as returned_twice,
               count(*) filter (where m.answered_calls > 0) as reached,
               count(*) filter (where m.status = 'closed') as closed,
               round(avg(m.spend_30), 0) as spend_30, round(avg(m.spend_60), 0) as spend_60, round(avg(m.spend_90), 0) as spend_90,
               round(avg(m.baseline_month), 0) as baseline_month,
               round(sum(m.spend_90), 0) as total_90,
               greatest(0, least(90, v_today - min(m.started_on))) as days_in
        from public.cs_incubation_members_v1 m
        group by 1, 2, 3
      ) t
    ),
    'segments', (
      select coalesce(jsonb_agg(row_to_json(t)::jsonb), '[]'::jsonb)
      from (
        select m.segment, m.arm, count(*) as members, count(*) filter (where m.first_buy_after is not null) as returned,
               round(avg(m.spend_90), 0) as spend_90
        from public.cs_incubation_members_v1 m
        where p_month is null or m.cohort_month = p_month
        group by 1, 2
      ) t
    ),
    'reasons', (
      select coalesce(jsonb_agg(row_to_json(t)::jsonb order by t.n desc), '[]'::jsonb)
      from (select m.leave_reason, count(*) as n from public.cs_incubation_members_v1 m
            where m.leave_reason is not null and (p_month is null or m.cohort_month = p_month) group by 1) t
    ),
    'members', (
      select coalesce(jsonb_agg(to_jsonb(m) - 'created_by' - 'created_at' - 'refreshed_at'
                                order by m.branch, m.arm desc, m.first_buy_after nulls last, m.baseline_month desc), '[]'::jsonb)
      from public.cs_incubation_members_v1 m
      where m.cohort_month = coalesce(p_month, (select max(cohort_month) from public.cs_incubation_members_v1))
    )
  );
end;
$$;

create or replace function public.dawaa_cs_incubation_offers_save_v1(p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path to 'public', 'auth', 'pg_catalog'
as $$
declare
  a public.staff_accounts;
  r jsonb;
  v_n integer := 0;
begin
  a := public.dawaa_cs_tasks_actor_v1(true);
  if jsonb_typeof(coalesce(p_rows, '[]'::jsonb)) <> 'array' then raise exception 'صيغة غلط' using errcode = '22023'; end if;
  for r in select value from jsonb_array_elements(p_rows) loop
    update public.cs_incubation_offers_v1
       set offer_text = left(btrim(r->>'offer_text'), 300),
           discount_pct = greatest(0, least(50, coalesce((r->>'discount_pct')::numeric, 0))),
           free_delivery = coalesce((r->>'free_delivery')::boolean, false),
           gift = nullif(btrim(coalesce(r->>'gift', '')), ''),
           updated_at = now(), updated_by = a.name
     where segment = r->>'segment' and length(btrim(coalesce(r->>'offer_text', ''))) >= 3;
    v_n := v_n + case when found then 1 else 0 end;
  end loop;
  return v_n;
end;
$$;

-- Take someone out (asked not to be called, number wrong…) or put him back.
create or replace function public.dawaa_cs_incubation_member_status_v1(p_id uuid, p_status text, p_note text default null)
returns void
language plpgsql
security definer
set search_path to 'public', 'auth', 'pg_catalog'
as $$
begin
  perform public.dawaa_cs_tasks_actor_v1(true);
  if p_status not in ('active', 'removed') then raise exception 'حالة غير معروفة' using errcode = '22023'; end if;
  update public.cs_incubation_members_v1
     set status = p_status, leave_note = coalesce(nullif(btrim(coalesce(p_note, '')), ''), leave_note)
   where id = p_id;
  if not found then raise exception 'العميل مش في الحضانة' using errcode = 'P0002'; end if;
end;
$$;

revoke all on function public.dawaa_cs_incubation_start_v1(text, integer, integer) from public;
revoke all on function public.dawaa_cs_incubation_v1(date) from public;
revoke all on function public.dawaa_cs_incubation_offers_save_v1(jsonb) from public;
revoke all on function public.dawaa_cs_incubation_member_status_v1(uuid, text, text) from public;
grant execute on function public.dawaa_cs_incubation_start_v1(text, integer, integer) to anon, authenticated;
grant execute on function public.dawaa_cs_incubation_v1(date) to anon, authenticated;
grant execute on function public.dawaa_cs_incubation_offers_save_v1(jsonb) to anon, authenticated;
grant execute on function public.dawaa_cs_incubation_member_status_v1(uuid, text, text) to anon, authenticated;

-- 7) The daily build: the incubation calls (step 4c, up to 10 a day per branch), and the cohort's customers (both
--    arms) are kept out of the other retention calls so the control group stays untouched.
do $do$
declare
  v_def text;
  v_new text;
  v_anchor text := E'  if v_lead is not null and v_lead_cap > 0 then\n    insert into';
  v_pos integer;
  v_old5a text := $s$where p.tier = 'A' and p.stage in ('at_risk', 'lapsed') and p.is_person and p.phone is not null$s$;
  v_old5 text := $s$where p.stage in ('due', 'at_risk', 'lapsed') and p.is_person and p.phone is not null$s$;
  v_keep text := $s$
        and not exists (select 1 from public.cs_incubation_members_v1 im
                        where im.branch = p.branch and im.code = p.code and im.ends_on >= v_day)$s$;
begin
  v_def := pg_get_functiondef('public.dawaa_cs_daily_tasks_build_v1'::regproc);
  if position('cs_incubation_members_v1' in v_def) > 0 then
    raise notice 'build already has the incubation';
    return;
  end if;
  if (length(v_def) - length(replace(v_def, v_old5a, ''))) / length(v_old5a) <> 1
     or (length(v_def) - length(replace(v_def, v_old5, ''))) / length(v_old5) <> 1 then
    raise exception 'retention filters not found once';
  end if;
  v_def := replace(v_def, v_old5a, v_old5a || v_keep);
  v_def := replace(v_def, v_old5, v_old5 || v_keep);

  v_pos := position(v_anchor in v_def);
  if v_pos = 0 then raise exception 'build anchor not found'; end if;
  v_new := overlay(v_def placing $step$  -- 4c. Incubation calls: the first call with the offer, then a call at 30 and 60 days while he has not bought.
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

$step$ || v_anchor from v_pos for length(v_anchor));
  execute v_new;
end $do$;

-- 8) Speed (the owner wants the app fast): matching group requests against sales takes seconds, so it runs only at
--    night (02:50) and no longer at the start of every build; the build reads what the night left.
do $do$
declare v_def text; v_new text;
begin
  v_def := pg_get_functiondef('public.dawaa_cs_daily_tasks_build_v1'::regproc);
  v_new := replace(v_def, E'  perform public.dawaa_cs_group_requests_reconcile_v1();
', '');
  if v_new <> v_def then execute v_new; end if;
end $do$;
