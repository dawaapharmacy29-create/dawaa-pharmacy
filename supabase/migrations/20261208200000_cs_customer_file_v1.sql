-- خدمة العملاء 8/12 — المرحلة ١ من «دايرة العميل»: ملف العميل الواحد + الحالة الواحدة + صوت العميل.
-- الفكرة: كل عميل ليه قصة واحدة. كل خطوة بتقرا من ملفه وبتكتب فيه.
--  * cs_customer_voice_v1: الشكاوي والشكر والاحتياجات بنصّها، للأبد. بيتملى لوحده من نتيجة المكالمة ومن رسايل الجروب.
--  * cs_customer_state_v1: حالة واحدة لكل عميل (شكوى مفتوحة، مهم بيبعد، جديد، اتأخر عن معاده، بطّل) ومين مسئول عنه.
--    بتتحسب من cs_customer_profile_v1 (الفواتير) كل ساعة؛ العميل اللي في معاده مالوش حالة.
--  * dawaa_cs_customer_file_v1: كل حاجة عن العميل في نداء واحد.

-- ── صوت العميل ──────────────────────────────────────────────────────────────
create table if not exists public.cs_customer_voice_v1 (
  id uuid primary key default gen_random_uuid(),
  branch text not null,
  customer_code text,
  customer_name text,
  kind text not null check (kind in ('complaint', 'thanks', 'need', 'note')),
  body text,
  source text not null check (source in ('call', 'group', 'conversation', 'manual')),
  source_ref text unique,
  staff_name text,
  status text not null default 'open' check (status in ('open', 'closed')),
  closed_at timestamptz,
  closed_by_name text,
  close_note text,
  created_at timestamptz not null default now()
);
comment on table public.cs_customer_voice_v1 is
  'صوت العميل: شكاوي وشكر واحتياجات بنصّها. الشكوى بتفضل open لحد ما حد يقفلها بسبب؛ الشكر والملاحظة بيتسجلوا closed.';
create index if not exists cs_customer_voice_v1_customer_idx on public.cs_customer_voice_v1 (branch, customer_code, created_at desc);
create index if not exists cs_customer_voice_v1_open_idx on public.cs_customer_voice_v1 (status, kind) where status = 'open';
alter table public.cs_customer_voice_v1 enable row level security;

-- من نتيجة المكالمة: أي مهمة نتيجتها «شكوى» بتتسجل شكوى مفتوحة بملاحظتها.
create or replace function public.dawaa_cs_voice_from_task_v1()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_catalog' as $$
begin
  if (new.outcome = 'complaint' or new.result = 'complaint')
     and (tg_op = 'INSERT' or coalesce(old.outcome, '') <> 'complaint' and coalesce(old.result, '') <> 'complaint') then
    insert into public.cs_customer_voice_v1 (branch, customer_code, customer_name, kind, body, source, source_ref, staff_name, created_at)
    values (new.branch, new.customer_code, new.customer_name, 'complaint', nullif(btrim(coalesce(new.result_note, '')), ''),
            'call', 'task:' || new.id, (select coalesce(sa.name, sa.username) from public.staff_accounts sa where sa.id::text = new.assigned_staff_id),
            coalesce(new.completed_at, now()))
    on conflict (source_ref) do nothing;
  end if;
  return new;
end $$;
drop trigger if exists cs_voice_from_task_v1 on public.customer_service_daily_queue_items;
create trigger cs_voice_from_task_v1 after insert or update of outcome, result on public.customer_service_daily_queue_items
  for each row execute function public.dawaa_cs_voice_from_task_v1();

-- من رسايل الجروب: رسالة نوعها «شكوى» بتتسجل شكوى مفتوحة باسم الدكتور اللي كتبها.
create or replace function public.dawaa_cs_voice_from_group_v1()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_catalog' as $$
begin
  if new.kind = 'complaint' then
    insert into public.cs_customer_voice_v1 (branch, customer_code, customer_name, kind, body, source, source_ref, staff_name, created_at)
    values (new.branch, new.customer_code, new.customer_name, 'complaint', new.body, 'group', 'group:' || new.fingerprint,
            new.sender, coalesce(new.sent_at, now()))
    on conflict (source_ref) do nothing;
  end if;
  return new;
end $$;
drop trigger if exists cs_voice_from_group_v1 on public.cs_group_followups;
create trigger cs_voice_from_group_v1 after insert or update of kind on public.cs_group_followups
  for each row execute function public.dawaa_cs_voice_from_group_v1();

