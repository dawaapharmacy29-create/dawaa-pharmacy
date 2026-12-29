-- مصدر «أهم الأصناف بيعًا» و«الأصناف اللي صلاحيتها هتنتهي في فترة» ليوسف. قراءة بس.
-- نفس صلاحية بحث الرصيد المعتمد، ومن مخازن البيع فقط (من غير مخزن الإكسبير).
create or replace function public.dawaa_youssef_offer_items_v1(
  p_kind text, p_from date, p_to date, p_branch text default null, p_by_qty boolean default false)
returns jsonb language plpgsql stable security definer set search_path = public, pg_catalog as $$
declare
  v_actor uuid := public.purchase_review_actor_v1();
  v_up uuid := public.dawaa_inventory_current_upload_v1(false);
  v_day date;
begin
  if p_kind is null or p_kind not in ('top', 'expiry') or p_from is null or p_to is null
     or p_to < p_from or p_to - p_from > 1100
     or (p_branch is not null and p_branch not in ('فرع شكري', 'فرع الشامي')) then
    raise exception 'offer_items_bad_request';
  end if;
  if v_up is null then return jsonb_build_object('empty', true); end if;
  select snapshot_day into v_day from public.inventory_stock_uploads where id = v_up;

  if p_kind = 'expiry' then
    return (
      with hits as (
        select b.product_code code, max(b.product_name) name, b.branch, sum(b.qty) qty,
               min(b.expiry) expiry, sum(b.qty * coalesce(b.price, 0)) value
        from public.inventory_stock_batches b
        where b.upload_id = v_up and b.store_kind in ('main', 'doctor') and b.qty > 0
          and b.branch in ('فرع شكري', 'فرع الشامي')
          and (p_branch is null or b.branch = p_branch)
          and b.expiry between p_from and p_to
        group by b.product_code, b.branch)
      select jsonb_build_object('day', v_day, 'total', (select count(*) from hits),
        'rows', coalesce((select jsonb_agg(to_jsonb(z) order by z.value desc, z.code, z.branch)
                          from (select * from hits order by value desc, code, branch limit 1500) z), '[]'::jsonb)));
  end if;

  return (
    with sold as (
      select d.code, max(d.name) name, sum(d.qty) qty, sum(d.value) value
      from public.inventory_sales_daily d
      where d.day between p_from and p_to
        and d.branch in ('فرع شكري', 'فرع الشامي')
        and (p_branch is null or d.branch = p_branch)
      group by d.code having sum(d.qty) > 0)
    select jsonb_build_object('day', v_day, 'total', (select count(*) from sold),
      'since', (select min(day) from public.inventory_sales_daily),
      'until', (select max(day) from public.inventory_sales_daily),
      'rows', coalesce((select jsonb_agg(to_jsonb(z) order by case when p_by_qty then z.qty else z.value end desc nulls last, z.code)
                        from (select * from sold order by case when p_by_qty then qty else value end desc nulls last, code limit 1500) z), '[]'::jsonb)));
end;
$$;

revoke all on function public.dawaa_youssef_offer_items_v1(text, date, date, text, boolean) from public, anon, authenticated;
grant execute on function public.dawaa_youssef_offer_items_v1(text, date, date, text, boolean) to anon, authenticated;
