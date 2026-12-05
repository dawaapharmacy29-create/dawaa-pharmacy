-- عدّاد «رسايل من غير كود» لكل دكتور (صاحب الصيدلية 2026-12-05): القاعدة الجديدة إن الدكتور يكتب كود العميل أو رقمه
-- في أول سطر من أي رسالة في جروب الطلبات أو المتابعات. الرسالة اللي من غير كود مابتبقاش مهمة ومحدش بيكلم العميل،
-- فكل دكتور بيبان قدامه كام رسالة كتبها من غير كود، في لوحة الفريق وفي التقرير اليومي (اللي انستينكت بيقراه).
-- الدكتور = اسمه في ملف الموظفين لو البرنامج عرفه، وإلا اسم الحساب اللي بعت في الواتساب. «You» = الحساب اللي اتصدّر
-- منه الشات (حساب الصيدلية) لما مفيش اسم دكتور مكتوب.

create or replace function public.dawaa_cs_doctor_code_stats_v1(p_from date, p_to date)
returns jsonb language sql stable security definer
set search_path = public, pg_catalog
as $$
  with m as (
    select g.branch, coalesce(st.name, nullif(btrim(g.sender), '')) as who, 'followup' as src,
           (nullif(btrim(coalesce(g.customer_code, '')), '') is not null
            or nullif(btrim(coalesce(g.customer_phone, '')), '') is not null) as has_code
    from public.cs_group_followups g left join public.staff st on st.id = g.staff_id
    where g.request_day between p_from and p_to
    union all
    select r.branch, coalesce(st.name, nullif(btrim(r.sender_name), '')), 'request',
           (nullif(btrim(coalesce(r.customer_code, '')), '') is not null
            or nullif(btrim(coalesce(r.customer_phone, '')), '') is not null)
    from public.customer_request_group_log_v1 r left join public.staff st on st.id = r.staff_id
    where r.request_day between p_from and p_to
  )
  select coalesce(jsonb_agg(jsonb_build_object('branch', x.branch, 'doctor', x.doctor, 'followups', x.followups,
           'requests', x.requests, 'total', x.total, 'no_code', x.no_code) order by x.no_code desc, x.total desc), '[]'::jsonb)
  from (
    select m.branch,
           case when m.who is null or m.who = 'You' then 'حساب الصيدلية (من غير اسم دكتور)'
                -- One spelling per doctor: no numbers, «د/» «د.» «د » the same («579د علا سامي» → «د علا سامي»).
                else btrim(regexp_replace(regexp_replace(regexp_replace(m.who, '[0-9٠-٩]+', '', 'g'),
                       '^\s*د\s*[/.]?\s*', 'د '), '\s+', ' ', 'g')) end as doctor,
           count(*) filter (where m.src = 'followup') as followups,
           count(*) filter (where m.src = 'request') as requests,
           count(*) as total,
           count(*) filter (where not m.has_code) as no_code
    from m group by 1, 2
  ) x
$$;
revoke all on function public.dawaa_cs_doctor_code_stats_v1(date, date) from public, anon, authenticated;

-- Her board gets it too.
create or replace function public.dawaa_cs_lead_dashboard_v1(p_from date default null, p_to date default null)
returns jsonb language plpgsql stable security definer
set search_path = public, pg_catalog
as $$
declare
  r jsonb;
begin
  perform public.dawaa_cs_tasks_actor_v1(true);
  r := public.dawaa_cs_lead_dashboard_core_v1(p_from, p_to);
  return r || jsonb_build_object('doctor_codes',
    public.dawaa_cs_doctor_code_stats_v1((r->>'from')::date, (r->>'to')::date));
end;
$$;
grant execute on function public.dawaa_cs_lead_dashboard_v1(date, date) to anon, authenticated;

-- The daily report: the cycle part carries the counts, and the text lists them.
create or replace function public.dawaa_cs_lead_report_text_v1(p_day date, d jsonb, c jsonb)
returns text language plpgsql stable
set search_path = public, pg_catalog
as $$
declare
  t text;
  x jsonb;
  v_pct text;
  v_dead text;
  v_checks text;
  v_lead text := d->>'lead';
