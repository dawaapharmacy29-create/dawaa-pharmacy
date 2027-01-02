-- Extend the private decision record. expires_at suppresses a reminder, never erases the evidence.
alter table youssef_private.morning_decisions_v1
  add column if not exists benchmark jsonb,
  add column if not exists result jsonb,
  add column if not exists checked_at timestamptz,
  add column if not exists lesson text check (length(lesson)<=800);

create index if not exists morning_memory_recent_v1
  on youssef_private.morning_decisions_v1(account_id,created_at desc,id desc)
  where decision='mine' and undone_at is null;
create index if not exists morning_memory_due_v1
  on youssef_private.morning_decisions_v1(created_at)
  where decision='mine' and undone_at is null and (benchmark is not null or stock_day is not null);

-- Coverage, codes and invoice concentration share the same bounded dashboard read.
-- Individual amounts are never returned. The review only uses top-five totals when the
-- day reconciles to the canonical analytics amount and count.
create or replace function youssef_private.decision_days(p_from date,p_to date)
returns table(branch text,day date,n bigint,coded bigint,complete boolean,net numeric,top_five numeric)
language sql stable set search_path='' set timezone='UTC' as $$
  with invoices as (
    select coalesce(nullif(btrim(i.branch_name),''),btrim(i.branch)) as branch,
      coalesce(i.sale_date,i.invoice_date::date) as day,i.created_at,i.net_amount,
      nullif(btrim(i.customer_code),'') is not null as coded
    from public.dawaa_sales_invoices_dashboard_v1 i
    where i.invoice_date>=p_from and i.invoice_date<p_to+1
  ), ranked as (
    select i.*,row_number() over(partition by i.branch,i.day order by i.net_amount desc nulls last) as pos
    from invoices i where i.branch in ('فرع شكري','فرع الشامي') and i.day between p_from and p_to
  )
  select r.branch,r.day,count(*),count(*) filter(where r.coded),
    (max(r.created_at) at time zone 'Africa/Cairo')::date>r.day,
    case when count(r.net_amount)=count(*) then round(sum(r.net_amount),2) end,
    case when count(*)>5 and count(r.net_amount)=count(*) then round(sum(r.net_amount) filter(where r.pos<=5),2) end
  from ranked r group by r.branch,r.day
$$;

create or replace function public.youssef_review_days_v1()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_today date:=(now() at time zone 'Africa/Cairo')::date;
begin
  perform public.youssef_actor_v1();
  return (select coalesce(jsonb_agg(jsonb_build_object('branch',r.branch,'day',r.day,'invoices',r.n,
    'complete',r.complete,'net',r.net,'top',r.top_five)),'[]'::jsonb)
    from youssef_private.decision_days(v_today-14,v_today-1) r);
end $$;

-- One canonical analytics call for both branches, irrespective of the number of decisions.
-- A day also needs evidence of an upload after that day. A missing day invalidates its window.
create or replace function youssef_private.management_weeks(p_first date,p_last date)
returns table(branch text, ending date, evidence jsonb)
language sql stable set search_path='' set timezone='UTC' as $$
  with summaries as materialized (
    select x.branch,x."saleDate" as day,x."netTotal" as net,x."invoicesCount" as invoices
    from jsonb_to_recordset(public.get_sales_analytics_summary_v1(p_first-6,p_last,null,null)->'dailySales')
      x(branch text,"saleDate" date,"netTotal" numeric,"invoicesCount" bigint)
    where x.branch in ('فرع شكري','فرع الشامي') and x."invoicesCount">0 and x."netTotal" is not null
  ), coverage as materialized (
    select * from youssef_private.decision_days(p_first-6,p_last)
  )
  select s.branch, p_first+g.i, jsonb_build_object('end',p_first+g.i,'net',round(sum(s.net),2),
    'invoices',sum(s.invoices),'average',round(sum(s.net)/sum(s.invoices),2),
    'coding',round(100.0*sum(c.coded)/sum(c.n),2))
  from generate_series(0,p_last-p_first) g(i)
  join summaries s on s.day between p_first+g.i-6 and p_first+g.i
  join coverage c on c.branch=s.branch and c.day=s.day and c.n=s.invoices
    and c.complete
  group by s.branch,g.i
  having count(*)=7 and count(distinct s.day)=7
