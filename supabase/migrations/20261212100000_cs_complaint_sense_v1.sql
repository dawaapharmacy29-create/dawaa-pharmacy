-- الشكوى تتفهم صح (صاحب الصيدلية ١١/١٢). «مشكلة في سنانه» كانت شكوى، و«زعلانه» و«منزلوش نقاط» كانت بتعدّي.
-- الفهم نفسه في src/lib/customerServiceTasks/complaintSense.ts. هنا: الأنواع الجديدة، والشكوى اللي مكتوب فيها «اتحلت» ماتفضلش مفتوحة.
CREATE OR REPLACE FUNCTION public.dawaa_cs_group_followups_import_v1(p_file_name text, p_branch text, p_rows jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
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
                            'no_customer', v_no_customer, 'old', v_old);
end;
$function$;

create or replace function public.dawaa_cs_voice_from_group_v1()
 returns trigger language plpgsql security definer set search_path to 'public', 'pg_catalog'
as $function$
begin
  if new.kind = 'complaint' then
    -- نفس الرسالة اتبعتت مرتين: شكوى واحدة.
    if not exists (select 1 from public.cs_customer_voice_v1 v
                   where v.branch = new.branch and v.kind = 'complaint' and btrim(v.body) = btrim(new.body)
                     and v.source_ref <> 'group:' || new.fingerprint
                     and abs(extract(epoch from v.created_at - coalesce(new.sent_at, now()))) < 3 * 86400) then
      insert into public.cs_customer_voice_v1 (branch, customer_code, customer_name, kind, body, source, source_ref, staff_name, created_at)
      values (new.branch, new.customer_code, new.customer_name, 'complaint', new.body, 'group', 'group:' || new.fingerprint,
              new.sender, coalesce(new.sent_at, now()))
      on conflict (source_ref) do nothing;
    end if;
  elsif tg_op = 'UPDATE' and old.kind = 'complaint' then
    update public.cs_customer_voice_v1
       set status = 'closed', closed_at = now(), close_note = 'اتراجعت: مش شكوى من العميل'
     where source_ref = 'group:' || new.fingerprint and kind = 'complaint' and status = 'open';
  end if;
  return new;
end $function$;

-- آخر المكالمة «اتحلت» يبقى الشكوى اتسجلت واتقفلت.
create or replace function public.dawaa_cs_note_resolved_v1(p_note text)
 returns boolean language sql immutable set search_path to 'public', 'pg_catalog'
as $function$
  select coalesce(p_note, '') ~ '(^|\s|و)(اتحلت|اتحل|إتحلت|حليناها|حلناها|تم الحل|المشكل[ةه] خلصت|خلصت خلاص)(\s|$|[.،])'
     and coalesce(p_note, '') !~ '(لسه|لسة|مش|ما|م) ?(اتحل|متحل)|متحلت?ش|ما ?اتحلت?ش|لم تحل';
$function$;
revoke all on function public.dawaa_cs_note_resolved_v1(text) from public, anon, authenticated;

create or replace function public.dawaa_cs_voice_from_task_v1()
 returns trigger language plpgsql security definer set search_path to 'public', 'pg_catalog'
as $function$
declare v_name text; v_done boolean;
begin
  if (new.outcome = 'complaint' or new.result = 'complaint')
     and (tg_op = 'INSERT' or coalesce(old.outcome, '') <> 'complaint' and coalesce(old.result, '') <> 'complaint') then
    select coalesce(sa.name, sa.username) into v_name from public.staff_accounts sa where sa.id::text = new.assigned_staff_id;
    v_done := public.dawaa_cs_note_resolved_v1(new.result_note);
    insert into public.cs_customer_voice_v1 (branch, customer_code, customer_name, kind, body, source, source_ref, staff_name, created_at,
                                             status, closed_at, closed_by_name, close_note)
    values (new.branch, new.customer_code, new.customer_name, 'complaint', nullif(btrim(coalesce(new.result_note, '')), ''),
            'call', 'task:' || new.id, v_name, coalesce(new.completed_at, now()),
            case when v_done then 'closed' else 'open' end, case when v_done then now() end, case when v_done then v_name end,
            case when v_done then 'مكتوب في المكالمة إنها اتحلت' end)
    on conflict (source_ref) do nothing;
  end if;
  return new;
end $function$;

-- المتسجل قبل كده، متراجع رسالة رسالة. القفل بس، ومفيش حاجة بتتمسح.
update public.cs_group_followups g set kind = x.kind
from (values
  ('fu-v8cxco-97', 'apology'),
  ('fu-1aw23d9-119', 'health'),
  ('fu-izvkcp-78', 'health'),
  ('fu-1jt3kal-156', 'health'),
  ('fu-1yeuq70-54', 'general'),
  ('fu-orq499-142', 'trial'),
  ('fu-1tciog4-181', 'win_back'),
  ('fu-42cay0-88', 'apology'),
  ('fu-d3y6c7-65', 'apology'),
  ('fu-4dd0ny-138', 'apology'),
  ('fu-1yszyc3-73', 'apology'),
  ('fu-10wzu13-155', 'apology'),
  ('fu-1jeisvc-178', 'apology'),
  ('fu-rlsiot-155', 'shortage'),
  ('fu-xv03vo-162', 'apology'),
  ('fu-1q6jtb7-162', 'apology'),
  ('fu-t8y7w2-223', 'complaint'),
  ('fu-1qm2l7f-74', 'apology'),
  ('fu-1t7ekka-115', 'apology'),
  ('fu-1boir4c-254', 'complaint'),
  ('fu-1c2ikip-112', 'complaint'),
  ('fu-17jmtma-154', 'apology')
) x(fingerprint, kind)
where g.fingerprint = x.fingerprint and g.kind is distinct from x.kind;

update public.cs_customer_voice_v1 v
   set status = 'closed', closed_at = now(), closed_by_name = v.staff_name, close_note = 'مكتوب في المكالمة إنها اتحلت'
 where v.kind = 'complaint' and v.status = 'open' and v.source = 'call' and public.dawaa_cs_note_resolved_v1(v.body);

-- أول سطر كود (قاعدة ٥/١٢) والبرنامج ماكانش بيقرا الكود الأقل من ٤ أرقام.
update public.cs_customer_voice_v1 v
   set customer_code = substring(v.body from '^\s*(\d{2,6})\s*\n'),
       customer_name = (select p.name from public.cs_customer_profile_v1 p where p.branch = v.branch and p.code = substring(v.body from '^\s*(\d{2,6})\s*\n'))
 where v.kind = 'complaint' and v.status = 'open' and v.customer_code is null
   and exists (select 1 from public.cs_customer_profile_v1 p where p.branch = v.branch and p.code = substring(v.body from '^\s*(\d{2,6})\s*\n'));

select public.dawaa_cs_customer_state_refresh_v1();
notify pgrst, 'reload schema';
