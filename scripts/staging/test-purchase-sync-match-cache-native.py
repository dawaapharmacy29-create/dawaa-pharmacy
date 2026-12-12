#!/usr/bin/env python3
"""Test purchase import parity and fewer lookups in a disposable, network-isolated PG17."""
import json
import subprocess
import sys
from pathlib import Path

container = sys.argv[1]
assert container == "dawaa-purchase-cache-pg"
assert subprocess.check_output(["docker","inspect","-f","{{.HostConfig.NetworkMode}}",container],text=True).strip() == "none"
root = Path(__file__).resolve().parent
base = ["docker","exec","-i",container,"psql","-X","-qAt","-v","ON_ERROR_STOP=1","-U","postgres","-d","postgres"]
def sql(q, error=None):
    p = subprocess.run(base,input=q,text=True,capture_output=True,timeout=20)
    if error:
        assert p.returncode != 0 and error in p.stderr,p.stderr
    else:
        assert p.returncode == 0,p.stderr
    return p.stdout.strip()
original = (root/"purchase-sync-match-cache-original.sql").read_text()
candidate = (root/"purchase-sync-match-cache-candidate.sql").read_text()
sql("""create schema auth;
create function auth.role() returns text language sql stable as $$ select coalesce(current_setting('test.role',true),'service_role') $$;
create table public.staff_accounts(id uuid primary key,active boolean,can_login boolean,role text);
create function public.dawaa_current_staff_account_id_strict() returns uuid language sql as $$ select null::uuid $$;
create function public.dawaa_current_staff_subject_uuid_v1() returns uuid language sql as $$ select null::uuid $$;
create function public.dawaa_is_customer_service_evaluator_v1(uuid,text) returns boolean language sql as $$ select false $$;
create function public.dawaa_map_base44_branch_v1(text) returns text language sql immutable as $$ select $1 $$;
create table public.fixture_match_calls(n integer); insert into public.fixture_match_calls values(0);
create function public.match_base44_entered_by_v1(p_raw_name text) returns table(staff_id uuid,match_status text)
language plpgsql as $$ begin update public.fixture_match_calls set n=n+1;
return query select case when p_raw_name='A' then '11111111-1111-4111-8111-111111111111'::uuid else null::uuid end,
case when p_raw_name='A' then 'matched' when p_raw_name='B' then 'ambiguous' when p_raw_name is null then 'empty' else 'unmatched' end::text; end $$;
create table public.base44_purchase_invoice_sync (
id uuid primary key default gen_random_uuid(), base44_id text not null unique,
system_invoice_number text,supplier_invoice_number text,branch text,transaction_type text,entered_by_raw text,entered_by_staff_id uuid,match_status text not null,
invoice_date date,total_value numeric,base44_status text,review_id uuid,synced_at timestamptz not null default now(),base44_supplier_id text,purchase_category text,source_branch text,destination_branch text,cash_amount numeric,payment_type text,notes text,transfer_authorization_number text,base44_missing_at timestamptz,returned_value numeric,net_purchase_mode text,exclusion_reason text);
"""+original)
rows = [{"id":f"i{i}","entered_by":name,"invoice_date":"2026-12-07","total_value":100+i,"returned_value":2,"branch":"شكري","status":"approved"} for i,name in enumerate(["A"," A ","B",None," ","C","A","B"])]
# Duplicate invoice in one batch, ensure source order and later update win.
rows.append({"id":"i0","entered_by":"B","total_value":999,"status":"corrected"})
payload = "$records$"+json.dumps(rows,ensure_ascii=False)+"$records$::jsonb"
def call(): return json.loads(sql("select public.import_base44_purchase_invoices_v1("+payload+");"))
def seed():
    sql("truncate public.base44_purchase_invoice_sync; update public.fixture_match_calls set n=0; insert into public.base44_purchase_invoice_sync(base44_id,entered_by_staff_id,match_status,review_id,synced_at) values ('i0','22222222-2222-4222-8222-222222222222','matched','33333333-3333-4333-8333-333333333333',now()-interval '2 days');")
def snap():
    return json.loads(sql("select jsonb_agg(to_jsonb(t)-'id'-'synced_at' order by base44_id) from public.base44_purchase_invoice_sync t;"))
seed()
ref = call()
reference = snap()
assert ref == {"total":9,"matched":3,"ambiguous":3,"unmatched":1,"empty":2}
assert sql("select n from public.fixture_match_calls") == "9"
sql(candidate)
seed()
assert call() == ref and snap() == reference
assert sql("select n from public.fixture_match_calls") == "4"
assert sql("select count(*) from public.base44_purchase_invoice_sync where synced_at>now()-interval '1 minute'") == "8"
assert sql("select entered_by_staff_id::text||':'||match_status||':'||total_value from public.base44_purchase_invoice_sync where base44_id='i0'") == "22222222-2222-4222-8222-222222222222:matched:999"
# No matching result survives another invocation.
sql("update public.fixture_match_calls set n=0")
assert call() == ref and sql("select n from public.fixture_match_calls") == "4"
sql("set test.role='authenticated'; select public.import_base44_purchase_invoices_v1("+payload+");",error="active staff actor required")
print("PASS: purchase import parity, review protection, source order, sync timestamps, per-batch lookup reduction (9 to 4), authorization denial")
