-- تقرير خدمة العملاء اليومي:
-- • سطر المسئولة اتشال من «شغل اليوم» و«من أول الدورة»: نصيبها من الشيت راح للفريق (#950)، فكان بيطلع «0 من 35»
--   من مهام قديمة. شغلها بقى سطر «كلّمت من عملاءها المهمين».
-- • «ملاحظات صاحب الصيدلية المفتوحة» اتشالت مع اللوحة (طلب صاحب الصيدلية 2026-12-08).
do $$
declare
  d text := pg_get_functiondef('public.dawaa_cs_lead_report_text_v1(date,jsonb,jsonb)'::regprocedure);
  a1 text := 'for x in select * from jsonb_array_elements(coalesce(d->''people'', ''[]'')) loop';
  b1 text := 'for x in select e from jsonb_array_elements(coalesce(d->''people'', ''[]'')) e where not coalesce((e->>''is_lead'')::boolean, false) loop';
  a2 text := 'for x in select * from jsonb_array_elements(coalesce(c->''people'', ''[]'')) loop';
  b2 text := 'for x in select e from jsonb_array_elements(coalesce(c->''people'', ''[]'')) e where not coalesce((e->>''is_lead'')::boolean, false) loop';
  a3 text := '|| ''- متابعات جروب وجّهتها اليوم: '' || coalesce(d->''lead_work''->>''routed'', ''0'') || E''\n'';';
  b3 text := a3 || E'\n  t := t || ''- كلّمت من عملاءها المهمين: '' || (select count(*) from public.cs_lead_followups_v1 f'
             || E'\n             where (f.created_at at time zone ''Africa/Cairo'')::date = p_day)::text || E''\n'';';
  a4 text := E'  t := t || E''\nملاحظات صاحب الصيدلية المفتوحة';
  i4 int;
  j4 int;
begin
  if position('cs_lead_followups_v1' in d) > 0 then return; end if;
  if position(a1 in d) = 0 or position(a2 in d) = 0 or position(a3 in d) = 0 or position(a4 in d) = 0 then
    raise exception 'anchor missing in lead report';
  end if;
  i4 := position(a4 in d);
  j4 := position('  return t;' in d);
  d := substr(d, 1, i4 - 1) || substr(d, j4);
  d := replace(replace(replace(d, a1, b1), a2, b2), a3, b3);
  execute d;
end $$;