$$;

-- Auth and duplicate/expiry policy stay with the morning workflow. Never trust browser KPI values.
create or replace function public.youssef_track_week_v1(
  p_branch text,p_metric text,p_day date,p_net numeric,p_invoices bigint,p_title text,p_details text
) returns uuid language plpgsql security definer set search_path='' as $$
declare
  v_me uuid:=public.youssef_actor_v1();
  v_today date:=(now() at time zone 'Africa/Cairo')::date;
  v_base jsonb;
  v_id uuid;
begin
  if p_day is distinct from v_today or p_branch is null or p_branch not in ('فرع شكري','فرع الشامي')
    or p_metric is null or p_metric not in ('net','invoices','average','coding') then
    raise exception 'راجع الفرع واليوم والمؤشر.' using errcode='22023';
  end if;
  select evidence into v_base from youssef_private.management_weeks(v_today-1,v_today-1) where branch=p_branch;
  if v_base is null or (v_base->>'net')::numeric is distinct from round(p_net,2)
     or (v_base->>'invoices')::bigint is distinct from p_invoices then
    raise exception 'الأسبوع ناقص أو الأرقام اتغيّرت. راجع الرفع وحدّث القائمة.' using errcode='22023';
  end if;
  v_id:=public.youssef_morning_mark_v1('review:metric:'||p_branch||':'||p_metric,'mine',p_title,p_details,null,'[]'::jsonb);
  update youssef_private.morning_decisions_v1
    set benchmark=v_base||jsonb_build_object('branch',p_branch,'metric',p_metric,'until',v_today+7)
    where id=v_id and account_id=v_me;
  return v_id;
end $$;

-- Shared net quantities for the live view and the background snapshot. Missing branch coverage
-- is unknown, never a fabricated zero. Missing SKU within a covered branch means out of stock.
create or replace function youssef_private.decision_quantities(p_upload uuid,p_day date,p_codes text[])
returns table(code text,qty numeric) language sql stable set search_path='' as $$
  with wanted as (select distinct unnest(p_codes) code),
  covered as (select distinct split_part(w.code,'|',1) branch from wanted w
    where exists (select 1 from public.inventory_stock_batches x
      where x.upload_id=p_upload and x.branch=split_part(w.code,'|',1) and x.store_kind in ('main','doctor')))
  select w.code,coalesce(sum(b.qty),0)
  from wanted w join covered c on c.branch=split_part(w.code,'|',1)
  left join public.inventory_stock_batches b on b.upload_id=p_upload and b.branch=c.branch
    and b.product_code=substr(w.code,length(c.branch)+2) and b.store_kind in ('main','doctor')
    and (b.expiry is null or b.expiry>=date_trunc('month',p_day)::date)
  group by w.code
$$;

create or replace function public.youssef_morning_v1()
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_me uuid := public.youssef_actor_v1();
  v_row youssef_private.morning_rows_v1%rowtype := youssef_private.morning_stock();
  v_recent jsonb;
