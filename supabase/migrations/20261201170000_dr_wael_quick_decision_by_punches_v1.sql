-- «القرارات» in «بصمات د وائل» sent every day without a matching rule to the detailed review sheet, and that sheet
-- disables both of its buttons whenever the day is not in the manager lane (an on-time day still held for review,
-- e.g. اسلام السبع 6/11 after its shift was fixed). The owner could fill the whole sheet and nothing would save.
--
-- The card now decides from the punches instead, and the quick decision accepts the same: approve what was worked
-- when both punches are there, close a missing punch on the shift time, whatever the resolution says. A schedule
-- conflict still has to pick its shift first. Everything else in the function is unchanged.

do $migration$
declare
  v_fn constant text := 'public.dr_wael_quick_day_decision_v1(uuid,date,text)';
  v_def text := pg_get_functiondef(v_fn::regprocedure);
  v_pair record;
begin
  for v_pair in
    select * from (values
      ($old$    if v_day.resolution_status <> 'missing_checkout' or v_day.first_in is null or v_day.scheduled_end_at is null then$old$,
       $new$    if v_day.resolution_status = 'schedule_conflict' or v_day.first_in is null or v_day.scheduled_end_at is null
       or (v_day.resolution_status <> 'missing_checkout' and v_day.last_out is not null) then$new$),
      ($old$    if v_day.resolution_status <> 'missing_checkin' or v_day.last_out is null or v_day.scheduled_start_at is null then$old$,
       $new$    if v_day.resolution_status = 'schedule_conflict' or v_day.last_out is null or v_day.scheduled_start_at is null
       or (v_day.resolution_status <> 'missing_checkin' and v_day.first_in is not null) then$new$),
      ($old$    if v_day.resolution_status not in ('late', 'early_leave_review', 'off_day', 'no_schedule', 'approved_time_off', 'worked_on_off')
       or (v_day.resolution_status in ('late', 'early_leave_review') and (v_day.first_in is null or v_day.last_out is null)) then$old$,
       $new$    if v_day.resolution_status = 'schedule_conflict'
       or (v_day.resolution_status not in ('off_day', 'no_schedule', 'approved_time_off', 'worked_on_off')
           and (v_day.first_in is null or v_day.last_out is null)) then$new$)
    ) t(old_text, new_text)
  loop
    if (length(v_def) - length(replace(v_def, v_pair.old_text, ''))) / length(v_pair.old_text) <> 1 then
      raise exception 'quick decision migration: expected check not found exactly once: %', left(v_pair.old_text, 80);
    end if;
    v_def := replace(v_def, v_pair.old_text, v_pair.new_text);
  end loop;
  execute v_def;
end;
$migration$;
