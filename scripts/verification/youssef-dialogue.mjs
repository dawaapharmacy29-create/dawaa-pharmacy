import { buildSync } from 'esbuild';
import { cases } from './youssef-cases.mjs';
import { writeFileSync, readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const baseline = process.argv.includes('--baseline');
const entryPoints = ['src/lib/' + (baseline ? 'youssefConversation' : 'youssefIntent') + '.ts'];
const output = buildSync({
  entryPoints,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  write: false,
});
const module = { exports: {} };
new Function('module', output.outputFiles[0].text)(module);
const api = module.exports;
const ActualDate = Date;
globalThis.Date = class extends ActualDate {
  constructor(...args) {
    super(...(args.length ? args : ['2026-12-28T12:00:00Z']));
  }
};
const page = baseline ? readFileSync('src/pages/YoussefWorkspace.tsx', 'utf8') : '';
function measure(input, prior) {
  const history = prior
    ? [
        {
          topic: prior,
          branch: 'فرع شكري',
          period: prior === 'stock' ? null : { startDate: '2026-12-01', endDate: '2026-12-27' },
          comparison: null,
        },
      ]
    : [];
  const item = prior === 'stock' ? '80635' : undefined;
  if (baseline) {
    // Reproduce the original workspace's greeting and payroll shortcuts ahead of planQuestion.
    assert(page.includes('خصومات|عروض|منتج|فاتوره|صنف|سعر|مبيعات'));
    const s = api.clean(input);
    if (/^(اهلا|ازيك|صباح الخير|مساء الخير|سلام|يا يوسف|السلام عليكم|يوسف)$/.test(s)) return 'chat';
    if (/خصم/.test(s) && !/خصومات|عروض|منتج|فاتوره|صنف|سعر|مبيعات/.test(s)) return 'payroll';
    const p = api.planQuestion(input, history);
    return p?.topic || (p?.message ? 'clarify' : api.creative.test(s) ? 'advice' : 'other');
  }
  return api
    .planAssistant(input, history, null, item)
    .map((p) => (p.kind === 'report' ? (p.aligned ? 'aligned' : p.q.topic) : p.kind))
    .join('+');
}
assert(
  cases.length >= 100 && new Set(cases.map((x) => x.input + '@' + x.prior)).size === cases.length
);
const rows = cases.map(({ input, prior, expected }) => ({
  input,
  prior,
  expected,
  actual: measure(input, prior),
}));
const failed = rows.filter((x) => x.expected !== x.actual);
console.log(rows.length - failed.length + '/' + rows.length, 'routing cases passed');
if (process.argv.includes('--record'))
  writeFileSync(
    'docs/youssef/' + (baseline ? 'before' : 'after') + '.json',
    JSON.stringify(rows, null, 2) + '\n'
  );
if (!baseline && failed.length) {
  console.table(failed);
  process.exitCode = 1;
}
