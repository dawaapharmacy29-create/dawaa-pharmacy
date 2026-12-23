-- Owner 2026-12-23: د علياء (customer service lead, still a pharmacist) reviews the doctors' conversations.
-- The review ceiling in get_user_permissions gave a pharmacist view only, and an override could only take a
-- permission away. An explicit add_reviews override now opens adding for a pharmacist. It does not open edit,
-- approve or delete, and staff_accounts.permissions alone does not open it.
do $$
declare
  v_def text;
  v_new text;
  v_old_line constant text := 'elsif v_role_key in (''pharmacist'',''assistant'') then v_can_view_reviews := true;';
begin
  select pg_get_functiondef('public.get_user_permissions(uuid)'::regprocedure) into v_def;
  if position('explicit add_reviews override' in v_def) > 0 then return; end if;
  if position(v_old_line in v_def) = 0 then raise exception 'pharmacist review ceiling not found in get_user_permissions'; end if;
  v_new := replace(v_def, v_old_line, v_old_line || '
    -- explicit add_reviews override (customer service lead, owner 2026-12-23)
    if v_role_key = ''pharmacist'' and v_override_json->>''add_reviews'' = ''true'' then v_can_add_reviews := true; end if;');
  execute v_new;
end $$;

insert into public.staff_permission_overrides (staff_account_id, permission_key, allowed, reason)
select '6e7d3c6d-b643-4f95-94a6-c7e49ce0292b'::uuid, 'add_reviews', true, 'تقييم المحادثات (صاحب الصيدلية 2026-12-23)'
where exists (select 1 from public.staff_accounts where id = '6e7d3c6d-b643-4f95-94a6-c7e49ce0292b'::uuid)
on conflict (staff_account_id, permission_key) do update set allowed = true, reason = excluded.reason;
