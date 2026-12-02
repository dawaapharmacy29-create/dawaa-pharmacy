-- The owner approves each cycle's evaluation incentives as money (1/12/2026): for doctors and staff that is already
-- evaluation_cycle_approvals_v1 (get_payroll_incentive_truth_v2 uses its performance / bonus / star amounts instead
-- of the automatic ones). Delivery pay ignored that table and only knew an evaluation percentage of a fixed cap, so an
-- approved amount could not be paid and «التقييم الشهري غير معتمد» kept blocking.
--
-- For delivery an approval row (family 'delivery') now means:
--   performance_egp  monthly incentive  (replaces cap × evaluation %, and the evaluation-missing blocker goes)
--   bonus_egp        3-month incentive  (replaces the quarterly cap × score, and its missing-evaluation blocker goes)
-- Without an approval row nothing changes.

do $migration$
declare
  v_job record;
  v_def text;
begin
  for v_job in
    select * from (values
      ('public.dawaa_delivery_financial_preview_v1(uuid,text)',
       $o$  v_ready boolean:=false;
begin$o$,
       $n$  v_ready boolean:=false;
  v_approval public.evaluation_cycle_approvals_v1%rowtype;
begin$n$),
      ('public.dawaa_delivery_financial_preview_v1(uuid,text)',
       $o$  select m.multiplier_pct into v_eval_pct
  from public.staff_evaluation_incentive_multipliers m
  where m.staff_id=p_staff_id and m.month_cycle=p_month_cycle
  order by m.updated_at desc limit 1;
  if v_eval_pct is null then$o$,
       $n$  select m.multiplier_pct into v_eval_pct
  from public.staff_evaluation_incentive_multipliers m
  where m.staff_id=p_staff_id and m.month_cycle=p_month_cycle
  order by m.updated_at desc limit 1;
  select * into v_approval from public.evaluation_cycle_approvals_v1 a
  where a.staff_id=p_staff_id and a.month_cycle=p_month_cycle;
  if v_approval.id is not null then
    v_monthly_incentive:=round(coalesce(v_approval.performance_egp,0),2);
    v_warnings:=v_warnings||jsonb_build_array(jsonb_build_object('code','delivery_incentive_owner_approved',
      'label','حافز التقييم معتمد بالمبلغ من الإدارة','monthly',v_approval.performance_egp,'quarterly',v_approval.bonus_egp,
      'approved_by',v_approval.approved_by_name,'approved_at',v_approval.approved_at));
  elsif v_eval_pct is null then$n$),
      ('public.dawaa_delivery_financial_preview_v1(uuid,text)',
       $o$    'quarterly_incentive_status','not_wired_until_quarterly_evaluation_source_is_defined',$o$,
       $n$    'quarterly_incentive_status','not_wired_until_quarterly_evaluation_source_is_defined',
    'owner_evaluation_approval',case when v_approval.id is null then null else jsonb_build_object(
      'id',v_approval.id,'monthly_egp',v_approval.performance_egp,'quarterly_egp',v_approval.bonus_egp,
      'approved_by_name',v_approval.approved_by_name,'approved_at',v_approval.approved_at) end,$n$),
      ('public.dawaa_delivery_financial_preview_v2(uuid,text)',
       $o$  v_gross:=coalesce((j->'earnings_preview'->>'gross_before_manual_adjustments')::numeric,0)+v_quarter_amount;$o$,
       $n$  if j->'owner_evaluation_approval' is not null and jsonb_typeof(j->'owner_evaluation_approval')='object' then
    v_quarter_amount:=round(coalesce((j->'owner_evaluation_approval'->>'quarterly_egp')::numeric,0),2);
    select coalesce(jsonb_agg(b),'[]'::jsonb) into v_blockers
    from jsonb_array_elements(v_blockers) b where b->>'code'<>'delivery_quarterly_evaluation_missing';
  end if;
  v_gross:=coalesce((j->'earnings_preview'->>'gross_before_manual_adjustments')::numeric,0)+v_quarter_amount;$n$)
    ) t(fn, old_text, new_text)
  loop
    v_def := pg_get_functiondef(v_job.fn::regprocedure);
    if (length(v_def) - length(replace(v_def, v_job.old_text, ''))) / length(v_job.old_text) <> 1 then
      raise exception 'delivery approval migration: anchor not found exactly once in %: %', v_job.fn, left(v_job.old_text, 80);
    end if;
    execute replace(v_def, v_job.old_text, v_job.new_text);
  end loop;
end;
$migration$;
