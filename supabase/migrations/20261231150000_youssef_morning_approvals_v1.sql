-- Owner-only review. No task, staff recipient, payroll entry or order is created.
create table if not exists youssef_private.morning_rows_v1 (
  one boolean primary key default true check (one),
  upload_id uuid not null,
  stock_day date not null,
  sales_to jsonb not null,
  rows jsonb not null,
  made_at timestamptz not null default now()
);
create table if not exists youssef_private.morning_decisions_v1 (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.staff_accounts(id),
  key text not null check (length(key) between 3 and 400),
  decision text not null check (decision in ('mine','skip')),
  title text not null check (length(title) between 2 and 300),
  details text not null check (length(details)<=1800),
  lines jsonb not null check (jsonb_typeof(lines)='array' and jsonb_array_length(lines)<=20),
  stock_day date,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  undone_at timestamptz
);
create index if not exists morning_decisions_v1_recent on youssef_private.morning_decisions_v1(account_id,expires_at) where undone_at is null;
alter table youssef_private.morning_rows_v1 enable row level security;
alter table youssef_private.morning_decisions_v1 enable row level security;
revoke all on youssef_private.morning_rows_v1, youssef_private.morning_decisions_v1 from public, anon, authenticated, service_role;

-- A whole unit is movable only after the other branch's month is covered. Round for display only.
create or replace function youssef_private.morning_stock(p_refresh boolean default false)
returns youssef_private.morning_rows_v1 language plpgsql set search_path = ''
as $$
declare
  v_upload uuid;
  v_day date;
  v_row youssef_private.morning_rows_v1%rowtype;
begin
  perform pg_advisory_xact_lock(hashtext('youssef/morning/stock/v1'));
  select u.id, u.snapshot_day into v_upload, v_day from public.inventory_stock_uploads u
  where u.status = 'ready' and u.kind = 'batches' order by u.snapshot_day desc, u.created_at desc limit 1;
  if v_upload is null then return null; end if;
  select * into v_row from youssef_private.morning_rows_v1 m where m.one and m.upload_id = v_upload and m.made_at > now() - interval '30 minutes';
  if found and not p_refresh then return v_row; end if;
  with sales as materialized (
    select x.branch, x.code, max(x.name) as name, count(distinct x.day) filter (where x.day <= v_day and x.qty > 0) as days,
      coalesce(sum(x.qty) filter (where x.day <= v_day), 0) as qty, max(x.day) filter (where x.qty > 0) as last_sale
    from public.inventory_sales_daily x
    where x.day > v_day - 30 and x.day <= greatest(v_day,(now() at time zone 'Africa/Cairo')::date) and x.branch in ('فرع شكري', 'فرع الشامي') group by x.branch, x.code
  ), stock as materialized (
    select b.branch, b.product_code as code, sum(b.qty) as qty from public.inventory_stock_batches b
    where b.upload_id = v_upload and (b.expiry is null or b.expiry >= date_trunc('month',v_day)::date) and b.store_kind in ('main', 'doctor') and b.branch in ('فرع شكري', 'فرع الشامي')
    group by b.branch, b.product_code
  ), bought as materialized (
    -- اتشرى أو اتحوّل يوم الملف أو بعده: ممكن يكون وصل، فمابنقولش إنه ناقص.
    select distinct i.branch, l.code from public.purchase_review_invoices i
    cross join lateral (select p.code from public.purchase_review_invoice_lines p where p.store = i.store and p.serial = i.serial and p.qty > 0 offset 0) l
    where i.invoice_day between v_day and greatest(v_day,(now() at time zone 'Africa/Cairo')::date)
  )
  select coalesce(jsonb_agg(jsonb_build_object('branch', s.branch, 'code', s.code, 'name', btrim(s.name), 'days', s.days,
    'qty', s.qty, 'branch_qty', coalesce(k.qty,0), 'last_sale', s.last_sale, 'other_qty', greatest(coalesce(o.qty, 0), 0),
    'other_sold', greatest(coalesce(os.qty, 0), 0),
    'cap', case when s.branch in (select distinct case when x.branch = 'فرع شكري' then 'فرع الشامي' else 'فرع شكري' end from sales x where x.days>0) then
       greatest(0, least(ceil(s.qty), floor(coalesce(o.qty,0) - greatest(coalesce(os.qty,0),0)))) else 0 end) order by s.days desc, s.qty desc, s.code), '[]'::jsonb)
  into v_row.rows
  from sales s
  left join stock k on k.branch = s.branch and k.code = s.code
  left join stock o on o.branch <> s.branch and o.code = s.code
  left join sales os on os.branch <> s.branch and os.code = s.code
  where s.days >= 5 and s.qty > 0 and s.last_sale <= v_day and coalesce(k.qty, 0) <= 0 and s.name !~ 'ملغ[ىي]'
    and not exists (select 1 from bought b where b.branch = s.branch and b.code = s.code);
  v_row.one := true;
  v_row.upload_id := v_upload;
  v_row.stock_day := v_day;
  v_row.made_at := now();
  select coalesce(jsonb_object_agg(d.branch, d.last_day), '{}'::jsonb) into v_row.sales_to from (
    select x.branch, max(x.day) as last_day from public.inventory_sales_daily x
    where x.day > v_day - 30 and x.day <= greatest(v_day,(now() at time zone 'Africa/Cairo')::date) and x.branch in ('فرع شكري', 'فرع الشامي') group by x.branch) d;
  insert into youssef_private.morning_rows_v1 as m select v_row.*
  on conflict (one) do update set upload_id = excluded.upload_id, stock_day = excluded.stock_day, sales_to = excluded.sales_to,
    rows = excluded.rows, made_at = excluded.made_at;
  return v_row;
