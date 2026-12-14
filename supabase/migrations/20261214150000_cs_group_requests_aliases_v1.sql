-- طلبات العملاء من الجروبات (مراجعة صاحب الصيدلية 2026-12-14):
-- 1) الدكتور كان بيتعرف من مقارنة تقريبية لاسم المرسل في البرنامج بس. دلوقتي الاسم المربوط بالدكتور (نفس ربط
--    المتابعات، ومنه «د عﻼ سامي ش 7541» و«Dr Shebl») هو الأول، وبعده اللي البرنامج لقاه.
-- 2) نفس الطلب من ملف موبايل تاني (اسم المرسل مختلف) مابيتسجلش مرتين.
-- 3) الطلبات المتسجلة اللي اسم مرسلها مربوط بدكتور تاخد دكتورها، ورسالة المرتجع اللي اتحسبت طلب لـ د محمد وليد تتلغي.

CREATE OR REPLACE FUNCTION public.import_customer_request_group_v3(p_file_name text, p_branch text, p_rows jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $$
declare
  a public.staff_accounts := public.dawaa_cs_group_actor_v1();
  v_branch text := nullif(btrim(p_branch), '');
  v_total integer;
  v_new integer := 0;
  v_updated integer := 0;
  v_credited integer := 0;
  v_customers integer := 0;
  v_dup integer := 0;
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 5000 then
    raise exception 'group_requests_invalid_rows' using errcode = '22023';
  end if;
  if v_branch is null or v_branch not in ('فرع شكري', 'فرع الشامي') then
    raise exception 'group_requests_invalid_branch' using errcode = '22023';
  end if;
  v_total := jsonb_array_length(p_rows);

  with rows_in as (
    select nullif(btrim(r.fingerprint), '') as fingerprint, r.sent_at_local::timestamp as sent_local, r.sender,
           nullif(btrim(r.customer_code), '') as customer_code, nullif(btrim(r.customer_phone), '') as customer_phone,
           left(coalesce(r.body, ''), 2000) as body, left(r.attribution, 40) as attribution,
           left(nullif(btrim(r.customer_name), ''), 120) as customer_name, left(nullif(btrim(r.details), ''), 400) as details,
           -- اسم المرسل المربوط بالدكتور (نفس ربط المتابعات) أولًا، وبعدين اللي البرنامج لقاه (المرسل أو الاسم المكتوب).
           (select min(x.staff_id::text)::uuid from public.staff_identity_aliases x
             where x.active and x.normalized_alias = public.dawaa_normalize_staff_alias_v1(r.sender)
            having count(distinct x.staff_id) = 1) as alias_staff,
           (select s.id from public.staff s where s.id::text = nullif(btrim(r.staff_id), '')) as client_staff,
           case when jsonb_typeof(r.items) = 'array' then r.items else '[]'::jsonb end as items
    from jsonb_to_recordset(p_rows) as r(fingerprint text, sent_at_local text, sender text, customer_code text,
                                         customer_phone text, body text, attribution text, staff_id text,
                                         customer_name text, details text, items jsonb)
  ), dups as (
    -- نفس الطلب من ملف موبايل تاني (اسم المرسل مختلف، الثانية والنص زي ما هم) مايتسجلش تاني.
    select i.*, coalesce(i.alias_staff, i.client_staff) as staff_id,
           case when i.alias_staff is not null then 'sender' else i.attribution end as attribution_final
    from rows_in i
    where not exists (select 1 from public.customer_request_group_log_v1 g0 where g0.fingerprint = i.fingerprint)
      and exists (select 1 from public.customer_request_group_log_v1 g0
                   where g0.branch = v_branch and g0.request_day = i.sent_local::date
                     and g0.fingerprint not in (select coalesce(x->>'fingerprint', '') from jsonb_array_elements(p_rows) x)
                     and (g0.sent_at = i.sent_local at time zone 'Africa/Cairo'
                          or ((extract(second from g0.sent_at) = 0 or extract(second from i.sent_local) = 0)
                              and date_trunc('minute', g0.sent_at at time zone 'Africa/Cairo') = date_trunc('minute', i.sent_local)))
                     and regexp_replace(g0.body, '\s+', '', 'g') = regexp_replace(i.body, '\s+', '', 'g'))
  ), kept as (
    select i.*, coalesce(i.alias_staff, i.client_staff) as staff_id,
           case when i.alias_staff is not null then 'sender' else i.attribution end as attribution_final
    from rows_in i
    where not exists (select 1 from dups d where d.fingerprint = i.fingerprint)
  ), matched as (
    select i.*,
           coalesce(
             (select c.id from public.customers c
               where i.customer_code is not null and nullif(btrim(c.customer_code), '') = i.customer_code
               limit 1),
             (select min(c.id::text)::uuid from public.customers c
               where i.customer_phone is not null
                 and public.dawaa_sync_norm_phone(coalesce(c.customer_phone, c.phone, c.mobile, c.whatsapp_phone, c.whatsapp))
                     = public.dawaa_sync_norm_phone(i.customer_phone)
               having count(*) = 1)
           ) as customer_id
    from kept i
    where i.fingerprint is not null and (i.customer_code is not null or i.customer_phone is not null)
  ), upserted as (
    insert into public.customer_request_group_log_v1
      (fingerprint, staff_id, branch, sent_at, request_day, sender_name, customer_code, customer_phone, body,
       attribution, file_name, imported_by, customer_id, customer_name, details, items)
    select m.fingerprint, m.staff_id, v_branch, m.sent_local at time zone 'Africa/Cairo', m.sent_local::date, m.sender,
           m.customer_code, m.customer_phone, m.body, m.attribution_final, left(p_file_name, 200),
           a.id::text, m.customer_id, m.customer_name, m.details, m.items
    from matched m
    on conflict (fingerprint) do update set
      staff_id = coalesce(customer_request_group_log_v1.staff_id, excluded.staff_id),
      attribution = case when customer_request_group_log_v1.staff_id is null and excluded.staff_id is not null
                         then excluded.attribution else customer_request_group_log_v1.attribution end,
      customer_id = coalesce(customer_request_group_log_v1.customer_id, excluded.customer_id),
      customer_name = coalesce(customer_request_group_log_v1.customer_name, excluded.customer_name),
      details = coalesce(customer_request_group_log_v1.details, excluded.details),
      items = case when customer_request_group_log_v1.items = '[]'::jsonb then excluded.items
                   else customer_request_group_log_v1.items end
    returning (xmax = 0) as inserted, staff_id, customer_id
  )
  select count(*) filter (where inserted), count(*) filter (where not inserted),
         count(*) filter (where inserted and staff_id is not null), count(*) filter (where inserted and customer_id is not null)
    into v_new, v_updated, v_credited, v_customers
  from upserted;
  select count(*) into v_dup from (
    select 1 from jsonb_to_recordset(p_rows) as r(fingerprint text, sent_at_local text, body text)
    where not exists (select 1 from public.customer_request_group_log_v1 g where g.fingerprint = nullif(btrim(r.fingerprint), ''))
  ) z;

  return jsonb_build_object('total', v_total, 'new', v_new, 'already', v_updated,
                            'credited', v_credited, 'customers', v_customers, 'duplicates', v_dup);
end;
$$;

revoke all on function public.import_customer_request_group_v3(text, text, jsonb) from public;
grant execute on function public.import_customer_request_group_v3(text, text, jsonb) to anon, authenticated;

update public.customer_request_group_log_v1 l
set staff_id = a.st, attribution = 'sender'
from (
  select g.fingerprint, (select min(x.staff_id::text)::uuid from public.staff_identity_aliases x
                          where x.active and x.normalized_alias = public.dawaa_normalize_staff_alias_v1(g.sender_name)
                         having count(distinct x.staff_id) = 1) st
  from public.customer_request_group_log_v1 g
) a
where a.fingerprint = l.fingerprint and a.st is not null and a.st is distinct from l.staff_id;

-- «هنعمل بكره مرتجع شريطين ديلاركس…» (د علا، 13/12): ملحوظة مرتجع، مش طلب عميل.
update public.customer_request_group_log_v1
set status = 'cancelled', status_note = 'ملحوظة مرتجع مش طلب عميل (مراجعة 14/12)', status_by_name = 'مراجعة الطلبات', status_at = now()
where branch = 'فرع الشامي' and request_day = '2026-12-13' and body like 'هنعمل بكره مرتجع شريطين ديلاركس%' and status = 'new';
