-- خدمة العملاء 8/12:
-- 1) نصيب د علياء من المكالمات بقى صفر: عملاء الفئة A (حضانة/طلبات/بيقلّوا) بيروحوا لهاجر وهبه حسب الفرع.
--    (الإعداد بيتغير من «إعدادات الفريق» برضه لو حبينا نرجّعه.)
-- 2) حالة الدكتور اللي بتتضاف من الشيت بقت بتسجّل «رد ولا لأ» وطريقة التواصل زي باقي المهام.

update public.customer_service_daily_task_settings set lead_daily_cap = 0 where id = 1;

do $mig$
declare
  d text := pg_get_functiondef('public.dawaa_cs_daily_tasks_submit_v1'::regproc);
  a1 text := 'assigned_staff_id, result, result_note, next_followup_date, completed_at, created_by, created_by_name, metadata)';
  a2 text := $a$jsonb_build_object('doctor', nullif(btrim(coalesce(r->>'doctor', '')), '')))$a$;
begin
  if position('metadata, reach, contact_channel)' in d) > 0 then return; end if;
  if position(a1 in d) = 0 or position(a2 in d) = 0 then raise exception 'anchor not found'; end if;
  d := replace(d, a1, 'assigned_staff_id, result, result_note, next_followup_date, completed_at, created_by, created_by_name, metadata, reach, contact_channel)');
  d := replace(d, a2, $b$jsonb_build_object('doctor', nullif(btrim(coalesce(r->>'doctor', '')), '')),
              coalesce(v_reach, case when v_result in ('no_answer', 'wrong_number') then v_result
                                     when v_result is not null then 'answered' end),
              v_channel)$b$);
  execute d;
end
$mig$;

-- الحالات القديمة اللي اتسجلت من غير «رد ولا لأ».
update public.customer_service_daily_queue_items
   set reach = case when result in ('no_answer', 'wrong_number') then result else 'answered' end
 where source = 'doctor_case' and result is not null and reach is null;
