-- «بصمات د وائل» lists the active staff and whoever has attendance in the cycle. Someone who left before the cycle
-- but still owes an advance, the savings circle or a debt (20261201210000) has neither, so their deduction never
-- reached the payroll sheet. Staff with a manual payroll entry on the cycle are now listed too.

do $migration$
declare
  v_fn constant text := 'public.get_dr_wael_fingerprints_v1(text)';
  v_def text := pg_get_functiondef(v_fn::regprocedure);
  v_old constant text := $o$      ), false) and a.staff_id is not null
  ) x;$o$;
  v_new constant text := $n$      ), false) and a.staff_id is not null
    union
    select m.staff_id from public.staff_payroll_manual_entries_v1 m
    where m.month_cycle = v_cycle and m.staff_id is not null
  ) x;$n$;
begin
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'dr wael staff migration: anchor not found exactly once';
  end if;
  execute replace(v_def, v_old, v_new);
end;
$migration$;
