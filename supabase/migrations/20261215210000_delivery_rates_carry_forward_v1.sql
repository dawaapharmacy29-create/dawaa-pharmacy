-- أسعار الدليفري بتستمر بعد ديسمبر 2026 من غير تسجيل كل دورة.
-- لتعديلها: صف جديد في delivery_payroll_cycle_terms_v1 بالدورة اللي يبدأ منها السعر الجديد.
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
  select * into v_terms from public.delivery_payroll_cycle_terms_v1 t where t.staff_id=p_staff_id and t.month_cycle=p_month_cycle;
  v_has_terms:=found;
  -- قرار صاحب الصيدلية 15/12/2026: تسعيرة ديسمبر مستمرة لكل الدورات اللي بعدها لحد ما تتعدل.
  -- آخر تسعيرة متسجلة للمندوب هي اللي بتكمّل، والمندوب الجديد من غير تسعيرة بياخد السعر العام.
  if not v_has_terms and p_month_cycle>'2026-12' then
    select * into v_terms from public.delivery_payroll_cycle_terms_v1 t
     where t.staff_id=p_staff_id and t.month_cycle between '2026-12' and p_month_cycle
     order by t.month_cycle desc limit 1;
    if not found then
      v_terms.hourly_rate:=21.5; v_terms.order_rate:=8; v_terms.trip_rate:=4; v_terms.hours_mode:='standard';
      v_terms.note:='السعر العام للدليفري بقرار صاحب الصيدلية 15/12/2026';
    end if;
    v_terms.label:='تسعيرة الإدارة';
    v_has_terms:=true;
  end if;
  if v_has_terms then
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
