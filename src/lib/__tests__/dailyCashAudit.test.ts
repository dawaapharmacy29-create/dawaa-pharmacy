import {
  eligible,
  indexReviews,
  parseCents,
  possiblePeer,
  receipt,
  totals,
  type Review,
} from '../purchaseReview/cashReviews';
import { describe, it, expect } from 'vitest';
import type { AccountantReport, AccountantTransaction } from '../accountantReport';
import type { HandoverShift } from '../shiftLedgerComparison';
import {
  describeAuditDay,
  ledgerDestination,
  branchBrief,
  reviewBrief,
  priorityDays,
} from '../purchaseReview/cashAuditPresentation';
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

describe('plain-language review queue', () => {
  const when = '2026-09-01';
  const complete = (card = 0) =>
    ['صباحي', 'مسائي', 'ليلي'].map((shift_type, i) => ({
      ...shift('s' + i, when, i === 0 ? card : 0),
      shift_type,
    }));
  const cash = (id: string, amount: number, date = when) =>
    tx(id, date, amount, 'shokry', { category_name: 'مبيعات', description: null });
  const make = (
    transactions: AccountantTransaction[],
    card = 0,
    shifts = complete(card),
    cutoff = '2026-09-04'
  ) =>
    dailyCashAudit(
      [
        {
          report: report('2026-09', transactions, cutoff),
          shifts,
          sales: [{ branch, saleDate: when, netTotal: 300 + card, invoicesCount: 3 }],
        },
      ],
      ['shokry']
    )[0];
  it('does not call equal net money matched when payment channels offset each other', () => {
    const b = make([cash('cash', 140), tx('visa', when, 100)]);
    const row = describeAuditDay(b.days[0], b);
    expect(row.day.gap).toBe(0);
    expect(row.status).toBe('review');
    expect(row.issues.some((x) => x.title.includes('كاش'))).toBe(true);
  });
  it('labels a complete Visa-only gap as possible timing if a subsequent eligible receipt covers it', () => {
    const b = make([cash('cash', 240), tx('settled', '2026-09-03', 100)], 100);
    const row = describeAuditDay(b.days[0], b);
    expect(row.status).toBe('timing');
    expect(row.card?.matched).toBe(10000);
    expect(row.card?.allocations[0].receipt.id).toBe('settled');
  });
  it('flags older unpaid cards as review rather than timing', () => {
    const b = make([cash('cash', 240)], 100);
    const row = describeAuditDay(b.days[0], b);
    expect(row.status).toBe('review');
    expect(row.card?.overdue).toBe(10000);
  });
  it('keeps a missing shift distinct from money lost and exposes source amounts', () => {
    const b = make([cash('cash', 250)], 0, []);
    const row = describeAuditDay(b.days[0], b);
    expect(row.status).toBe('missing');
    expect(row.day.gap).toBeNull();
    expect(row.priority).toBe(25000);
    expect(describeAuditDay(b.days[4], b).status).toBe('missing');
  });
  it('only calls complete equal days matched and reconciles disjoint ledger flow categories', () => {
    const b = make([
      cash('cash', 240),
      tx('supplier', when, 30, 'shokry', { direction: 'out', classification: 'شركات' }),
      tx('advance', when, 20, 'shokry', {
        direction: 'out',
        classification: 'مصروفات',
        category_name: 'سلف',
      }),
      tx('expense', when, 10, 'shokry', {
        direction: 'out',
        classification: 'مصروفات',
        category_name: 'إيجار',
      }),
      tx('other', when, 10, 'shokry', { classification: 'أخرى', category_name: 'أخرى' }),
    ]);
    expect(describeAuditDay(b.days[0], b).status).toBe('matched');
    expect(ledgerDestination([b.days[0]])).toMatchObject({
      sales: 24000,
      otherIn: 1000,
      suppliers: 3000,
      advances: 2000,
      otherOut: 1000,
      net: 19000,
    });
  });

  it('only ranks actual payouts while preserving the original gross statement', () => {
    const b = make(
      [
        cash('cash', 240),
        tx('vendor', when, 45, 'shokry', { direction: 'out', classification: 'شركات' }),
        tx('pair', when, 999, 'shokry', {
          direction: 'out',
          classification: 'أخرى',
          is_offset_pair: true,
        }),
        tx('advance', when, 27, 'shokry', {
          direction: 'out',
          category_name: 'سلف',
          classification: 'مصروفات',
        }),
        tx('cost', when, 34, 'shokry', {
          direction: 'out',
          category_name: 'كهرباء',
          classification: 'مصروفات',
        }),
      ],
      0,
      complete(),
      when
    );
    const summary = branchBrief(b, '2026-09');
    expect(summary.flow.spending).toEqual([
      { name: 'الموردين', amount: 4500 },
      { name: 'مصاريف وصادر آخر', amount: 3400 },
      { name: 'السلف', amount: 2700 },
    ]);
    expect(summary.paid).toBe(110500);
    expect(summary.gap).toBe(0);
  });
  it('explains the largest channel in the same direction without adding it to the daily total', () => {
    const b = make([cash('cash', 235)], 50);
    expect(reviewBrief(describeAuditDay(b.days[0], b))).toMatchObject({
      amount: 5500,
      driver: { name: 'فيزا', amount: 5000 },
    });
    const reverse = make([cash('cash', 300)], 50);
    expect(reviewBrief(describeAuditDay(reverse.days[0], reverse))).toMatchObject({
      amount: 1000,
      driver: { name: 'كاش', amount: 6000 },
    });
    const incomplete = make([cash('cash', 200)], 50, complete(50).slice(1));
    expect(reviewBrief(describeAuditDay(incomplete.days[0], incomplete))).not.toHaveProperty(
      'driver'
    );
  });
  it('keeps paid money separate from the handover difference and excludes uncovered dates', () => {
    const b = make(
      [
        cash('in', 200),
        tx('out', when, 40, 'shokry', { direction: 'out', classification: 'شركات' }),
      ],
      0,
      complete(),
      when
    );
    expect(branchBrief(b, '2026-09')).toMatchObject({
      invoice: 30000,
      received: 20000,
      paid: 4000,
      handover: 24000,
      gap: 4000,
      through: when,
    });
    expect(branchBrief(b, '2026-08')).toMatchObject({
      invoice: null,
      received: null,
      paid: null,
      gap: null,
    });
  });
  it('suppresses the monthly headline when even a full day has no shift', () => {
    const b = make([cash('in', 240), cash('old', 900, '2026-09-02')]);
    expect(branchBrief(b, 'all')).toMatchObject({
      invoicePartial: true,
      received: 114000,
      without: 90000,
      missingDays: 3,
      gap: null,
    });
    expect(reviewBrief(describeAuditDay(b.days[1], b)).amount).toBeNull();
  });
  it('ranks only three days by the single displayed net, never by an offsetting channel or uncovered receipt', () => {
    const rows = [0, 1, 2, 3, 4].map((i) => {
      const b = make([cash('cash', 140 - i), tx('visa', when, 90)]);
      return describeAuditDay(b.days[0], b);
    });
    expect(priorityDays(rows).map((r) => reviewBrief(r).amount)).toEqual([1400, 1300, 1200]);
    const b = make([cash('ok', 240)]);
    expect(
      priorityDays([describeAuditDay(b.days[0], b), describeAuditDay(b.days[5], b)])
    ).toHaveLength(0);
  });
  it('distinguishes partial closings from a fully recorded day and exposes late card amounts once', () => {
    const b = make([cash('cash', 230)], 100, complete(100), when);
    const row = describeAuditDay(b.days[0], b);
    expect(reviewBrief(row)).toMatchObject({
      amount: 11000,
      action: expect.stringContaining('الفيزا'),
    });
    expect(branchBrief(b, 'all', [row]).visa?.pending).toBe(10000);
    const partial = make([cash('cash', 50)], 0, complete().slice(1), when);
    expect(reviewBrief(describeAuditDay(partial.days[0], partial)).action).toContain('صباحي');
  });
});

