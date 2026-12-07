
create table public.inventory_purchase_category_overrides_v1 (
 product_code text primary key check (length(btrim(product_code)) between 1 and 150),
 category text not null check(category in ('الأدوية','المستلزمات','الإكسسوارات والعناية','التغذية والمكملات','غير مؤكد - مراجعة','غير قابل للشراء')),
 updated_by uuid not null, updated_at timestamptz not null default now()
);
alter table public.inventory_purchase_category_overrides_v1 enable row level security;
revoke all on public.inventory_purchase_category_overrides_v1 from public,anon,authenticated;
create table public.inventory_purchase_category_events_v1 (
 id bigint generated always as identity primary key, product_code text not null,
 old_category text, new_category text, actor_id uuid not null, created_at timestamptz not null default now()
);
alter table public.inventory_purchase_category_events_v1 enable row level security;
revoke all on public.inventory_purchase_category_events_v1 from public,anon,authenticated;
create function public.list_inventory_purchase_categories_v1() returns jsonb
language plpgsql stable security definer set search_path to 'public','pg_catalog' as $$
begin
 perform public.purchase_review_actor_v1();
 return coalesce((select jsonb_object_agg(product_code,category) from public.inventory_purchase_category_overrides_v1),'{}'::jsonb);
end $$;
create function public.set_inventory_purchase_category_v1(p_code text,p_category text) returns jsonb
language plpgsql security definer set search_path to 'public','pg_catalog' as $$
declare a uuid := public.purchase_review_actor_v1(); c text:=btrim(p_code); old_c text;
begin
 if c is null or length(c) not between 1 and 150 then raise exception 'inventory_invalid_code'; end if;
 if p_category is not null and p_category not in ('الأدوية','المستلزمات','الإكسسوارات والعناية','التغذية والمكملات','غير مؤكد - مراجعة','غير قابل للشراء') then raise exception 'inventory_invalid_category'; end if;
 if not exists(select 1 from public.products where product_code=c)
 and not exists(select 1 from public.inventory_stock_batches where product_code=c and upload_id=public.dawaa_inventory_current_upload_v1(false))
 and not exists(select 1 from public.inventory_sales_daily where code=c) then raise exception 'inventory_unknown_code'; end if;
 perform pg_advisory_xact_lock(hashtextextended('inventory_purchase_category:'||c,0));
 select category into old_c from public.inventory_purchase_category_overrides_v1 where product_code=c;
 if old_c is distinct from p_category then
  if p_category is null then delete from public.inventory_purchase_category_overrides_v1 where product_code=c;
  else insert into public.inventory_purchase_category_overrides_v1(product_code,category,updated_by) values(c,p_category,a)
   on conflict(product_code) do update set category=excluded.category,updated_by=excluded.updated_by,updated_at=now();
  end if;
  insert into public.inventory_purchase_category_events_v1(product_code,old_category,new_category,actor_id) values(c,old_c,p_category,a);
 end if;
 return jsonb_build_object('product_code',c,'category',p_category);
end $$;
revoke all on function public.list_inventory_purchase_categories_v1() from public,anon;
revoke all on function public.set_inventory_purchase_category_v1(text,text) from public,anon;
grant execute on function public.list_inventory_purchase_categories_v1() to authenticated,service_role;
grant execute on function public.set_inventory_purchase_category_v1(text,text) to authenticated,service_role;