begin
  t := 'تقرير خدمة العملاء — ' || to_char(p_day, 'DD/MM/YYYY') || E'\n';

  t := t || E'\nشغل اليوم:\n';
  if jsonb_array_length(coalesce(d->'people', '[]')) = 0 then t := t || E'- مفيش مهام اتوزعت.\n'; end if;
  for x in select * from jsonb_array_elements(coalesce(d->'people', '[]')) loop
    v_pct := case when (x->>'tasks')::int > 0
      then round(100.0 * (x->>'done')::int / (x->>'tasks')::int)::text || '٪' else '—' end;
    t := t || '- ' || (x->>'name') || case when (x->>'is_lead')::boolean then ' (المسئولة)' else '' end
       || case when not coalesce((x->>'active')::boolean, true) then ' (سابت الشغل)' else '' end
       || ': خلّصت ' || (x->>'done') || ' من ' || (x->>'tasks') || ' (' || v_pct || ')، ردوا ' || (x->>'reached')
       || case when (x->>'complaints')::int > 0 then '، شكاوى ' || (x->>'complaints') else '' end
       || case when (x->>'doctor_tasks')::int > 0 then '، حالات دكاترة ' || (x->>'doctor_done') || ' من ' || (x->>'doctor_tasks') else '' end
       || E'\n';
  end loop;

  select string_agg(e->>'branch' || ' (' || (e->>'tasks') || ' مهمة)', '، ') into v_dead
  from jsonb_array_elements(coalesce(d->'days', '[]')) e
  where (e->>'tasks')::int > 0 and (e->>'done')::int = 0;
  if v_dead is not null then t := t || '⚠️ فرع محدش خلّص فيه ولا مهمة: ' || v_dead || E'\n'; end if;

  t := t || E'\nمتابعات جروب الدكاترة اليوم: ' || coalesce(d->'followups'->>'total', '0') || ' رسالة، بقت مهمة '
     || coalesce(d->'followups'->>'with_task', '0') || '، اتعملت ' || coalesce(d->'followups'->>'done', '0')
     || '، من غير عميل ولا قرار ' || coalesce(d->'followups'->>'stranded', '0') || E'.\n';
  t := t || 'طلبات العملاء من أول الدورة: ';
  t := t || coalesce((select string_agg(r->>'branch' || ' ' || (r->>'total') || ' طلب، اشتروا ' || (r->>'bought')
                                         || '، واقفة +٣ أيام من غير سبب ' || (r->>'stuck'), ' | ')
                      from jsonb_array_elements(coalesce(c->'requests', '[]')) r), 'مفيش') || E'\n';

  select count(*)::text || ' بند: ' || string_agg(case k.item_key
           when 'team_sheets' then 'الفريق نزّل الشيت' when 'yesterday_sheets' then 'شيت آخر يوم اترفع'
           when 'leave_cover' then 'مهام الإجازة اتوزعت' when 'late_followups' then 'المتابعات المتأخرة'
           when 'groups' then 'توجيه الجروبات' when 'customer_requests' then 'طلبات العملاء'
           when 'my_calls' then 'مكالماتها' when 'camera_reviews' then 'الكاميرا'
           when 'quality_sample' then 'عينة الجودة' when 'chat_sample' then 'المحادثات'
           when 'complaints' then 'الشكاوى' when 'sheets_closed' then 'الشيت اترفع آخر اليوم'
           when 'manager_cases' then 'حالات محتاجة قرار' when 'day_summary' then 'ملخص اليوم'
           else k.item_key end, '، ' order by k.done_at) into v_checks
  from public.cs_lead_checklist_v1 k where k.day = p_day and k.staff_account_id::text = v_lead;
  t := t || E'\nشغل مسئولة خدمة العملاء:\n'
     || '- التشيك ليست: ' || coalesce(v_checks, 'ماتعلّمش ولا بند') || E'\n'
     || '- عينة الجودة (شغل اليوم): اتراجع ' || coalesce(d->'lead_work'->>'reviewed', '0') || ' من '
     || coalesce(d->'lead_work'->>'samples', '0')
     || coalesce((select ' (متوسط ' || round(avg(r.score))::text || ' من ١٠٠)' from public.cs_quality_reviews_v1 r
                  where r.sample_day = p_day and r.status = 'done' having count(*) > 0), '') || E'\n'
     || '- متابعات جروب وجّهتها اليوم: ' || coalesce(d->'lead_work'->>'routed', '0') || E'\n';

  t := t || E'\nمن أول الدورة (' || to_char((c->>'from')::date, 'DD/MM') || E'):\n';
  for x in select * from jsonb_array_elements(coalesce(c->'people', '[]')) loop
    v_pct := case when (x->>'tasks')::int > 0
      then round(100.0 * (x->>'done')::int / (x->>'tasks')::int)::text || '٪' else '—' end;
    t := t || '- ' || (x->>'name') || case when not coalesce((x->>'active')::boolean, true) then ' (سابت الشغل)' else '' end
       || ': ' || v_pct || ' (' || (x->>'done') || ' من ' || (x->>'tasks') || ')، ردوا ' || (x->>'reached')
       || '، اشتروا بعدها ' || (x->>'bought_after')
       || case when x->>'quality' is not null then '، الجودة ' || (x->>'quality') || ' من ١٠٠ (' || (x->>'quality_n') || ' متقيّمة)' else '' end
       || E'\n';
  end loop;
  t := t || '- الحضانة: ' || coalesce((
         select string_agg(case g.grp when 'lead' then 'المسئولة كلمتهم' when 'team' then 'الفريق كلمهم'
                             when 'not_reached' then 'لسه محدش وصلّهم' else 'الضابطة' end
                           || ' ' || g.ret || ' رجعوا من ' || g.mem, '، ' order by g.ord)
         from (select e->>'group' as grp, sum((e->>'members')::int) as mem, sum((e->>'returned')::int) as ret,
                      min(case e->>'group' when 'lead' then 1 when 'team' then 2 when 'not_reached' then 3 else 4 end) as ord
               from jsonb_array_elements(coalesce(c->'incubation', '[]')) e group by 1) g), 'مفيش') || E'\n';

  -- The doctors who write group messages with no customer code or phone (nobody can call those customers).
  if exists (select 1 from jsonb_array_elements(coalesce(c->'doctor_codes', '[]')) e where (e->>'no_code')::int > 0) then
    t := t || E'\nرسايل الجروبات من غير كود ولا رقم عميل (من أول الدورة):\n' || (
      select string_agg('- ' || (e->>'doctor') || ' (' || replace(e->>'branch', 'فرع ', '') || '): ' || (e->>'no_code') || ' من '
                        || (e->>'total') || ' رسالة', E'\n' order by (e->>'no_code')::int desc)
      from jsonb_array_elements(c->'doctor_codes') e where (e->>'no_code')::int > 0) || E'\n';
  end if;

  t := t || E'\nملاحظات صاحب الصيدلية المفتوحة:\n' || coalesce((
         select string_agg('- (' || to_char(n.created_at at time zone 'Africa/Cairo', 'DD/MM') || '، '
                           || case n.status when 'seen' then 'شافتها' else 'لسه ماشافتهاش' end || ') ' || n.note
                           || coalesce(E'\n  ردها: ' || n.reply, ''), E'\n' order by n.created_at)
         from public.cs_owner_notes_v1 n where n.status <> 'done'), '- مفيش') || E'\n';
  return t;
