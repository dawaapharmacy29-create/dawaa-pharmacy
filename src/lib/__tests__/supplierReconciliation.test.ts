import { describe, it, expect } from 'vitest';
import type { AccountantTransaction } from '../accountantReport';
import {
  monthSummary,
  payList,
  supplierBalances,
  type PurchaseReviewData,
  type ReviewLine,
} from '../purchaseReview/ledger';
import {
  reconcilePeriod,
  duePerformance,
  traceCollections,
} from '../purchaseReview/reconciliation';
import {
  operatingMonth,
  compareShiftsWithLedger,
  type HandoverShift,
} from '../shiftLedgerComparison';
const branch = 'فرع شكري',
  second = 'فرع الشامي';
const range = { from: '2026-12-01', to: '2026-12-26' };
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
      day: '2026-12-19',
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
  date: '2026-12-19',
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
const shift = (over: Partial<HandoverShift> = {}): HandoverShift => ({
  id: 'x',
  branch,
  shift_type: 'مسائي',
  shift_date: '2027-01-01',
  recorded_at: '2027-01-01T02:00:00Z',
  submitted_by: null,
  cash_sales: 100,
  cash_handover: null,
  total_expenses: 15,
  total_sales: 150,
  visa_sales: 20,
  other_sales: 30,
  insta_sales: 0,
  vodafone_sales: 0,
  is_archived: false,
  ...over,
});
describe('supplier reconciliation', () => {
  it('allocates one payment to two cycles of its own branch without multiplying the cash out', () => {
    const r = reconcilePeriod(base(), [tx()], [], null, [branch, second], range);
    expect(r.rows[0].applies.map((x) => x.amount)).toEqual([100, 40]);
    expect(r.suppliers.find((x) => x.branch === branch)).toMatchObject({
      paid: 140,
      invoices: 2,
      net: 80,
    });
    expect(r.linked).toBe(140);
    expect(r.issued).toBe(140);
    expect(r.plan).toMatchObject({ due: 300, onTime: 100, late: 0, open: 200 });
    expect(r.net).toBeNull();
    expect(r.netShifts).toBeNull();
  });
  it('leaves a plausible but unapproved name in suspense, and ignores transfers in the supplier subtotal only', () => {
    const data = base();
    data.links = [];
    const r = reconcilePeriod(data, [tx()], [], null, [branch], range);
    expect(r).toMatchObject({ issued: 140, pending: 140, linked: 0 });
    expect(r.plan.onTime).toBe(0);
    data.links = [{ category: 'مورد تجريبي', ignored: true, supplier_code: null }];
    expect(reconcilePeriod(data, [tx()], [], null, [branch], range)).toMatchObject({
      issued: 0,
      otherOut: 140,
      linked: 0,
    });
  });
  it('requires the same id, branch, day, category and amount', () => {
    for (const mismatch of [
      { amount: 139.99 },
      { id: 'p2' },
      { category_name: 'other' },
      { date: '2026-12-17' },
      { vault_code: 'shamy' },
    ]) {
      const r = reconcilePeriod(base(), [tx(mismatch)], [], null, [branch, second], range);
      expect(r.rows[0].status).toBe('conflict');
      expect(r.linked).toBe(0);
    }
    expect(reconcilePeriod(base(), [], [], null, [branch], range).missing.length).toBe(1);
    expect(() => reconcilePeriod(base(), [tx(), tx()], [], null, [branch], range)).toThrow();
  });
  it('separates opening debt, on time cash, late cash and unpaid amounts', () => {
    const d = base();
    d.treasury![0].amount = 70;
    d.payments = [
      { id: 'initial', amount: -20, paid_on: '2026-11-01', supplier_code: 's', branch, note: null },
      { id: 'late', amount: 25, paid_on: '2026-12-21', supplier_code: 's', branch, note: null },
    ];
    const p = duePerformance(supplierBalances(d), [branch], range, d.today);
    expect(p).toMatchObject({ onTime: 50, late: 25, open: 25, due: 100, percent: 50 });
    expect(duePerformance(supplierBalances(d), [branch], range, '2026-12-20').percent).toBeNull();
  });
  it('flags a same-day manual counterpart without counting it as cash out twice', () => {
    const d = base();
    d.payments = [
      { id: 'outside', amount: 140, paid_on: '2026-12-19', supplier_code: 's', branch, note: null },
    ];
    const r = reconcilePeriod(d, [tx()], [], null, [branch], range);
    expect(r.rows[0].possibleManual).toBe(true);
    expect(r.issued).toBe(140);
  });
  it('keeps long windows out of this week and separates them for the same supplier', () => {
    const d = base();
    d.treasury = [];
    d.suppliers[0].pay_after_days = 0;
    d.suppliers[0].pay_until_days = 30;
    const balances = supplierBalances(d);
    expect(payList(balances, d.today, 'urgent')[0].amount).toBe(300);
    expect(payList(balances, d.today, 'flexible')[0].amount).toBe(80);
    expect(payList(balances, d.today)[0].amount).toBe(380);
  });
  it('counts drawer purchases only in the purchase summary and honors excluded lines', () => {
    const d = base();
    d.lines.push(
      line({ day: '2026-12-07', payment: 'cash', net: 30 }),
      line({ day: '2026-12-21', excluded: true })
    );
    expect(monthSummary(d, range).suppliers[0]).toMatchObject({
      invoices: 4,
      first: '2026-12-02',
      last: '2026-12-07',
      credit: 80,
      cash: 30,
    });
    expect(supplierBalances(d).find((b) => b.branch === branch)?.credit).toBe(180);
  });
  it('places an after-midnight closing in the correct month, includes other channels, excludes transfers and counts Visa once', () => {
    const rows = [shift(), shift({ id: 'archived', is_archived: true })];
    const placed = operatingMonth(rows, '2026-12');
    expect(placed).toHaveLength(1);
    expect(placed[0].shift_date).toBe('2026-12-31');
    expect(operatingMonth(rows, '2027-01')).toHaveLength(0);
    const input = {
      direction: 'in' as const,
      date: '2026-12-31',
      classification: 'مبيعات',
      amount: 50,
    };
    const transactions = [
      tx({ ...input, id: 'a', category_name: 'وارد نقدي', description: 'فيزا' }),
      tx({ ...input, id: 'b', category_name: 'تصفية حساب فرع' }),
    ];
    const last = compareShiftsWithLedger(
      transactions,
      placed,
      ['shokry'],
      '2026-12',
      '2026-12-31'
    ).at(-1);
    expect(last).toMatchObject({
      shiftCash: 85,
      shiftElectronic: 50,
      ledgerElectronic: 50,
      ledgerCash: 0,
    });
  });
  it('identifies estimated handovers and opposite channel differences even when the total agrees', () => {
    const income = { direction: 'in' as const, classification: 'مبيعات', date: '2026-12-19' };
    const r = reconcilePeriod(
      base(),
      [
        tx(),
        tx({ ...income, id: 'cash', amount: 80, category_name: 'مبيعات' }),
        tx({ ...income, id: 'visa', amount: 55, category_name: 'وارد نقدي', description: 'فيزا' }),
      ],
      [shift({ shift_date: income.date })],
      null,
      [branch],
      range
    );
    expect(r.netShifts).toBe(r.received);
    expect(r.estimatedCount).toBe(1);
    expect(r.handed - r.recordedCash).toBe(5);
    expect(r.transfers - r.recordedElectronic).toBe(-5);
  });
  it('respects period and branch across sales, cash, transfers, and spending', () => {
    const cash = {
      direction: 'in' as const,
      classification: 'مبيعات',
      category_name: 'مبيعات',
      amount: 90,
    };
    const r = reconcilePeriod(
      base(),
      [tx(), tx({ ...cash, id: 'r' }), tx({ ...cash, id: 'r2', vault_code: 'other' })],
      [shift({ shift_date: '2026-12-19', cash_handover: 81 })],
      [
        { branch, saleDate: '2026-12-19', netTotal: 150, invoicesCount: 3 },
        { branch: second, saleDate: '2026-12-19', netTotal: 500, invoicesCount: 2 },
      ],
      [branch],
      range
    );
    expect(r).toMatchObject({
      net: 150,
      shiftSales: 150,
      netShifts: 131,
      expectedCash: 85,
      cashExpenses: 15,
      handed: 81,
      transfers: 50,
      recordedCash: 90,
      recordedElectronic: 0,
      estimatedCount: 0,
      received: 90,
      issued: 140,
    });
    expect(r.days).toHaveLength(1);
    expect(r.days[0].count).toBe(3);
  });
});
describe('read-only cash tracing', () => {
  const receipt = (name: string, id: string, amount: number) =>
    tx({ id, amount, direction: 'in', classification: 'تحصيل الكتروني', category_name: name });
  it('keeps cash and Visa descriptions separate and does not assign other transfers to a wallet', () => {
    const r = traceCollections(
      [
        tx({
          direction: 'in',
          classification: 'مبيعات',
          category_name: 'وارد نقدي',
          description: 'فيزا',
          amount: 10.55,
        }),
        receipt('انستا', 'i', 9.5),
        receipt('فودافون كاش', 'v', 1.05),
        tx({
          id: 'cash',
          direction: 'in',
          classification: 'مبيعات',
          category_name: 'مبيعات',
          amount: 2,
        }),
      ],
      [shift({ insta_sales: 10, vodafone_sales: 1 })],
      '2027-01-04'
    );
    expect(r.channels.map((x) => x.recorded)).toEqual([1.05, 9.5, 10.55, 2, null]);
    expect(r.channels.map((x) => x.gap)).toEqual([-0.05, 0.5, 9.45, 83, null]);
    expect(r.incoming).toBe(23.1);
  });
  it('ages Visa by actual Cairo closure and never matches a different branch', () => {
    const x = shift({ shift_date: '2026-11-30', recorded_at: '2026-11-30T23:10:00Z' });
    const t = { ...receipt('فيزا', 'card', 30), date: '2026-12-03' };
    const a = traceCollections([t, { ...t, id: 'second', vault_code: 'shamy' }], [x], '2026-12-03');
    expect(a.visa).toMatchObject({ window: 20, recent: 0, aged: 0, unknown: 0 });
    expect(a.visa.candidates.map((x) => x.amount)).toEqual([20, 0]);
    expect(traceCollections([t], [x], '2026-12-04').visa.aged).toBe(20);
    expect(traceCollections([], [x], '2026-12-02').visa.recent).toBe(20);
    expect(traceCollections([], [shift({ recorded_at: null })], '2027-01-10').visa.unknown).toBe(
      20
    );
  });
  it('keeps a mirrored expense in both directions and separates advances without another deduction', () => {
    const a = { ...receipt('فودافون كاش', 'a', 17), source_details: { source_row: 9 } };
    const b = tx({
      classification: 'مصروفات ادارية',
      amount: 17,
      source_details: { source_row: 9 },
    });
    const r = traceCollections(
      [
        a,
        b,
        tx({ id: 'advance', classification: 'مرتبات', category_name: 'سلفه تجريبية', amount: 4 }),
      ],
      [],
      range.to
    );
    expect(r).toMatchObject({ incoming: 17, outgoing: 21, advancesTotal: 4 });
    expect(r.pairs).toHaveLength(1);
    expect(r.channels[0].submitted).toBeNull();
    expect(traceCollections([a, { ...b, vault_code: 'shamy' }], [], range.to).pairs).toHaveLength(
      0
    );
  });
  it('counts shifts once and keeps expense-only days with the original journal entry', () => {
    const s = shift({ shift_date: '2026-12-11', shift_type: 'صباحي' });
    const v = tx({ classification: 'مرتبات', category_name: 'أجور' });
    const d = reconcilePeriod(base(), [v], [s, { ...s, id: 'y' }], null, [branch], range);
    expect(d.days.find((t) => t.date === v.date)?.ledger).toEqual([v]);
    expect(d.days.find((t) => t.date === s.shift_date)).toMatchObject({
      repeated: ['صباحي'],
      absent: ['ليلي', 'مسائي'],
    });
    expect(() => reconcilePeriod(base(), [v], [s, s], null, [branch], range)).toThrow();
  });
});
