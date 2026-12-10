-- «عملائي» لمسئولة خدمة العملاء (د علياء، صاحب الصيدلية 2026-12-10):
--   * بحث عن أي عميل في الفرعين بالكود أو الاسم أو الرقم أو التاج، وجنبه بياناته الحية وآخر متابعة.
--   * تاجات حرة على العميل («مهتم بالعروض»، «عناية بالبشرة»، «علاج شهري»...) بالكود، لأن الكود واحد في الفرعين،
--     وتقدر تجيب كل العملاء اللي عليهم تاج.
--   * قوايم خاصة بيها (زي شيت VIP الشامي): ترفع الشيت بمجموعاته وخططه، وتسجّل على كل عميل اللي عملته وميعاد المتابعة الجاية.
--   * متابعة لأي عميل حتى لو مش في قايمة، بميعاد جاي.
--   * تقرير بمتابعاتها ومتابعات الفريق في أي فترة.
-- المتابعات نفسها في cs_lead_followups_v1 (نفس جدول «عملاءك المهمين»)، فكل اللي بتسجله بيبان في الحتتين.

create table if not exists public.cs_lead_lists_v1 (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  branch text not null check (branch in ('فرع شكري', 'فرع الشامي')),
  file_name text,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);
comment on table public.cs_lead_lists_v1 is 'قوايم عملاء مسئولة خدمة العملاء (شيتات زي VIP الشامي).';
alter table public.cs_lead_lists_v1 enable row level security;

create table if not exists public.cs_lead_list_members_v1 (
  list_id uuid not null references public.cs_lead_lists_v1 (id) on delete cascade,
  code text not null,
  -- كل أكواد العميل (بعض العملاء ليهم كذا كود للبيت الواحد)؛ الأول هو الأساسي.
  codes text[] not null,
  name text,
  group_name text,
  group_plan text,
  sheet_note text,
  position integer,
  added_at timestamptz not null default now(),
  primary key (list_id, code)
);
create index if not exists cs_lead_list_members_v1_code_idx on public.cs_lead_list_members_v1 (code);
alter table public.cs_lead_list_members_v1 enable row level security;

create table if not exists public.cs_customer_tags_v1 (
  code text not null,
  tag text not null,
  created_by text,
  created_at timestamptz not null default now(),
  primary key (code, tag)
);
comment on table public.cs_customer_tags_v1 is 'تاجات العملاء من خدمة العملاء، بالكود (الكود واحد في الفرعين).';
create index if not exists cs_customer_tags_v1_tag_idx on public.cs_customer_tags_v1 (tag);
alter table public.cs_customer_tags_v1 enable row level security;

alter table public.cs_lead_followups_v1 add column if not exists next_on date;
alter table public.cs_lead_followups_v1 add column if not exists list_id uuid;
create index if not exists cs_lead_followups_v1_created_idx on public.cs_lead_followups_v1 (created_at desc);

-- بحث عربي: أ/إ/آ = ا، ة = ه، ى = ي، والتطويل بيتشال.
create or replace function public.dawaa_ar_fold_v1(p text)
returns text language sql immutable parallel safe set search_path to 'pg_catalog' as $$
  select translate(lower(coalesce(p, '')), 'أإآةىـ', 'اااهي');
$$;

create or replace function public.dawaa_cs_clean_tag_v1(p text)
returns text language sql immutable parallel safe set search_path to 'pg_catalog' as $$
  select nullif(left(regexp_replace(btrim(coalesce(p, '')), '\s+', ' ', 'g'), 40), '');
$$;

