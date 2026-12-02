-- Owner decision 2026-12-02 for the November 2026 cycle (and any later cycle the owner sets the same way):
--   * delivery staff are paid for the hours their fingerprints show — no lateness, no early leave, no overtime —
--     at a rate set per person for the cycle (hour / order / trip);
--   * the payroll statement shows each doctor's sales, average invoice, follow-ups, customer requests, list sales,
--     attendance and rank in the branch, read from one cycle-wide scorecard.

create table if not exists public.delivery_payroll_cycle_terms_v1 (
  staff_id uuid not null references public.staff(id) on delete cascade,
  month_cycle text not null check (month_cycle ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  hourly_rate numeric not null check (hourly_rate >= 0),
  order_rate numeric not null check (order_rate >= 0),
  trip_rate numeric not null check (trip_rate >= 0),
  hours_mode text not null default 'fingerprint' check (hours_mode in ('fingerprint', 'standard')),
  label text not null default 'تسعيرة الإدارة',
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (staff_id, month_cycle)
);
alter table public.delivery_payroll_cycle_terms_v1 enable row level security;
revoke all on public.delivery_payroll_cycle_terms_v1 from anon, authenticated;

-- Classification: the cycle terms replace the matrix rates (and give a band to someone who has none).
CREATE OR REPLACE FUNCTION public.dawaa_delivery_payroll_classification_v1(p_staff_id uuid, p_month_cycle text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  v_start date; v_end date; v_as_of date;
  v_staff public.staff%rowtype;
  v_policy public.delivery_payroll_policy_versions%rowtype;
  v_override public.delivery_payroll_staff_overrides%rowtype;
  v_partial public.delivery_payroll_partial_cycle_decisions_v1%rowtype;
  v_rate public.delivery_payroll_rate_bands%rowtype;
  v_terms public.delivery_payroll_cycle_terms_v1%rowtype;
  v_has_terms boolean:=false;
  v_eligible boolean:=false; v_partial_override boolean:=false;
  v_tenure text; v_tenure_source text;
  v_attended integer:=0; v_pending integer:=0; v_approved_days integer:=0;
  v_late integer:=0; v_early integer:=0; v_discipline integer:=0; v_excused integer:=0;
  v_band_result jsonb;
  v_committed_credit integer:=0; v_regular_credit integer:=0;
  v_band text; v_band_ar text; v_status text;
  v_cycle_closed boolean:=false; v_provisional boolean:=true; v_finalizable boolean:=false;
  v_eval_multiplier numeric:=null;
begin
  if p_staff_id is null or coalesce(trim(p_month_cycle),'') !~ '^\d{4}-(0[1-9]|1[0-2])$' then raise exception 'invalid_delivery_payroll_classification_input' using errcode='22023'; end if;
  select * into v_staff from public.staff where id=p_staff_id;
  if not found then raise exception 'delivery_staff_not_found' using errcode='22023'; end if;
  select b.cycle_start,b.cycle_end into v_start,v_end from public.dawaa_pay_cycle_bounds_v1(to_date(p_month_cycle||'-25','YYYY-MM-DD')) b;
  v_as_of:=least(v_end,(now() at time zone 'Africa/Cairo')::date);
  v_cycle_closed:=((now() at time zone 'Africa/Cairo')::date>v_end);
  select * into v_policy from public.delivery_payroll_policy_versions p
   where p.active=true and p.effective_from<=v_start and (p.effective_to is null or p.effective_to>=v_start)
   order by p.effective_from desc,p.created_at desc limit 1;
  if not found then return jsonb_build_object('staff_id',p_staff_id,'month_cycle',p_month_cycle,'status','policy_not_configured'); end if;
  select * into v_override from public.delivery_payroll_staff_overrides o
   where o.staff_id=p_staff_id and o.effective_from<=v_end and (o.effective_to is null or o.effective_to>=v_start)
   order by o.effective_from desc,o.created_at desc limit 1;
  if found and v_override.payroll_eligible is not null then v_eligible:=v_override.payroll_eligible;
  else v_eligible:=(lower(trim(coalesce(v_staff.role,''))) in ('delivery','توصيل','مندوب','مندوب توصيل') or lower(trim(coalesce(v_staff.type,''))) in ('delivery','توصيل')); end if;
  if not v_eligible then return jsonb_build_object('schema','dawaa_delivery_payroll_classification_v1','staff_id',p_staff_id,'staff_name',v_staff.name,'branch',v_staff.branch,'month_cycle',p_month_cycle,'cycle_start',v_start,'cycle_end',v_end,'status','not_delivery_payroll','payroll_eligible',false); end if;
  if v_override.tenure_band in ('old','new') then v_tenure:=v_override.tenure_band; v_tenure_source:='management_override';
  elsif v_staff.join_date is not null then if (v_end-v_staff.join_date)>=v_policy.old_tenure_days then v_tenure:='old'; else v_tenure:='new'; end if; v_tenure_source:='staff_join_date';
  else v_tenure:='new'; v_tenure_source:='fallback_new_missing_join_date'; end if;
  select count(*) filter(where e.attended)::integer,
         count(*) filter(where e.attendance_status='approved')::integer,
         count(*) filter(where e.attendance_status='pending_review' or e.review_required)::integer,
         coalesce(sum(e.late_minutes) filter(where e.attended),0)::integer,
         coalesce(sum(e.early_leave_minutes) filter(where e.attended),0)::integer,
         coalesce(sum(e.discipline_minutes) filter(where e.attended),0)::integer,
         coalesce(sum(greatest((e.late_minutes+e.early_leave_minutes)-e.discipline_minutes,0)) filter(where e.attended),0)::integer
    into v_attended,v_approved_days,v_pending,v_late,v_early,v_discipline,v_excused
  from public.dawaa_delivery_discipline_evidence_v1(p_staff_id,p_month_cycle) e;
  v_band_result:=public.dawaa_delivery_discipline_band_v1(v_attended,v_discipline,v_start);
  v_status:=v_band_result->>'status'; v_band:=nullif(v_band_result->>'discipline_band',''); v_band_ar:=v_band_result->>'discipline_band_ar';
  v_committed_credit:=coalesce((v_band_result->>'committed_credit_minutes')::integer,0); v_regular_credit:=coalesce((v_band_result->>'regular_credit_minutes')::integer,0);
  if v_status='insufficient_attendance_days' and v_staff.join_date is not null and v_staff.join_date>v_start and v_staff.join_date<=v_end then
    select * into v_partial from public.delivery_payroll_partial_cycle_decisions_v1 d
    where d.staff_id=p_staff_id and d.month_cycle=p_month_cycle and d.decision_status='approved'
    order by d.updated_at desc limit 1;
    if found then
      v_partial_override:=true; v_band:=v_partial.discipline_band_override;
      v_band_ar:=case v_band when 'committed' then 'ملتزم' when 'regular' then 'عادي' else 'منخفض' end;
      v_status:='partial_cycle_admin_override';
    end if;
  end if;
  if v_override.discipline_band_override in ('committed','regular','low') then
    v_band:=v_override.discipline_band_override;
    v_band_ar:=case v_band when 'committed' then 'ملتزم' when 'regular' then 'عادي' else 'منخفض' end;
  end if;
  if v_band is not null then
    select * into v_rate from public.delivery_payroll_rate_bands r where r.policy_version_id=v_policy.id and r.discipline_band=v_band and r.tenure_band=v_tenure limit 1;
    if not found or not coalesce(v_rate.configured,false) then v_status:='rate_unconfigured'; end if;
  end if;
  -- Owner's per-person terms for this cycle win over the matrix.
  select * into v_terms from public.delivery_payroll_cycle_terms_v1 t where t.staff_id=p_staff_id and t.month_cycle=p_month_cycle;
  if found then
    v_has_terms:=true;
    if v_band is null then v_band:='regular'; v_band_ar:='عادي'; end if;
    v_rate.configured:=true;
    v_rate.hourly_rate:=v_terms.hourly_rate; v_rate.order_rate:=v_terms.order_rate; v_rate.trip_rate:=v_terms.trip_rate;
    v_rate.display_name:=v_terms.label;
    v_status:='owner_cycle_terms';
    if v_terms.hours_mode='fingerprint' then v_pending:=0; end if;
  end if;
  select m.multiplier_pct into v_eval_multiplier from public.staff_evaluation_incentive_multipliers m where m.staff_id=p_staff_id and m.month_cycle=p_month_cycle order by m.updated_at desc limit 1;
  v_provisional:=not v_cycle_closed or v_pending>0;
  v_finalizable:=v_cycle_closed and v_pending=0 and (v_attended>=v_policy.min_attended_days or v_partial_override or v_has_terms) and v_band is not null and coalesce(v_rate.configured,false);
  return jsonb_build_object(
    'schema','dawaa_delivery_payroll_classification_v1','policy_code',v_policy.policy_code,
    'staff_id',p_staff_id,'staff_name',v_staff.name,'branch',v_staff.branch,'payroll_eligible',true,
    'month_cycle',p_month_cycle,'cycle_start',v_start,'cycle_end',v_end,'as_of_date',v_as_of,'cycle_closed',v_cycle_closed,'provisional',v_provisional,'finalizable',v_finalizable,
    'attendance',jsonb_build_object('minimum_attended_days',v_policy.min_attended_days,'attended_days',v_attended,'approved_days_seen',v_approved_days,'pending_review_days',v_pending),
    'discipline',jsonb_build_object('late_minutes',v_late,'early_leave_minutes',v_early,'raw_deviation_minutes',v_late+v_early,'excused_permission_minutes',v_excused,'classification_minutes',v_discipline,'committed_credit_minutes',v_committed_credit,'regular_credit_minutes',v_regular_credit,'committed_credit_per_attended_day',v_policy.committed_credit_minutes_per_day,'regular_credit_per_attended_day',v_policy.regular_credit_minutes_per_day,'rule','classification_minutes = late arrival + early departure after approved permission exemptions, or the hours cut by a dated shift change the employee asked for when that is bigger; penalty multipliers do not inflate discipline minutes'),
    'classification',jsonb_build_object('status',v_status,'discipline_band',v_band,'discipline_band_ar',v_band_ar,'tenure_band',v_tenure,'tenure_band_ar',case v_tenure when 'old' then 'قديم' else 'جديد' end,'tenure_source',v_tenure_source,'display_name',case when v_band is null then null else coalesce(v_rate.display_name,v_band_ar||' '||case v_tenure when 'old' then 'قديم' else 'جديد' end) end),
    'partial_cycle',jsonb_build_object('override_applied',v_partial_override,'decision_id',case when v_partial_override then v_partial.id else null end,'decision_band',case when v_partial_override then v_partial.discipline_band_override else null end,'decision_reason',case when v_partial_override then v_partial.reason else null end),
    'cycle_terms',case when v_has_terms then jsonb_build_object('hourly_rate',v_terms.hourly_rate,'order_rate',v_terms.order_rate,'trip_rate',v_terms.trip_rate,'hours_mode',v_terms.hours_mode,'label',v_terms.label,'note',v_terms.note) else null end,
    'rates',jsonb_build_object('configured',coalesce(v_rate.configured,false),'hourly_rate',v_rate.hourly_rate,'order_rate',v_rate.order_rate,'trip_rate',v_rate.trip_rate,'monthly_incentive_cap',v_rate.monthly_incentive_cap,'quarterly_incentive_cap',v_rate.quarterly_incentive_cap,'monthly_evaluation_multiplier_pct',v_eval_multiplier,'trip_payment_ready',false,'trip_payment_blocker','canonical_trip_source_not_configured')
  );
end;$function$;

-- Hours: in fingerprint mode every day's fingerprint hours are paid as they are (annual leave at its shift hours);
-- no lateness or early-leave cut, no overtime, nothing left pending.
CREATE OR REPLACE FUNCTION public.dawaa_delivery_hours_truth_v1(p_staff_id uuid, p_month_cycle text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  v_start date; v_end date; v_as_of date;
  v_payable numeric:=0; v_actual numeric:=0; v_days int:=0; v_pending_days int:=0; v_annual_days int:=0;
  v_ot_hours numeric:=0; v_ot_amount numeric:=0; v_pending_ot numeric:=0; v_unresolved_ot int:=0;
  v_rate numeric:=0; v_class jsonb; v_mode text;
begin
  if p_staff_id is null or coalesce(trim(p_month_cycle),'') !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    raise exception 'invalid_delivery_hours_truth_input' using errcode='22023';
  end if;
  select cycle_start,cycle_end into v_start,v_end
  from public.dawaa_pay_cycle_bounds_v1(to_date(p_month_cycle||'-25','YYYY-MM-DD'));
  v_as_of:=least(v_end,(now() at time zone 'Africa/Cairo')::date);
  v_class:=public.dawaa_delivery_payroll_classification_v1(p_staff_id,p_month_cycle);
  v_rate:=coalesce(nullif(v_class->'rates'->>'hourly_rate','')::numeric,0);
  v_mode:=v_class->'cycle_terms'->>'hours_mode';

  if v_mode='fingerprint' then
    with d as (
      select a.*,
        coalesce(a.resolution_status,'') in ('approved_time_off','approved_annual_leave')
          and coalesce(a.resolution_snapshot->>'time_off_kind','')='annual_leave' as annual_leave_day,
        case when a.scheduled_start_at is not null and a.scheduled_end_at is not null
          then greatest(extract(epoch from(a.scheduled_end_at-a.scheduled_start_at))/3600.0,0) else 0 end as scheduled_hours
      from public.attendance_daily_summary a
      where a.staff_id=p_staff_id and a.attendance_date between v_start and v_as_of
    )
    select
      count(*) filter(where coalesce(candidate_hours,0)>0)::int,
      round(coalesce(sum(candidate_hours) filter(where coalesce(candidate_hours,0)>0),0),2),
      round(coalesce(sum(case when coalesce(candidate_hours,0)>0 then candidate_hours when annual_leave_day then scheduled_hours else 0 end),0),2),
      count(*) filter(where annual_leave_day and coalesce(candidate_hours,0)<=0)::int
    into v_days,v_actual,v_payable,v_annual_days
    from d;
    return jsonb_build_object(
      'schema','dawaa_delivery_hours_truth_v1','staff_id',p_staff_id,'month_cycle',p_month_cycle,'cycle_start',v_start,'cycle_end',v_end,
      'actual_worked_days',v_days,'actual_worked_hours',v_actual,'base_payable_hours',v_payable,
      'paid_annual_leave_days',v_annual_days,'pending_attendance_days',0,
      'approved_overtime_hours_resolved',0,'approved_overtime_amount_dynamic',0,
      'pending_overtime_hours',0,'approved_overtime_missing_multiplier_count',0,
      'hourly_rate_from_delivery_classification',v_rate,'hours_mode','fingerprint',
      'rule','owner cycle terms: every day is paid at its fingerprint hours (annual leave at its shift hours); no lateness or early-leave cut and no overtime'
    );
  end if;

  with approved0 as (
    select a.*,
      case when a.scheduled_start_at is not null and a.scheduled_end_at is not null
        then greatest(extract(epoch from(a.scheduled_end_at-a.scheduled_start_at))/3600.0,0) else null end as scheduled_hours,
      case when a.scheduled_start_at is not null and a.scheduled_end_at is not null and a.first_in is not null and a.last_out is not null
        then greatest(extract(epoch from(least(a.last_out,a.scheduled_end_at)-greatest(a.first_in,a.scheduled_start_at)))/3600.0,0)
        else coalesce(a.candidate_hours,0) end as bounded_hours,
      coalesce((select nullif((x.new_value->>'deduction_minutes')::numeric,0)
                from public.attendance_manual_actions_audit x
                where x.target_id=a.id and x.action_type='deduction_adjustment' and x.new_value?'deduction_minutes'
                order by x.created_at desc limit 1),0) as manual_deduction_minutes,
      coalesce(a.resolution_status,'') in ('approved_time_off','approved_annual_leave')
        and coalesce(a.resolution_snapshot->>'time_off_kind','')='annual_leave' as annual_leave_day,
      coalesce((select pp.paid_minutes from public.dawaa_paid_permission_minutes_v1(p_staff_id,v_start,v_end) pp
                where pp.permission_date=a.attendance_date),0) as paid_permission_minutes
    from public.attendance_daily_summary a
    where a.staff_id=p_staff_id and a.attendance_date between v_start and v_as_of and a.status='approved'
  ), approved as (
    select q.*,
      case
        when q.annual_leave_day then coalesce(q.scheduled_hours,0)
        when coalesce(q.candidate_hours,0)<=0 or coalesce(q.resolution_status,'') in ('off_day','approved_time_off','approved_time_off_permission','approved_leave','approved_absence_permission','absence_review') then 0
        when q.scheduled_hours is null or q.scheduled_hours<=0 then coalesce(q.candidate_hours,0)
        when q.manual_deduction_minutes>0 then greatest(q.scheduled_hours-(q.manual_deduction_minutes/60.0),0)
        when coalesce(q.resolution_status,'')='on_time_with_permission'
          then least(q.scheduled_hours,q.bounded_hours+q.paid_permission_minutes/60.0)
        when coalesce(q.resolution_status,'') in ('on_time','approved_late','approved_schedule_change','approved_early_leave','approved_actual_hours_only')
          or lower(coalesce(q.approval_note,'')) like '%بدون خصم%' or lower(coalesce(q.approval_note,'')) like '%بإذن%'
          then least(q.scheduled_hours,case when coalesce(q.resolution_status,'')='approved_actual_hours_only' then coalesce(q.candidate_hours,0) else q.scheduled_hours end)
        else least(q.scheduled_hours,q.bounded_hours)
      end as payable_hours
    from approved0 q
  )
  select
    count(*) filter(where coalesce(candidate_hours,0)>0 and coalesce(resolution_status,'') not in ('off_day','approved_time_off','approved_time_off_permission','approved_leave','approved_absence_permission','absence_review'))::int,
    round(coalesce(sum(candidate_hours) filter(where coalesce(candidate_hours,0)>0 and coalesce(resolution_status,'') not in ('off_day','approved_time_off','approved_time_off_permission','approved_leave','approved_absence_permission','absence_review')),0),2),
    round(coalesce(sum(payable_hours),0),2),
    count(*) filter(where annual_leave_day)::int
  into v_days,v_actual,v_payable,v_annual_days
  from approved;

  select count(*)::int into v_pending_days
  from public.attendance_daily_summary a
  where a.staff_id=p_staff_id and a.attendance_date between v_start and v_as_of and (a.status='pending_review' or coalesce(a.review_required,false)=true);

  with ot as (
    select o.*,
      coalesce(public.dawaa_overtime_multiplier_from_approval_v1(o.decision_evidence_snapshot,o.decision_note), 1.5::numeric) mult,
      coalesce(nullif(o.decision_evidence_snapshot->>'overtime_minutes','')::numeric/60.0,o.overtime_hours,0) hours_truth
    from public.staff_overtime_approvals o
    where o.staff_id=p_staff_id and o.attendance_date between v_start and v_end
  )
  select
    round(coalesce(sum(hours_truth) filter(where status='approved' and mult is not null),0),2),
    round(coalesce(sum(hours_truth*v_rate*mult) filter(where status='approved' and mult is not null),0),2),
    round(coalesce(sum(hours_truth) filter(where status='pending'),0),2),
    count(*) filter(where status='approved' and mult is null)::int
  into v_ot_hours,v_ot_amount,v_pending_ot,v_unresolved_ot
  from ot;

  return jsonb_build_object(
    'schema','dawaa_delivery_hours_truth_v1','staff_id',p_staff_id,'month_cycle',p_month_cycle,'cycle_start',v_start,'cycle_end',v_end,
    'actual_worked_days',v_days,'actual_worked_hours',v_actual,'base_payable_hours',v_payable,
    'paid_annual_leave_days',v_annual_days,
    'pending_attendance_days',v_pending_days,
    'approved_overtime_hours_resolved',v_ot_hours,'approved_overtime_amount_dynamic',v_ot_amount,
    'pending_overtime_hours',v_pending_ot,'approved_overtime_missing_multiplier_count',v_unresolved_ot,
    'hourly_rate_from_delivery_classification',v_rate,
    'rule','base hours use approved attendance decisions; annual leave days are paid at their shift hours, other days off are not; permissions are paid up to 2 per cycle and 4 hours in total; overtime uses final delivery hourly rate x approved multiplier; unresolved multiplier blocks finalization'
  );
end;
$function$;

-- The Dr Wael payroll cache is stale once the owner changes a person's cycle terms.
CREATE OR REPLACE FUNCTION public.get_dr_wael_payroll_preview_cache_v1(p_month_cycle text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  v_start date;
  v_end date;
begin
  if coalesce(trim(p_month_cycle), '') !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    raise exception 'invalid_payroll_preview_cycle' using errcode = '22023';
  end if;
  if public.dawaa_current_staff_account_id_strict() is null
     or not public.dawaa_current_actor_can(array['manage_payroll']) then
    raise exception 'not_authorized_for_payroll_preview_cache' using errcode = '42501';
  end if;
  select b.cycle_start, b.cycle_end into v_start, v_end
  from public.dawaa_pay_cycle_bounds_v1(to_date(p_month_cycle || '-15', 'YYYY-MM-DD')) b;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'staff_id', c.staff_id,
      'payload', c.payload,
      'computed_at', c.computed_at,
      'stale',
        c.computed_at < now() - interval '24 hours'
        or exists (select 1 from public.evaluation_cycle_approvals_v1 ea
                   where ea.staff_id = c.staff_id and ea.month_cycle = c.month_cycle and ea.approved_at > c.computed_at)
        or exists (select 1 from public.staff_evaluation_incentive_multipliers em
                   where em.staff_id = c.staff_id and em.month_cycle = c.month_cycle and em.updated_at > c.computed_at)
        or exists (select 1 from public.employee_compensation_profiles cp
                   where cp.staff_id = c.staff_id::text and cp.updated_at > c.computed_at)
        or exists (select 1 from public.staff_compensation_history_v1 ch
                   where ch.staff_id = c.staff_id and ch.created_at > c.computed_at)
        or exists (select 1 from public.delivery_payroll_staff_overrides dov
                   where dov.staff_id = c.staff_id and coalesce(dov.updated_at, dov.created_at) > c.computed_at)
        or exists (select 1 from public.delivery_payroll_cycle_terms_v1 dct
                   where dct.staff_id = c.staff_id and dct.month_cycle = c.month_cycle and dct.updated_at > c.computed_at)
        or exists (select 1 from public.delivery_payroll_activity_snapshots_v1 ds
                   where ds.staff_id = c.staff_id and ds.month_cycle = c.month_cycle
                     and coalesce((c.payload->>'delivery_mode')::boolean, false)
                     and (ds.orders_x1 is distinct from (c.payload#>>'{delivery_breakdown,activity,orders_x1}')::numeric
                       or ds.orders_x1_5 is distinct from (c.payload#>>'{delivery_breakdown,activity,orders_x1_5}')::numeric
                       or ds.trip_weighted_units is distinct from (c.payload#>>'{delivery_breakdown,activity,trip_weighted_units}')::numeric
                       or ds.ready_for_final is distinct from (c.payload#>>'{delivery_breakdown,activity,ready_for_final}')::boolean))
        or exists (select 1 from public.payroll_finalized_snapshots_v2 f
                   where f.staff_id = c.staff_id and f.month_cycle = c.month_cycle and f.finalized_at > c.computed_at)
        or exists (select 1 from public.attendance_daily_summary a
                   where a.staff_id = c.staff_id and a.attendance_date between v_start and v_end
                     and a.updated_at > c.computed_at)
        or exists (select 1 from public.staff_payroll_manual_entries_v1 m
                   where m.staff_id = c.staff_id and m.month_cycle = c.month_cycle and m.created_at > c.computed_at)
        or exists (select 1 from public.employee_transactions t
                   where t.staff_id = c.staff_id and t.month_cycle = c.month_cycle
                     and greatest(t.created_at, coalesce(t.updated_at, t.created_at)) > c.computed_at)
        or exists (select 1 from public.staff_time_off_requests r
                   where r.staff_id = c.staff_id and coalesce(r.updated_at, r.created_at) > c.computed_at
                     and r.start_date <= v_end and coalesce(r.end_date, r.start_date) >= v_start)
    ))
    from public.dr_wael_payroll_preview_cache_v1 c
    where c.month_cycle = p_month_cycle
      and public.dawaa_can_manage_payroll_staff_id_v1(c.staff_id)
  ), '[]'::jsonb);
end;
$function$;

-- One row per doctor of the cycle: sales, invoices, average invoice, follow-ups, customer requests, list units and
-- incentive, attendance, and the rank in the branch on each and overall. Read once for a whole statement archive.
create or replace function public.get_payroll_doctor_scorecard_v1(p_month_cycle text)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_catalog'
as $function$
declare
  v_start date; v_end date; v_rows jsonb;
begin
  if coalesce(trim(p_month_cycle), '') !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    raise exception 'invalid_doctor_scorecard_cycle' using errcode = '22023';
  end if;
  if public.dawaa_current_staff_account_id_strict() is null
     or not public.dawaa_current_actor_can(array['manage_payroll']) then
    raise exception 'not_authorized_for_doctor_scorecard' using errcode = '42501';
  end if;
  select b.cycle_start, b.cycle_end into v_start, v_end
  from public.dawaa_pay_cycle_bounds_v1(to_date(p_month_cycle || '-15', 'YYYY-MM-DD')) b;

  with doctors as (
    select s.id, s.name, s.branch
    from public.staff s
    where exists (select 1 from public.evaluation_cycle_approvals_v1 e
                  where e.staff_id = s.id and e.month_cycle = p_month_cycle and e.family = 'doctor')
       or (lower(trim(coalesce(s.role, ''))) in ('صيدلاني', 'pharmacist', 'صيدلي', 'مدير فرع', 'branch_manager')
           and coalesce(s.active, true) and coalesce(s.is_active, true)
           and exists (select 1 from public.dr_wael_payroll_preview_cache_v1 c where c.staff_id = s.id and c.month_cycle = p_month_cycle))
  ), identities as (
    select distinct d.id staff_id, public.normalize_cs_identity_name(x.identity_name) norm
    from doctors d
    cross join lateral (
      select d.name identity_name
      union all
      select a.alias_name from public.staff_identity_aliases a where a.staff_id = d.id and coalesce(a.active, true)
    ) x
    where nullif(btrim(coalesce(x.identity_name, '')), '') is not null
  ), sales as (
    select i.staff_id,
      sum(coalesce(nullif(si.net_total,0), nullif(si.net_amount,0), nullif(si.discounted_amount,0), nullif(si.total_amount,0), nullif(si.amount,0), 0))::numeric total,
      count(*)::bigint invoices
    from public.dawaa_sales_invoices_dashboard_v1 si
    join identities i on i.norm = public.normalize_cs_identity_name(coalesce(nullif(btrim(si.seller_name),''), nullif(btrim(si.staff_name),''), nullif(btrim(si.normalized_seller_name),'')))
    where si.invoice_date >= v_start::timestamp and si.invoice_date < (v_end + 1)::timestamp
    group by i.staff_id
  ), followups as (
    select l.staff_id, count(*) n from public.doctor_followup_request_log_v1 l
    where l.request_day between v_start and v_end group by l.staff_id
  ), requests as (
    select l.staff_id, count(*) n from public.customer_request_group_log_v1 l
    where l.request_day between v_start and v_end and l.staff_id is not null group by l.staff_id
  ), lists as (
    select d.id staff_id, coalesce(sum(l.units), 0) units, coalesce(sum(l.units * l.rate), 0) incentive, count(distinct coalesce(l.medicine_id, l.product_code)) items
    from doctors d
    left join lateral public.payroll_list_lines_for_staff_v1(d.id::text, p_month_cycle) l on true
    group by d.id
  ), presence as (
    select a.staff_id,
      count(*) filter (where a.first_in is not null or a.last_out is not null) worked_days,
      coalesce(sum(a.late_minutes) filter (where a.first_in is not null), 0) late_minutes,
      count(*) filter (where coalesce(a.late_minutes, 0) > 0 and a.first_in is not null) late_days,
      coalesce(sum(a.early_leave_minutes) filter (where a.last_out is not null), 0) early_minutes,
      count(*) filter (where coalesce(a.resolution_status, '') like '%absence%' and a.first_in is null) absence_days,
      count(*) filter (where (a.first_in is null) <> (a.last_out is null)) missing_punch_days,
      round(coalesce(sum(a.candidate_hours) filter (where coalesce(a.candidate_hours, 0) > 0), 0), 2) hours
    from public.attendance_daily_summary a
    join doctors d on d.id = a.staff_id
    where a.attendance_date between v_start and v_end
    group by a.staff_id
  ), base as (
    select d.id, d.name, d.branch,
      round(coalesce(s.total, 0), 2) sales_total, coalesce(s.invoices, 0) invoices,
      case when coalesce(s.invoices, 0) > 0 then round(s.total / s.invoices, 2) else 0 end avg_invoice,
      coalesce(f.n, 0) followups, coalesce(r.n, 0) customer_requests,
      round(coalesce(li.units, 0), 1) list_units, round(coalesce(li.incentive, 0), 2) list_incentive, coalesce(li.items, 0) list_items,
      coalesce(p.worked_days, 0) worked_days, coalesce(p.late_minutes, 0) late_minutes, coalesce(p.late_days, 0) late_days,
      coalesce(p.early_minutes, 0) early_minutes, coalesce(p.absence_days, 0) absence_days, coalesce(p.missing_punch_days, 0) missing_punch_days,
      coalesce(p.hours, 0) hours
    from doctors d
    left join sales s on s.staff_id = d.id
    left join followups f on f.staff_id = d.id
    left join requests r on r.staff_id = d.id
    left join lists li on li.staff_id = d.id
    left join presence p on p.staff_id = d.id
  ), scored as (
    -- Overall: follow-ups 35, sales 25, customer requests 15, average invoice 15, list 10 — each as a share of the
    -- branch's best on it.
    select b.*,
      round(
        35 * coalesce(b.followups / nullif(max(b.followups) over w, 0)::numeric, 0)
        + 25 * coalesce(b.sales_total / nullif(max(b.sales_total) over w, 0), 0)
        + 15 * coalesce(b.customer_requests / nullif(max(b.customer_requests) over w, 0)::numeric, 0)
        + 15 * coalesce(b.avg_invoice / nullif(max(b.avg_invoice) over w, 0), 0)
        + 10 * coalesce(b.list_units / nullif(max(b.list_units) over w, 0), 0), 1) score,
      count(*) over w branch_size,
      rank() over (partition by b.branch order by b.sales_total desc) sales_rank,
      rank() over (partition by b.branch order by b.avg_invoice desc) avg_invoice_rank,
      rank() over (partition by b.branch order by b.followups desc) followups_rank,
      rank() over (partition by b.branch order by b.customer_requests desc) requests_rank,
      rank() over (partition by b.branch order by b.list_units desc) list_rank,
      rank() over (partition by b.branch order by b.late_minutes asc) punctuality_rank
    from base b
    window w as (partition by b.branch)
  )
  select coalesce(jsonb_agg((to_jsonb(x) - 'rnk') || jsonb_build_object('rank_in_branch', x.rnk) order by x.branch, x.rnk), '[]'::jsonb)
  into v_rows
  from (select sc.*, rank() over (partition by sc.branch order by sc.score desc) rnk from scored sc) x;

  return jsonb_build_object(
    'schema', 'payroll_doctor_scorecard_v1', 'month_cycle', p_month_cycle, 'cycle_start', v_start, 'cycle_end', v_end,
    'weights', jsonb_build_object('followups', 35, 'sales', 25, 'customer_requests', 15, 'avg_invoice', 15, 'list_units', 10),
    'rows', v_rows, 'generated_at', now()
  );
end;
$function$;

revoke all on function public.get_payroll_doctor_scorecard_v1(text) from public;
grant execute on function public.get_payroll_doctor_scorecard_v1(text) to anon, authenticated;