begin
  -- Read the current net stock in one group for all pending decisions. A positive
  -- batch alone cannot prove an approved quantity came back.
  with recent as materialized (
    select d.* from youssef_private.morning_decisions_v1 d
    where d.account_id=v_me and d.undone_at is null and d.expires_at>now()
    order by d.created_at desc limit 100
  ), wanted as materialized (
    select distinct l->>'code' as code from recent d cross join lateral jsonb_array_elements(d.lines) l
    where d.decision='mine' and d.stock_day<v_row.stock_day
  ), actual as materialized (
    select * from youssef_private.decision_quantities(v_row.upload_id,v_row.stock_day,array(select code from wanted))
  )
  select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'key',d.key,'decision',d.decision,
    'title',d.title,'details',d.details,'stock_day',d.stock_day,'created_at',d.created_at,'expires_at',d.expires_at,
    'lines',(select coalesce(jsonb_agg(l || jsonb_build_object('current_qty',
       case when d.decision='mine' and d.stock_day<v_row.stock_day then a.qty end) order by pos),'[]'::jsonb)
       from jsonb_array_elements(d.lines) with ordinality ls(l,pos)
       left join actual a on a.code=l->>'code')) order by d.created_at desc),'[]'::jsonb)
  into v_recent from recent d;
  return jsonb_build_object('stock_day',v_row.stock_day,'upload_id',v_row.upload_id,'made_at',v_row.made_at,
    'sales_to',coalesce(v_row.sales_to,'{}'::jsonb),
    'rows',coalesce((select jsonb_agg(r order by (r->>'days')::integer desc,(r->>'qty')::numeric desc,r->>'code')
              from youssef_private.morning_visible(v_me,v_row.rows) r),'[]'::jsonb),
    'hidden',coalesce((select jsonb_agg(jsonb_build_object('key',d.key,'codes','[]'::jsonb))
              from youssef_private.morning_decisions_v1 d where d.account_id=v_me and d.key like 'review:%'
                and d.undone_at is null and d.expires_at>now()),'[]'::jsonb),
    'history',v_recent,
    'prior', (select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from (
      select distinct on (d.key) d.id,d.key,d.title,d.details,d.created_at,d.stock_day,d.lines,
        d.benchmark,d.result,d.checked_at,d.lesson
      from youssef_private.morning_decisions_v1 d
      where d.account_id=v_me and d.decision='mine' and d.undone_at is null and d.benchmark is not null
      order by d.key,d.created_at desc,d.id desc limit 8
    ) t));
end $$;
-- Keep one dated result for the exact post-decision week. Refresh corrections for 28 days.
-- Ignore the decision day itself and any old file uploaded afterwards.
create or replace function youssef_private.measure_decisions()
returns void language plpgsql set search_path='' as $$
declare
  v_today date:=(now() at time zone 'Africa/Cairo')::date;
  v_first date;
  v_last date;
  v_upload uuid;
  v_day date;
begin
  if not pg_try_advisory_xact_lock(hashtext('youssef/measure/v1')) then return; end if;
  select min((d.benchmark->>'until')::date), max((d.benchmark->>'until')::date)
    into v_first,v_last from youssef_private.morning_decisions_v1 d
    where d.decision='mine' and d.undone_at is null and d.created_at>=now()-interval '29 days'
      and d.benchmark is not null and (d.benchmark->>'until')::date between v_today-21 and v_today-1;
  if v_first is not null then
    with weeks as materialized (select * from youssef_private.management_weeks(v_first,v_last)),
    changes as (
      select d.id,w.evidence from youssef_private.morning_decisions_v1 d
      left join weeks w on w.branch=d.benchmark->>'branch' and w.ending=(d.benchmark->>'until')::date
      where d.decision='mine' and d.undone_at is null and d.created_at>=now()-interval '29 days'
        and d.benchmark is not null and (d.benchmark->>'until')::date between v_first and v_last
    )
    update youssef_private.morning_decisions_v1 d set result=c.evidence,checked_at=now()
      from changes c where d.id=c.id and d.undone_at is null
        and (d.checked_at is null or d.result is distinct from c.evidence);
  end if;

  select id,snapshot_day into v_upload,v_day from public.inventory_stock_uploads
    where status='ready' and kind='batches' and snapshot_day<=v_today
    order by snapshot_day desc,created_at desc limit 1;
  if v_day is null then return; end if;
  with pending as materialized (
    select d.id,d.lines from youssef_private.morning_decisions_v1 d
    where d.decision='mine' and d.undone_at is null and d.stock_day<v_day
      and d.created_at>=now()-interval '29 days'
      and v_day between (d.created_at at time zone 'Africa/Cairo')::date+1
                    and (d.created_at at time zone 'Africa/Cairo')::date+14
      and (d.result is null or (d.result->>'end')::date<=v_day)
  ), actual as materialized (
    select * from youssef_private.decision_quantities(v_upload,v_day,
      array(select l->>'code' from pending p cross join lateral jsonb_array_elements(p.lines) l))
  ), changes as (
    select p.id,jsonb_build_object('end',v_day,'stock',jsonb_object_agg(a.code,a.qty)) as evidence
    from pending p cross join lateral jsonb_array_elements(p.lines) l
    join actual a on a.code=l->>'code' group by p.id,p.lines
    having count(*)=jsonb_array_length(p.lines)
  )
  update youssef_private.morning_decisions_v1 d set result=c.evidence,checked_at=now()
    from changes c where d.id=c.id and d.undone_at is null and d.result is distinct from c.evidence;
