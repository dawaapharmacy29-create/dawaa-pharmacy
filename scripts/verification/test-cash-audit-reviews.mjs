import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
const db = new PGlite();
const actor = '00000000-0000-0000-0000-000000000001';
await db.exec(`create role anon; create role authenticated; create role service_role;
create table accountant_report_vault_only_v1(staff_account_id uuid primary key);
create table staff_accounts(id uuid primary key,name text);
insert into staff_accounts values ('${actor}','reviewer');
create function purchase_review_actor_v1() returns uuid language plpgsql as $$
begin if current_setting('test.role',true) is distinct from 'manager' then
raise exception 'not_authorized' using errcode='42501'; end if; return '${actor}'; end $$;
create function dawaa_current_actor_can(p text[]) returns boolean language sql as $$
select p[1]='view_purchases' or current_setting('test.write',true)='yes' $$;`);
for (const file of [
  '20261101160000_base44_accountant_reports_v1.sql',
  '20261227150907_cash_audit_reviews_v1.sql',
])
  await db.exec('begin;' + readFileSync('supabase/migrations/' + file, 'utf8') + 'commit;');
await db.exec(`insert into accountant_vaults(code,base44_id,name,opening_date) values ('shamy','a','v','2025-01-01');
insert into accountant_transactions(base44_id,vault_code,tx_date,direction,amount,classification,category_name)
values ('e','shamy','2025-02-02','in',10.51,'تحصيل الكتروني','فيزا');
set role anon;`);
const read = async (start = '2025-01-01') =>
  (await db.query('select get_cash_audit_reviews_v1($1,$2) as result', [start, '2025-02-28']))
    .rows[0].result.reviews;
const save = async (change) =>
  (await db.query('select save_cash_audit_review_v1($1) as id', [JSON.stringify(change)])).rows[0]
    .id;
const subject = { kind: 'card', date: '2025-01-31', gap: 1200, basis: 's' };
const peer = { kind: 'card', date: '2025-02-02', gap: -1051, basis: 'p' };
const entry = {
  id: 'e',
  vault: 'shamy',
  direction: 'in',
  date: peer.date,
  cents: 1051,
  classification: 'تحصيل الكتروني',
  category: 'فيزا',
  description: null,
};
const command = {
  op: 'add',
  vault: 'shamy',
  id: randomUUID(),
  subject,
  peer,
  entry,
  cents: 700,
  note: 'verified',
  seen: [],
  peerSeen: [],
};
const reversal = { op: 'void', vault: 'shamy', id: command.id };
await assert.rejects(read(), /not_authorized/);
await assert.rejects(save(command), /not_authorized/);
await assert.rejects(db.query('select * from public.cash_audit_reviews'), /permission denied/);
await db.exec("set test.role='manager'");
assert.deepEqual(await read(), []);
await db.exec(
  `reset role;insert into accountant_report_vault_only_v1 values ('${actor}');set role authenticated;`
);
await assert.rejects(read(), /not_authorized/);
await db.exec("set test.write='yes'");
await assert.rejects(save(command), /not_authorized/);
await db.exec(
  "reset role;delete from accountant_report_vault_only_v1;set role anon;set test.write='no'"
);
await assert.rejects(save(command), /not_authorized/);
await db.exec("set test.write='yes'");
await assert.rejects(save({ ...command, vault: 'shokry' }), /entry_changed/);
await assert.rejects(save({ ...command, entry: null }), /entry_changed/);
await assert.rejects(save({ ...command, entry: { ...entry, cents: 9999 } }), /entry_changed/);
await assert.rejects(save({ ...command, subject: { ...subject, gap: 1 } }), /review_conflict/);
await assert.rejects(save({ ...command, peer: { ...peer, gap: 5 } }), /bad_pair/);
assert.equal(await save(command), command.id);
const [r] = await read('2025-02-01');
assert.equal(r.valid, true);
assert.equal(r.actor, 'reviewer');
assert.equal(r.cents, 700);
assert.deepEqual(r.entry, entry);
const next = { ...command, id: randomUUID(), cents: 351 };
await assert.rejects(save(next), /review_conflict/);
next.seen = [command.id];
next.peerSeen = [command.id];
await assert.rejects(save({ ...next, cents: 352 }), /entry_used/);
await assert.rejects(
  save({ ...next, subject: { ...subject, basis: 'changed' } }),
  /review_conflict/
);
assert.equal(await save(next), next.id);
await db.exec('reset role;update accountant_transactions set amount=11;set role authenticated;');
assert.ok((await read()).every((x) => !x.valid));
await db.exec('reset role;delete from accountant_transactions;set role authenticated;');
assert.ok((await read()).every((x) => !x.valid));
await assert.rejects(save({ ...reversal, vault: 'shokry' }), /review_conflict/);
await save(reversal);
await assert.rejects(save(reversal), /review_conflict/);
await save({ ...reversal, id: next.id });
assert.ok((await read()).every((x) => x.voided && x.voidedBy === 'reviewer'));
await save({ ...command, id: randomUUID(), entry: null, peer: null, cents: 0 });
assert.equal((await read()).length, 3);
await assert.rejects(read('2023-01-01'), /invalid_period/);
await db.close();
console.log(
  'PASS cash review RPC authorization, shared allocations, paired dates, version checks, entry drift, reversal, notes'
);
