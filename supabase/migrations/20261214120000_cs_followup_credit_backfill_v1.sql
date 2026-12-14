-- متابعات الجروب كانت بتتسجل ومابتتحسبش للدكاترة في المسابقة والتقييم (مراجعة صاحب الصيدلية 2026-12-14):
-- 1) أسماء المرسلين اللي اتربطت يوم 8/12 اتطبقت على سجل الجروب بس، مش على عدّاد المسابقة (doctor_followup_request_log_v1).
-- 2) «د عﻼ سامي ش 7541» مكتوبة بحرف ﻼ (U+FEFB) و«د/محمد وليد 20020» و«Ahmed HafiZ» و«dr Mohamed Waleed» ماكانوش مربوطين.
-- 3) ملف التصدير بيكتب اسم المرسل زي ما هو على الموبايل اللي صدّره، فنفس الرسالة من موبايلين كانت هتتحسب مرتين.

-- الحروف بأشكالها الخاصة (ﻼ وغيرها) بتتفك لحروفها العادية. مفيش اسم متسجل قيمته بتتغير بالتعديل ده.
CREATE OR REPLACE FUNCTION public.dawaa_normalize_staff_alias_v1(value text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT
 SET search_path TO 'pg_catalog'
AS $$
  select replace(lower(
    regexp_replace(
      regexp_replace(
        regexp_replace(
          translate(translate(translate(
            regexp_replace(translate(normalize(value, NFKC), chr(9)||chr(10)||chr(11)||chr(12)||chr(13)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279), repeat(' ', 24)), '[ً-ٟـ]', '', 'g'),
            'أإآ', 'ااا'), 'ى', 'ي'), 'ة', 'ه'),
          '^(?: *(?:الدكتور|دكتور(?:ه)?)(?= |[/.]|$)[/.]? *| *د(?:[/.] *| +))+', ''),
        '[]،.,;:(){}_/\\|[-]+', ' ', 'g'),
      ' +', ' ', 'g')), ' ', '');
$$;

with v(alias_name, staff_id) as (
  values
    ('د عﻼ سامي ش 7541', '86ca8d4e-3186-4c8c-9ec3-6b6ea8d70395'::uuid),
    ('د/محمد وليد 20020', '88ed0ec8-4054-4f4e-b83c-b89228d30860'::uuid),
    ('dr Mohamed Waleed', '88ed0ec8-4054-4f4e-b83c-b89228d30860'::uuid),
    ('Ahmed HafiZ', '8601fb7f-c14c-43b8-b735-8761d8c12ace'::uuid)
)
insert into public.staff_identity_aliases (staff_id, alias_name, normalized_alias, source, created_by)
select v.staff_id, v.alias_name, public.dawaa_normalize_staff_alias_v1(v.alias_name), 'cs_group_sender', 'migration'
from v
where exists (select 1 from public.staff s where s.id = v.staff_id)
on conflict (staff_id, alias_name) where staff_id is not null and alias_name is not null do nothing;

-- الرسايل اللي اترفعت من غير دكتور معروف تاخد دكتورها (اللي واخدة دكتور من رسالة حساب الصيدلية بتفضل زي ما هي).
update public.cs_group_followups f
set staff_id = m.staff_id
from (
  select x.normalized_alias, min(x.staff_id::text)::uuid staff_id
  from public.staff_identity_aliases x
  where x.active
  group by x.normalized_alias
  having count(distinct x.staff_id) = 1
) m
where f.staff_id is null and m.normalized_alias = public.dawaa_normalize_staff_alias_v1(f.sender);

-- كل متابعة متسجلة في الجروب ولها دكتور تتحسب له، بنفس البصمة اللي الرفع بيستخدمها (فاللي اتحسب قبل كده مايتكررش).
-- نفس الرسالة لو اترفعت من موبايلين (نفس الثانية ونفس النص، واسم مرسل مختلف) بتتحسب مرة واحدة.
with g as (
  select f.*, regexp_replace(f.body, '\s+', '', 'g') nb,
         md5(public.dawaa_normalize_staff_alias_v1(f.sender) || '|' || (f.sent_at at time zone 'Africa/Cairo')::text || '|' || regexp_replace(f.body, '\s+', '', 'g')) fp
  from public.cs_group_followups f
  where f.staff_id is not null
), pick as (
  select distinct on (g.branch, g.sent_at, g.nb) g.*
  from g
  order by g.branch, g.sent_at, g.nb, g.fingerprint
)
insert into public.doctor_followup_request_log_v1 (fingerprint, staff_id, sent_at, request_day, sender_name, file_name, imported_by, branch)
select p.fp, p.staff_id, p.sent_at, p.request_day, p.sender, p.file_name, coalesce(p.imported_by::text, 'migration'), p.branch
from pick p
where not exists (select 1 from g s join public.doctor_followup_request_log_v1 l on l.fingerprint = s.fp
                   where s.branch = p.branch and s.sent_at = p.sent_at and s.nb = p.nb)
on conflict (fingerprint) do nothing;