-- اللي فات: الشكاوي اللي اتسجلت قبل السجل. اللي عدّى عليها أسبوعين بتتقفل «قديمة» عشان ماتزحمش القايمة.
insert into public.cs_customer_voice_v1 (branch, customer_code, customer_name, kind, body, source, source_ref, staff_name, created_at)
select q.branch, q.customer_code, q.customer_name, 'complaint', nullif(btrim(coalesce(q.result_note, '')), ''), 'call', 'task:' || q.id,
       (select coalesce(sa.name, sa.username) from public.staff_accounts sa where sa.id::text = q.assigned_staff_id),
       coalesce(q.completed_at, q.queue_date::timestamptz)
from public.customer_service_daily_queue_items q
where q.outcome = 'complaint' or q.result = 'complaint'
on conflict (source_ref) do nothing;
insert into public.cs_customer_voice_v1 (branch, customer_code, customer_name, kind, body, source, source_ref, staff_name, created_at)
select g.branch, g.customer_code, g.customer_name, 'complaint', g.body, 'group', 'group:' || g.fingerprint, g.sender, coalesce(g.sent_at, g.request_day::timestamptz)
from public.cs_group_followups g where g.kind = 'complaint'
on conflict (source_ref) do nothing;
update public.cs_customer_voice_v1
   set status = 'closed', closed_at = now(), closed_by_name = 'النظام', close_note = 'قديمة: اتسجلت قبل سجل صوت العميل'
 where status = 'open' and created_at < now() - interval '14 days';

-- إضافة يدوي (شكر/احتياج/ملاحظة/شكوى) وقفل شكوى. أي حد في خدمة العملاء.
create or replace function public.dawaa_cs_voice_add_v1(p_branch text, p_code text, p_kind text, p_body text)
returns uuid language plpgsql security definer set search_path to 'public', 'pg_catalog' as $$
declare a public.staff_accounts := public.dawaa_cs_tasks_actor_v1(false); v uuid;
begin
  if p_kind not in ('complaint', 'thanks', 'need', 'note') then raise exception 'نوع غير معروف'; end if;
  if nullif(btrim(coalesce(p_body, '')), '') is null then raise exception 'اكتبي التفاصيل'; end if;
  insert into public.cs_customer_voice_v1 (branch, customer_code, customer_name, kind, body, source, staff_name, status, closed_at)
  values (p_branch, nullif(btrim(p_code), ''),
          (select p.name from public.cs_customer_profile_v1 p where p.branch = p_branch and p.code = btrim(p_code)),
          p_kind, btrim(p_body), 'manual', coalesce(a.name, a.username),
          case when p_kind = 'complaint' then 'open' else 'closed' end,
          case when p_kind = 'complaint' then null else now() end)
  returning id into v;
  return v;
end $$;

create or replace function public.dawaa_cs_voice_close_v1(p_id uuid, p_note text)
returns void language plpgsql security definer set search_path to 'public', 'pg_catalog' as $$
declare a public.staff_accounts := public.dawaa_cs_tasks_actor_v1(false);
begin
  if nullif(btrim(coalesce(p_note, '')), '') is null then raise exception 'اكتبي اتحلّت إزاي'; end if;
  update public.cs_customer_voice_v1
     set status = 'closed', closed_at = now(), closed_by_name = coalesce(a.name, a.username), close_note = btrim(p_note)
   where id = p_id and status = 'open';
  if not found then raise exception 'الشكوى مش موجودة أو اتقفلت'; end if;
end $$;

-- ── الحالة الواحدة ─────────────────────────────────────────────────────────
create table if not exists public.cs_customer_state_v1 (
  branch text not null,
  code text not null,
  name text,
  phone text,
  state text not null,
  priority integer not null,
  owner text not null check (owner in ('lead', 'team')),
  vip boolean not null default false,
  step integer,
  reason text not null,
  since date,
  spend_365 numeric,
  computed_at timestamptz not null default now(),
  primary key (branch, code)
);
comment on table public.cs_customer_state_v1 is
  'حالة واحدة لكل عميل محتاج حاجة: complaint > vip_slipping > new_customer > overdue > winback. owner=lead يعني د علياء بنفسها. بتتحسب كل ساعة من الفواتير.';
alter table public.cs_customer_state_v1 enable row level security;