-- سطر العميل اللي بيتعرض في البحث والقوايم: بياناته الحية في الفرع، تاجاته، آخر متابعة ليها، آخر متابعة للفريق.
create or replace function public.dawaa_cs_customer_card_v1(p_branch text, p_codes text[])
returns jsonb language sql stable security definer set search_path to 'public', 'pg_catalog' as $$
  with prof as (
    select * from public.cs_customer_profile_v1 p where p.branch = p_branch and p.code = any (p_codes)
  ),
  lead as (
    select f.* from public.cs_lead_followups_v1 f
    where f.branch = p_branch and f.code = any (p_codes)
    order by f.created_at desc limit 1
  ),
  team as (
    select q.queue_date, q.reach, public.dawaa_cs_task_result_label_v1(q.result) as result,
           (select coalesce(sa.name, sa.username) from public.staff_accounts sa where sa.id::text = q.assigned_staff_id) as staff
    from public.customer_service_daily_queue_items q
    where q.branch = p_branch and q.customer_code = any (p_codes) and q.result is not null
    order by q.queue_date desc limit 1
  )
  select jsonb_build_object(
    'phone', (select p.phone from prof p order by array_position(p_codes, p.code) limit 1),
    'profile_name', (select p.name from prof p order by array_position(p_codes, p.code) limit 1),
    'last_day', (select max(p.last_day) from prof p),
    'spend_365', (select round(sum(p.spend_365)) from prof p),
    'spend_30', (select round(sum(p.spend_30)) from prof p),
    'avg_month_prev', (select round(sum(p.avg_month_prev)) from prof p),
    'visits_365', (select sum(p.visits_365) from prof p),
    'med_gap', (select min(p.med_gap) from prof p),
    'expected_next', (select min(p.expected_next) from prof p),
    'stage', (select p.stage from prof p order by array_position(p_codes, p.code) limit 1),
    'tier', (select p.tier from prof p order by array_position(p_codes, p.code) limit 1),
    'tags', coalesce((select jsonb_agg(distinct t.tag) from public.cs_customer_tags_v1 t where t.code = any (p_codes)), '[]'::jsonb),
    'lead_last', (select jsonb_build_object('at', l.created_at, 'reach', l.reach, 'outcome', l.outcome, 'note', l.note,
                                            'next_on', l.next_on, 'staff', l.staff_name) from lead l),
    'team_last', (select jsonb_build_object('day', t.queue_date, 'reach', t.reach, 'result', t.result, 'staff', t.staff) from team t)
  );
$$;

create or replace function public.dawaa_cs_customer_search_v1(p_query text default null, p_tag text default null)
returns jsonb language plpgsql stable security definer set search_path to 'public', 'pg_catalog' as $$
declare
  a public.staff_accounts := public.dawaa_cs_tasks_actor_v1(true);
  v_q text := btrim(coalesce(p_query, ''));
  v_fold text := public.dawaa_ar_fold_v1(btrim(coalesce(p_query, '')));
  v_digits text := regexp_replace(coalesce(p_query, ''), '\D', '', 'g');
  v_tag text := public.dawaa_cs_clean_tag_v1(p_tag);
begin
  if v_q = '' and v_tag is null then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select jsonb_agg(x.card order by x.spend desc nulls last)
    from (
      select p.spend_365 as spend,
             jsonb_build_object('branch', p.branch, 'code', p.code, 'name', p.name,
                                'lists', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name))
                                                     from public.cs_lead_list_members_v1 m
                                                     join public.cs_lead_lists_v1 l on l.id = m.list_id and l.archived_at is null
                                                    where l.branch = p.branch and p.code = any (m.codes)), '[]'::jsonb))
               || public.dawaa_cs_customer_card_v1(p.branch, array[p.code]) as card
      from public.cs_customer_profile_v1 p
      where (v_tag is null or exists (select 1 from public.cs_customer_tags_v1 t where t.code = p.code and t.tag = v_tag))
        and (
          v_q = ''
          or p.code = v_q
          or (length(v_fold) >= 2 and public.dawaa_ar_fold_v1(p.name) like '%' || v_fold || '%')
          or (length(v_digits) >= 6 and regexp_replace(coalesce(p.phone, ''), '\D', '', 'g') like '%' || v_digits || '%')
        )
      order by (p.code = v_q) desc, p.spend_365 desc nulls last
      limit case when v_tag is not null and v_q = '' then 300 else 60 end
    ) x
  ), '[]'::jsonb);