end $$;


-- A single visibility rule for the owner's list, decision checks and morning count.
create or replace function youssef_private.morning_visible(p_owner uuid, p_rows jsonb)
returns setof jsonb language sql stable set search_path = ''
as $$
  select r from jsonb_array_elements(p_rows) r
  where not exists (
    select 1 from youssef_private.morning_decisions_v1 d
    cross join lateral jsonb_array_elements(d.lines) l
    where d.account_id=p_owner and d.undone_at is null and d.expires_at>now()
      and l->>'code'=(r->>'branch')||'|'||(r->>'code')
  )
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
    select w.code, sum(b.qty) as qty from wanted w
    join public.inventory_stock_batches b on b.branch=split_part(w.code,'|',1)
      and b.product_code=split_part(w.code,'|',2) and b.upload_id=v_row.upload_id
      and b.store_kind in ('main','doctor') and (b.expiry is null or b.expiry>=date_trunc('month',v_row.stock_day)::date)
    group by w.code
  )
  select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'key',d.key,'decision',d.decision,
    'title',d.title,'details',d.details,'stock_day',d.stock_day,'created_at',d.created_at,'expires_at',d.expires_at,
    'lines',(select coalesce(jsonb_agg(l || jsonb_build_object('current_qty',
       case when d.decision='mine' and d.stock_day<v_row.stock_day then coalesce(a.qty,0) end) order by pos),'[]'::jsonb)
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
    'history',v_recent);
end $$;
-- Allow only personal decisions. For stock, recheck a fresh snapshot and every quantity under lock.
create or replace function public.youssef_morning_mark_v1(
  p_key text, p_action text, p_title text, p_details text, p_upload uuid, p_lines jsonb
) returns uuid language plpgsql security definer set search_path=''
as $$
declare
  v_me uuid := public.youssef_actor_v1();
  v_row youssef_private.morning_rows_v1%rowtype;
  v_lines jsonb := '[]'::jsonb;
  v_id uuid;
  v_day date := (now() at time zone 'Africa/Cairo')::date;
