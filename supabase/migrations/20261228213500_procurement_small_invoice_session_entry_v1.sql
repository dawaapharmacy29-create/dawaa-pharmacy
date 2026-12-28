-- Dawaa staff sessions are verified inside the RPC. Like list_procurement_daily_returns_v1,
-- the gateway must be able to reach this one report; table and helper privileges stay private.
-- Refuse to install if the canonical reader is absent or a sessionless request could read.
do $check$
begin
  if not exists (
    select 1 from pg_proc
    where oid = 'public.list_procurement_small_invoices_v1(date,date,text,numeric,integer,integer)'::regprocedure
      and prosecdef and provolatile = 's'
      and position('perform public.procurement_reader_v1();' in lower(prosrc)) > 0
  ) then
    raise exception 'Missing procurement access check';
  end if;
  begin
    perform public.list_procurement_small_invoices_v1(current_date,current_date,null,null,0,1);
    raise exception 'Sessionless procurement read must be rejected';
  exception when insufficient_privilege then
    if sqlerrm <> 'not_authorized' then raise; end if;
  end;
end;
$check$;

grant execute on function public.list_procurement_small_invoices_v1(date,date,text,numeric,integer,integer) to anon;