end $$;

create or replace function public.dawaa_cs_customer_tag_set_v1(p_code text, p_tag text, p_on boolean)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_catalog' as $$
declare
  a public.staff_accounts := public.dawaa_cs_tasks_actor_v1(true);
  v_code text := nullif(btrim(coalesce(p_code, '')), '');
  v_tag text := public.dawaa_cs_clean_tag_v1(p_tag);
begin
  if v_code is null or v_tag is null then
    raise exception 'اكتبي التاج';
  end if;
  if coalesce(p_on, true) then
    insert into public.cs_customer_tags_v1 (code, tag, created_by) values (v_code, v_tag, coalesce(a.name, a.username))
    on conflict do nothing;
  else
    delete from public.cs_customer_tags_v1 where code = v_code and tag = v_tag;
  end if;
  return coalesce((select jsonb_agg(t.tag order by t.created_at) from public.cs_customer_tags_v1 t where t.code = v_code), '[]'::jsonb);
end $$;

create or replace function public.dawaa_cs_customer_tags_v1()
returns jsonb language plpgsql stable security definer set search_path to 'public', 'pg_catalog' as $$
declare a public.staff_accounts := public.dawaa_cs_tasks_actor_v1(true);
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object('tag', t.tag, 'customers', t.n) order by t.n desc, t.tag)
    from (select tag, count(*) as n from public.cs_customer_tags_v1 group by tag) t
  ), '[]'::jsonb);
end $$;

-- متابعة بميعاد جاي (واختياري من أنهي قايمة). نفس قواعد v1.
create or replace function public.dawaa_cs_lead_followup_add_v2(
  p_branch text, p_code text, p_reach text, p_outcome text, p_note text,
  p_next_on date default null, p_list_id uuid default null
)
returns uuid language plpgsql security definer set search_path to 'public', 'pg_catalog' as $$
declare v uuid;
begin
  if p_next_on is not null and (p_next_on < (now() at time zone 'Africa/Cairo')::date or p_next_on > (now() at time zone 'Africa/Cairo')::date + 120) then
    raise exception 'ميعاد المتابعة لازم يكون من النهارده لحد ٤ شهور';
  end if;
  if p_branch not in ('فرع شكري', 'فرع الشامي') then
    raise exception 'اختاري الفرع';
  end if;
  v := public.dawaa_cs_lead_followup_add_v1(p_branch, p_code, p_reach, p_outcome, p_note);
  update public.cs_lead_followups_v1 set next_on = p_next_on, list_id = p_list_id where id = v;
  return v;
end $$;

-- عملاء ميعاد متابعتهم جه: آخر متابعة ليها على العميل فيها ميعاد النهارده أو قبله.
create or replace function public.dawaa_cs_lead_due_v1()
returns jsonb language plpgsql stable security definer set search_path to 'public', 'pg_catalog' as $$
declare a public.staff_accounts := public.dawaa_cs_tasks_actor_v1(true);
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object('branch', d.branch, 'code', d.code, 'name', coalesce(m.name, p.name), 'phone', p.phone,
                                        'next_on', d.next_on, 'note', d.note, 'list', l.name, 'list_id', l.id) order by d.next_on, d.code)
    from (
      select distinct on (f.branch, f.code) f.branch, f.code, f.next_on, f.note, f.list_id
      from public.cs_lead_followups_v1 f
      order by f.branch, f.code, f.created_at desc
    ) d
    left join public.cs_customer_profile_v1 p on p.branch = d.branch and p.code = d.code
    left join public.cs_lead_lists_v1 l on l.id = d.list_id
    left join public.cs_lead_list_members_v1 m on m.list_id = d.list_id and m.code = d.code
    where d.next_on is not null and d.next_on <= (now() at time zone 'Africa/Cairo')::date
  ), '[]'::jsonb);
