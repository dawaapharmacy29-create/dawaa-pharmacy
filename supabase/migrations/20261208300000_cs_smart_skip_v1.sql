-- مكالمات المتابعة (حضانة، قلّل، بطّل، علاجه قرّب يخلص) مابتتعملش لو ملهاش لازمة:
--   ١) رجع لوحده: اشترى من يوم آخر مكالمة → الهدف اتحقق.
--   ٢) مابيردش: ٣ مكالمات أو أكتر في ٣ أسابيع ومردش ولا مرة، وآخر مكالمة من أقل من أسبوع → يرتاح أسبوع.
--   ٣) عميل د علياء: حالته owner = lead → هي اللي بتكلمه، مش الفريق.
-- يوم 8/12 القواعد دي كانت هتوفر 29 من 91 مكالمة متابعة.
create table if not exists public.cs_skipped_calls_v1 (
  queue_date date not null,
  branch text not null,
  code text not null,
  source text not null,
  why text not null check (why in ('came_back', 'resting', 'lead_owned')),
  created_at timestamptz not null default now(),
  primary key (queue_date, branch, code, source)
);
comment on table public.cs_skipped_calls_v1 is
  'مكالمات متابعة اتشالت من مهام اليوم وليه (رجع لوحده / مابيردش وبيرتاح / عميل د علياء). للعدّ والمراجعة.';
alter table public.cs_skipped_calls_v1 enable row level security;

create or replace function public.dawaa_cs_smart_skip_v1(p_day date)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_catalog' as $$
declare v jsonb;
begin
  drop table if exists cs_smart_skip_tmp;
  create temporary table cs_smart_skip_tmp on commit drop as
  with t as (
    select q.id, q.branch, q.source, q.customer_key, nullif(btrim(q.customer_code), '') as code
    from public.customer_service_daily_queue_items q
    where q.queue_date = p_day and q.result is null
      and q.source in ('incubation', 'declining', 'lost', 'regular_due')
      and nullif(btrim(q.customer_code), '') is not null
  ), h as (
    select t.*, x.lastc, x.calls21, x.ans21
    from t cross join lateral (
      select max(x.queue_date) as lastc,
             count(*) filter (where x.queue_date >= p_day - 21) as calls21,
             count(*) filter (where x.queue_date >= p_day - 21 and x.reach = 'answered') as ans21
      from public.customer_service_daily_queue_items x
      where x.branch = t.branch and x.customer_key = t.customer_key and x.queue_date < p_day and x.result is not null
    ) x
  )
  select h.id, h.branch, h.code, h.source,
         case
           when h.lastc is not null and exists (
             select 1 from public.sales_invoices i
             where i.customer_code = h.code and i.branch = h.branch and i.invoice_date >= h.lastc) then 'came_back'
           when h.calls21 >= 3 and h.ans21 = 0 and h.lastc > p_day - 7 then 'resting'
           when exists (select 1 from public.cs_customer_state_v1 s
                        where s.branch = h.branch and s.code = h.code and s.owner = 'lead') then 'lead_owned'
         end as why
  from h;
  delete from cs_smart_skip_tmp where why is null;

  insert into public.cs_skipped_calls_v1 (queue_date, branch, code, source, why)
  select p_day, s.branch, s.code, s.source, s.why from cs_smart_skip_tmp s
  on conflict (queue_date, branch, code, source) do update set why = excluded.why;
  delete from public.customer_service_daily_queue_items q using cs_smart_skip_tmp s where q.id = s.id;

  select coalesce(jsonb_object_agg(why, n), '{}'::jsonb) into v from (select why, count(*) as n from cs_smart_skip_tmp group by 1) z;
  return v;
end $$;
revoke all on function public.dawaa_cs_smart_skip_v1(date) from public, anon, authenticated;

-- التجهيز اليومي بيشغّلها قبل ما يعدّ المهام.
do $$
declare d text := pg_get_functiondef('public.dawaa_cs_daily_tasks_build_v1'::regproc);
  a text := E'  -- excluded customers: internal accounts under a person''s name never become calls.';
begin
  if position('dawaa_cs_smart_skip_v1' in d) > 0 then return; end if;
  if position(a in d) = 0 then raise exception 'anchor missing in tasks build'; end if;
  execute replace(d, a,
    E'  -- smart skip: follow-ups that came back, keep not answering, or belong to the lead.\n'
    || E'  perform public.dawaa_cs_smart_skip_v1(v_day);\n\n'
    || a);
end $$;
-- النهارده مش بيتطبق: الشيتات اتحملت والشغل ماشي؛ القواعد بتبدأ من تجهيز بكرة.
