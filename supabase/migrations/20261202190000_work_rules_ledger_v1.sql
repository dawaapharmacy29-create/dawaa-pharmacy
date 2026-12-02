-- Work rules (قواعد الشغل): fixed rewards and penalties per role, approved by the owner on 2026-12-02 and applied from
-- the December cycle (26/11 – 25/12).
--
--   work_rules_catalog_v1     the fixed list: one row per rule, its role group, reward or penalty, and amount.
--   work_rule_incidents_v1    every time a rule is applied to an employee, with the date, a note and who recorded it.
--
-- An incident that carries money writes one entry on the payroll manual ledger (category 'work_rule'), so the engine,
-- the payroll page, the accountant sheet and the statement pick it up like every other deduction or addition.
--
-- The owner's rules of application:
--   1. Recorded the same day (the day before is accepted for night shifts). Later than that is refused.
--   2. The third time the same penalty is applied in a cycle, and every time after, it counts double.
--   3. Penalties in a cycle are capped at 10% of the employee's base salary (last cycle's computed base).
--   4. Rewards in a cycle are capped at 500.
--   5. An objection within 48 hours goes to the branch manager; a reversal cancels the incident and its money.
--   6. The first week of December (26/11 – 2/12) is a warning only: penalties are recorded without money.

create table if not exists public.work_rules_catalog_v1 (
  code text primary key,
  role_group text not null check (role_group in ('all','doctor','delivery','assistant','cs')),
  rule_kind text not null check (rule_kind in ('penalty','reward')),
  title text not null,
  amount numeric not null check (amount > 0 and amount <= 1000),
  details text null,
  max_per_cycle integer null,
  max_per_week integer null,
  sort_order integer not null default 100,
  active boolean not null default true,
  effective_from date not null default date '2026-11-26'
);

alter table public.work_rules_catalog_v1 enable row level security;
revoke all on table public.work_rules_catalog_v1 from anon, authenticated;

