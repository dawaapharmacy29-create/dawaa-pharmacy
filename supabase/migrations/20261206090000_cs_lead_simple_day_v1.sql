-- يوم مسئولة خدمة العملاء أبسط (صاحب الصيدلية 2026-12-06: «خليها ابسط كتير جدا»):
--   ١) عينة الجودة اليومية بقت ٥ من كل فرع بدل ١٠ (العينات اللي اتسحبت قبل كده زي ما هي).
--   ٢) التشيك ليست بقت ٣ بنود (team / groups / review) + اللي بيظهر وقت الحاجة، فالتقرير اليومي بيكتب أساميهم بالعربي.
-- الدالتين بيتعدلوا في مكانهم من تعريفهم الحالي (نفس الكود، سطر واحد متغير)، وبيقفوا لو التعريف اتغير.

do $do$
declare
  s text;
  a1 text := 'from picked k where k.pick <= 10';
  b1 text := 'from picked k where k.pick <= 5';
  a2 text := $a$when 'team_sheets' then$a$;
  b2 text := $b$when 'team' then 'الفريق شغال' when 'review' then 'العينة' when 'owner_notes' then 'ملاحظاتك'
           when 'team_sheets' then$b$;
begin
  s := pg_get_functiondef('public.dawaa_cs_quality_draw_v1(date)'::regprocedure);
  if position(a1 in s) = 0 then raise exception 'dawaa_cs_quality_draw_v1 changed: sample size line not found'; end if;
  execute replace(s, a1, b1);

  s := pg_get_functiondef('public.dawaa_cs_lead_report_text_v1(date,jsonb,jsonb)'::regprocedure);
  if position(a2 in s) = 0 then raise exception 'dawaa_cs_lead_report_text_v1 changed: checklist labels not found'; end if;
  if position($x$when 'review' then$x$ in s) = 0 then execute replace(s, a2, b2); end if;
end
$do$;
