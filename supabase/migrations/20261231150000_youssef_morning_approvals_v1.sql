-- «اعتماد الصبح»: يوسف بيجهّز النواقص والتحويلات، والمالك يعتمد أو يعدّل أو يرفض. مفيش حاجة بتروح لموظف من غير قرار هنا.
create table if not exists youssef_private.morning_rows_v1 (
  one boolean primary key default true check (one),
  upload_id uuid not null,
  stock_day date not null,
  sales_to jsonb not null,
  rows jsonb not null,
  made_at timestamptz not null default now()
);
create table if not exists youssef_private.morning_decisions_v1 (
  id bigint generated always as identity primary key,
  account_id uuid not null references public.staff_accounts(id),
  key text not null check (length(key) between 3 and 400),
  decision text not null check (decision in ('sent', 'mine', 'skip')),
  -- «الفرع|كود الصنف». فاضية لو البند مش عن أصناف.
  codes text[] not null default '{}' check (cardinality(codes) <= 200),
  item_id uuid unique references public.youssef_items_v1(id) on delete cascade,
  stock_day date,
  created_at timestamptz not null default now()
);
create index if not exists morning_decisions_v1_recent on youssef_private.morning_decisions_v1 (account_id, created_at desc);
alter table youssef_private.morning_rows_v1 enable row level security;
alter table youssef_private.morning_decisions_v1 enable row level security;
revoke all on youssef_private.morning_rows_v1, youssef_private.morning_decisions_v1 from public, anon, authenticated, service_role;

-- صنف بيتباع بانتظام ورصيده صفر في فرع. بيتحسب مرة لكل ملف رصيد، وبيتجدد كل نص ساعة عشان المشتريات الجديدة.
create or replace function youssef_private.morning_stock()
returns youssef_private.morning_rows_v1 language plpgsql set search_path = ''
as $$
declare
  v_upload uuid;
  v_day date;
  v_row youssef_private.morning_rows_v1%rowtype;
begin
  select u.id, u.snapshot_day into v_upload, v_day from public.inventory_stock_uploads u
  where u.status = 'ready' and u.kind = 'batches' order by u.snapshot_day desc, u.created_at desc limit 1;
  if v_upload is null then return null; end if;
  select * into v_row from youssef_private.morning_rows_v1 m where m.one and m.upload_id = v_upload and m.made_at > now() - interval '30 minutes';
  if found then return v_row; end if;
  with sales as materialized (
    select x.branch, x.code, max(x.name) as name, count(distinct x.day) filter (where x.day <= v_day and x.qty > 0) as days,
      coalesce(sum(x.qty) filter (where x.day <= v_day), 0) as qty, max(x.day) filter (where x.qty > 0) as last_sale
    from public.inventory_sales_daily x
    where x.day > v_day - 30 and x.branch in ('فرع شكري', 'فرع الشامي') group by x.branch, x.code
  ), stock as materialized (
    select b.branch, b.product_code as code, sum(b.qty) as qty from public.inventory_stock_batches b
    where b.upload_id = v_upload and b.store_kind in ('main', 'doctor') and b.branch in ('فرع شكري', 'فرع الشامي')
    group by b.branch, b.product_code
  ), bought as materialized (
    -- اتشرى أو اتحوّل يوم الملف أو بعده: ممكن يكون وصل، فمابنقولش إنه ناقص.
    select distinct i.branch, l.code from public.purchase_review_invoices i
    cross join lateral (select p.code from public.purchase_review_invoice_lines p where p.store = i.store and p.serial = i.serial and p.qty > 0 offset 0) l
    where i.invoice_day >= v_day
  )
  select coalesce(jsonb_agg(jsonb_build_object('branch', s.branch, 'code', s.code, 'name', btrim(s.name), 'days', s.days,
    'qty', round(s.qty, 1), 'last_sale', s.last_sale, 'other_qty', round(greatest(coalesce(o.qty, 0), 0), 1),
    'other_sold', round(greatest(coalesce(os.qty, 0), 0), 1)) order by s.days desc, s.qty desc, s.code), '[]'::jsonb)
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
    where x.day > v_day - 30 and x.branch in ('فرع شكري', 'فرع الشامي') group by x.branch) d;
  insert into youssef_private.morning_rows_v1 as m select v_row.*
  on conflict (one) do update set upload_id = excluded.upload_id, stock_day = excluded.stock_day, sales_to = excluded.sales_to,
    rows = excluded.rows, made_at = excluded.made_at;
  return v_row;
end $$;

create or replace function public.youssef_morning_v1()
returns jsonb language plpgsql security definer set search_path = public, pg_catalog
as $$
declare
  v_me uuid := public.youssef_actor_v1();
  v_row youssef_private.morning_rows_v1%rowtype := youssef_private.morning_stock();
