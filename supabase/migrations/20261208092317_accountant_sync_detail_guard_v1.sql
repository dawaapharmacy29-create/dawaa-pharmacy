set local lock_timeout = '1500ms';
set local statement_timeout = '10s';
do $guard$
begin
  if md5(pg_get_functiondef('public.import_base44_accountant_v1(jsonb,jsonb)'::regprocedure)) <> 'c06ddbace762862b22eedc5681468448' then
    raise exception 'accountant_import_definition_changed';
  end if;
  if exists(select 1 from pg_stat_activity where pid <> pg_backend_pid() and state='active' and query ilike '%import_base44_accountant_v1%') then
    raise exception 'accountant_import_in_progress';
  end if;
end
$guard$;
-- Review only: avoid redundant second writes, retain full snapshot and timestamps.
CREATE OR REPLACE FUNCTION public.import_base44_accountant_v1(p_vaults jsonb, p_transactions jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  v_vaults integer;
  v_tx integer;
  v_removed integer;
begin
  if jsonb_typeof(p_vaults) is distinct from 'array' or jsonb_typeof(p_transactions) is distinct from 'array' then
    raise exception 'records_must_be_array';
  end if;
  -- An empty answer never wipes the book.
  if jsonb_array_length(p_vaults) = 0 or jsonb_array_length(p_transactions) = 0 then raise exception 'empty_snapshot'; end if;

  insert into public.accountant_vaults as v (code, base44_id, name, opening_balance, opening_date, is_active, synced_at)
  select r->>'code', r->>'id', coalesce(r->>'name', r->>'code'), coalesce((r->>'opening_balance')::numeric, 0),
         nullif(r->>'opening_date', '')::date, coalesce((r->>'is_active')::boolean, true), now()
  from jsonb_array_elements(p_vaults) r
  where r->>'code' is not null and r->>'id' is not null and not coalesce((r->>'is_sample')::boolean, false)
  on conflict (code) do update set base44_id = excluded.base44_id, name = excluded.name,
    opening_balance = excluded.opening_balance, opening_date = excluded.opening_date,
    is_active = excluded.is_active, synced_at = now();
  get diagnostics v_vaults = row_count;
  delete from public.accountant_vaults v
   where not exists (select 1 from jsonb_array_elements(p_vaults) r
                      where r->>'code' = v.code and not coalesce((r->>'is_sample')::boolean, false));

  drop table if exists _accountant_tx;
  create temporary table _accountant_tx on commit drop as
  select r->>'id' as base44_id, r->>'vault_code' as vault_code, (r->>'date')::date as tx_date,
         r->>'direction' as direction, (r->>'amount')::numeric as amount,
         nullif(btrim(r->>'category_name'), '') as category_name, nullif(btrim(r->>'category_group'), '') as category_group,
         coalesce(nullif(btrim(r->>'classification_override'), ''), nullif(btrim(r->>'category_group'), ''), 'غير مصنف') as classification,
         nullif(btrim(r->>'description'), '') as description, nullif(btrim(r->>'created_by_name'), '') as created_by_name,
         coalesce((r->>'is_offset_pair')::boolean, false) as is_offset_pair,
         ((r->>'created_date') || 'Z')::timestamptz as base44_created_at, ((r->>'updated_date') || 'Z')::timestamptz as base44_updated_at
  from jsonb_array_elements(p_transactions) r
  where r->>'id' is not null and r->>'vault_code' is not null and r->>'direction' in ('in', 'out')
    and r->>'date' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' and (r->>'amount') is not null
    and not coalesce((r->>'voided')::boolean, false) and not coalesce((r->>'is_sample')::boolean, false);

  insert into public.accountant_transactions as t (base44_id, vault_code, tx_date, direction, amount, category_name,
    category_group, classification, description, created_by_name, is_offset_pair, base44_created_at, base44_updated_at, synced_at)
  select x.*, now() from _accountant_tx x
  on conflict (base44_id) do update set vault_code = excluded.vault_code, tx_date = excluded.tx_date,
    direction = excluded.direction, amount = excluded.amount, category_name = excluded.category_name,
    category_group = excluded.category_group, classification = excluded.classification,
    description = excluded.description, created_by_name = excluded.created_by_name,
    is_offset_pair = excluded.is_offset_pair, base44_created_at = excluded.base44_created_at,
    base44_updated_at = excluded.base44_updated_at, synced_at = now();
  get diagnostics v_tx = row_count;
  -- Deleted, voided or turned into samples there: gone here.
  delete from public.accountant_transactions t where not exists (select 1 from _accountant_tx x where x.base44_id = t.base44_id);
  get diagnostics v_removed = row_count;

  -- Preserve the legacy join for ambiguous duplicate keys, rather than change its choice.
  if exists (select 1 from jsonb_array_elements(p_vaults) r
             where r->>'code' is not null group by r->>'code' having count(*)>1) then
    update public.accountant_vaults v set source_details = r - 'opening_balance'
      from jsonb_array_elements(p_vaults) r where v.code = r->>'code';
  else
    update public.accountant_vaults v set source_details = r - 'opening_balance'
      from jsonb_array_elements(p_vaults) r where v.code = r->>'code'
        and v.source_details is distinct from (r - 'opening_balance');
  end if;
  if exists (select 1 from jsonb_array_elements(p_transactions) r
             where r->>'id' is not null group by r->>'id' having count(*)>1) then
    update public.accountant_transactions t set source_details = r - 'amount'
      from jsonb_array_elements(p_transactions) r where t.base44_id = r->>'id';
  else
    update public.accountant_transactions t set source_details = r - 'amount'
      from jsonb_array_elements(p_transactions) r where t.base44_id = r->>'id'
        and t.source_details is distinct from (r - 'amount');
  end if;
  return jsonb_build_object('vaults', v_vaults, 'transactions', v_tx, 'removed', v_removed,
    'total', jsonb_array_length(p_transactions));
end;
$function$;
