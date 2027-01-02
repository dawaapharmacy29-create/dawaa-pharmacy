import { expect, it, vi } from 'vitest';
import { followRequest } from '../../src/lib/youssefItems';
import {
  moneyReport,
  supplierReport,
  teamReport,
  watchKey,
  week,
} from '../../src/lib/youssefFollow';
import { number as n } from '../../src/lib/youssefMorning';
import type { AccountantReport, AccountantTransaction } from '../../src/lib/accountantReport';
import type { PurchaseReviewData, ReviewLine } from '../../src/lib/purchaseReview/ledger';
import type { BranchRosterRow } from '../../src/lib/attendance/attendanceBreakdownService';
import type { BranchPerformanceWindow } from '../../src/lib/evaluations/doctorDecisionDataService';
vi.mock('@/lib/supabase', () => ({ supabase: {} }));
const branch = 'فرع شكري',
  second = 'فرع الشامي',
  today = '2026-12-27';
const line = (over: Partial<ReviewLine> = {}): ReviewLine => ({
  day: '2026-11-01',
  branch,
  store: 'A',
  payment: 'credit',
  supplier_code: 's',
  invoices: 2,
  net: 100,
  ...over,
});
const base = (): PurchaseReviewData => ({
  today: '2026-12-27',
  from: '2026-09-01',
  track_from: '2026-11-01',
  uploads: [],
  suppliers: [
    {
      name: 'مورد تجريبي',
      code: 's',
      month_start_day: 1,
      pay_after_days: 9,
      pay_until_days: 19,
      excluded: false,
      note: null,
    },
  ],
  lines: [
    line(),
    line({ day: '2026-12-02', net: 80 }),
    line({ branch: second, store: 'B', net: 200 }),
  ],
  payments: [],
  treasury: [
    {
      id: 'p1',
      branch,
      day: '2026-12-23',
      category: 'مورد تجريبي',
      amount: 140,
      description: null,
    },
  ],
  links: [{ category: 'مورد تجريبي', ignored: false, supplier_code: 's' }],
});
const tx = (over: Partial<AccountantTransaction> = {}): AccountantTransaction => ({
  id: 'p1',
  direction: 'out',
  date: '2026-12-23',
  vault_code: 'shokry',
  amount: 140,
  classification: 'شركات',
  category_name: 'مورد تجريبي',
  description: null,
  created_by_name: null,
  source_details: {},
  running_balance: 0,
  is_offset_pair: false,
  ...over,
});

const report = (
  month: string,
  transactions: AccountantTransaction[],
  cutoff = '2026-12-26',
): AccountantReport => ({
  month,
  months: ['2026-08', '2026-09'],
  today: '2026-12-27',
  synced_at: '2026-12-27T03:00:00Z',
  last_error: null,
  history: [],
  transactions,
  vaults: ['shokry', 'shamy'].map((code) => ({
    code,
    name: code,
    opening_balance: 0,
    opening_date: '2026-08-01',
    incoming: 0,
    outgoing: 0,
    balance: 0,
    last_date: cutoff,
    period_opening: 0,
    period_incoming: 0,
    period_outgoing: 0,
    source_details: {},
  })),
});

