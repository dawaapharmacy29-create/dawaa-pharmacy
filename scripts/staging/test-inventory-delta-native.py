#!/usr/bin/env python3
"""Native PG17 parity/concurrency in the existing network-isolated CI Docker container."""
import json
import re
import select
import subprocess
import sys
from pathlib import Path

container = sys.argv[1]
if container != "dawaa-mb-verify-pg":
    raise SystemExit("Only the disposable CI container is accepted")
# Fail closed: do not run against a connected database container.
network = subprocess.check_output(["docker", "inspect", "-f", "{{.HostConfig.NetworkMode}}", container], text=True).strip()
assert network == "none", "CI database must be network-isolated"
root = Path(__file__).resolve().parent
source = (root / "test-inventory-delta-refresh.mjs").read_text()
def js_string(name):
    return json.loads(re.search(r"^const " + name + r" = (.+);$", source, re.M).group(1))
original = js_string("original")
fixture = js_string("fixture").replace("invoices bigint", "invoices integer")
candidate = (root / "inventory-delta-refresh-candidate.sql").read_text()
db = "inventory_delta_isolated"
base = ["docker", "exec", "-i", container, "psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-U", "supabase_admin", "-d", db]
def sql(statement, expect_error=False):
    p = subprocess.run(base, input=statement, text=True, capture_output=True, timeout=20)
    if expect_error:
        assert p.returncode != 0 and "inventory_refresh_busy" in p.stderr, p.stderr
    else:
        assert p.returncode == 0, p.stderr
    return p.stdout.strip()
def snap(physical=False):
    prefix = "ctid::text as row_version, " if physical else ""
    return [json.loads(sql("select coalesce(jsonb_agg(to_jsonb(t) order by day,branch,code), '[]') from (select "+prefix+"* from public."+table+") t;")) for table in ("inventory_sales_daily","inventory_sales_seller_daily")]
subprocess.run(["docker","exec",container,"createdb","-U","supabase_admin",db],check=True,timeout=10)
holder = None
try:
    sql(fixture + "\n" + original)
    refresh = "select public.dawaa_inventory_sales_rebuild_v1(current_date-2);"
    reference = sql(refresh)
    rows = snap()
    physical = snap(True)
    sql(candidate)
    assert sql(refresh) == reference and snap() == rows and snap(True) == physical
    # Actual rebuild acquires the transaction lock. Hold it while a separate session
    # attempts both public entry points. The second session must fail fast, not write.
    holder = subprocess.Popen(base, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, bufsize=1)
    holder.stdin.write("begin; do $$ begin perform public.dawaa_inventory_sales_rebuild_v1(current_date-2); end $$; select 'LOCKED';\n")
    holder.stdin.flush()
    assert select.select([holder.stdout], [], [], 10)[0], "lock holder timed out"
    assert holder.stdout.readline().strip() == "LOCKED"
    sql(refresh, expect_error=True)
    sql("select public.dawaa_inventory_seller_rebuild_v1(current_date-2);", expect_error=True)
    assert snap(True) == physical
    holder.stdin.write("rollback;\n\\q\n")
    holder.stdin.flush()
    holder.wait(timeout=10)
    assert holder.returncode == 0
    holder = None
    assert sql(refresh) == reference and snap(True) == physical
    sql("update sales_invoice_items_v21 set quantity=quantity+1 where invoice_id=1; delete from sales_invoice_items_v21 where product_code='P2';")
    delta_count = sql(refresh)
    delta_rows = snap()
    sql(original)
    assert sql(refresh) == delta_count and snap() == delta_rows
    print("PASS: native PG17 parity, unchanged row versions, two-session overlap rejection and recovery")
finally:
    if holder is not None:
        holder.kill()
        holder.wait(timeout=5)
    subprocess.run(["docker","exec",container,"dropdb","--force","-U","supabase_admin",db],check=True,timeout=10)