begin
  if p_action is null or p_action not in ('mine','skip') or coalesce(btrim(p_key),'')=''
    or coalesce(length(btrim(p_title)),0)<2 or jsonb_typeof(p_lines) is distinct from 'array' then
    raise exception 'القرار ده مش متاح. اختار حفظ شخصي أو تأجيل.' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('youssef/morning/'||v_me::text));
  if p_key like 'review:%' then
    if jsonb_array_length(p_lines)<>0 or exists(select 1 from youssef_private.morning_decisions_v1
         where account_id=v_me and key=p_key and undone_at is null and expires_at>now()) then
      raise exception 'الملاحظة اتغيرت أو متسجلة. حدّث القائمة.' using errcode='22023';
    end if;
  else
    if jsonb_array_length(p_lines) not between 1 and 20 then
      raise exception 'راجع اختيار الأصناف.' using errcode='22023';
    end if;
    v_row:=youssef_private.morning_stock(true);
    if v_row.upload_id is null or p_upload is distinct from v_row.upload_id
       or v_row.stock_day not between v_day-2 and v_day then
      raise exception 'ملف الرصيد قديم أو اتغيّر. حدّث الرصيد والقائمة الأول.' using errcode='22023';
    end if;
    select coalesce(jsonb_agg(jsonb_build_object('code',l->>'code','name',r->>'name','qty',l->'qty',
      'sales',r->'qty','days',r->'days','other_qty',r->'other_qty','other_sold',r->'other_sold',
      'last_sale',r->'last_sale','baseline',r->'branch_qty') order by pos),'[]'::jsonb)
    into v_lines
    from jsonb_array_elements(p_lines) with ordinality ls(l,pos)
    join youssef_private.morning_visible(v_me,v_row.rows) r on l->>'code'=(r->>'branch')||'|'||(r->>'code')
    where (p_key='move:'||(r->>'branch') and (r->>'cap')::numeric>=1
      and jsonb_typeof(l->'qty')='number' and (l->>'qty')::numeric between 1 and (r->>'cap')::numeric
      and trunc((l->>'qty')::numeric)=(l->>'qty')::numeric)
       or (p_key='buy:'||(r->>'branch') and (r->>'cap')::numeric=0 and l->>'qty' is null);
    if jsonb_array_length(v_lines)<>jsonb_array_length(p_lines)
       or (select count(distinct t->>'code') from jsonb_array_elements(v_lines) t)<>jsonb_array_length(p_lines) then
      raise exception 'راجع الكميات أو حدّث القائمة. الرصيد أو القرار اتغيّر.' using errcode='22023';
    end if;
  end if;
  insert into youssef_private.morning_decisions_v1(account_id,key,decision,title,details,lines,stock_day,expires_at)
  values (v_me,p_key,p_action,btrim(p_title),coalesce(p_details,''),v_lines,v_row.stock_day,
    now()+case when p_action='skip' then interval '7 days' else interval '14 days' end)
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.youssef_morning_undo_v1(p_id uuid)
returns void language plpgsql security definer set search_path=''
as $$
declare v_me uuid := public.youssef_actor_v1();
begin
  update youssef_private.morning_decisions_v1 set undone_at=now()
    where id=p_id and account_id=v_me and undone_at is null and expires_at>now();
  if not found then raise exception 'القرار مش موجود أو انتهت مهلته.' using errcode='22023'; end if;
end $$;

-- The existing private morning digest can only see remaining counts for the pinned owner.
create or replace function public.youssef_morning_note_v1()
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
  v_owner uuid;
  v_row youssef_private.morning_rows_v1%rowtype;
begin
  select a.id into v_owner from youssef_private.ai_switch_v1 pin
    join public.staff_accounts a on a.id=pin.owner_id where a.active and a.can_login and lower(btrim(a.role))='general_manager';
  if v_owner is null then return null; end if;
  v_row:=youssef_private.morning_stock();
  if v_row.stock_day is null or v_row.stock_day not between (now() at time zone 'Africa/Cairo')::date-2 and (now() at time zone 'Africa/Cairo')::date then return null; end if;
  return (select jsonb_build_object('stock_day',v_row.stock_day,'out',count(*),
    'move',count(*) filter(where (r->>'cap')::numeric>=1))
    from youssef_private.morning_visible(v_owner,v_row.rows) r);
end $$;

revoke all on function youssef_private.morning_stock(boolean), youssef_private.morning_visible(uuid,jsonb) from public,anon,authenticated,service_role;
revoke all on function public.youssef_morning_v1(),public.youssef_morning_mark_v1(text,text,text,text,uuid,jsonb),
  public.youssef_morning_undo_v1(uuid),public.youssef_morning_note_v1() from public,anon,authenticated,service_role;
grant execute on function public.youssef_morning_v1(),public.youssef_morning_mark_v1(text,text,text,text,uuid,jsonb),
  public.youssef_morning_undo_v1(uuid) to anon,authenticated;
grant execute on function public.youssef_morning_note_v1() to service_role;

-- pg_cron runs on UTC. Only the 01:20 Cairo window runs the calculation, including DST.
do $job$
begin
  if exists(select 1 from pg_extension where extname='pg_cron') then
    perform cron.schedule('youssef-morning-stock-v1','20 22,23 * * *',
      $night$do $run$ begin
        if extract(hour from now() at time zone 'Africa/Cairo')=1 then
          perform youssef_private.morning_stock(true);
        end if;
      end $run$;$night$);
  end if;
end $job$;
notify pgrst,'reload schema';