it('opens only the requested owner view, preserving other periods and actions', () => {
  expect(followRequest('يا يوسف الفلوس راحت فين في شكري؟')).toEqual({ tab: 'cash', branch });
  expect(followRequest('راجعلي حسابات الموردين في الشامي')).toEqual({
    tab: 'vendors',
    branch: second,
  });
  expect(followRequest('متابعة أداء الموظفين')).toEqual({ tab: 'team', branch: null });
  expect(followRequest('ابعت للموظفين متابعة الفلوس')).toBeNull();
  expect(followRequest('حسابات الموردين الشهر اللي فات')).toBeNull();
  expect(followRequest('اعمل مهمة مراجعة أداء الموظفين')).toBeNull();
  expect(week('2027-01-02')).toEqual({ from: '2026-12-26', to: '2027-01-01' });
});
it('separates absolute sales deposits, cash flow and supplier destinations, with no partial verdicts', () => {
  const transactions = [
    tx({
      id: 'sale',
      direction: 'in',
      classification: 'مبيعات',
      amount: 200.75,
      category_name: 'وارد نقدي',
    }),
    tx(),
    tx({ id: 'other', vault_code: 'shamy' }),
    tx({ id: 'offset', is_offset_pair: true }),
    tx({ id: 'offset-other-leg', direction: 'in', is_offset_pair: true }),
  ];
  const months = [{ report: report('2026-12', transactions), shifts: [], sales: null }];
  const r = moneyReport(months, null, branch, today, true);
  expect(r.totals.slice(0, 3).map((x) => x[1])).toEqual(
    [200.75, 60.75, 140].map((v) => n(v) + ' ج'),
  );
  expect(r.totals.slice(-2).map((x) => x[1])).toEqual([n(140) + ' ج', n(140) + ' ج']);
  expect(r.rows).toHaveLength(0);
  expect(r.notes.join()).toContain('تسوية');
  expect(r.notes.join()).toContain('متأخرة');
  const empty = moneyReport(
    [{ ...months[0], report: report('2026-12', [], '2026-11-01') }],
    [],
    branch,
    today,
    false,
  );
  expect(empty.totals[0][1]).toBe('غير متاح');
  expect(empty.rows[0].facts).not.toContain('المتبقي');
});
it('excludes waived and unfinished closings from the queue without discarding their ledger movements', () => {
  const day = '2027-01-02';
  const r = moneyReport(
    ['2026-12', '2027-01'].map((month) => ({
      report: {
        ...report(month, month === '2026-12' ? [tx({ date: '2026-12-30' })] : [], '2027-01-01'),
        today: day,
      },
      shifts: [],
      sales: [],
    })),
    [],
    branch,
    day,
    false,
    new Date('2027-01-02T12:00:00Z'),
  );
  expect(r.rows.filter((x) => !x.older)).toHaveLength(3);
  expect(r.rows.some((x) => x.id >= 'day:2026-12-29')).toBe(false);
  expect(r.totals[2][1]).toBe(n(140) + ' ج');
  expect(r.notes.join()).toContain('مستثناة');
});
it('uses exact treasury identities and excludes another branch, unlinked items stay separate from debt', () => {
  const ledger = base();
  ledger.treasury.push({ ...ledger.treasury[0], id: 'p2', category: 'مخازن', amount: 30 });
  const t = tx({ id: 'p2', amount: 30, category_name: 'مخازن' });
  const r = supplierReport(
    ledger,
    [report('2026-12', [tx(), t, tx({ id: 'p3', vault_code: 'shamy' })])],
    branch,
    today,
    false,
  );
  expect(r.totals.slice(-2).map((x) => x[1])).toEqual([n(140) + ' ج', n(30) + ' ج']);
  expect(r.rows.find((x) => x.id === 'tx:p2')?.action).toContain('مش مربوط');
  expect(r.rows.filter((x) => x.id.startsWith('tx:'))).toHaveLength(2);
  const vendor = r.rows.find((x) => x.id === 'vendor:s')!;
  expect(vendor.title).toContain(n(40) + ' ج');
  expect(watchKey('vendors', branch, vendor)).not.toBe(watchKey('vendors', second, vendor));
  const conflict = supplierReport(
    ledger,
    [report('2026-12', [tx({ amount: 91 })])],
    branch,
    today,
    false,
  );
  expect(conflict.rows[0].action).toContain('المبلغ');
  expect(conflict.totals[2][1]).toBe(n(0) + ' ج');
  expect(supplierReport(ledger, null, branch, today, false).totals).toHaveLength(2);
});
const staff = (id: string): BranchRosterRow => ({
  staff_id: id,
  staff_name: 'اسم متشابه',
  actual_worked_days: 5,
  late_days: 1,
  total_late_minutes: 22,
  needs_review_days: 0,
  absence_review_days: 0,
  system_review_days: 0,
  total_worked_hours: 44,
  total_overtime_hours: 0,
  role: null,
  join_date: null,
  tenure_days: null,
  risk_level: 'none',
  risk_reasons: [],
});
it('never joins names or assumes that a missing or pending period is a successful one', () => {
  const r = teamReport(
    [staff('one'), { ...staff('two'), needs_review_days: 1 }],
    [staff('two')],
    null,
    branch,
    today,
  );
  expect(r.rows[0].facts).toContain('غير مكتملة');
  expect(r.rows[1].action).toContain('البصمات');
  expect(r.rows.every((x) => !x.action.includes('الأسبوعين'))).toBe(true);
  expect(teamReport([staff('one')], [staff('one')], null, branch, today).rows[0].action).toContain(
    'الأسبوعين',
  );
  expect(() => teamReport(null, null, null, branch, today)).toThrow();
  expect(() => teamReport([staff('one'), staff('one')], null, null, branch, today)).toThrow();
});
it('uses actual branch windows by staff id across home branches, hides unreliable productivity', () => {
  const start = '2026-12-26';
  const performance: BranchPerformanceWindow = {
    branch,
    windowStart: start,
    windowEnd: '2027-01-26',
    dataAsOf: '2027-01-04',
    ambiguousNames: [],
    cycles: [{ start, endExclusive: '2027-01-26' }],
    branchCycles: [{ start, invoices: 150, doctorInvoices: 150, ambiguousInvoices: 0 }],
    doctors: ['one', 'two', 'three'].map((staffId) => ({
      staffId,
      homeBranch: second,
      name: 'اسم متشابه',
      active: true,
      cycles: [
        {
          start,
          attendance: { available: true, pendingReviewDays: staffId === 'two' ? 1 : 0 },
          sales: {
            salesAll: 6000,
            invoicesAll: 50,
            customers: 10,
            directInvoices: 50,
            aliasInvoices: 0,
          },
          ambiguousInvoices: 0,
          unmatched: { invoices: 0, sales: 0 },
          shifts: {
            morning: { hours: 60, sales: 6000, days: 7, lateDays: 0, invoices: 50, pendingDays: 0 },
          },
        },
      ],
    })),
  };
  const run = (b: typeof branch | typeof second) =>
    teamReport([staff('other')], null, performance, b, '2027-01-05');
  expect(run(second).rows).toHaveLength(1);
  const r = run(branch);
  expect(r.rows.find((x) => x.id === 'staff:one')?.facts).toContain(n(100) + ' ج في الساعة');
  expect(r.rows.find((x) => x.id === 'staff:two')?.facts).not.toContain('في الساعة');
  expect(r.rows[0].facts).not.toContain('في الساعة');
  performance.dataAsOf = '2026-12-30';
  expect(run(branch).rows.every((x) => !x.facts.includes('في الساعة'))).toBe(true);
});

it('points out opposite balances on one code, without netting branch accounts', () => {
  const data = base();
  data.treasury[0].amount = 230;
  const r = supplierReport(data, null, branch, today, false);
  expect(r.rows[0].title).toContain('لينا ' + n(50));
  expect(r.rows[0].facts).toContain(second + ' · علينا ' + n(200));
  expect(r.rows[0].action).toContain('كل حساب مستقل');
});