create or replace function public.dawaa_cs_customer_state_refresh_v1()
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_catalog' as $$
declare v_today date := (now() at time zone 'Africa/Cairo')::date; v_n integer;
begin
  create temporary table cs_st on commit drop as
  with p as (
    select p.*, row_number() over (partition by p.branch order by p.spend_365 desc nulls last) as brank
    from public.cs_customer_profile_v1 p
    where p.is_person and p.code not in ('7', '5', '10', '20', '54', '170', '4902', '12820')
  ),
  c as (  -- آخر شكوى مفتوحة لكل عميل
    select distinct on (v.branch, v.customer_code) v.branch, v.customer_code, v.body, v.created_at
    from public.cs_customer_voice_v1 v
    where v.status = 'open' and v.kind = 'complaint' and v.customer_code is not null
    order by v.branch, v.customer_code, v.created_at desc
  ),
  s as (
    select p.branch, p.code, p.name, p.phone, p.spend_365, p.brank <= 50 as vip,
      case
        when c.customer_code is not null then 'complaint'
        when p.brank <= 50 and p.stage in ('at_risk', 'lapsed') then 'vip_slipping'
        when p.first_day >= v_today - 30 and coalesce(p.visits_365, 0) <= 1 then 'new_customer'
        when p.stage in ('due', 'at_risk', 'active') and p.expected_next is not null
             and v_today - p.expected_next >= greatest(3, round(coalesce(p.med_gap, 30) * 0.3)) then 'overdue'
        when p.stage = 'lapsed' and coalesce(p.visits_365, 0) >= 2 then 'winback'
      end as state,
      c.body as complaint, c.created_at as complaint_at, p.first_day, p.last_day, p.med_gap, p.expected_next
    from p left join c on c.branch = p.branch and c.customer_code = p.code
  )
  select s.branch, s.code, s.name, s.phone, s.state, s.vip, s.spend_365,
    case s.state when 'complaint' then 1 when 'vip_slipping' then 2 when 'new_customer' then 3 when 'overdue' then 4 else 5 end as priority,
    case when s.state = 'complaint' or s.vip then 'lead' else 'team' end as owner,
    case when s.state = 'new_customer' then case when v_today - s.first_day < 7 then 1 when v_today - s.first_day < 20 then 2 else 3 end end as step,
    case s.state
      when 'complaint' then 'عنده شكوى مفتوحة من ' || (v_today - (s.complaint_at at time zone 'Africa/Cairo')::date) || ' يوم'
                            || coalesce(': ' || left(s.complaint, 80), '')
      when 'vip_slipping' then 'من أهم ٥٠ عميل في الفرع، متعود ييجي كل ' || coalesce(round(s.med_gap)::text, '؟') || ' يوم وبقاله ' || (v_today - s.last_day) || ' يوم'
      when 'new_customer' then 'أول شرا من ' || (v_today - s.first_day) || ' يوم ولسه مارجعش'
      when 'overdue' then 'متعود ييجي كل ' || round(s.med_gap) || ' يوم وبقاله ' || (v_today - s.last_day) || ' يوم'
      else 'كان بييجي وبطّل: آخر مرة من ' || (v_today - s.last_day) || ' يوم'
    end as reason,
    case s.state when 'complaint' then (s.complaint_at at time zone 'Africa/Cairo')::date
                 when 'new_customer' then s.first_day else s.expected_next end as since
  from s where s.state is not null;

  delete from public.cs_customer_state_v1;
  insert into public.cs_customer_state_v1 (branch, code, name, phone, state, priority, owner, vip, step, reason, since, spend_365)
  select branch, code, name, phone, state, priority, owner, vip, step, reason, since, spend_365 from cs_st;
  get diagnostics v_n = row_count;
  return jsonb_build_object('rows', v_n, 'at', now());
end $$;
revoke all on function public.dawaa_cs_customer_state_refresh_v1() from public, anon, authenticated;
select public.dawaa_cs_customer_state_refresh_v1();
select cron.unschedule(jobid) from cron.job where jobname = 'dawaa-cs-customer-state-v1';
select cron.schedule('dawaa-cs-customer-state-v1', '20 * * * *', 'select public.dawaa_cs_customer_state_refresh_v1()');

-- ── ملف العميل ─────────────────────────────────────────────────────────────
create or replace function public.dawaa_cs_customer_file_v1(p_branch text, p_code text)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_catalog' as $$
declare
  a public.staff_accounts := public.dawaa_cs_tasks_actor_v1(false);
  v_code text := btrim(coalesce(p_code, ''));
  v_from timestamptz := now() - interval '365 days';