insert into public.work_rules_catalog_v1 (code, role_group, rule_kind, title, amount, details, max_per_cycle, max_per_week, sort_order) values
  -- Everyone
  ('all_forgot_fingerprint',     'all', 'penalty', 'نسيان البصمة', 50, null, null, null, 10),
  ('all_no_uniform',             'all', 'penalty', 'عدم لبس البالطو أو الزي', 50, null, null, null, 20),
  ('all_colleague_problem',      'all', 'penalty', 'مشكلة مع زميل', 100, null, null, null, 30),
  ('all_phone_at_counter',       'all', 'penalty', 'الموبايل قدام العملاء وقت الشغل', 50, null, null, null, 40),
  ('all_customer_high_rating',   'all', 'reward',  'تقييم عالي من عميل', 50, 'بسكرين شوت للتقييم', null, null, 50),
  -- Doctors
  ('doctor_rayon_unorganized',   'doctor', 'penalty', 'عدم تنظيم الريون', 50, null, null, null, 110),
  ('doctor_handover_error',      'doctor', 'penalty', 'أخطاء تسليم الشيفت', 50,
     'التسليم: النقدية تتعد وتتكتب في الجروب برقمها، أجهزة الضغط والسكر والاستنشاق، الريون منظم، الاسكانر والشاحن', null, null, 120),
  ('doctor_purchase_error',      'doctor', 'penalty', 'أخطاء المشتريات (كمية أو سعر جمهور)', 50, null, null, null, 130),
  ('doctor_transfer_error',      'doctor', 'penalty', 'أخطاء التحويلات', 50, null, null, null, 140),
  ('doctor_invoice_error',       'doctor', 'penalty', 'خطأ في فاتورة عميل', 100, 'صنف أو سعر أو كمية أو خصم', null, null, 150),
  ('doctor_delivery_in_rayon',   'doctor', 'penalty', 'دليفري قاعد جوه الريون', 100, 'على دكتور الشيفت والدليفري الاتنين', null, null, 160),
  ('doctor_branch_unattended',   'doctor', 'penalty', 'سيبان الفرع من غير صيدلي', 100, null, null, null, 170),
  ('doctor_followup_not_logged', 'doctor', 'penalty', 'متابعة أو طلب عميل ماتسجلش في البرنامج', 50, null, null, null, 180),
  ('doctor_big_complaint_solved','doctor', 'reward',  'حل شكوى عميل كبيرة', 100, null, null, null, 190),
  ('doctor_big_problem_solved',  'doctor', 'reward',  'حل مشكلة كبيرة جوه الفرع', 100, null, null, null, 200),
  -- Delivery
  ('delivery_in_rayon',          'delivery', 'penalty', 'الوقوف أو القعدة جوه الريون', 100, null, null, null, 310),
  ('delivery_arguing_doctors',   'delivery', 'penalty', 'الجدال مع الدكاترة في الأوردرات', 100, null, null, null, 320),
  ('delivery_customer_complaint','delivery', 'penalty', 'شكوى عميل', 100, null, null, null, 330),
  ('delivery_doctor_complaint',  'delivery', 'penalty', 'شكوى دكتور', 100, null, null, null, 340),
  ('delivery_order_refusal',     'delivery', 'penalty', 'رفض أوردر', 100, 'من غير سبب يقبله الدكتور', null, null, 350),
  ('delivery_repeated_lateness', 'delivery', 'penalty', 'التأخير المتكرر في الأوردرات', 100, 'من تالت أوردر متأخر في الشهر', null, null, 360),
  ('delivery_left_without_leave','delivery', 'penalty', 'الانصراف من غير إذن صريح من الدكتور', 100, null, null, null, 370),
  ('delivery_negligence',        'delivery', 'penalty', 'سوء التنظيم أو الإهمال المتعمد جوه الصيدلية', 50, null, null, null, 380),
  ('delivery_cash_short',        'delivery', 'penalty', 'فلوس أوردر ناقصة أو متسلمة غلط', 100, null, null, null, 390),
  ('delivery_customer_solved',   'delivery', 'reward',  'حل مشكلة عميل', 100, null, null, null, 400),
  ('delivery_doctor_rating',     'delivery', 'reward',  'تقييم عالي من دكتور', 50, null, null, null, 410),
  ('delivery_pressure_help',     'delivery', 'reward',  'التعاون وقت الضغط العالي', 50, 'مرة في الأسبوع بالكتير', null, 1, 420),
  -- Assistants
  ('assistant_stocking',         'assistant', 'penalty', 'الإهمال في الرص', 100, null, null, null, 510),
  ('assistant_inventory',        'assistant', 'penalty', 'الإهمال في الجرد', 100, null, null, null, 520),
  ('assistant_purchase_error',   'assistant', 'penalty', 'أخطاء المشتريات', 100, null, null, null, 530),
  ('assistant_near_expiry',      'assistant', 'penalty', 'صنف قريب الانتهاء ماتبلغش عنه', 50, null, null, null, 540),
  ('assistant_doctor_rating',    'assistant', 'reward',  'تقييم عالي من دكتور', 100, null, null, null, 550),
  ('assistant_pressure_help',    'assistant', 'reward',  'التعاون وقت الضغط الكبير', 100, 'مرة في الأسبوع بالكتير', null, 1, 560),
  ('assistant_colleague_thanks', 'assistant', 'reward',  'شكر من زميل', 100, 'بموافقة مدير الفرع، مرة في الشهر', 1, null, 570),
  -- Customer service
  ('cs_unanswered_same_day',     'cs', 'penalty', 'رسالة أو متابعة ماتردش عليها في نفس اليوم', 50, null, null, null, 610),
  ('cs_followup_converted',      'cs', 'reward',  'عميل رجع اشترى بسبب متابعتها', 50, null, null, null, 620)
on conflict (code) do nothing;

