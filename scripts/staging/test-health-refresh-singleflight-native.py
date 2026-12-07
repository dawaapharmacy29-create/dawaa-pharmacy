#!/usr/bin/env python3
"""Native Postgres 17 test for global diagnostic refresh protection; isolated CI only."""
import json
import select
import subprocess
import sys
from pathlib import Path

container = sys.argv[1]
assert container == "dawaa-health-singleflight-pg"
assert subprocess.check_output(["docker","inspect","-f","{{.HostConfig.NetworkMode}}",container],text=True).strip() == "none"
root = Path(__file__).resolve().parent
base = ["docker","exec","-i",container,"psql","-X","-qAt","-v","ON_ERROR_STOP=1","-U","postgres","-d","postgres"]
def sql(statement, busy=False):
    p = subprocess.run(base,input=statement,text=True,capture_output=True,timeout=15)
    if busy:
        assert p.returncode != 0 and "app_data_health_refresh_busy" in p.stderr,p.stderr
    else:
        assert p.returncode == 0,p.stderr
    return p.stdout.strip()
def rpc(name):
    return json.loads(sql("select public."+name+"();"))
def lock_holder(statement):
    p = subprocess.Popen(base,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True,bufsize=1)
    p.stdin.write("begin; "+statement+"; select 'LOCKED';\n")
    p.stdin.flush()
    assert select.select([p.stdout],[],[],10)[0],"lock holder timed out"
    assert p.stdout.readline().strip() == "LOCKED"
    return p
def release(p,commit=False):
    p.stdin.write(("commit" if commit else "rollback")+";\n\\q\n")
    p.stdin.flush()
    p.wait(timeout=10)
    assert p.returncode == 0
original = (root/"health-refresh-singleflight-original.sql").read_text()
candidate = (root/"health-refresh-singleflight-candidate.sql").read_text()
holder = None
try:
    sql("""create table public.app_data_health_cache(cache_key text primary key,payload jsonb not null,computed_at timestamptz not null);
    create table public.fixture_counter(n integer not null); insert into public.fixture_counter values(0);
    create function public.compute_app_data_health_v2() returns jsonb language plpgsql as $$
    declare n2 integer; begin update public.fixture_counter set n=n+1 returning n into n2;
    return jsonb_build_object('fixture_count',n2,'checked_at',now()); end $$;
    create role anon; create role authenticated; create role service_role;"""+original+"""
    revoke all on function public.refresh_app_data_health_v2() from public;
    grant execute on function public.refresh_app_data_health_v2() to service_role;
    revoke all on function public.get_app_data_health_v2() from public;
    grant execute on function public.get_app_data_health_v2() to anon,authenticated,service_role;
    """)
    first = rpc("get_app_data_health_v2")
    assert first["fixture_count"] == 1 and first["cached"] is False
    assert rpc("get_app_data_health_v2")["cached"] is True
    acl_before = sql("select proacl::text from pg_proc where oid='public.refresh_app_data_health_v2()'::regprocedure")
    sql(candidate)
    assert sql("select proacl::text from pg_proc where oid='public.refresh_app_data_health_v2()'::regprocedure") == acl_before
    sql("update public.app_data_health_cache set computed_at=now()-interval '2 hours'")
    holder = lock_holder("do $$ begin perform public.refresh_app_data_health_v2(); end $$")
    for name in ("refresh_app_data_health_v2","get_app_data_health_v2"):
        cached = rpc(name)
        assert cached["fixture_count"] == 1 and cached["cached"] is True and cached["stale"] is True
        assert cached["cache_age_seconds"] >= 7200
    assert sql("select n from public.fixture_counter") == "1"
    release(holder,commit=True)
    holder = None
    current = rpc("get_app_data_health_v2")
    assert current["fixture_count"] == 2 and current["stale"] is False
    sql("delete from public.app_data_health_cache")
    holder = lock_holder("do $$ begin perform public.refresh_app_data_health_v2(); end $$")
    sql("select public.get_app_data_health_v2();",busy=True)
    sql("select public.refresh_app_data_health_v2();",busy=True)
    release(holder,commit=False)
    holder = None
    recovered = rpc("get_app_data_health_v2")
    assert recovered["fixture_count"] == 3 and recovered["cached"] is False
    assert rpc("get_app_data_health_v2")["cached"] is True
    print("PASS: native PG17 global health refresh guard, stale cache fallback, cold-cache fail-fast, rollback recovery, ACL parity")
finally:
    if holder is not None:
        holder.kill()
        holder.wait(timeout=5)