begin
  if v_code = '' then raise exception 'مفيش كود عميل'; end if;
  return jsonb_build_object(
    'profile', (select jsonb_build_object('name', p.name, 'phone', p.phone, 'first_day', p.first_day, 'last_day', p.last_day,
                  'visits_365', p.visits_365, 'spend_365', round(p.spend_365), 'spend_30', round(p.spend_30), 'med_gap', round(p.med_gap),
                  'expected_next', p.expected_next, 'stage', p.stage, 'tier', p.tier, 'last_contact_day', p.last_contact_day)
                from public.cs_customer_profile_v1 p where p.branch = p_branch and p.code = v_code),
    'state', (select to_jsonb(s) - 'computed_at' from public.cs_customer_state_v1 s where s.branch = p_branch and s.code = v_code),
    'items', coalesce((select jsonb_agg(x order by x.n desc, x.last desc) from (
                select max(i.product_name) as name, count(*) as n, max(i.invoice_date)::date as last
                from public.sales_invoice_items_v21 i
                where i.customer_code = v_code and i.invoice_date > v_from and i.branch = p_branch
                group by upper(btrim(i.product_name)) order by count(*) desc, max(i.invoice_date) desc limit 8) x), '[]'::jsonb),
    'doctors', coalesce((select jsonb_agg(x order by x.n desc) from (
                select coalesce(nullif(v.normalized_seller_name, ''), v.seller_name) as name, count(*) as n, max(v.invoice_date)::date as last
                from public.sales_invoices v
                where v.customer_code = v_code and v.branch = p_branch and v.invoice_date > v_from
                  and coalesce(nullif(v.normalized_seller_name, ''), v.seller_name) is not null
                group by 1 order by 2 desc limit 3) x), '[]'::jsonb),
    'contacts', coalesce((select jsonb_agg(x order by x.queue_date desc) from (
                select q.queue_date, q.source, q.reach, q.result, public.dawaa_cs_task_result_label_v1(q.result) as result_label,
                       nullif(btrim(coalesce(q.result_note, '')), '') as note,
                       (select coalesce(sa.name, sa.username) from public.staff_accounts sa where sa.id::text = q.assigned_staff_id) as staff
                from public.customer_service_daily_queue_items q
                where q.branch = p_branch and q.customer_key = 'c:' || v_code and q.result is not null
                order by q.queue_date desc limit 15) x), '[]'::jsonb),
    'contacts_total', (select count(*) from public.customer_service_daily_queue_items q
                       where q.branch = p_branch and q.customer_key = 'c:' || v_code and q.result is not null),
    'groups', coalesce((select jsonb_agg(x order by x.request_day desc) from (
                select g.request_day, g.sender as doctor, g.kind, g.body
                from public.cs_group_followups g where g.branch = p_branch and btrim(g.customer_code) = v_code
                order by g.request_day desc limit 10) x), '[]'::jsonb),
    'voice', coalesce((select jsonb_agg(to_jsonb(v) order by v.created_at desc) from public.cs_customer_voice_v1 v
                       where v.branch = p_branch and v.customer_code = v_code), '[]'::jsonb),
    'points', (select jsonb_build_object(
                 'balance', round(coalesce(sum(case when l.transaction_type = 'debit' then -l.points_amount else l.points_amount end), 0)),
                 'last_credit', max(l.created_at) filter (where l.transaction_type <> 'debit'))
               from public.customer_points_ledger l where l.branch = p_branch and l.customer_code = v_code)
  );
end $$;

grant execute on function public.dawaa_cs_customer_file_v1(text, text) to anon, authenticated;
grant execute on function public.dawaa_cs_voice_add_v1(text, text, text, text) to anon, authenticated;
grant execute on function public.dawaa_cs_voice_close_v1(uuid, text) to anon, authenticated;

-- أصناف العميل في ملفه: من غير الفهرس ده النداء كان بياخد ~٢.٥ ثانية.
create index if not exists sales_invoice_items_v21_code_branch_date_idx
  on public.sales_invoice_items_v21 (customer_code, branch, invoice_date desc) include (product_name);

-- «بيشتري إيه» من غير سطور الخدمة (توصيل منزلي وخلافه).
do $mig$
declare d text := pg_get_functiondef('public.dawaa_cs_customer_file_v1(text, text)'::regprocedure);
        a text := 'where i.customer_code = v_code and i.invoice_date > v_from and i.branch = p_branch';
begin
  if position('توصيل' in d) > 0 then return; end if;
  if position(a in d) = 0 then raise exception 'anchor not found'; end if;
  execute replace(d, a, a || $b$ and i.product_name !~ '(توصيل|خدمة|delivery)'$b$);
end $mig$;
