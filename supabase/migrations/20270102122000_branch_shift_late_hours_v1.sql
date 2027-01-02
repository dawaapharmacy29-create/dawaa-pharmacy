-- The branches' own closing windows (owner, 2027-01-02): شكري night 8:00-9:30, morning 17:00-19:00, evening 2:00-4:00;
-- الشامي night 8:00-9:00, morning 16:00-18:00, evening 0:00-2:00. A shift is missing, and the page chimes, only once
-- its window has ended. branch_shift_closes_v1 keeps the usual hour, which picks the shift being handed over.
create or replace function public.branch_shift_late_v1(p_branch text)
returns table(shift_type text, late_hour numeric) language sql immutable set search_path to 'public', 'pg_catalog'
as $function$
  select v.shift_type, case p_branch when 'فرع شكري' then v.shokry else v.shami end
  from (values ('ليلي', 9.5, 9.0), ('صباحي', 19.0, 18.0), ('مسائي', 28.0, 26.0)) v(shift_type, shokry, shami);
$function$;
revoke all on function public.branch_shift_late_v1(text) from public, anon, authenticated;

do $migration$
declare
  v_def text := pg_get_functiondef('public.get_branch_shift_page_v1(text)'::regprocedure);
  v_pair text[];
begin
  foreach v_pair slice 1 in array array[
    ['    ''missing'', (select',
     '    ''late'', (select jsonb_object_agg(l.shift_type, l.late_hour) from public.branch_shift_late_v1(v_branch) l),' || chr(10) || '    ''missing'', (select'],
    ['cross join public.branch_shift_closes_v1(v_branch) c',
     'cross join public.branch_shift_closes_v1(v_branch) c join public.branch_shift_late_v1(v_branch) l on l.shift_type = c.shift_type'],
    ['where x.close_at + interval ''1 hour'' <= now()',
     'where (d.day::timestamp + l.late_hour * interval ''1 hour'') at time zone ''Africa/Cairo'' <= now()']
  ] loop
    if (length(v_def) - length(replace(v_def, v_pair[1], ''))) <> length(v_pair[1]) then
      raise exception 'get_branch_shift_page_v1 changed: %', v_pair[1];
    end if;
    v_def := replace(v_def, v_pair[1], v_pair[2]);
  end loop;
  execute v_def;
end;
$migration$;
