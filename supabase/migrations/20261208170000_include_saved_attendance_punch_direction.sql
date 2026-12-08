do $migration$
declare
  definition text := pg_get_functiondef('public.get_dr_wael_day_punches_v1(date)'::regprocedure);
  anchor text := '''interpretation_status'', a.status, ''interpretation_reason'', a.rejection_reason';
begin
  if position('''attendance_log_type''' in definition) > 0 then return; end if;
  if position(anchor in definition) = 0 then
    raise exception 'Expected day-punch projection was not found';
  end if;
  execute replace(definition, anchor,
    '''attendance_log_type'', a.attendance_type, ' || anchor);
end
$migration$;
