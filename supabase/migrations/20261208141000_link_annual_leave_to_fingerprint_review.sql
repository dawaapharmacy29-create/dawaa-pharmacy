create function public.dr_wael_approve_annual_leave_day_v1(p_staff_id uuid, p_date date)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_day public.attendance_daily_summary%rowtype;
  v_result jsonb;
begin
  perform public.dr_wael_fingerprints_actor_v1();

  select * into v_day
  from public.attendance_daily_summary
  where staff_id = p_staff_id and attendance_date = p_date
  for update;

  if not found then
    raise exception 'annual_leave_day_changed' using errcode = '22023';
  end if;

  if v_day.status = 'approved' and v_day.resolution_status = 'approved_time_off'
    and exists (
      select 1 from public.staff_time_off_requests r
      where r.id = v_day.time_off_request_id and r.status = 'approved' and r.request_kind = 'annual_leave'
        and r.staff_id = p_staff_id and p_date between r.start_date and r.end_date
    ) then
    return jsonb_build_object('request_id', v_day.time_off_request_id);
  end if;

  if v_day.status is distinct from 'pending_review'
    or v_day.resolution_status is distinct from 'absence_review'
    or v_day.first_in is not null or v_day.last_out is not null then
    raise exception 'annual_leave_day_changed' using errcode = '22023';
  end if;

  v_result := public.dr_wael_set_leave_v1(
    p_staff_id, 'annual_leave', p_date, p_date, 'إجازة سنوية من مراجعة البصمات'
  );

  if not exists (
    select 1 from public.attendance_daily_summary a
    where a.id = v_day.id and a.status = 'approved'
      and a.resolution_status = 'approved_time_off'
      and a.time_off_request_id = (v_result->>'request_id')::uuid
  ) then
    raise exception 'annual_leave_attendance_not_linked' using errcode = '55000';
  end if;

  return v_result;
end;
$$;

revoke execute on function public.dr_wael_approve_annual_leave_day_v1(uuid,date) from public;
grant execute on function public.dr_wael_approve_annual_leave_day_v1(uuid,date) to anon, authenticated, service_role;
