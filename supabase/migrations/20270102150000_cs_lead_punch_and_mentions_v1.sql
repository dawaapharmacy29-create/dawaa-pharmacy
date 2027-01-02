-- صفحات مسئولة خدمة العملاء:
-- ١) «مفيش بصمة» بتتشاف من البصمات نفسها كمان، لأن ملخص الحضور بيتأخر في نفس اليوم.
-- ٢) رسالة بين الفريق فيها منشن لزميل مش طلب عميل: رقم الزميل كان متسجل رقم العميل.
do $patch$
declare
  d text := pg_get_functiondef('internal.cs_lead_preview_v1(date,date)'::regprocedure);
  a1 text := $a$'present', coalesce(t.first_in is not null, true), 'done'$a$;
  b1 text := $b$'present', t.first_in is not null or exists (select 1 from public.biometric_attendance_logs l
        where l.staff_id = st.id and l.punch_time >= ((k.today::timestamp + interval '5 hours') at time zone 'Africa/Cairo')
          and l.punch_time < ((k.today + 1)::timestamp at time zone 'Africa/Cairo')), 'done'$b$;
  a2 text := $a$  select r.* from req_all r join req_text t on t.fingerprint = r.fingerprint
  where (btrim($a$;
  b2 text := $b$  select r.* from req_all r join req_text t on t.fingerprint = r.fingerprint
    -- الرقم المتسجل جه من منشن زميل، ومفيش كود ولا رقم عميل مكتوب في الرسالة
    and not (coalesce(r.customer_phone, '') <> '' and coalesce(r.body, '') like '%@%'
      and position(right(regexp_replace(r.customer_phone, '\D', '', 'g'), 10) in regexp_replace(t.txt, '[\s-]', '', 'g')) = 0
      and (coalesce(r.customer_code, '') = '' or t.txt !~ ('(^|\D)' || regexp_replace(r.customer_code, '\D', '', 'g') || '(\D|$)')))
  where (btrim($b$;
begin
  if (select md5(prosrc) from pg_proc where oid = 'internal.cs_lead_preview_v1(date,date)'::regprocedure) <> 'f1738b0ba811883b057633e61a69c3e2' then
    raise exception 'cs_lead_preview_v1 changed since this patch was written';
  end if;
  if (length(d) - length(replace(d, a1, ''))) <> length(a1) or (length(d) - length(replace(d, a2, ''))) <> length(a2) then
    raise exception 'patch anchors not found exactly once';
  end if;
  execute replace(replace(d, a1, b1), a2, b2);
  if (select md5(prosrc) from pg_proc where oid = 'internal.cs_lead_preview_v1(date,date)'::regprocedure) <> '5d2fe4172517a5e2db5b328e5d468213' then
    raise exception 'cs_lead_preview_v1 patch gave an unexpected result';
  end if;
  perform internal.cs_lead_preview_v1((now() at time zone 'Africa/Cairo')::date, date '2026-12-26');
end $patch$;
