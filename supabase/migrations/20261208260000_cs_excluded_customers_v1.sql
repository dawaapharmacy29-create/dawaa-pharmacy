-- عملاء مابنكلمهمش: حسابات داخلية بأسماء ناس (زي حساب د علياء سامي كود 9365 في الشامي).
-- مابيطلعوش في مهام خدمة العملاء ولا في حالة العميل، ومشترياتهم بتفضل محسوبة مبيعات عادي.
create table if not exists public.cs_excluded_customers_v1 (
  branch text not null,
  code text not null,
  reason text not null,
  created_at timestamptz not null default now(),
  primary key (branch, code)
);
comment on table public.cs_excluded_customers_v1 is
  'أكواد عملاء مابتطلعش في مهام خدمة العملاء (حسابات داخلية بأسماء ناس). المبيعات مش بتتأثر.';
alter table public.cs_excluded_customers_v1 enable row level security;

insert into public.cs_excluded_customers_v1 (branch, code, reason)
values ('فرع الشامي', '9365', 'حساب د علياء سامي (مسئولة خدمة العملاء) — قرار صاحب الصيدلية 2026-12-08')
on conflict do nothing;

-- ملف العميل: الكود المستبعد مش «شخص» فمايدخلش في المراحل ولا الحالة.
do $$
declare d text := pg_get_functiondef('public.dawaa_cs_refresh_customer_profiles_v1'::regproc);
  a text := E'           and coalesce(v.customer_type, \'\') <> \'internal_account\' as is_person';
begin
  if position('cs_excluded_customers_v1' in d) > 0 then return; end if;
  if position(a in d) = 0 then raise exception 'anchor missing in profiles refresh'; end if;
  execute replace(d, a, E'           and coalesce(v.customer_type, \'\') <> \'internal_account\'\n'
    || E'           and not exists (select 1 from public.cs_excluded_customers_v1 x where x.branch = v.branch and x.code = btrim(v.customer_code)) as is_person');
end $$;

-- المهام: أي مهمة مفتوحة لكود مستبعد بتتشال قبل ما المهام تتعد.
do $$
declare d text := pg_get_functiondef('public.dawaa_cs_daily_tasks_build_v1'::regproc);
  a text := E'  select jsonb_object_agg(source, n) into v_counts';
begin
  if position('cs_excluded_customers_v1' in d) > 0 then return; end if;
  if position(a in d) = 0 then raise exception 'anchor missing in tasks build'; end if;
  execute replace(d, a,
    E'  -- excluded customers: internal accounts under a person''s name never become calls.\n'
    || E'  delete from public.customer_service_daily_queue_items q\n'
    || E'   using public.cs_excluded_customers_v1 x\n'
    || E'   where q.queue_date = v_day and q.result is null and x.branch = q.branch and x.code = btrim(q.customer_code);\n\n'
    || a);
end $$;

-- النهارده: نشيل مهمته المفتوحة، ونشيله من الحضانة، ونحدّث الملف والحالة.
delete from public.customer_service_daily_queue_items q
 using public.cs_excluded_customers_v1 x
 where q.queue_date >= (now() at time zone 'Africa/Cairo')::date and q.result is null
   and x.branch = q.branch and x.code = btrim(q.customer_code);
-- الحساب ده ماكانش المفروض يدخل التجربة أصلًا، فبيتشال منها خالص عشان مايأثرش على نسبة الرجوع.
-- (الشامي، شهر 12، مجموعة incubate، كان بيصرف 14280 ج في الشهر.)
delete from public.cs_incubation_members_v1 m
 using public.cs_excluded_customers_v1 x
 where x.branch = m.branch and x.code = m.code;
update public.cs_customer_profile_v1 p set is_person = false
  from public.cs_excluded_customers_v1 x where x.branch = p.branch and x.code = p.code;
delete from public.cs_customer_state_v1 s
 using public.cs_excluded_customers_v1 x where x.branch = s.branch and x.code = s.code;
