-- Exact customer codes use the index; aliases are resolved once for confirmed shared identities.
CREATE INDEX IF NOT EXISTS cs_customer_profile_code_lookup_v2 ON public.cs_customer_profile_v1(code);

CREATE OR REPLACE FUNCTION public.dawaa_cs_customer_search_v1(p_query text DEFAULT NULL::text, p_tag text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  a public.staff_accounts := public.dawaa_cs_tasks_actor_v1(true);
  v_q text := translate(btrim(coalesce(p_query, '')), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹','01234567890123456789');
  v_fold text := public.dawaa_ar_fold_v1(btrim(coalesce(p_query, '')));
  v_digits text := regexp_replace(v_q, '\D', '', 'g');
  v_tag text := public.dawaa_cs_clean_tag_v1(p_tag);
  v_exact boolean;
begin
  if v_q = '' and v_tag is null then
    return '[]'::jsonb;
  end if;
  v_exact := v_q <> '' AND EXISTS (select 1 from public.cs_customer_profile_v1 p where p.code=v_q);
  return coalesce((
    with aliases as materialized (
      select distinct u.code
      from internal.cs_unified_customer_profile_v2 u
      join public.cs_customer_profile_v1 b on b.code=u.code and b.branch=any(u.source_branches)
      where not v_exact and length(v_fold)>=2 and v_q !~ '^[0-9+[:space:]-]+$'
        and public.dawaa_ar_fold_v1(b.name) like '%'||v_fold||'%'
    )
    select jsonb_agg(x.card order by x.exact desc,x.spend desc nulls last)
    from (
      select p.spend_365 as spend, p.code = v_q as exact,
             jsonb_build_object('branch', p.branch, 'code', p.code, 'name', p.name,
                                'lists', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name))
                                                     from public.cs_lead_list_members_v1 m
                                                     join public.cs_lead_lists_v1 l on l.id = m.list_id and l.archived_at is null
                                                    where l.branch = any(internal.cs_customer_scope_v2(p.branch,p.code)) and p.code = any (m.codes)), '[]'::jsonb))
               || public.dawaa_cs_customer_card_v1(p.branch, array[p.code]) as card
      from internal.cs_display_profile_v2 p
      where (v_tag is null or exists (select 1 from public.cs_customer_tags_v1 t where t.code = p.code and t.tag = v_tag))
        and (case when v_exact then p.code=v_q else
          v_q=''
          or (length(v_fold)>=2 and v_q !~ '^[0-9+[:space:]-]+$' and
            (public.dawaa_ar_fold_v1(p.name) like '%'||v_fold||'%' or p.code in (select code from aliases)))
          or (length(v_digits)>=6 and regexp_replace(coalesce(p.phone,''),'\D','','g') like '%'||v_digits||'%')
        end)
      order by (p.code = v_q) desc, p.spend_365 desc nulls last
      limit case when v_tag is not null and v_q = '' then 300 else 60 end
    ) x
  ), '[]'::jsonb);
end $function$;