begin
  return jsonb_build_object('stock_day', v_row.stock_day, 'sales_to', coalesce(v_row.sales_to, '{}'::jsonb), 'rows', coalesce(v_row.rows, '[]'::jsonb),
    -- المرفوض بيختفي أسبوع، والمعتمد لحد ما مهمته تتقفل ويومين بعدها. لو الرصيد لسه صفر بيظهر تاني.
    'hidden', coalesce((select jsonb_agg(jsonb_build_object('key', d.key, 'codes', d.codes))
      from youssef_private.morning_decisions_v1 d left join public.youssef_items_v1 i on i.id = d.item_id
      where d.account_id = v_me and case when d.decision = 'skip' then d.created_at > now() - interval '7 days'
        else i.status in ('open', 'doing') or i.updated_at > now() - interval '2 days' end), '[]'::jsonb),
    -- التأكد من الأرقام: الأصناف اللي اتعتمدت، ورصيدها في ملف أحدث من وقت القرار.
    'checks', coalesce((select jsonb_agg(to_jsonb(c) order by c.created_at desc) from (
      select d.item_id, i.title, i.status, i.staff_state, i.sent->>'name' as name, d.created_at, cardinality(d.codes) as total,
        (select coalesce(jsonb_agg(x.code), '[]'::jsonb) from unnest(d.codes) x(code) where not exists (
          select 1 from public.inventory_stock_batches b where b.upload_id = v_row.upload_id and b.branch = split_part(x.code, '|', 1)
            and b.product_code = split_part(x.code, '|', 2) and b.store_kind in ('main', 'doctor') and b.qty > 0)) as still
      from youssef_private.morning_decisions_v1 d join public.youssef_items_v1 i on i.id = d.item_id
      where d.account_id = v_me and cardinality(d.codes) > 0 and d.created_at > now() - interval '14 days' and i.status <> 'cancelled'
        and d.stock_day < v_row.stock_day
      order by d.created_at desc limit 5) c), '[]'::jsonb));
end $$;

-- القرار وتسجيل المهمة وإرسالها خطوة واحدة: يا كله يتم يا مفيش حاجة تتم.
create or replace function public.youssef_morning_decide_v1(p_key text, p_decision text, p_codes text[] default '{}',
  p_item jsonb default null, p_staff_id text default null)
returns void language plpgsql security definer set search_path = public, pg_catalog
as $$
declare
  v_me uuid := public.youssef_actor_v1();
  v_item uuid := (p_item->>'id')::uuid;
begin
  if p_decision = 'skip' then
    v_item := null;
  elsif p_decision not in ('sent', 'mine') or v_item is null then
    raise exception 'القرار مش كامل' using errcode = '22023';
  else
    if p_decision = 'sent' and p_staff_id is null then raise exception 'اختار الموظف' using errcode = '22023'; end if;
    perform public.youssef_item_save_v1(v_item, 'task', p_item->>'title', p_item->>'details', p_item->>'owner_name', p_item->>'branch',
      (p_item->>'due_on')::date, null, (p_item->>'due_time')::time);
    if p_decision = 'sent' then perform public.youssef_item_send_v1(v_item, p_staff_id); end if;
  end if;
  insert into youssef_private.morning_decisions_v1 (account_id, key, decision, codes, item_id, stock_day)
  values (v_me, p_key, p_decision, coalesce(p_codes, '{}'), v_item, (select m.stock_day from youssef_private.morning_rows_v1 m where m.one))
  on conflict (item_id) do nothing;
end $$;

-- سطر الصبح على تليجرام المالك: أعداد بس.
create or replace function public.youssef_morning_note_v1()
returns jsonb language plpgsql security definer set search_path = public, pg_catalog
as $$
declare v_row youssef_private.morning_rows_v1%rowtype := youssef_private.morning_stock();
begin
  return jsonb_build_object('stock_day', v_row.stock_day, 'out', coalesce(jsonb_array_length(v_row.rows), 0),
    'move', (select count(*) from jsonb_array_elements(coalesce(v_row.rows, '[]'::jsonb)) r
      where floor((r->>'other_qty')::numeric - (r->>'other_sold')::numeric) >= 1));
end $$;

revoke all on function youssef_private.morning_stock() from public, anon, authenticated, service_role;
revoke all on function public.youssef_morning_v1(), public.youssef_morning_decide_v1(text, text, text[], jsonb, text), public.youssef_morning_note_v1() from public, anon, authenticated;
grant execute on function public.youssef_morning_v1(), public.youssef_morning_decide_v1(text, text, text[], jsonb, text) to anon, authenticated;
grant execute on function public.youssef_morning_note_v1() to service_role;
notify pgrst, 'reload schema';
