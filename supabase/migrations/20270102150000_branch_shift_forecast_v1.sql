-- The page forecasts the cycle from the days already closed (owner, 2027-01-02), so follow-ups come day by day with
-- the time they were last uploaded: a day counts once its figures were uploaded after it ended.
do $migration$
declare
  v_def text := pg_get_functiondef('public.get_branch_shift_page_v1(text)'::regprocedure);
  v_old text := '''last_day'', max(l.request_day))';
begin
  if (length(v_def) - length(replace(v_def, v_old, ''))) <> length(v_old) then
    raise exception 'get_branch_shift_page_v1 changed';
  end if;
  execute replace(v_def, v_old, '''last_day'', max(l.request_day), ''updated_at'', max(l.created_at),
                      ''days'', (select coalesce(jsonb_agg(jsonb_build_object(''day'', d.day, ''count'', d.n) order by d.day), ''[]'')
                                 from (select f.request_day as day, count(*) as n from public.doctor_followup_request_log_v1 f
                                        where f.branch = v_branch and f.request_day between v_start and v_end group by 1) d))');
end;
$migration$;
