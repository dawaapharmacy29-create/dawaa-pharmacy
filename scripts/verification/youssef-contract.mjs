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
const row = { name: 'Fixture', code: '80635', shokry: 1, shami: 2, price: null, stock_shami: { low: null, high: null, expiry: null } };
const result = stockResult(choice, [row, { ...row, code: '1000' }], cairoToday(), true);
assert.equal(result.products.length, 1);
assert.equal(result.products[0].branch, 'فرع الشامي');
assert.equal(result.products[0].price, null);
assert.equal(stockResult(choice, [row], '2026-12-27', true).products, undefined);
assert.equal(
  stockResult(choice, [{ ...row, stock_shami: { ...row.stock_shami, expiry: '2026-12-01' } }], cairoToday(), true).products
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

// Check arguments and actual computed prices, not just which tool was selected.
const { parsePayrollAmount } = api('youssefAmounts');
const { offer: makeOffer, offerProblem } = api('youssefDesign');
for (const text of [
  'خصم من الموظف أحمد محمد بسبب تأخير ١٥ دقيقة',
  'خصم من الموظف أحمد محمد بسبب غياب يوم ٢٧/١٢',
  'اخصم من الموظف أحمد محمد كود ٢٢٥',
  'خصم من أحمد محمد ١٥ دقيقة',
  'خصم ٣٠٪ من الموظف',
  'خصم ٤٠ جنيه و٥٠ جنيه',
  'خصم ٥٠٫١٢٣ جنيه',
  'خصم ٠ جنيه',
  'خصم ١٠٠٠٠١ جنيه',
]) assert.equal(parsePayrollAmount(text), null, text);
assert.equal(parsePayrollAmount('اخصم ٥٠٫٢٥ ج من أحمد محمد بسبب تأخير ١٥ دقيقة'), 50.25);
const withCode = 'خصم من الموظف أحمد محمد كود ٢٢٥ مبلغ ٥٠ جنيه بسبب تأخير';
assert.equal(parsePayrollAmount(withCode), 50);
assert.equal(planAssistant(withCode)[0].kind, 'clarify');

const candidate = { ...result.products[0], price: 200, expiry: null };
function designPlan(text, previous = [], code) {
  const plans = planAssistant(text, previous, null, code);
  assert.equal(plans.length, 1);
  assert.equal(plans[0].kind, 'design', text);
  const c = plans[0].choice;
  return { ...c, show: !c.hidePrice, discount: c.discount ?? 0, headline: 'اختيارات دواء' };
}
const fixed = designPlan('اعمل ستوري لصنف 80635 خصم ٣٠ ج');
const percent = designPlan('اعمل ستوري لصنف 80635 خصم ٣٠٪ لمدة ٣ أيام في الشامي');
assert.equal(makeOffer(candidate, fixed).price, '170.00 ج.م');
assert.equal(makeOffer(candidate, percent).price, '140.00 ج.م');
assert.equal(percent.term, '80635');
assert.equal(percent.branch, 'فرع الشامي');
assert.equal(percent.days, undefined);
assert.equal(percent.durationDays, 3);
assert.match(makeOffer(candidate, percent).caption, /لمدة 3 أيام/);
assert.doesNotMatch(makeOffer(candidate, percent).caption, /فرع|الشامي/);
const final = designPlan('اعمل ستوري لصنف 80635 بسعر 100 جنيه بدل 150');
assert.ok(offerProblem(candidate, final));
assert.throws(() => makeOffer(candidate, final));
assert.equal(makeOffer({ ...candidate, price: 150 }, final).price, '100.00 ج.م');
assert.throws(() => makeOffer({ ...candidate, price: null }, fixed));
assert.throws(() => makeOffer({ ...candidate, price: 30 }, fixed));
assert.equal(planAssistant('اعمل ستوري بخصم ٣٠ جنيه و٢٠٪')[0].kind, 'clarify');
assert.equal(planAssistant('اعمل ستوري بخصم ٣٠ جنيه و٥٠ جنيه')[0].kind, 'clarify');
assert.equal(planAssistant('اعمل ستوري بخصم ٣٠٠٪')[0].kind, 'clarify');
const quiet = designPlan('صمملي ستوري لمنتج كابكسي خصم ٣٠٪ وماتكتبش السعر');
assert.equal(quiet.show, false);
assert.doesNotMatch(makeOffer(candidate, quiet).caption, /ج\.م|بدل/);
const idle = designPlan('صمم ستوري لأصناف كوزمو راكدة من ٦٠ يوم لمدة ٣ أيام في الشامي خصم ٣٠٪');
assert.equal(idle.days, 60);
assert.equal(idle.durationDays, 3);
const priorStock = [{ ...question, branch: 'فرع شكري' }];
for (const text of ['اعمل ستوري عليه خصم ٣٠٪', 'اعمل ستوري للصنف ده'])
  assert.equal(designPlan(text, priorStock, '80635').term, '80635');
// Replay the owner’s follow-up, including a fresh branch choice.
const follow = planAssistant('طب والشامي؟', priorStock, null, '80635')[0];
assert.equal(follow.kind, 'stockItem');
assert.equal(follow.choice.term, '80635');
assert.equal(follow.choice.branch, 'فرع الشامي');
const inShami = [{ ...question, branch: follow.choice.branch }];
for (const phrase of [
  'اعمللي عليه ستوري',
  'اعملي عليه ستوري',
  'اعمل لي عليه ستوري',
  'إعملى عليها ستورى',
  'جهز لي عليه ستوري',
  'اعمل ستوري ليه',
  'اعمله ستوري',
  'عاوزله ستوري',
  'اعملي عليه ستوري لو سمحت',
  'اعمل لي ستوري للصنف ده',
]) {
  const design = designPlan(phrase, inShami, follow.choice.term);
  assert.equal(design.term, '80635', phrase);
  assert.equal(design.branch, 'فرع الشامي', phrase);
  assert.equal(planAssistant(phrase)[0].kind, 'clarify', phrase);
  assert.equal(
    planAssistant(phrase, [{ ...question, topic: 'sales' }], null, '80635')[0].kind,
    'clarify',
    phrase
  );
}
const hidden = designPlan('اعمللي عليه ستوري خصم ٣٠٪ من غير أسعار', inShami, '80635');
assert.deepEqual(
  [hidden.term, hidden.branch, hidden.discount, hidden.show],
  ['80635', 'فرع الشامي', 30, false]
);
assert.equal(designPlan('اعملي ستوري لصنف ١٢٢٨٧', inShami, '80635').term, '12287');
assert.equal(designPlan('اعمل لي ستوري لكابكسي', inShami, '80635').term, 'capixy');
assert.equal(planAssistant('اعملي عليه ستوري', inShami)[0].kind, 'clarify');
assert.equal(
  planAssistant('اعملي عليه ستوري خصم من راتب الموظف', inShami, null, '80635')[0].kind,
  'clarify'
);
const withBranchStock = { ...row, stock_shokry: { low: 80, high: 80, expiry: null } };
const blocked = stockResult(
  { ...hidden, branch: 'فرع شكري' },
  [withBranchStock],
  cairoToday(),
  true
);
assert.equal(blocked.code, '80635');
assert.equal(blocked.products.length, 0);
assert.match(blocked.text, /80635.*\nفرع شكري.*الرصيد 1.*الحد الأدنى للتصميم 2/);
const resolved = stockResult(hidden, [withBranchStock], cairoToday(), true);
assert.match(resolved.text, /كود 80635 · فرع الشامي/);
assert.equal(resolved.products.length, 1);
const stale = stockResult(hidden, [withBranchStock], '2026-12-26', true);
assert.equal(stale.products, undefined);
assert.match(stale.text, /حدّث الملف/);
const ambiguous = stockResult(
  { ...hidden, term: 'Fixture' },
  [row, { ...row, code: '99999' }],
  cairoToday(),
  false
);
assert.equal(ambiguous.code, undefined);
assert.equal(planAssistant('اعمللي عليه ستوري', inShami, null, ambiguous.code)[0].kind, 'clarify');
const switched = planAssistant('رصيد صنف 12773 في الفرع التاني', priorStock, null, '80635')[0];
assert.equal(switched.choice.term, '12773');
assert.equal(switched.choice.branch, 'فرع الشامي');
assert.equal(planAssistant('رصيد صنف 12773 في مخزن د معاذ لوحده')[0].kind, 'clarify');
assert.equal(planAssistant('د محمد شبل باع ليسته بكام الدورة اللي فاتت')[0].kind, 'clarify');
const month = planAssistant('قارن مبيعات شكري الشهر ده باللي فات')[0].q;
assert.deepEqual(month.comparison, { startDate: '2026-11-01', endDate: '2026-11-28' });
assert.deepEqual(planAssistant('ايه اللي اختلف الشهر ده عن اللي فات', [month])[0].q.comparison, month.comparison);
assert.equal(planAssistant('مبيعات شكري من بداية الدورة لحد امبارح')[0].q.period.endDate, '2026-12-27');
const pair = planAssistant('هات مبيعات الشامي وتارجت شكري');
assert.equal(pair.length, 2);
assert.equal(pair[0].q.branch, 'فرع الشامي');
assert.equal(pair[1].key, 'target');
assert.equal(pair[1].choice.branch, 'فرع شكري');
const weekly = planAssistant('راجعلي مشتريات شكري الأسبوع ده والفواتير الصغيرة')[0];
assert.equal(weekly.key, 'small');
assert.deepEqual(weekly.choice.purchasePeriod, { startDate: '2026-12-26', endDate: '2026-12-28' });
assert.equal(planAssistant('فواتير المشتريات الصغيرة امبارح لحد ٥٠٠ جنيه')[0].choice.valueLimit, 500);
assert.equal(planAssistant('فواتير المشتريات الصغيرة امبارح أقل من ٥٠٠ جنيه')[0].kind, 'clarify');
console.log('Payroll amounts, product continuity, cash offers, dates and purchase filters passed');
