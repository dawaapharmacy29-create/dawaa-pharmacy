-- The 7-day annual leave cap counts per pay cycle (26th to 25th), not per calendar month (owner, 2027-01-02).
do $migration$
declare f text; g text; k text:='public.dawaa_points_cycle_start_for_label_v1(public.dawaa_points_cycle_label_for_date_v3(';
begin
 f:=pg_get_functiondef('public.decide_staff_time_off_request_v1(uuid,text,text)'::regprocedure);
 g:=replace(replace(replace(f,'date_trunc(''month'',v_before.start_date)',k||'v_before.start_date))'),'date_trunc(''month'',v_before.end_date)',k||'v_before.end_date))'),'-- At most 7 days in one calendar month','-- At most 7 days in one pay cycle (26th to 25th)');
 if g ~ 'date_trunc' or g=f then raise exception 'decide_staff_time_off_request_v1 changed'; end if;
 execute g;
 f:=pg_get_functiondef('public.time_off_request_preflight_v3(uuid)'::regprocedure);
 g:=replace(replace(replace(f,'date_trunc(''month'',v_request.start_date)',k||'v_request.start_date))'),'date_trunc(''month'',v_request.end_date)',k||'v_request.end_date))'),'7 أيام في الشهر الواحد','7 أيام في الدورة الواحدة (26 لـ25)');
 if g ~ 'date_trunc' or g !~ 'الدورة الواحدة' then raise exception 'time_off_request_preflight_v3 changed'; end if;
 execute g;
end $migration$;
