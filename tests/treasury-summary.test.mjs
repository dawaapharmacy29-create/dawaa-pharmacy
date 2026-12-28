// node --experimental-strip-types --test tests/treasury-summary.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { balanceBeforeMovement, currentBalance, filtersForView, money, summarizeMovements } from '../src/lib/treasurySummary.ts';

const base = {
  date: '2026-12-26', vault_code: 'a', direction: 'in', amount: 125.25,
  classification: 'غير مصنف', category_name: 'المورد', running_balance: 825,
};
const rows = [
  base,
  { ...base, date: '2026-12-01', direction: 'out', amount: 200 },
  { ...base, vault_code: 'b', amount: '10.50' },
  { ...base, classification: 'مبيعات', category_name: null, amount: 50 },
];

test('month and exports ignore hidden ledger fields but keep the chosen vault', () => {
  const criteria = { vault: 'a', query: 'supplier', direction: 'out', itemName: 'x',
    category: 'مخازن', from: '2026-12-02', to: '2026-12-03' };
  for (const tab of ['overview', 'history', 'shifts', 'suppliers']) {
    assert.deepEqual(filtersForView(tab, criteria),
      { vault: 'a', query: '', direction: '', category: '', from: '', to: '' });
  }
  assert.deepEqual(filtersForView('ledger', criteria), criteria);
  assert.equal(filtersForView('overview', { ...criteria, vault: null }).vault, null);
});

test('every day and classification reconciles, with identical names in both directions', () => {
  const original = structuredClone(rows);
  const s = summarizeMovements(rows);
  assert.deepEqual([s.count, s.incoming, s.outgoing, s.net], [4, 185.75, 200, -14.25]);
  assert.deepEqual(s.daily, [
    { date: '2026-12-01', incoming: 0, outgoing: 200 },
    { date: '2026-12-26', incoming: 185.75, outgoing: 0 },
  ]);
  assert.deepEqual(s.groups.in.map(g => [g.name, g.total, g.count]),
    [['غير مصنف',135.75,2],['مبيعات',50,1]]);
  assert.equal(s.groups.out.length, 1);
  assert.deepEqual(s.groups.out[0].items.get('المورد'), { count: 1, total: 200 });
  assert.deepEqual(s.groups.in[0].items.get('المورد'), { count: 2, total: 135.75 });
  assert.equal(s.groups.in[1].items.get('بدون بند').total, 50);
  assert.deepEqual(rows, original);
});

test('an empty period shows no dummy categories and a real zero movement remains visible', () => {
  const empty = summarizeMovements([]);
  assert.deepEqual(empty.groups, { in: [], out: [] });
  assert.equal(empty.count, 0);
  assert.equal(summarizeMovements([{ ...base, amount: 0 }]).groups.in[0].count, 1);
});

test('all-time balances include negatives but never stand in for period cash flow or missing data', () => {
  assert.equal(currentBalance([{balance: 100}, {balance: -145.75}]), -45.75);
  assert.equal(currentBalance([{balance: 0}]), 0);
  assert.equal(currentBalance([]), null);
  assert.equal(currentBalance([{balance: 70}, {balance: null}]), null);
  assert.equal(money(null), 'غير متاح');
});

test('prior balance reverses only the posted movement, independent of filters, vault or order', () => {
  const before = (direction, amount, running_balance) =>
    balanceBeforeMovement({ direction, amount, running_balance });
  assert.equal(before('out', 4500, -936225), -931725);
  assert.equal(before('out', 0.29, -0.14), 0.15);
  assert.equal(before('in', 0.29, 0.28), -0.01);
  assert.equal(before('in', 36, 36), 0);
  assert.equal(before('in', 0, -38.75), -38.75);
});

test('missing, unsafe or sub-piastre inputs cannot manufacture a prior balance', () => {
  for (const value of [null, undefined, NaN, Infinity, 0.001, Number.MAX_SAFE_INTEGER]) {
    assert.equal(balanceBeforeMovement({direction:'out', amount:value, running_balance:70}), null);
    assert.equal(balanceBeforeMovement({direction:'in', amount:1, running_balance:value}), null);
  }
  assert.equal(balanceBeforeMovement({direction:'unknown', amount:4, running_balance:7}), null);
});