end $$;

-- رفع شيت: قايمة جديدة، أو تحديث القايمة اللي ليها نفس الاسم في نفس الفرع (المتابعات القديمة بتفضل عليها).
-- p_rows: [{codes: [..], name, group, plan, note}] بالترتيب.
create or replace function public.dawaa_cs_lead_list_import_v1(p_name text, p_branch text, p_file_name text, p_rows jsonb)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_catalog' as $$
declare
  a public.staff_accounts := public.dawaa_cs_tasks_actor_v1(true);
  v_name text := nullif(left(btrim(coalesce(p_name, '')), 80), '');
  v_id uuid;
  v_count integer;
  v_unknown integer;
begin
  if v_name is null then raise exception 'اكتبي اسم القايمة'; end if;
  if p_branch not in ('فرع شكري', 'فرع الشامي') then raise exception 'اختاري الفرع'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception 'الشيت فاضي'; end if;
  if jsonb_array_length(p_rows) > 2000 then raise exception 'الشيت أكبر من ٢٠٠٠ عميل'; end if;

  select id into v_id from public.cs_lead_lists_v1 where name = v_name and branch = p_branch and archived_at is null;
  if v_id is null then
    insert into public.cs_lead_lists_v1 (name, branch, file_name, created_by)
    values (v_name, p_branch, nullif(btrim(coalesce(p_file_name, '')), ''), coalesce(a.name, a.username))
    returning id into v_id;
  else
    update public.cs_lead_lists_v1 set file_name = coalesce(nullif(btrim(coalesce(p_file_name, '')), ''), file_name), updated_at = now()
    where id = v_id;
    delete from public.cs_lead_list_members_v1 where list_id = v_id;
  end if;

  insert into public.cs_lead_list_members_v1 (list_id, code, codes, name, group_name, group_plan, sheet_note, position)
  select distinct on (r.codes[1]) v_id, r.codes[1], r.codes, r.name, r.grp, r.plan, r.note, r.pos
  from (
    select array(select btrim(c) from jsonb_array_elements_text(x.value -> 'codes') c where btrim(c) ~ '^\d+$') as codes,
           nullif(btrim(x.value ->> 'name'), '') as name,
           nullif(left(btrim(x.value ->> 'group'), 120), '') as grp,
           nullif(left(btrim(x.value ->> 'plan'), 300), '') as plan,
           nullif(left(btrim(x.value ->> 'note'), 500), '') as note,
           x.ordinality::int as pos
    from jsonb_array_elements(p_rows) with ordinality x
  ) r
  where cardinality(r.codes) > 0
  order by r.codes[1], r.pos;
  get diagnostics v_count = row_count;

  select count(*) into v_unknown from public.cs_lead_list_members_v1 m
  where m.list_id = v_id and not exists (select 1 from public.cs_customer_profile_v1 p where p.branch = p_branch and p.code = any (m.codes));

  return jsonb_build_object('id', v_id, 'customers', v_count, 'unknown', v_unknown);
end $$;

create or replace function public.dawaa_cs_lead_lists_v1()
returns jsonb language plpgsql stable security definer set search_path to 'public', 'pg_catalog' as $$
declare a public.staff_accounts := public.dawaa_cs_tasks_actor_v1(true);
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', l.id, 'name', l.name, 'branch', l.branch, 'file_name', l.file_name, 'updated_at', l.updated_at,
      'customers', (select count(*) from public.cs_lead_list_members_v1 m where m.list_id = l.id),
      'contacted_30', (select count(*) from public.cs_lead_list_members_v1 m
                        where m.list_id = l.id and exists (select 1 from public.cs_lead_followups_v1 f
                                                            where f.branch = l.branch and f.code = any (m.codes)
                                                              and f.created_at > now() - interval '30 days'))
    ) order by l.updated_at desc)
    from public.cs_lead_lists_v1 l where l.archived_at is null
  ), '[]'::jsonb);
