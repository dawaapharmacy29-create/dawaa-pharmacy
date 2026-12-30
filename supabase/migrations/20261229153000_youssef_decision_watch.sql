-- The manager approves a comparison point, never an automatic order or payment.
-- The existing manager-only, account-scoped items list returns the new nullable field.
begin;
alter table public.youssef_items_v1 add column if not exists decision_watch jsonb;

-- A stale client can still edit the text, but cannot move the baseline to another scope.
create or replace function public.youssef_watch_guard_v1()
returns trigger language plpgsql set search_path = pg_catalog as $$
begin
  if old.decision_watch is not null and
    (new.kind, new.branch, new.due_on, new.decision_watch) is distinct from
    (old.kind, old.branch, old.due_on, old.decision_watch) then
    raise exception 'نطاق المتابعة ثابت. اقفل القرار القديم وابدأ متابعة جديدة.' using errcode='22023';
  end if;
  return new;
end $$;
revoke all on function public.youssef_watch_guard_v1() from public, anon, authenticated;
drop trigger if exists youssef_watch_guard on public.youssef_items_v1;
create trigger youssef_watch_guard before update of kind, branch, due_on, decision_watch
on public.youssef_items_v1 for each row execute function public.youssef_watch_guard_v1();

create unique index if not exists youssef_open_watch_v1
  on public.youssef_items_v1 (account_id, (decision_watch->>'metric'), (coalesce(branch,'')))
  where decision_watch is not null and status in ('open','doing');

create or replace function public.youssef_decision_start_v1(
  p_id uuid, p_title text, p_details text, p_owner_name text, p_branch text, p_thread_id uuid,
  p_day date, p_metric text, p_baseline numeric
) returns void language plpgsql security definer set search_path = pg_catalog
as $$
declare
  actor uuid := public.youssef_actor_v1();
  due date;
  watch jsonb;
begin
  if p_day is distinct from (now() at time zone 'Africa/Cairo')::date then
    raise exception 'المراجعة قديمة. اطلب مراجعة النهارده الأول.' using errcode='22023';
  end if;
  if p_metric is null or p_metric not in ('sales7','gap7','overdue','expired','near60','uncoded')
     or p_baseline is null or p_baseline <= 0 or p_baseline > 1000000000000
     or p_baseline <> round(p_baseline,2) or (p_metric='uncoded' and p_baseline > 100)
     or (p_branch is null and p_metric not in ('expired','near60'))
     or (p_branch is not null and p_branch not in ('فرع شكري','فرع الشامي')) then
    raise exception 'راجع المؤشر والفرع ورقم البداية.' using errcode='22023';
  end if;
  if p_thread_id is not null and not exists (
    select 1 from public.youssef_threads_v1 t where t.id=p_thread_id and t.account_id=actor
  ) then raise exception 'المحادثة مش موجودة' using errcode='P0002'; end if;
  -- Leave out the approval day for sales. Compare the first full seven days or a later full week.
  due := p_day + case when p_metric in ('sales7','gap7') then 8 when p_metric='uncoded' then 2 else 1 end;
  watch := jsonb_build_object('metric',p_metric,'baseline',p_baseline,'day',p_day);
  insert into public.youssef_items_v1
    (id,account_id,kind,title,details,owner_name,branch,due_on,thread_id,decision_watch)
  values (p_id,actor,'decision',btrim(p_title),btrim(coalesce(p_details,'')),
    btrim(coalesce(p_owner_name,'')),p_branch,due,p_thread_id,watch)
  on conflict do nothing;
  if not found and not exists (
    select 1 from public.youssef_items_v1 i where i.id=p_id and i.account_id=actor and
    i.status in ('open','doing') and i.decision_watch=watch and i.branch is not distinct from p_branch
    and i.title=btrim(p_title) and i.details=btrim(coalesce(p_details,'')) and i.owner_name=btrim(coalesce(p_owner_name,''))
    and i.thread_id is not distinct from p_thread_id
  ) then
    raise exception 'راجع المتابعة المفتوحة في المهام والقرارات قبل بدء متابعة جديدة.' using errcode='23505';
  end if;
end $$;
revoke all on function public.youssef_decision_start_v1(uuid,text,text,text,text,uuid,date,text,numeric) from public;
grant execute on function public.youssef_decision_start_v1(uuid,text,text,text,text,uuid,date,text,numeric) to anon, authenticated;
notify pgrst,'reload schema';
commit;
