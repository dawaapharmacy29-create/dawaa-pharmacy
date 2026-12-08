create function public.dr_wael_correct_device_punch_v1(
  p_staff_id uuid, p_date date, p_event_id uuid, p_new_type text,
  p_replace_manual boolean, p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_log public.staff_attendance_logs%rowtype;
  v_manual public.staff_attendance_logs%rowtype;
  v_incident public.attendance_missing_punch_incidents%rowtype;
  v_day public.attendance_daily_summary%rowtype;
  v_cycle record;
  v_label text;
  v_count integer;
begin
  perform public.dr_wael_fingerprints_actor_v1();
  if p_new_type is null or p_new_type not in ('check_in','check_out')
    or nullif(trim(p_reason), '') is null then
    raise exception 'punch_correction_invalid';
  end if;

  v_label := public.dawaa_points_cycle_label_for_date_v3(p_date);
  perform pg_advisory_xact_lock(hashtextextended(p_staff_id::text || ':' || p_date::text || ':' || p_new_type, 0));
  perform pg_advisory_xact_lock(hashtextextended('missing-punch-cycle:' || p_staff_id::text || ':' || v_label, 0));
  select * into v_cycle from public.dawaa_pay_cycle_bounds_v1(p_date);
  if exists (
    select 1 from public.payroll_finalized_snapshots_v2 f
    where f.staff_id=p_staff_id and f.month_cycle=v_cycle.month_cycle
  ) or exists (
    select 1 from public.staff_payroll_monthly_v13 m
    where m.staff_id=p_staff_id
      and ((m.cycle_start=v_cycle.cycle_start and m.cycle_end=v_cycle.cycle_end) or m.payroll_month=v_cycle.cycle_end)
      and (m.status in ('approved','paid','locked','closed') or m.approved_at is not null or m.paid_at is not null)
  ) then
    raise exception 'manual_punch_cycle_locked';
  end if;

  select * into v_day from public.attendance_daily_summary
  where staff_id=p_staff_id and attendance_date=p_date for update;
  if not found or v_day.status is distinct from 'pending_review' then
    raise exception 'punch_correction_day_changed';
  end if;
  select * into v_log from public.staff_attendance_logs
  where staff_id=p_staff_id and shift_date=p_date and biometric_source_log_id=p_event_id
    and status in ('accepted','manual_review') for update;
  if not found or v_log.attendance_type=p_new_type then
    raise exception 'punch_correction_event_changed';
  end if;

  if p_replace_manual is true then
    select count(*) into v_count from public.staff_attendance_logs
    where staff_id=p_staff_id and shift_date=p_date and attendance_type=p_new_type
      and status='accepted' and biometric_source_log_id is null;
    if v_count<>1 then raise exception 'punch_correction_manual_not_unique'; end if;
    select * into strict v_manual from public.staff_attendance_logs
    where staff_id=p_staff_id and shift_date=p_date and attendance_type=p_new_type
      and status='accepted' and biometric_source_log_id is null for update;
    select * into v_incident from public.attendance_missing_punch_incidents
    where staff_id=p_staff_id and attendance_date=p_date and missing_type=p_new_type
      and month_cycle=v_label and manual_punch_id=v_manual.id for update;
    if not found or exists (
      select 1 from public.attendance_missing_punch_incidents
      where staff_id=p_staff_id and month_cycle=v_label and deduction_transaction_id is not null
    ) then raise exception 'punch_correction_credit_needs_review'; end if;

    insert into public.attendance_missing_punch_incidents_voided_v1
    select i.*, now(), trim(p_reason)
    from public.attendance_missing_punch_incidents i where i.id=v_incident.id;
    delete from public.attendance_missing_punch_incidents where id=v_incident.id;

    with numbered as (
      select id, row_number() over (order by attendance_date, created_at, id)::int as n
      from public.attendance_missing_punch_incidents where staff_id=p_staff_id and month_cycle=v_label
    )
    update public.attendance_missing_punch_incidents i
    set occurrence_no=n.n, penalty_eligible=n.n>i.allowance_limit, updated_at=now()
    from numbered n where i.id=n.id and i.occurrence_no is distinct from n.n;

    update public.staff_attendance_logs
    set status='rejected', rejection_reason='استُبدلت ببصمة الجهاز: ' || trim(p_reason), updated_at=now()
    where id=v_manual.id;
  elsif exists (
    select 1 from public.staff_attendance_logs
    where staff_id=p_staff_id and shift_date=p_date and attendance_type=p_new_type
      and status='accepted' and biometric_source_log_id is null
  ) then raise exception 'punch_correction_manual_confirmation'; end if;

  perform public.attendance_manual_reinterpret_punch_v1(p_event_id, p_new_type, trim(p_reason));
  select * into v_day from public.dawaa_materialize_attendance_day_internal_v3(p_staff_id,p_date);
  return jsonb_build_object('status',v_day.status,'first_in',v_day.first_in,'last_out',v_day.last_out,
    'replaced_manual',v_manual.id is not null);
end;
$$;

revoke execute on function public.dr_wael_correct_device_punch_v1(uuid,date,uuid,text,boolean,text) from public;
grant execute on function public.dr_wael_correct_device_punch_v1(uuid,date,uuid,text,boolean,text) to anon, authenticated, service_role;
