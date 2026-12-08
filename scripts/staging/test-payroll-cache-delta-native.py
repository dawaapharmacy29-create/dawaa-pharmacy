#!/usr/bin/env python3
"""Native PostgreSQL test, restricted to disposable network-isolated CI container."""
import json
import re
import select
import subprocess
import sys
from pathlib import Path

container = sys.argv[1]
assert container == "dawaa-mb-verify-pg"
assert subprocess.check_output(["docker","inspect","-f","{{.HostConfig.NetworkMode}}",container],text=True).strip() == "none"
root = Path(__file__).resolve().parent
source = (root / "test-payroll-list-cache-delta.mjs").read_text()
fixture = "\n".join(json.loads(s) for s in re.findall(r'await db\.exec\(("(?:[^"\\]|\\.)*")\);',source)[:3])
original = (root / "payroll-list-cache-delta-original.sql").read_text()
candidate = (root / "payroll-list-cache-delta-candidate.sql").read_text()
db = "payroll_delta_isolated"
base = ["docker","exec","-i",container,"psql","-X","-qAt","-v","ON_ERROR_STOP=1","-U","supabase_admin","-d",db]
def sql(statement, busy=False):
    p = subprocess.run(base,input=statement,text=True,capture_output=True,timeout=20)
    if busy:
        assert p.returncode != 0 and "payroll_list_refresh_busy" in p.stderr,p.stderr
    else:
        assert p.returncode == 0,p.stderr
    return p.stdout.strip()
def refresh(cycle):
    return "select public.refresh_payroll_list_lines_cache_v1('" + cycle + "');"
def snapshot(physical=False):
    prefix = "ctid::text as row_version," if physical else ""
    return json.loads(sql("select coalesce(jsonb_agg(to_jsonb(t) order by month_cycle,seller_id,medicine_id,product_code),'[]') from (select "+prefix+"* from public.payroll_list_lines_cache_v1) t;"))
subprocess.run(["docker","exec",container,"createdb","-U","supabase_admin",db],check=True,timeout=10)
holder = None
try:
    sql(fixture+"\n"+original)
    assert sql(refresh("2026-11")) == "1"
    assert sql(refresh("2026-12")) == "2"
    baseline = snapshot()
    versions = snapshot(True)
    sql(candidate)
    assert sql(refresh("2026-12")) == "2" and snapshot() == baseline and snapshot(True) == versions
    holder = subprocess.Popen(base,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True,bufsize=1)
    holder.stdin.write("begin; do $$ begin perform public.refresh_payroll_list_lines_cache_v1('2026-12'); end $$; select 'LOCKED';\n")
    holder.stdin.flush()
    assert select.select([holder.stdout],[],[],10)[0],"lock holder timed out"
    assert holder.stdout.readline().strip() == "LOCKED"
    sql(refresh("2026-12"),busy=True)
    assert sql(refresh("2026-11")) == "1","unrelated cycle must not be blocked"
    assert snapshot(True) == versions
    holder.stdin.write("rollback;\n\\q\n")
    holder.stdin.flush()
    holder.wait(timeout=10)
    assert holder.returncode == 0
    holder = None
    assert sql(refresh("2026-12")) == "2"
    assert snapshot(True) == versions
    sql("update fixture_lines set units=1.5 where sale_date='2026-11-26'; delete from fixture_lines where seller_id='s2';")
    changed = sql(refresh("2026-12"))
    delta = snapshot()
    sql(original)
    assert sql(refresh("2026-12")) == changed and snapshot() == delta
    print("PASS: native PG17 payroll delta parity, same-cycle overlap protection, independent cycles and recovery")
finally:
    if holder is not None:
        holder.kill()
        holder.wait(timeout=5)
    subprocess.run(["docker","exec",container,"dropdb","--force","-U","supabase_admin",db],check=True,timeout=10)