end $$;

create or replace function public.dawaa_cs_lead_list_v1(p_list_id uuid)
returns jsonb language plpgsql stable security definer set search_path to 'public', 'pg_catalog' as $$
declare a public.staff_accounts := public.dawaa_cs_tasks_actor_v1(true); l public.cs_lead_lists_v1;
begin
  select * into l from public.cs_lead_lists_v1 where id = p_list_id and archived_at is null;
  if not found then raise exception 'القايمة مش موجودة'; end if;
  return jsonb_build_object(
    'id', l.id, 'name', l.name, 'branch', l.branch, 'file_name', l.file_name, 'updated_at', l.updated_at,
    'members', coalesce((
      select jsonb_agg(jsonb_build_object('branch', l.branch, 'code', m.code, 'codes', to_jsonb(m.codes), 'name', m.name,
                                          'group_name', m.group_name, 'group_plan', m.group_plan, 'sheet_note', m.sheet_note,
                                          'position', m.position)
                       || public.dawaa_cs_customer_card_v1(l.branch, m.codes) order by m.position nulls last, m.added_at)
      from public.cs_lead_list_members_v1 m where m.list_id = l.id
    ), '[]'::jsonb)
  );
end $$;

create or replace function public.dawaa_cs_lead_list_member_set_v1(p_list_id uuid, p_code text, p_group text, p_on boolean)
returns void language plpgsql security definer set search_path to 'public', 'pg_catalog' as $$
declare a public.staff_accounts := public.dawaa_cs_tasks_actor_v1(true); l public.cs_lead_lists_v1; v_code text := btrim(coalesce(p_code, ''));
begin
  select * into l from public.cs_lead_lists_v1 where id = p_list_id and archived_at is null;
  if not found then raise exception 'القايمة مش موجودة'; end if;
  if v_code !~ '^\d+$' then raise exception 'كود العميل غلط'; end if;
  if coalesce(p_on, true) then
    insert into public.cs_lead_list_members_v1 (list_id, code, codes, name, group_name, position)
    values (l.id, v_code, array[v_code],
            (select p.name from public.cs_customer_profile_v1 p where p.branch = l.branch and p.code = v_code),
            nullif(left(btrim(coalesce(p_group, '')), 120), ''),
            (select coalesce(max(position), 0) + 1 from public.cs_lead_list_members_v1 where list_id = l.id))
    on conflict (list_id, code) do update set group_name = coalesce(excluded.group_name, cs_lead_list_members_v1.group_name);
  else
    delete from public.cs_lead_list_members_v1 where list_id = l.id and code = v_code;
  end if;
  update public.cs_lead_lists_v1 set updated_at = now() where id = l.id;
end $$;

create or replace function public.dawaa_cs_lead_list_archive_v1(p_list_id uuid)
returns void language plpgsql security definer set search_path to 'public', 'pg_catalog' as $$
declare a public.staff_accounts := public.dawaa_cs_tasks_actor_v1(true);
begin
  update public.cs_lead_lists_v1 set archived_at = now() where id = p_list_id and archived_at is null;
end $$;

