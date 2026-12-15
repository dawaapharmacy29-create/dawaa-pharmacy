#!/usr/bin/env python3
"""Isolated PostgreSQL parity and redundant-update verification."""
import json
import subprocess
import sys
from pathlib import Path
container=sys.argv[1]
assert container=="dawaa-accountant-guard-pg"
assert subprocess.check_output(["docker","inspect","-f","{{.HostConfig.NetworkMode}}",container],text=True).strip()=="none"
root=Path(__file__).resolve().parent
base=["docker","exec","-i",container,"psql","-X","-qAt","-v","ON_ERROR_STOP=1","-U","postgres","-d","postgres"]
def sql(q,error=None):
    p=subprocess.run(base,input=q,text=True,capture_output=True,timeout=20)
    if error: assert p.returncode!=0 and error in p.stderr,p.stderr
    else: assert p.returncode==0,p.stderr
    return p.stdout.strip()
original=(root/"accountant-sync-detail-guard-original.sql").read_text()
candidate=(root/"accountant-sync-detail-guard-candidate.sql").read_text()
sql("""create table public.accountant_vaults(code text primary key,base44_id text not null unique,name text not null,opening_balance numeric not null default 0,opening_date date,is_active boolean not null default true,synced_at timestamptz not null default now(),source_details jsonb not null default '{}');
create table public.accountant_transactions(base44_id text primary key,vault_code text not null,tx_date date not null,direction text not null,amount numeric not null,category_name text,category_group text,classification text not null,description text,created_by_name text,is_offset_pair boolean not null default false,base44_created_at timestamptz,base44_updated_at timestamptz,synced_at timestamptz not null default now(),source_details jsonb not null default '{}');
create table update_counts(table_name text primary key,n integer not null);
insert into update_counts values ('accountant_vaults',0),('accountant_transactions',0);
create function count_fixture_updates() returns trigger language plpgsql as $$ begin update update_counts set n=n+1 where table_name=tg_table_name; return new; end $$;
create trigger count_updates after update on public.accountant_vaults for each row execute function count_fixture_updates();
create trigger count_updates after update on public.accountant_transactions for each row execute function count_fixture_updates();
"""+original)
vaults=[{"id":"v1","code":"A","name":"Vault A","opening_balance":100,"note":"x"},{"id":"v2","code":"B","name":"Vault B","opening_balance":0}]
tx=[{"id":f"t{i}","vault_code":"A","date":"2026-12-07","direction":"in" if i%2 else "out","amount":i+1,"category_group":"ops","description":" original ","created_by_name":" test ","extra":"keep"} for i in range(1,7)]
tx.append({"id":"sample","vault_code":"A","date":"2026-12-07","direction":"in","amount":99,"is_sample":True})
def call(v,t,error=None):
    s="select public.import_base44_accountant_v1($v$"+json.dumps(v)+"$v$::jsonb,$t$"+json.dumps(t)+"$t$::jsonb);"
    result=sql(s,error)
    return json.loads(result) if not error else None
def snapshot():
    return json.loads(sql("select jsonb_build_object('vaults',(select jsonb_agg(to_jsonb(v)-'synced_at' order by code) from accountant_vaults v),'tx',(select jsonb_agg(to_jsonb(t)-'synced_at' order by base44_id) from accountant_transactions t));"))
def counts():
    return json.loads(sql("select jsonb_object_agg(table_name,n) from update_counts;"))
def reset():
    sql("update update_counts set n=0")
def seed():
    sql("truncate accountant_vaults,accountant_transactions;")
    call(vaults,tx)
    reset()
def correction():
    v=[dict(vaults[0],note="changed")]
    t=[dict(tx[0],amount=100,extra="changed"),dict(tx[1],voided=True),tx[2],tx[3]]
    return v,t
seed()
ref=call(vaults,tx)
unchanged=snapshot()
assert counts()=={"accountant_vaults":4,"accountant_transactions":12}
v,t=correction()
ref_changed=call(v,t)
changed=snapshot()
sql(candidate)
seed()
assert call(vaults,tx)==ref and snapshot()==unchanged
assert counts()=={"accountant_vaults":2,"accountant_transactions":6}
assert call(v,t)==ref_changed and snapshot()==changed
assert sql("select count(*) from accountant_transactions where synced_at>now()-interval '1 minute'")=="3"
assert sql("select count(*) from accountant_vaults where synced_at>now()-interval '1 minute'")=="1"
call([],t,error="empty_snapshot")
assert snapshot()==changed
print("PASS: accountant metadata no-op protection, unchanged replay writes halved, corrected and deleted transactions parity, timestamps and empty guard preserved")