end $$;

-- Owner-scoped keyset pagination and literal search. Skip/undo never count as decisions.
create or replace function public.youssef_decision_memory_v1(
  p_branch text default null,p_query text default '',p_before uuid default null
) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  v_me uuid:=public.youssef_actor_v1();
  v_time timestamptz;
  v_search text:=lower(btrim(coalesce(p_query,'')));
begin
  if (p_branch is not null and p_branch not in ('فرع شكري','فرع الشامي')) or length(v_search)>100 then
    raise exception 'راجع البحث والفرع.' using errcode='22023';
  end if;
  if p_before is not null then
    select d.created_at into strict v_time from youssef_private.morning_decisions_v1 d
      where d.account_id=v_me and d.id=p_before;
  end if;
  return (select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc,t.id desc),'[]'::jsonb)
    from (
      select d.id,d.key,d.title,d.details,d.created_at,d.stock_day,d.lines,d.benchmark,d.result,d.checked_at,d.lesson
      from youssef_private.morning_decisions_v1 d
      where d.account_id=v_me and d.decision='mine' and d.undone_at is null
        and (p_before is null or (d.created_at,d.id)<(v_time,p_before))
        and (p_branch is null or case when d.stock_day is not null then split_part(d.key,':',2)
              else split_part(d.key,':',3) end = p_branch)
        and (v_search='' or strpos(lower(concat_ws(' ',d.title,d.details,d.lesson)),v_search)>0 or
          exists(select 1 from jsonb_array_elements(d.lines) l where
            strpos(lower(concat_ws(' ',l->>'code',l->>'name')),v_search)>0))
      order by d.created_at desc,d.id desc limit 21
    ) t);
end $$;

create or replace function public.youssef_decision_lesson_v1(p_id uuid,p_lesson text)
returns void language plpgsql security definer set search_path='' as $$
declare v_me uuid:=public.youssef_actor_v1();
begin
  update youssef_private.morning_decisions_v1 set lesson=nullif(btrim(p_lesson),'')
    where id=p_id and account_id=v_me and decision='mine' and undone_at is null;
  if not found then raise exception 'حدّث سجل القرارات.' using errcode='22023'; end if;
end $$;

revoke all on function youssef_private.decision_days(date,date),public.youssef_review_days_v1() from public,anon,authenticated,service_role;
grant execute on function public.youssef_review_days_v1() to anon,authenticated;
revoke all on function youssef_private.management_weeks(date,date),youssef_private.decision_quantities(uuid,date,text[]),
  youssef_private.measure_decisions() from public,anon,authenticated,service_role;
revoke all on function public.youssef_track_week_v1(text,text,date,numeric,bigint,text,text),
  public.youssef_decision_memory_v1(text,text,uuid),public.youssef_decision_lesson_v1(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.youssef_track_week_v1(text,text,date,numeric,bigint,text,text),
  public.youssef_decision_memory_v1(text,text,uuid),public.youssef_decision_lesson_v1(uuid,text) to anon,authenticated;
do $job$
begin
  if exists(select 1 from pg_extension where extname='pg_cron') then
    perform cron.schedule('youssef-decision-results-v1','37 */3 * * *',
      'select youssef_private.measure_decisions();');
  end if;
end $job$;
notify pgrst,'reload schema';
