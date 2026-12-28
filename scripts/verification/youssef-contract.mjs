import { buildSync } from 'esbuild';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
const api = (entry) => {
  const output = buildSync({
    entryPoints: ['src/lib/' + entry + '.ts'],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    write: false,
    external: ['./inventory/stock'],
  });
  const module = { exports: {} };
  new Function('module', 'require', output.outputFiles[0].text)(module, require);
  return module.exports;
};
const { planAssistant, completedCycles } = api('youssefIntent');
const { cairoToday } = api('youssefConversation');
const { saveMemory, readMemory } = api('youssefMemory');
const { stockResult } = api('youssefLookup');
const actual = Date;
globalThis.Date = class extends actual {
  constructor(...args) {
    super(...(args.length ? args : ['2026-12-27T22:05:00Z']));
  }
};
assert.equal(cairoToday(), '2026-12-28');
const [sale, late] = planAssistant('هات مبيعات شكري امبارح وقولي مين اتأخر في الشامي');
assert.deepEqual(
  [sale.q.branch, sale.q.period.startDate, late.q.branch, late.q.period.startDate],
  ['فرع شكري', '2026-12-27', 'فرع الشامي', '2026-12-28']
);
assert.deepEqual(completedCycles('2026-12-28'), {
  period: { startDate: '2026-12-26', endDate: '2026-12-27' },
  comparison: { startDate: '2026-11-26', endDate: '2026-11-27' },
});
assert.equal(completedCycles('2026-12-26'), null);
for (let m = 0; m < 24; m++)
  for (let i = 0; i < 31; i++) {
    const today = new Date(Date.UTC(2026, m, i + 1)).toISOString().slice(0, 10);
    const ranges = completedCycles(today);
    if (!ranges) {
      assert(today.endsWith('-26'));
      continue;
    }
    const { period: a, comparison: b } = ranges;
    assert.equal(
      Date.parse(a.endDate) - Date.parse(a.startDate),
      Date.parse(b.endDate) - Date.parse(b.startDate)
    );
    assert(
      b.endDate < a.startDate &&
        a.endDate < today &&
        a.startDate.endsWith('-26') &&
        b.startDate.endsWith('-26')
    );
  }
const [offer] = planAssistant('اعمللي ستوري لكابكسي خصم ٣٠٪');
assert.equal(offer.choice.discount, 30);
assert.equal(offer.choice.term, 'capixy');
const [conditional] = planAssistant('صنف 80635 عندنا منه كام؟ اعمل ستوري لو فيه علبتين', [sale.q]);
const choice = conditional.choice;
assert.equal(choice.term, '80635');
assert.equal(choice.minimum, 2);
assert.equal(choice.branch, null);
assert.equal(planAssistant('رصيد مخزن د وائل من صنف ٨٠٦٣٥')[0].choice.branch, 'فرع شكري');
assert.equal(planAssistant('رصيد مخزن د معاذ من صنف ٨٠٦٣٥')[0].choice.branch, 'فرع الشامي');
const row = { name: 'Fixture', code: '80635', shokry: 1, shami: 2, price: null };
const result = stockResult(choice, [row, { ...row, code: '1000' }], cairoToday(), true);
assert.equal(result.products.length, 1);
assert.equal(result.products[0].branch, 'فرع الشامي');
assert.equal(result.products[0].price, null);
assert.equal(stockResult(choice, [row], '2026-12-27', true).products, undefined);
assert.equal(
  stockResult(choice, [{ ...row, nearest_expiry: '2026-12-01' }], cairoToday(), true).products
    .length,
  0
);
assert.throws(() => stockResult(choice, [row], null, true));
const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => mem.get(k) ?? null,
  setItem: (k, v) => mem.set(k, v),
  removeItem: (k) => mem.delete(k),
};
const question = {
  topic: 'stock',
  branch: 'فرع الشامي',
  comparison: null,
  period: null,
  at: Date.now(),
  password: 'unsafe',
};
saveMemory('a', {
  entries: [question],
  itemCode: '80635',
  apiKey: 'unsafe',
  history:[{entries:[question], itemCode:'80635', text:'unsafe'},{entries:[],password:'unsafe'}],
  options: { concise: true, secret: 'unsafe' },
});
assert(!mem.get('a').includes('unsafe'));
assert.equal(readMemory('b').entries.length, 0);
assert.equal(readMemory('a').history.length,1);
assert.equal(readMemory('a').history[0].itemCode,'80635');
assert.equal(
  planAssistant('باقي منه كام', readMemory('a').entries, null, readMemory('a').itemCode)[0].choice
    .term,
  '80635'
);
assert.equal(
  saveMemory('a', { entries: [{ ...question, topic: 'sales' }], itemCode: '80635' }).itemCode,
  undefined
);
saveMemory('a', { entries: [] });
assert.equal(mem.size, 0);
console.log(
  'Cairo cutover, 744 cycle boundaries, split requests, lookup, eligibility and scoped memory passed'
);