CREATE OR REPLACE FUNCTION public.dawaa_cs_group_followups_import_v1(p_file_name text, p_branch text, p_rows jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $$
declare
  a public.staff_accounts := public.dawaa_cs_group_actor_v1();
  v_name text := coalesce(nullif(btrim(a.name), ''), a.username);
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  v_branch text := nullif(btrim(p_branch), '');
  r record;
  v_staff uuid;
  v_cust record;
  v_key text;
  v_task uuid;
  v_doctor text;
  v_saved int := 0;
  v_tasks int := 0;
  v_credited int := 0;
  v_old int := 0;
  v_no_customer int := 0;
  v_n int;
  v_dup int := 0;
begin
  if v_branch not in ('فرع شكري', 'فرع الشامي') then raise exception 'group_invalid_branch'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 3000 then
    raise exception 'group_invalid_rows';
  end if;

  for r in
    select nullif(btrim(x.fingerprint), '') as fingerprint, x.sender, x.sent_at_local::timestamp as sent_local,
           coalesce(x.body, '') as body, nullif(btrim(x.staff_id), '') as named,
           coalesce(nullif(btrim(x.customer_code), ''),
             (select btrim(s.customer_code) from public.sales_invoices s
               where s.branch = v_branch and s.invoice_number = nullif(regexp_replace(coalesce(x.invoice, ''), '\D', '', 'g'), '')
                 and btrim(coalesce(s.customer_code, '')) not in ('', '0', '7', '10', '170')
               order by s.invoice_date desc limit 1)) as code,
           nullif(regexp_replace(coalesce(x.invoice, ''), '\D', '', 'g'), '') as invoice,
           nullif(right(regexp_replace(coalesce(x.customer_phone, ''), '\D', '', 'g'), 11), '') as phone,
           left(nullif(btrim(x.customer_name), ''), 120) as cname,
           case when x.kind in ('health', 'treatment', 'refill', 'price', 'shortage', 'complaint', 'win_back', 'congrats',
                                'register', 'general', 'alternative', 'interest', 'apology', 'service', 'trial') then x.kind end as kind,
           left(nullif(btrim(x.brief), ''), 900) as brief,
           case when x.due_date ~ '^\d{4}-\d{2}-\d{2}$' then x.due_date::date end as due_date,
           case when jsonb_typeof(x.items) = 'array' then x.items else '[]'::jsonb end as items,
           left(nullif(btrim(x.patient), ''), 60) as patient,
           coalesce(x.urgent, false) as urgent
    from jsonb_to_recordset(p_rows) as x(fingerprint text, sender text, sent_at_local text, body text, staff_id text,
                                         customer_code text, customer_phone text, customer_name text, kind text,
                                         brief text, due_date text, items jsonb, patient text, urgent boolean, invoice text)
  loop
    if r.fingerprint is null or r.sent_local is null then continue; end if;
    -- نفس الرسالة من ملف موبايل تاني: اسم المرسل بيختلف حسب جهات الاتصال، فالبصمة بتختلف.
    -- نفس الثانية ونفس النص هما اللي بيعرّفوها، فماتتسجلش ولا تتحسب للدكتور تاني. ملف أندرويد مافيهوش ثواني،
    -- فساعتها نفس الدقيقة. رسايل الملف نفسه بنفس النص (تعليق متكرر على كذا صورة) بتفضل زي ما هي.
    if not exists (select 1 from public.cs_group_followups g0 where g0.fingerprint = r.fingerprint)
       and exists (select 1 from public.cs_group_followups g0
                    where g0.branch = v_branch
                      and g0.request_day = r.sent_local::date
                      and g0.fingerprint not in (select coalesce(x->>'fingerprint', '') from jsonb_array_elements(p_rows) x)
                      and (g0.sent_at = r.sent_local at time zone 'Africa/Cairo'
                           or ((extract(second from g0.sent_at) = 0 or extract(second from r.sent_local) = 0)
                               and date_trunc('minute', g0.sent_at at time zone 'Africa/Cairo') = date_trunc('minute', r.sent_local)))
                      and regexp_replace(g0.body, '\s+', '', 'g') = regexp_replace(left(r.body, 2000), '\s+', '', 'g')) then
      v_dup := v_dup + 1;
      continue;
    end if;
    v_staff := coalesce(
      (select min(x.staff_id::text)::uuid from public.staff_identity_aliases x
        where x.active and x.normalized_alias = public.dawaa_normalize_staff_alias_v1(r.sender)
       having count(distinct x.staff_id) = 1),
      (select c.staff_id::uuid from public.get_competition_doctor_accounts_v1() c where c.staff_id::text = r.named));
    if v_staff is not null then
      insert into public.doctor_followup_request_log_v1 (fingerprint, staff_id, sent_at, request_day, sender_name, file_name, imported_by, branch)
      values (md5(public.dawaa_normalize_staff_alias_v1(r.sender) || '|' || r.sent_local::text || '|' || regexp_replace(r.body, '\s+', '', 'g')),
              v_staff, r.sent_local at time zone 'Africa/Cairo', r.sent_local::date, r.sender, left(p_file_name, 200),
              a.id::text, v_branch)
      on conflict (fingerprint) do nothing;
      get diagnostics v_n = row_count;
      v_credited := v_credited + v_n;
    end if;

    insert into public.cs_group_followups as g (fingerprint, branch, sent_at, request_day, sender, staff_id, customer_code,
      customer_phone, customer_name, body, file_name, imported_by, imported_by_name, kind, brief, due_date, items, patient, urgent,
      invoice_number)
    values (r.fingerprint, v_branch, r.sent_local at time zone 'Africa/Cairo', r.sent_local::date, r.sender, v_staff, r.code,
            r.phone, r.cname, left(r.body, 2000), left(p_file_name, 200), a.id, v_name, r.kind, r.brief,
            case when r.due_date between r.sent_local::date and r.sent_local::date + 60 then r.due_date end,
            r.items, r.patient, r.urgent, r.invoice)
    on conflict (fingerprint) do update
      set customer_code = coalesce(excluded.customer_code, g.customer_code),
          invoice_number = coalesce(excluded.invoice_number, g.invoice_number),
          customer_phone = coalesce(g.customer_phone, excluded.customer_phone),
          customer_name = coalesce(g.customer_name, excluded.customer_name),
          staff_id = coalesce(g.staff_id, excluded.staff_id),
          kind = coalesce(excluded.kind, g.kind),
          brief = coalesce(excluded.brief, g.brief),
          due_date = coalesce(excluded.due_date, g.due_date),
          items = case when excluded.items <> '[]'::jsonb then excluded.items else g.items end,
          patient = coalesce(excluded.patient, g.patient),
          urgent = excluded.urgent or g.urgent;
    v_saved := v_saved + 1;
  end loop;

  for r in
    select g.* from public.cs_group_followups g
    where g.branch = v_branch and g.task_id is null and (g.request_day >= v_today - 3 or g.due_date >= v_today)
      and (g.customer_code is not null or g.customer_phone is not null)
      and g.fingerprint in (select nullif(btrim(x->>'fingerprint'), '') from jsonb_array_elements(p_rows) x)
    order by g.sent_at
  loop
    select * into v_cust from public.dawaa_cs_customer_by_code_v1(r.customer_code, v_branch);
    v_key := case when r.customer_code is not null then 'c:' || r.customer_code else 'p:' || right(r.customer_phone, 10) end;
    v_doctor := coalesce((select s.name from public.staff s where s.id = r.staff_id), r.sender);
    insert into public.customer_service_daily_queue_items as t
      (queue_date, branch, customer_key, customer_code, customer_name, customer_phone, source, priority, reason, status,
       assigned_staff_id, next_followup_date, created_by, created_by_name, metadata)
    values (greatest(v_today, coalesce(r.due_date, v_today)), v_branch, v_key, r.customer_code,
            coalesce(r.customer_name, v_cust.name, r.customer_code, r.customer_phone),
            coalesce(r.customer_phone, v_cust.phone),
            'doctor_case', '1',
            coalesce(r.brief, 'من جروب المتابعات: ' || left(regexp_replace(r.body, '\s+', ' ', 'g'), 300)), 'not_started',
            public.dawaa_cs_branch_member_v1(v_branch, greatest(v_today, coalesce(r.due_date, v_today))),
            greatest(v_today, coalesce(r.due_date, v_today)), a.id::text, v_name,
            jsonb_build_object('doctor', v_doctor, 'group_followup', r.fingerprint, 'sent_at', r.sent_at,
                               'kind', r.kind, 'items', r.items, 'due_date', r.due_date, 'patient', r.patient,
                               'urgent', r.urgent, 'doctor_note', left(r.body, 600)))
    on conflict (queue_date, branch, customer_key) do update
      set reason = t.reason || E'\n—\n' || excluded.reason,
          priority = '1',
          metadata = t.metadata || jsonb_build_object('group_followup', r.fingerprint, 'doctor', v_doctor)
    returning id into v_task;
    update public.cs_group_followups set task_id = v_task, task_date = greatest(v_today, coalesce(r.due_date, v_today))
    where fingerprint = r.fingerprint;
    v_tasks := v_tasks + 1;
  end loop;

  select count(*) filter (where g.customer_code is null and g.customer_phone is null),
         count(*) filter (where g.task_id is null and g.request_day < v_today - 3 and coalesce(g.due_date, v_today - 1) < v_today
                          and (g.customer_code is not null or g.customer_phone is not null))
    into v_no_customer, v_old
  from public.cs_group_followups g
  where g.fingerprint in (select nullif(btrim(x->>'fingerprint'), '') from jsonb_array_elements(p_rows) x);

  return jsonb_build_object('saved', v_saved, 'tasks', v_tasks, 'credited', v_credited,
                            'no_customer', v_no_customer, 'old', v_old, 'duplicates', v_dup);
end;
$$;

revoke all on function public.dawaa_cs_group_followups_import_v1(text, text, jsonb) from public;
grant execute on function public.dawaa_cs_group_followups_import_v1(text, text, jsonb) to anon, authenticated;
grant execute on function public.dawaa_normalize_staff_alias_v1(text) to anon, authenticated;