create table if not exists public.work_rule_incidents_v1 (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff(id),
  rule_code text not null references public.work_rules_catalog_v1(code),
  month_cycle text not null check (month_cycle ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  incident_date date not null,
  rule_kind text not null check (rule_kind in ('penalty','reward')),
  base_amount numeric not null,
  occurrence integer not null,
  doubled boolean not null default false,
  applied_amount numeric not null default 0,
  status text not null check (status in ('charged','warning','capped','reversed')),
  note text null,
  ledger_entry_id uuid null references public.staff_payroll_manual_entries_v1(id),
  reversed_reason text null,
  reversed_at timestamptz null,
  reversed_by_name text null,
  created_by uuid not null,
  created_by_name text null,
  created_at timestamptz not null default now()
);

create index if not exists work_rule_incidents_v1_cycle_idx on public.work_rule_incidents_v1(month_cycle, staff_id, created_at);

alter table public.work_rule_incidents_v1 enable row level security;
revoke all on table public.work_rule_incidents_v1 from anon, authenticated;

-- A ninth manual-ledger category for the rules.
do $migration$
declare
  v_def text;
begin
  select pg_get_constraintdef(oid) into v_def from pg_constraint where conname = 'staff_payroll_manual_entries_v1_category_check';
  if position('work_rule' in v_def) = 0 then
    alter table public.staff_payroll_manual_entries_v1 drop constraint staff_payroll_manual_entries_v1_category_check;
    execute 'alter table public.staff_payroll_manual_entries_v1 add constraint staff_payroll_manual_entries_v1_category_check '
      || replace(v_def, '''medicine_withdrawal''::text', '''medicine_withdrawal''::text, ''work_rule''::text');
    select pg_get_constraintdef(oid) into v_def from pg_constraint where conname = 'staff_payroll_manual_entries_v1_category_check';
    if position('work_rule' in v_def) = 0 then
      raise exception 'work rules migration: category anchor not found';
    end if;
  end if;
end;
$migration$;

-- The pay cycle a date falls in: the 26th starts the next month's cycle.
create or replace function public.work_rule_cycle_of_v1(p_date date)
returns text
language sql
immutable
as $function$
  select to_char(case when extract(day from p_date) >= 26 then p_date + interval '1 month' else p_date end, 'YYYY-MM');
$function$;

create or replace function public.record_work_rule_incident_v1(
  p_staff_id uuid,
  p_rule_code text,
  p_incident_date date,
  p_note text default null
)
returns public.work_rule_incidents_v1
language plpgsql
security definer
set search_path to 'public','pg_catalog'
as $function$
declare
  v_actor public.staff_accounts%rowtype;
  v_actor_name text;
  v_rule public.work_rules_catalog_v1%rowtype;
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  v_cycle text;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_occurrence integer;
  v_amount numeric;
  v_doubled boolean := false;
  v_used numeric;
  v_cap numeric;
  v_base numeric;
  v_status text;
  v_entry public.staff_payroll_manual_entries_v1%rowtype;
  v_row public.work_rule_incidents_v1%rowtype;
begin
  select * into v_actor
  from public.staff_accounts sa
  where sa.id = public.dawaa_current_staff_account_id_strict()
    and coalesce(sa.active, false) = true
    and coalesce(sa.can_login, false) = true;
  if not found or not public.dawaa_current_actor_can(array['manage_payroll']) then
    raise exception 'not_authorized_for_work_rules' using errcode = '42501';
  end if;
  v_actor_name := coalesce(v_actor.name, v_actor.staff_name, v_actor.username);

  if p_staff_id is null or not exists (select 1 from public.staff s where s.id = p_staff_id)
     or not public.dawaa_can_manage_payroll_staff_id_v1(p_staff_id) then
    raise exception 'not_authorized_for_payroll_staff' using errcode = '42501';
  end if;

  select * into v_rule from public.work_rules_catalog_v1 where code = p_rule_code and active;
  if not found then raise exception 'work_rule_not_found' using errcode = '22023'; end if;

  -- Same day, or the day before for a night shift.
  if p_incident_date is null or p_incident_date > v_today or p_incident_date < v_today - 1 then
    raise exception 'work_rule_must_be_recorded_same_day' using errcode = '22023';
  end if;
  if p_incident_date < v_rule.effective_from then
    raise exception 'work_rule_not_in_effect_yet' using errcode = '22023';
  end if;
  if v_rule.rule_kind = 'reward' and coalesce(length(v_note), 0) < 5 then
    raise exception 'work_rule_reward_needs_evidence_note' using errcode = '22023';
  end if;

  v_cycle := public.work_rule_cycle_of_v1(p_incident_date);
  if exists (select 1 from public.payroll_finalized_snapshots_v2 f where f.staff_id = p_staff_id and f.month_cycle = v_cycle) then
    raise exception 'finalized_payroll_cycle_is_immutable' using errcode = '55000';
  end if;

  perform pg_advisory_xact_lock(hashtext('work_rule:' || p_staff_id::text || ':' || v_cycle));

  if v_rule.max_per_cycle is not null and (
    select count(*) from public.work_rule_incidents_v1 i
    where i.staff_id = p_staff_id and i.rule_code = v_rule.code and i.month_cycle = v_cycle and i.status <> 'reversed'
  ) >= v_rule.max_per_cycle then
    raise exception 'work_rule_cycle_limit_reached' using errcode = '22023';
  end if;
  if v_rule.max_per_week is not null and (
    select count(*) from public.work_rule_incidents_v1 i
    where i.staff_id = p_staff_id and i.rule_code = v_rule.code and i.status <> 'reversed'
      and i.incident_date > p_incident_date - 7 and i.incident_date <= p_incident_date
  ) >= v_rule.max_per_week then
    raise exception 'work_rule_week_limit_reached' using errcode = '22023';
  end if;

  select count(*) + 1 into v_occurrence
  from public.work_rule_incidents_v1 i
  where i.staff_id = p_staff_id and i.rule_code = v_rule.code and i.month_cycle = v_cycle and i.status <> 'reversed';

  v_amount := v_rule.amount;
  if v_rule.rule_kind = 'penalty' and v_occurrence >= 3 then
    v_amount := v_rule.amount * 2;
    v_doubled := true;
  end if;

  select coalesce(sum(i.applied_amount), 0) into v_used
  from public.work_rule_incidents_v1 i
  where i.staff_id = p_staff_id and i.month_cycle = v_cycle and i.rule_kind = v_rule.rule_kind and i.status = 'charged';

  if v_rule.rule_kind = 'reward' then
    v_cap := 500;
  else
    -- 10% of last cycle's computed base salary; 300 when the employee has no earlier cycle.
    select (c.payload #>> '{earnings,base_salary}')::numeric into v_base
    from public.dr_wael_payroll_preview_cache_v1 c
    where c.staff_id = p_staff_id and c.month_cycle < v_cycle
    order by c.month_cycle desc
    limit 1;
    v_cap := case when coalesce(v_base, 0) > 0 then round(v_base * 0.10, 2) else 300 end;
  end if;

  if v_rule.rule_kind = 'penalty' and p_incident_date <= date '2026-12-02' then
    v_status := 'warning';
    v_amount := 0;
  else
    v_amount := least(v_amount, greatest(v_cap - v_used, 0));
    v_status := case when v_amount > 0 then 'charged' else 'capped' end;
  end if;

  insert into public.work_rule_incidents_v1 (
    staff_id, rule_code, month_cycle, incident_date, rule_kind, base_amount, occurrence, doubled, applied_amount,
    status, note, created_by, created_by_name
  ) values (
    p_staff_id, v_rule.code, v_cycle, p_incident_date, v_rule.rule_kind, v_rule.amount, v_occurrence, v_doubled,
    v_amount, v_status, v_note, v_actor.id, v_actor_name
  ) returning * into v_row;

  if v_amount > 0 then
    insert into public.staff_payroll_manual_entries_v1 (
      staff_id, month_cycle, entry_kind, category, amount, signed_amount, reason, reference_note,
      created_by, created_by_name, metadata
    ) values (
      p_staff_id, v_cycle,
      case when v_rule.rule_kind = 'reward' then 'earning' else 'deduction' end,
      'work_rule', v_amount,
      case when v_rule.rule_kind = 'reward' then v_amount else -v_amount end,
      (case when v_rule.rule_kind = 'reward' then 'مكافأة قاعدة: ' else 'جزاء قاعدة: ' end) || v_rule.title
        || case when v_doubled then ' (المرة ' || v_occurrence || '، بالضعف)' else '' end,
      'قواعد الشغل ' || to_char(p_incident_date, 'DD/MM/YYYY') || coalesce(' · ' || v_note, ''),
      v_actor.id, v_actor_name,
      jsonb_build_object('ledger_version', 1, 'source', 'work_rules_v1', 'kind', 'work_rule',
        'rule_code', v_rule.code, 'rule_kind', v_rule.rule_kind, 'incident_id', v_row.id,
        'incident_date', p_incident_date, 'occurrence', v_occurrence, 'doubled', v_doubled)
    ) returning * into v_entry;

    update public.work_rule_incidents_v1 set ledger_entry_id = v_entry.id where id = v_row.id returning * into v_row;
  end if;

  return v_row;
end;
$function$;

create or replace function public.reverse_work_rule_incident_v1(p_incident_id uuid, p_reason text)
returns public.work_rule_incidents_v1
language plpgsql
security definer
set search_path to 'public','pg_catalog'
as $function$
declare
  v_actor public.staff_accounts%rowtype;
  v_row public.work_rule_incidents_v1%rowtype;
begin
  if p_incident_id is null or length(trim(coalesce(p_reason, ''))) < 3 then
    raise exception 'work_rule_reversal_reason_required' using errcode = '22023';
  end if;
  select * into v_actor
  from public.staff_accounts sa
  where sa.id = public.dawaa_current_staff_account_id_strict()
    and coalesce(sa.active, false) = true
    and coalesce(sa.can_login, false) = true;
  if not found or not public.dawaa_current_actor_can(array['manage_payroll']) then
    raise exception 'not_authorized_for_work_rules' using errcode = '42501';
  end if;

  select * into v_row from public.work_rule_incidents_v1 where id = p_incident_id for update;
  if not found then raise exception 'work_rule_incident_not_found' using errcode = '22023'; end if;
  if v_row.status = 'reversed' then raise exception 'work_rule_incident_already_reversed' using errcode = '55000'; end if;
  if not public.dawaa_can_manage_payroll_staff_id_v1(v_row.staff_id) then
    raise exception 'not_authorized_for_payroll_staff' using errcode = '42501';
  end if;

  if v_row.ledger_entry_id is not null then
    perform public.reverse_staff_payroll_manual_entry_v1(v_row.ledger_entry_id, 'إلغاء قاعدة: ' || trim(p_reason));
  end if;

  update public.work_rule_incidents_v1
  set status = 'reversed', reversed_reason = trim(p_reason), reversed_at = now(),
      reversed_by_name = coalesce(v_actor.name, v_actor.staff_name, v_actor.username)
  where id = p_incident_id
  returning * into v_row;
  return v_row;
end;
$function$;

create or replace function public.list_work_rules_v1()
returns setof public.work_rules_catalog_v1
language sql
stable
security definer
set search_path to 'public','pg_catalog'
as $function$
  select * from public.work_rules_catalog_v1 where active order by sort_order, code;
$function$;

-- One cycle's incidents; with a staff id, that employee's only (the statement uses it).
create or replace function public.list_work_rule_incidents_v1(p_month_cycle text, p_staff_id uuid default null)
returns table (
  id uuid, staff_id uuid, staff_name text, branch text, rule_code text, title text, rule_kind text, role_group text,
  month_cycle text, incident_date date, base_amount numeric, occurrence integer, doubled boolean, applied_amount numeric,
  status text, note text, reversed_reason text, created_by_name text, created_at timestamptz
)
language plpgsql
stable
security definer
set search_path to 'public','pg_catalog'
as $function$
begin
  if coalesce(trim(p_month_cycle), '') !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    raise exception 'invalid_work_rule_cycle' using errcode = '22023';
  end if;
  if p_staff_id is null and not public.dawaa_current_actor_can(array['manage_payroll']) then
    raise exception 'not_authorized_for_work_rules' using errcode = '42501';
  end if;
  if p_staff_id is not null and not public.dawaa_can_manage_payroll_staff_id_v1(p_staff_id) then
    raise exception 'not_authorized_for_payroll_staff' using errcode = '42501';
  end if;
  return query
  select i.id, i.staff_id, trim(s.name), s.branch, i.rule_code, r.title, i.rule_kind, r.role_group,
         i.month_cycle, i.incident_date, i.base_amount, i.occurrence, i.doubled, i.applied_amount,
         i.status, i.note, i.reversed_reason, i.created_by_name, i.created_at
  from public.work_rule_incidents_v1 i
  join public.work_rules_catalog_v1 r on r.code = i.rule_code
  join public.staff s on s.id = i.staff_id
  where i.month_cycle = p_month_cycle and (p_staff_id is null or i.staff_id = p_staff_id)
    and (p_staff_id is not null or public.dawaa_can_manage_payroll_staff_id_v1(i.staff_id))
  order by i.incident_date desc, i.created_at desc;
end;
$function$;

revoke execute on function public.record_work_rule_incident_v1(uuid, text, date, text) from public;
revoke execute on function public.reverse_work_rule_incident_v1(uuid, text) from public;
revoke execute on function public.list_work_rules_v1() from public;
revoke execute on function public.list_work_rule_incidents_v1(text, uuid) from public;
-- The app calls as anon with the session token; each function checks the actor itself.
grant execute on function public.record_work_rule_incident_v1(uuid, text, date, text) to anon, authenticated, service_role;
grant execute on function public.reverse_work_rule_incident_v1(uuid, text) to anon, authenticated, service_role;
grant execute on function public.list_work_rules_v1() to anon, authenticated, service_role;
grant execute on function public.list_work_rule_incidents_v1(text, uuid) to anon, authenticated, service_role;

-- What the statement needs: the employee's role (to pick the role's rules) and the cycle's incidents.
create or replace function public.get_work_rules_statement_v1(p_staff_id uuid, p_month_cycle text)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public','pg_catalog'
as $function$
begin
  if p_staff_id is null or not public.dawaa_can_manage_payroll_staff_id_v1(p_staff_id) then
    raise exception 'not_authorized_for_payroll_staff' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'role', (select s.role from public.staff s where s.id = p_staff_id),
    'name', (select trim(s.name) from public.staff s where s.id = p_staff_id),
    'rules', coalesce((select jsonb_agg(to_jsonb(r) order by r.sort_order, r.code) from public.work_rules_catalog_v1 r where r.active), '[]'::jsonb),
    'incidents', coalesce((
      select jsonb_agg(jsonb_build_object('rule_code', i.rule_code, 'status', i.status, 'applied_amount', i.applied_amount,
        'incident_date', i.incident_date, 'doubled', i.doubled) order by i.incident_date)
      from public.work_rule_incidents_v1 i where i.staff_id = p_staff_id and i.month_cycle = p_month_cycle), '[]'::jsonb)
  );
end;
$function$;

revoke execute on function public.get_work_rules_statement_v1(uuid, text) from public;
grant execute on function public.get_work_rules_statement_v1(uuid, text) to anon, authenticated, service_role;