-- تقرير المتابعات في فترة (لحد ٩٢ يوم): متابعاتها هي، ومتابعات الفريق لكل واحدة، والقوايم بمجموعاتها.
-- «رجع» = اشترى من نفس الفرع بعد أول متابعة في الفترة.
create or replace function public.dawaa_cs_followup_report_v1(p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path to 'public', 'pg_catalog' as $$
declare
  a public.staff_accounts := public.dawaa_cs_tasks_actor_v1(true);
  v_from timestamptz;
  v_to timestamptz;
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 92 then
    raise exception 'اختاري فترة لحد ٣ شهور';
  end if;
  v_from := (p_from::timestamp) at time zone 'Africa/Cairo';
  v_to := ((p_to + 1)::timestamp) at time zone 'Africa/Cairo';
  return jsonb_build_object(
    'from', p_from, 'to', p_to,
    'lead', (
      with f as (
        select f.* from public.cs_lead_followups_v1 f where f.created_at >= v_from and f.created_at < v_to
      ),
      c as (
        select f.branch, f.code, min(f.created_at) as first_at, bool_or(f.reach = 'answered') as answered
        from f group by 1, 2
      ),
      back as (
        select c.*, s.n, s.value
        from c
        cross join lateral (
          select count(*) as n, round(sum(coalesce(nullif(i.net_amount, 0), nullif(i.net_total, 0), i.amount, 0))) as value
          from public.sales_invoices i
          where i.customer_code = c.code and i.branch = c.branch and i.invoice_date > c.first_at
            and i.invoice_date < c.first_at + interval '30 days'
        ) s
      )
      select jsonb_build_object(
        'followups', (select count(*) from f),
        'customers', (select count(*) from c),
        'answered', (select count(*) from c where c.answered),
        'whatsapp', (select count(*) from f where f.reach = 'whatsapp'),
        'no_answer', (select count(*) from f where f.reach = 'no_answer'),
        'wrong_number', (select count(*) from f where f.reach = 'wrong_number'),
        'returned', (select count(*) from back where back.n > 0),
        'returned_value', (select coalesce(sum(back.value), 0) from back where back.n > 0),
        'by_outcome', coalesce((select jsonb_object_agg(o.outcome, o.n) from (select f.outcome, count(*) as n from f where f.outcome is not null group by 1) o), '{}'::jsonb),
        'by_day', coalesce((select jsonb_agg(jsonb_build_object('day', d.day, 'n', d.n) order by d.day)
                              from (select (f.created_at at time zone 'Africa/Cairo')::date as day, count(*) as n from f group by 1) d), '[]'::jsonb),
        'rows', coalesce((
          select jsonb_agg(jsonb_build_object('at', f.created_at, 'branch', f.branch, 'code', f.code,
                                              'name', coalesce(m.name, p.name), 'reach', f.reach, 'outcome', f.outcome,
                                              'note', f.note, 'next_on', f.next_on, 'list', l.name, 'staff', f.staff_name,
                                              'returned', coalesce(b.n, 0) > 0) order by f.created_at desc)
          from (select * from f order by f.created_at desc limit 300) f
          left join public.cs_customer_profile_v1 p on p.branch = f.branch and p.code = f.code
          left join public.cs_lead_lists_v1 l on l.id = f.list_id
          left join public.cs_lead_list_members_v1 m on m.list_id = f.list_id and m.code = f.code
          left join back b on b.branch = f.branch and b.code = f.code
        ), '[]'::jsonb)
      )
    ),
    'team', (
      with q as (
        select q.* from public.customer_service_daily_queue_items q
        where q.queue_date between p_from and p_to and q.assigned_staff_id is not null
      ),
      per as (
        select q.assigned_staff_id as sid,
               count(*) as tasks,
               count(*) filter (where q.result is not null) as done,
               count(*) filter (where q.reach = 'answered') as answered,
               count(*) filter (where q.result = 'message_sent') as messages,
               count(*) filter (where q.outcome in ('ordered', 'will_buy', 'registered')) as positive,
               count(*) filter (where q.outcome = 'complaint') as complaints,
               count(*) filter (where q.result is not null and exists (
                 select 1 from public.sales_invoices i
                 where i.customer_code = q.customer_code and i.branch = q.branch
                   and i.invoice_date >= ((q.queue_date + 1)::timestamp at time zone 'Africa/Cairo')
                   and i.invoice_date < ((q.queue_date + 31)::timestamp at time zone 'Africa/Cairo'))) as returned
        from q group by 1
      )
      select coalesce(jsonb_agg(jsonb_build_object(
               'staff_account_id', per.sid,
               'name', (select coalesce(sa.name, sa.username) from public.staff_accounts sa where sa.id::text = per.sid),
               'tasks', per.tasks, 'done', per.done, 'answered', per.answered, 'messages', per.messages,
               'positive', per.positive, 'complaints', per.complaints, 'returned', per.returned) order by per.done desc), '[]'::jsonb)
      from per
    ),
    'lists', coalesce((
      select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'branch', l.branch, 'groups', g.groups) order by l.updated_at desc)
      from public.cs_lead_lists_v1 l
      cross join lateral (
        select jsonb_agg(jsonb_build_object('group', x.grp, 'customers', x.customers, 'contacted', x.contacted,
                                            'answered', x.answered, 'returned', x.returned) order by x.first_pos) as groups
        from (
          select coalesce(m.group_name, 'من غير مجموعة') as grp, min(m.position) as first_pos, count(*) as customers,
                 count(*) filter (where t.first_at is not null) as contacted,
                 count(*) filter (where t.answered) as answered,
                 count(*) filter (where t.first_at is not null and exists (
                   select 1 from public.sales_invoices i
                   where i.customer_code = any (m.codes) and i.branch = l.branch and i.invoice_date > t.first_at)) as returned
          from public.cs_lead_list_members_v1 m
          left join lateral (
            select min(f.created_at) as first_at, bool_or(f.reach = 'answered') as answered
            from public.cs_lead_followups_v1 f
            where f.branch = l.branch and f.code = any (m.codes) and f.created_at >= v_from and f.created_at < v_to
          ) t on true
          where m.list_id = l.id
          group by 1
        ) x
      ) g
      where l.archived_at is null
    ), '[]'::jsonb)
  );