end;
$$;
revoke all on function public.dawaa_cs_lead_report_text_v1(date, jsonb, jsonb) from public, anon, authenticated;

create or replace function public.dawaa_cs_lead_report_store_v1(p_day date default null)
returns integer language plpgsql security definer
set search_path = public, pg_catalog
as $$
declare
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  v_day date;
  v_cycle date;
  d jsonb;
  c jsonb;
  v_n integer := 0;
begin
  foreach v_day in array case when p_day is null then array[v_today - 1, v_today] else array[p_day] end loop
    v_cycle := case when extract(day from v_day) >= 26
      then make_date(extract(year from v_day)::int, extract(month from v_day)::int, 26)
      else (make_date(extract(year from v_day)::int, extract(month from v_day)::int, 26) - interval '1 month')::date end;
    d := public.dawaa_cs_lead_dashboard_core_v1(v_day, v_day);
    c := public.dawaa_cs_lead_dashboard_core_v1(v_cycle, v_day)
         || jsonb_build_object('doctor_codes', public.dawaa_cs_doctor_code_stats_v1(v_cycle, v_day));
    insert into public.cs_lead_daily_reports_v1 as r
      (day, cycle_from, team_tasks, team_done, open_owner_notes, day_data, cycle_data, report_text, updated_at)
    values (v_day, v_cycle,
            coalesce((select sum((e->>'tasks')::int) from jsonb_array_elements(d->'people') e where not (e->>'is_lead')::boolean), 0),
            coalesce((select sum((e->>'done')::int) from jsonb_array_elements(d->'people') e where not (e->>'is_lead')::boolean), 0),
            (select count(*) from public.cs_owner_notes_v1 n where n.status <> 'done'),
            d, c, public.dawaa_cs_lead_report_text_v1(v_day, d, c), now())
    on conflict (day) do update set
      cycle_from = excluded.cycle_from, team_tasks = excluded.team_tasks, team_done = excluded.team_done,
      open_owner_notes = excluded.open_owner_notes, day_data = excluded.day_data, cycle_data = excluded.cycle_data,
      report_text = excluded.report_text, updated_at = excluded.updated_at;
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;
revoke all on function public.dawaa_cs_lead_report_store_v1(date) from public, anon, authenticated;

select public.dawaa_cs_lead_report_store_v1(d::date)
from generate_series(date '2026-11-26', (now() at time zone 'Africa/Cairo')::date, interval '1 day') d;
