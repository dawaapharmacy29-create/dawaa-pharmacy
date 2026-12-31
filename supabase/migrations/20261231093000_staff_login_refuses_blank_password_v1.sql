-- staff_account_login compared the password with coalesce(password_pin, '') and other empty columns, so an empty
-- password matched any account missing one of them (31 of 32 on 2026-12-30). A blank password is now refused
-- before anything is compared; real PINs are checked exactly as before.
create or replace function public.staff_account_login(p_username text, p_password text)
returns table(id uuid, staff_id text, username text, name text, role text, branch text, phone text, active boolean, can_login boolean, permissions jsonb)
language plpgsql security definer set search_path to 'public', 'extensions'
as $function$
declare
  v_account record;
  v_password_ok boolean := false;
begin
  if btrim(coalesce(p_password, '')) = '' then return; end if;

  select * into v_account
  from public.staff_accounts a
  where lower(btrim(a.username)) = lower(btrim(p_username))
    and coalesce(a.active, true) = true
    and coalesce(a.can_login, true) = true
  order by coalesce(a.updated_at, a.created_at) desc nulls last
  limit 1;
  if not found then return; end if;

  v_password_ok :=
    coalesce(v_account.temporary_password, '') = p_password
    or coalesce(v_account.password_hash, '') = p_password
    or coalesce(v_account.password_pin, '') = p_password
    or coalesce(v_account.password, '') = p_password;

  if not v_password_ok and v_account.password_hash is not null then
    begin
      v_password_ok := (extensions.crypt(p_password, v_account.password_hash) = v_account.password_hash);
    exception when others then
      v_password_ok := false;
    end;
  end if;
  if not coalesce(v_password_ok, false) then return; end if;

  return query
  select v_account.id::uuid, v_account.staff_id::text, v_account.username::text,
    coalesce(v_account.staff_name, v_account.name, v_account.username)::text as name,
    coalesce(v_account.role, '')::text as role,
    coalesce(v_account.branch, '')::text as branch,
    v_account.phone::text,
    coalesce(v_account.active, v_account.is_active, true)::boolean as active,
    coalesce(v_account.can_login, true)::boolean as can_login,
    coalesce(v_account.permissions, '{}'::jsonb)::jsonb as permissions;
end;
$function$;