end $$;

revoke all on function public.dawaa_cs_customer_card_v1(text, text[]) from public, anon, authenticated;
revoke all on function public.dawaa_cs_customer_search_v1(text, text) from public;
revoke all on function public.dawaa_cs_customer_tag_set_v1(text, text, boolean) from public;
revoke all on function public.dawaa_cs_customer_tags_v1() from public;
revoke all on function public.dawaa_cs_lead_followup_add_v2(text, text, text, text, text, date, uuid) from public;
revoke all on function public.dawaa_cs_lead_due_v1() from public;
revoke all on function public.dawaa_cs_lead_list_import_v1(text, text, text, jsonb) from public;
revoke all on function public.dawaa_cs_lead_lists_v1() from public;
revoke all on function public.dawaa_cs_lead_list_v1(uuid) from public;
revoke all on function public.dawaa_cs_lead_list_member_set_v1(uuid, text, text, boolean) from public;
revoke all on function public.dawaa_cs_lead_list_archive_v1(uuid) from public;
revoke all on function public.dawaa_cs_followup_report_v1(date, date) from public;

grant execute on function public.dawaa_cs_customer_search_v1(text, text) to anon, authenticated;
grant execute on function public.dawaa_cs_customer_tag_set_v1(text, text, boolean) to anon, authenticated;
grant execute on function public.dawaa_cs_customer_tags_v1() to anon, authenticated;
grant execute on function public.dawaa_cs_lead_followup_add_v2(text, text, text, text, text, date, uuid) to anon, authenticated;
grant execute on function public.dawaa_cs_lead_due_v1() to anon, authenticated;
grant execute on function public.dawaa_cs_lead_list_import_v1(text, text, text, jsonb) to anon, authenticated;
grant execute on function public.dawaa_cs_lead_lists_v1() to anon, authenticated;
grant execute on function public.dawaa_cs_lead_list_v1(uuid) to anon, authenticated;
grant execute on function public.dawaa_cs_lead_list_member_set_v1(uuid, text, text, boolean) to anon, authenticated;
grant execute on function public.dawaa_cs_lead_list_archive_v1(uuid) to anon, authenticated;
grant execute on function public.dawaa_cs_followup_report_v1(date, date) to anon, authenticated;
