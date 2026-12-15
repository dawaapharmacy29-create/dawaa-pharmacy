do $migration$
declare
  original text := pg_get_functiondef('public.dr_wael_record_manual_punch_v1(uuid,date,text,time,boolean,text,text)'::regprocedure);
  patched text;
begin
  if strpos(original, 'dawaa_refresh_inline_attendance_review_v1(p_staff_id, p_date)') > 0 then return; end if;
  patched := replace(original,
    $old$    if v_route->>'route' = 'flexible_v3' then
      perform public.dawaa_materialize_attendance_day_internal_v3(p_staff_id, p_date);$old$,
    $new$    if v_route->>'route' = 'standard_v2' and exists (
      select 1 from public.attendance_inline_review_holds_v1 h
      where h.staff_id = p_staff_id and h.attendance_date = p_date
    ) then
      -- Keep explicit manager approval pending while persisting the corrected evidence.
      perform public.dawaa_refresh_inline_attendance_review_v1(p_staff_id, p_date);
    elsif v_route->>'route' = 'flexible_v3' then
      perform public.dawaa_materialize_attendance_day_internal_v3(p_staff_id, p_date);$new$);
  if patched = original then raise exception 'Unexpected manual punch materializer definition'; end if;
  execute patched;
end;
$migration$;
