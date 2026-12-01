-- Delivery overtime is paid at ×1.5 (owner's decision, 1/12/2026). The approval screens never store a multiplier, so
-- every approved delivery overtime had no multiplier and blocked the delivery payroll as "unresolved overtime".
--
-- A multiplier written on the approval (snapshot.multiplier, or ×1 / ×2 / «معامل» in the note) still wins. When there
-- is none and the employee is delivery staff (the same eligibility the delivery classification uses: the staff
-- override, otherwise the delivery role/type), the multiplier is 1.5. Non-delivery staff are unchanged.

create or replace function public.dawaa_overtime_multiplier_from_approval_v1(p_approval_id uuid)
returns numeric
language sql
stable security definer
set search_path to 'public', 'pg_catalog'
as $function$
  select coalesce(
    public.dawaa_overtime_multiplier_from_approval_v1(o.decision_evidence_snapshot, o.decision_note),
    case when coalesce(
      (select ov.payroll_eligible
         from public.delivery_payroll_staff_overrides ov
        where ov.staff_id = o.staff_id
          and ov.payroll_eligible is not null
          and ov.effective_from <= o.attendance_date
          and (ov.effective_to is null or ov.effective_to >= o.attendance_date)
        order by ov.effective_from desc, ov.created_at desc
        limit 1),
      lower(trim(coalesce(s.role, ''))) in ('delivery', 'توصيل', 'مندوب', 'مندوب توصيل')
        or lower(trim(coalesce(s.type, ''))) in ('delivery', 'توصيل')
    ) then 1.5::numeric end)
  from public.staff_overtime_approvals o
  left join public.staff s on s.id = o.staff_id
  where o.id = p_approval_id
  limit 1;
$function$;

-- The delivery hours truth only runs for delivery staff, so its default is simply 1.5.
do $migration$
declare
  v_fn constant text := 'public.dawaa_delivery_hours_truth_v1(uuid,text)';
  v_def text := pg_get_functiondef(v_fn::regprocedure);
  v_old constant text := $o$      public.dawaa_overtime_multiplier_from_approval_v1(o.decision_evidence_snapshot,o.decision_note) mult,$o$;
  v_new constant text := $n$      coalesce(public.dawaa_overtime_multiplier_from_approval_v1(o.decision_evidence_snapshot,o.decision_note), 1.5::numeric) mult,$n$;
begin
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'delivery overtime migration: multiplier expression not found exactly once';
  end if;
  execute replace(v_def, v_old, v_new);
end;
$migration$;