describe('management decisions on actual cash-audit rows', () => {
  const first = '2026-08-31',
    second = '2026-09-02';
  const card = tx('bank', second, 50.25);
  const shifts = (date: string, visa: number) =>
    ['صباحي', 'مسائي', 'ليلي'].map((shift_type, i) => ({
      ...shift(date + i, date, i ? 0 : visa),
      shift_type,
    }));
  const cash = (day: string) => tx('cash' + day, day, 240, 'shokry', { description: null });
  function fixture() {
    const b = dailyCashAudit(
      [
        {
          report: report('2026-08', [cash(first)]),
          shifts: shifts(first, 50.25),
          sales: [{ saleDate: first, netTotal: 350.25, branch, invoicesCount: 1 }],
        },
        {
          report: report('2026-09', [cash(second), { ...card }]),
          shifts: shifts(second, 0),
          sales: [{ saleDate: second, netTotal: 300, branch, invoicesCount: 1 }],
        },
      ],
      ['shokry']
    )[0];
    const input = b.days
      .filter((d) => d.date === first || d.date === second)
      .map((d) => ({ vault: b.vaultCode, row: describeAuditDay(d, b) }));
    const initial = indexReviews(input, []);
    const item = initial.rows[0].review.items[0];
    const peer = possiblePeer(initial, item, card);
    const review: Review = {
      id: 'example',
      vault: b.vaultCode,
      subject: item.subject,
      entry: receipt(card),
      peer: peer?.subject ?? null,
      cents: 5025,
      note: 'bank reference',
      actor: 'reviewer',
      created: first,
      voided: null,
      voidedBy: null,
      valid: true,
    };
    return { input, initial, item, review };
  }
  it('uses exact piastres and rejects rounding or negative input', () => {
    expect(parseCents('٠٫٠١')).toBe(1);
    expect(parseCents('12.3')).toBe(1230);
    for (const text of ['0', '-3', '1.239', '1e3', 'abc', '']) expect(parseCents(text)).toBeNull();
  });
  it('keeps the two sides distinct and a partial review open even across months', () => {
    const { input, review, initial } = fixture();
    expect(review.peer?.gap).toBe(-5025);
    expect(initial.rows[0].review.items).toHaveLength(1);
    const model = indexReviews(input, [{ ...review, cents: 2500 }]);
    expect(model.available(card)).toBe(2525);
    expect(priorityDays(model.rows)).toHaveLength(2);
    expect(reviewBrief(model.rows[0]).amount).toBe(2525);
    expect(totals(model.rows.map((r) => r.review))).toEqual({
      short: { done: 2500, left: 2525 },
      extra: { done: 2500, left: 2525 },
      other: { done: 0, left: 0 },
    });
  });
  it('removes settled cases from the queue only, preserving the original amounts', () => {
    const { input, review } = fixture();
    const model = indexReviews(input, [review]);
    expect(priorityDays(model.rows)).toHaveLength(0);
    expect(model.rows[0].day.gap).toBe(5025);
    expect(model.rows[1].review.records[0]).toBe(review);
    expect(model.available(card)).toBe(0);
    for (const r of [
      { ...review, voided: first },
      { ...review, valid: false },
      { ...review, entry: null, peer: null, cents: 0 },
    ]) {
      const open = indexReviews(input, [r]);
      expect(priorityDays(open.rows)).toHaveLength(2);
      expect(open.rows[0].review.items[0].done).toBe(0);
    }
  });
  it('reopens both linked days when the shift, receipt or payment channel changes', () => {
    const { input, review } = fixture();
    input[0].row.day.trace.rows[0].s.id = 'replacement';
    expect(indexReviews(input, [review]).invalid.has(review.id)).toBe(true);
    const fresh = fixture();
    fresh.input[1].row.day.ledger.find((t) => t.id === 'bank')!.description = 'changed';
    expect(indexReviews(fresh.input, [fresh.review]).invalid.has(review.id)).toBe(true);
    const { input: incomplete, review: r } = fixture();
    incomplete[0].row.status = 'missing';
    expect(priorityDays(indexReviews(incomplete, [r]).rows)).toHaveLength(1);
  });
  it('excludes own-channel receipts already counted, offset pairs and other vaults', () => {
    const { item } = fixture();
    expect(eligible(item, 'shokry', card)).toBe(true);
    expect(eligible(item, 'shokry', { ...card, date: first })).toBe(false);
    expect(eligible(item, 'shokry', { ...card, is_offset_pair: true })).toBe(false);
    expect(eligible(item, 'shamy', card)).toBe(false);
  });
});
