-- «مش محتاجة» لكذا رسالة مرة واحدة (2026-12-08): رسايل «نطمّن» / متابعة عامة من غير كود عميل كانت ١٢٣ كارت
-- د علياء بتقفلهم واحد واحد. نفس قاعدة dawaa_cs_lead_route_v1 للـ skip: لازم سبب، وبيلمس بس اللي مالوش مهمة
-- ولسه ماحدش قرر فيه.
create or replace function public.dawaa_cs_lead_route_skip_many_v1(p_fingerprints text[], p_note text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_catalog'
as $function$
declare
  a public.staff_accounts := public.dawaa_cs_tasks_actor_v1(true);
  v_note text := nullif(btrim(left(coalesce(p_note, ''), 600)), '');
  v_n integer;
begin
  if v_note is null then
    raise exception 'اكتبي ليه مش محتاجة متابعة' using errcode = '22023';
  end if;
  if coalesce(array_length(p_fingerprints, 1), 0) > 500 then
    raise exception 'كتير مرة واحدة' using errcode = '22023';
  end if;
  update public.cs_group_followups
     set lead_action = 'skip', lead_staff_account_id = null, lead_note = v_note,
         lead_by = a.id::text, lead_by_name = a.name, lead_at = now()
   where fingerprint = any (p_fingerprints) and task_id is null and lead_action is null;
  get diagnostics v_n = row_count;
  return jsonb_build_object('skipped', v_n);
end;
$function$;

revoke all on function public.dawaa_cs_lead_route_skip_many_v1(text[], text) from public;
grant execute on function public.dawaa_cs_lead_route_skip_many_v1(text[], text) to anon, authenticated;
