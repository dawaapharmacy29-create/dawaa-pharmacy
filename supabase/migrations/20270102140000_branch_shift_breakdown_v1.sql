-- «آخر الشيفتات» shows each shift's total and what it is made of (owner, 2027-01-02), so the page needs every payment.
do $migration$
declare
  v_def text := pg_get_functiondef('public.get_branch_shift_page_v1(text)'::regprocedure);
  v_old text := 'h.total_expenses, h.cash_sales,';
begin
  if (length(v_def) - length(replace(v_def, v_old, ''))) <> length(v_old) then
    raise exception 'get_branch_shift_page_v1 changed';
  end if;
  execute replace(v_def, v_old, v_old || ' h.visa_sales, h.insta_sales, h.vodafone_sales, h.other_sales,');
end;
$migration$;
