import { describe, it, expect } from 'vitest';
import type { AccountantReport, AccountantTransaction } from '../accountantReport';
import type { HandoverShift } from '../shiftLedgerComparison';
import { auditMonths, dailyCashAudit } from '../purchaseReview/dailyCashAudit';
const branch = 'فرع شكري';
const shift = (
  id: string,
  date: string,
  card: number,
  close = date,
  b = branch
): HandoverShift => ({
  id,
  branch: b,
  shift_type: 'صباحي',
  shift_date: date,
  recorded_at: close + 'T10:00:00Z',
  submitted_by: null,
  cash_sales: 100,
  cash_handover: 80,
  total_expenses: 20,
  total_sales: 100 + card,
  visa_sales: card,
  insta_sales: 0,
  vodafone_sales: 0,
  other_sales: 0,
  is_archived: false,
});
const tx = (
  id: string,
  date: string,
  amount: number,
  vault_code = 'shokry',
  over: Partial<AccountantTransaction> = {}
): AccountantTransaction => ({
  id,
  date,
  amount,
  vault_code,
  direction: 'in',
  classification: 'مبيعات',
  category_name: 'وارد نقدي',
  description: 'فيزا',
  created_by_name: null,
  running_balance: 0,
  is_offset_pair: false,
  source_details: {},
  ...over,
});
const report = (
  month: string,
  transactions: AccountantTransaction[],
  cutoff = '2026-09-04'
): AccountantReport => ({
  month,
  months: ['2026-08', '2026-09'],
  today: '2026-09-06',
  synced_at: '2026-09-06T03:00:00Z',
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
describe('multi-month cash audit', () => {
  it('bounds months including February and year transitions', () => {
    expect(auditMonths('2026-12', '2027-03')).toEqual(['2026-12', '2027-01', '2027-02', '2027-03']);
    expect(() => auditMonths('2026-01', '2027-01')).toThrow();
    expect(() => auditMonths('2026-13', '2026-13')).toThrow();
  });
  it('allocates a future-month settlement only to eligible older same-branch lots without reusing it', () => {
    const aug = '2026-08-31',
      sep = '2026-09-03';
    const result = dailyCashAudit(
      [
        {
          report: report('2026-08', [tx('early', '2026-08-30', 50)]),
          shifts: [shift('old', aug, 100)],
          sales: null,
        },
        {
          report: report('2026-09', [
            tx('pay', '2026-09-02', 70),
            tx('pay2', '2026-09-04', 60),
            tx('other', '2026-09-04', 200, 'shamy'),
          ]),
          shifts: [shift('new', sep, 100)],
          sales: null,
        },
      ],
      ['shokry', 'shamy']
    );
    expect(result[0].card?.allocations.map((a) => [a.shift.id, a.amount])).toEqual([
      ['old', 7000],
      ['old', 3000],
    ]);
    expect(result[0].card?.unassigned.map((x) => x.amount)).toEqual([5000, 3000]);
    expect(result[0].card?.pending).toBe(10000);
    expect(result[0].card?.older).toBe(0);
    expect(result[1].gap).toBeNull();
  });
  it('keeps missing shifts, receipts without shifts and beyond-cutoff days visibly distinct', () => {
    const r = dailyCashAudit(
      [
        {
          report: report('2026-09', [
            tx('cash', '2026-09-02', 50, 'shokry', { category_name: 'مبيعات', description: null }),
          ]),
          shifts: [shift('one', '2026-09-01', 0), shift('future', '2026-09-05', 0)],
          sales: null,
        },
      ],
      ['shokry']
    )[0];
    expect(r.days[1]).toMatchObject({
      handover: null,
      gap: null,
      incoming: 5000,
      running: 3000,
      invoiceTotal: null,
    });
    expect(r.days[4]).toMatchObject({ covered: false, gap: null, running: null });
    expect(r.monthly[0]).toMatchObject({
      days: 4,
      paired: 1,
      gap: 3000,
      missing: 11,
      unmatchedDayReceipts: 5000,
    });
    expect(r.gap).toBe(3000);
  });
  it('does not subtract supplier spending from receipts and flags equal receipts', () => {
    const when = '2026-09-01';
    const cash = { category_name: 'مبيعات', description: null };
    const r = dailyCashAudit(
      [
        {
          report: report('2026-09', [
            tx('a', when, 50, 'shokry', cash),
            tx('b', when, 50, 'shokry', cash),
            tx('supplier', when, 30, 'shokry', { direction: 'out', classification: 'شركات' }),
          ]),
          shifts: [shift('a', when, 0)],
          sales: [{ branch, saleDate: when, netTotal: 120, invoicesCount: 1 }],
        },
      ],
      ['shokry']
    )[0];
    expect(r.days[0]).toMatchObject({
      drawer: 2000,
      invoiceTotal: 12000,
      shiftSales: 10000,
      handover: 8000,
      incoming: 10000,
      gap: -2000,
    });
    expect(r.days[0].equalCash).toHaveLength(2);
    expect(r.monthly[0].issued).toBe(3000);
  });
  it('does not permit duplicate transactions or shifted month provenance', () => {
    const fixture = {
      report: report('2026-09', [tx('same', '2026-09-01', 1), tx('same', '2026-09-02', 1)]),
      shifts: [],
      sales: null,
    };
    expect(() => dailyCashAudit([fixture], ['shokry'])).toThrow();
  });
});
