-- Native B-Connect document staging. No stock writes, no approval, no payroll.
-- The source contains no branch. A branch manager explicitly confirms the branch.
create table if not exists public.inventory_native_count_documents (
 id uuid primary key default gen_random_uuid(),
 branch text not null check(branch in ('فرع شكري','فرع الشامي')),
 document_no text not null check(length(document_no) between 1 and 100),
 source_name text not null check(length(source_name) between 1 and 255),
 client_sha256 text not null check(client_sha256 ~ '^[a-f0-9]{64}$'),
 uploaded_by uuid not null references public.staff_accounts(id),
 uploaded_at timestamptz not null default now(),
 rows jsonb not null check(jsonb_typeof(rows)='array'),
 unique(branch,document_no)
);
alter table public.inventory_native_count_documents enable row level security;
revoke all on public.inventory_native_count_documents from public,anon,authenticated;
create or replace function public.stage_native_inventory_count_v1(p_branch text,p_filename text,p_sha text,p_rows jsonb)
returns integer language plpgsql security definer set search_path=public,pg_catalog as $$
declare
 v_actor uuid:=public.dawaa_current_staff_account_id_strict();
 v_branch text:=case public.dawaa_customer_request_branch_key(p_branch) when 'shokry' then 'فرع شكري' when 'elshamy' then 'فرع الشامي' end;
 v_doc record;
 v_existing public.inventory_native_count_documents%rowtype;
 v_count integer:=0;
begin
 if v_actor is null or v_branch is null or not coalesce(public.inventory_count_actor_allows_branch_v1('manage',v_branch),false) then
   raise exception 'not_authorized' using errcode='42501';
 end if;
 if p_filename is null or length(p_filename) not between 1 and 255 or p_sha is null or p_sha !~ '^[a-f0-9]{64}$'
   or p_rows is null or jsonb_typeof(p_rows)<>'array' then raise exception 'invalid_native_count'; end if;
 if jsonb_array_length(p_rows) not between 1 and 10000 then raise exception 'invalid_native_count'; end if;
 if exists(select 1 from jsonb_array_elements(p_rows) r where
   jsonb_typeof(r)<>'object'
   or coalesce(length(btrim(r->>'document')),0) not between 1 and 100
   or coalesce(length(btrim(r->>'code')),0) not between 1 and 100
   or coalesce(length(btrim(r->>'name')),0) not between 1 and 500
   or coalesce(length(btrim(r->>'unit')),0) not between 1 and 100
   or coalesce(length(btrim(r->>'user_name')),0) not between 1 and 200
   or r->>'status' is distinct from 'مغلق'
   or coalesce(r->>'recorded_local','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}$'
   or coalesce(jsonb_typeof(r->'before'),'')<>'number' or coalesce(jsonb_typeof(r->'after'),'')<>'number'
   or coalesce(jsonb_typeof(r->'difference'),'')<>'number' or coalesce(jsonb_typeof(r->'cost'),'')<>'number'
   or coalesce(jsonb_typeof(r->'sale_price'),'')<>'number'
   or (r->>'expiry_before' is not null and r->>'expiry_before' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
   or (r->>'expiry_after' is not null and r->>'expiry_after' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
 ) then raise exception 'invalid_native_count'; end if;
 if exists(select 1 from jsonb_array_elements(p_rows) r where
   (r->>'before')::numeric not between 0 and 100000000 or (r->>'after')::numeric not between 0 and 100000000
   or abs((r->>'after')::numeric-(r->>'before')::numeric-(r->>'difference')::numeric)>0.000001
   or (r->>'cost')::numeric not between 0 and 100000000 or (r->>'sale_price')::numeric not between 0 and 100000000
   or ((r->>'before')::numeric>0 and r->>'expiry_before' is null)
   or ((r->>'after')::numeric>0 and r->>'expiry_after' is null)
   or (r->>'recorded_local')::timestamp>(now() at time zone 'Africa/Cairo')+interval '5 minutes'
 ) then raise exception 'invalid_native_count'; end if;
 if exists(select 1 from jsonb_array_elements(p_rows) r group by r having count(*)>1) then raise exception 'duplicate_native_rows'; end if;
 perform pg_advisory_xact_lock(hashtext('native_inventory_count:'||v_branch));
 for v_doc in select r->>'document' doc,jsonb_agg(r order by r::text) data from jsonb_array_elements(p_rows) r group by r->>'document' loop
   select * into v_existing from public.inventory_native_count_documents where branch=v_branch and document_no=v_doc.doc;
   if found then
     if v_existing.rows<>v_doc.data then raise exception 'native_document_conflict'; end if;
   else
     insert into public.inventory_native_count_documents(branch,document_no,source_name,client_sha256,uploaded_by,rows)
     values(v_branch,v_doc.doc,p_filename,p_sha,v_actor,v_doc.data);
   end if;
   v_count:=v_count+1;
 end loop;
 return v_count;
end; $$;
revoke all on function public.stage_native_inventory_count_v1(text,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.stage_native_inventory_count_v1(text,text,text,jsonb) to anon,authenticated;
