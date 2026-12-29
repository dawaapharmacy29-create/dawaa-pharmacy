import { describe, expect, it } from 'vitest';
import {
  cancelledAdditions,
  hasDeliveryWork,
  multipliedLateDays,
  ratedIncentive,
  statementAdditions,
  statementDeductions,
} from '../statementLines';

const row = (over: Record<string, unknown>) => ({
  entry_kind: 'deduction',
  category: 'individual',
  metadata: {},
  ...over,
});

describe('statementDeductions', () => {
  it('nets a cancelled deduction and follows a cancelled cancellation', () => {
    const entries = [
      row({ id: 'a', signed_amount: -100, reason: 'خطأ' }),
      row({ id: 'b', entry_kind: 'adjustment', signed_amount: 100, reversal_of: 'a' }),
      row({ id: 'c', category: 'cash_advance', signed_amount: -3000, reason: 'سلف كاش' }),
      row({
        id: 'd',
        entry_kind: 'adjustment',
        category: 'cash_advance',
        signed_amount: 3000,
        reversal_of: 'c',
      }),
      row({
        id: 'e',
        entry_kind: 'adjustment',
        category: 'cash_advance',
        signed_amount: -3000,
        reversal_of: 'd',
      }),
      row({
        id: 'f',
        entry_kind: 'adjustment',
        category: 'salary',
        signed_amount: 50,
        reason: 'تسوية',
      }),
    ];
    const result = statementDeductions(entries, 3100);
    expect(result).toMatchObject({
      total: 3000,
      cancelled: 100,
      lines: [{ title: 'سلف كاش', hint: '', amount: 3000 }],
    });
    expect(result?.settledRows.has(entries[5])).toBe(false);
  });

  it('shows several cash advances as one line', () => {
    const advance = (id: string, amount: number, reason: string) =>
      row({ id, category: 'cash_advance', signed_amount: amount, reason });
    const entries = [advance('a', -3000, 'سلف كاش'), advance('b', -500, 'سلفة كاش إضافية')];
    expect(statementDeductions(entries, 3500)?.lines).toEqual([
      { title: 'سلف كاش', hint: 'مجموع سلف الشهر', amount: 3500 },
    ]);
  });

  it('joins the days of one held invoice and leaves the customer out', () => {
    const held = (id: string, amount: number) =>
      row({
        id,
        signed_amount: amount,
        reason: 'فاتورة معلقة',
        reference_note: 'فاتورة 123 يوم 5/12 — اسم عميل — خصم',
        metadata: { source: 'held_sales_invoice' },
      });
    const lines = statementDeductions([held('a', -50), held('b', -50)], 100)?.lines;
    expect(lines).toEqual([
      { title: 'فاتورة معلقة رقم 123', hint: 'من غير متابعة · فاتورة يوم 5/12', amount: 100 },
    ]);
  });

  it('leaves the days of the extra lateness deduction to the calendar', () => {
    const late = row({
      id: 'a',
      signed_amount: -50,
      reason: 'مضاعفة التأخير. الوقت بيتحسب مرتين من 20 دقيقة: 28/11 (36 د)، 7/12 (30 د)',
    });
    expect(statementDeductions([late], 50)?.lines).toEqual([
      { title: 'مضاعفة التأخير', hint: 'أيام التأخير متعلّمة في الحضور يوم بيوم', amount: 50 },
    ]);
    expect([...multipliedLateDays([late])]).toEqual([
      ['11-28', 36],
      ['12-07', 30],
    ]);
    const back = row({ id: 'b', entry_kind: 'adjustment', signed_amount: 50, reversal_of: 'a' });
    expect(multipliedLateDays([late, back]).size).toBe(0);
  });

  it('gives up when the ledger does not explain the payroll total', () => {
    expect(
      statementDeductions([row({ id: 'a', signed_amount: -50, reason: 'خطأ' })], 80)
    ).toBeNull();
  });
});

describe('statementAdditions', () => {
  it('explains each addition and leaves out the incentive lines', () => {
    const bonus = row({
      entry_kind: 'earning',
      category: 'incentive',
      signed_amount: 400,
      reason: 'حافز الالتزام',
      reference_note: 'قرار الإدارة للدورة 26/11: حضور كامل',
    });
    const monthly = row({
      entry_kind: 'earning',
      category: 'incentive',
      signed_amount: 900,
      reason: 'حافز',
    });
    expect(statementAdditions([bonus, monthly], new Set([monthly]))).toEqual([
      { title: 'مكافأة', hint: 'حافز الالتزام · حضور كامل', amount: 400 },
    ]);
  });
});

it('recognises an assistant paid for deliveries', () => {
  expect(
    hasDeliveryWork([
      row({ entry_kind: 'earning', category: 'other', reason: 'مستحق نشاط الدليفري لدورة' }),
    ])
  ).toBe(true);
  expect(hasDeliveryWork([row({ reason: 'مستحق نشاط الدليفري' })])).toBe(false);
});

describe('cancelledAdditions', () => {
  const bonus = row({ id: 'a', entry_kind: 'earning', signed_amount: 50 });
  const back = row({ id: 'b', entry_kind: 'adjustment', signed_amount: -50, reversal_of: 'a' });

  it('takes out an addition with the row that cancelled it', () => {
    const { rows, amount } = cancelledAdditions([bonus, back]);
    expect([...rows]).toEqual([bonus, back]);
    expect(amount).toBe(50);
  });

  it('keeps an addition whose cancellation was itself cancelled', () => {
    const again = row({ id: 'c', entry_kind: 'adjustment', signed_amount: 50, reversal_of: 'b' });
    expect(cancelledAdditions([bonus, back, again]).amount).toBe(0);
  });
});

describe('ratedIncentive', () => {
  const incentive = (reason: string, amount: number, note = '') =>
    row({
      entry_kind: 'earning',
      category: 'incentive',
      signed_amount: amount,
      reason,
      reference_note: note,
    });

  it('reads what was earned out of the most, only when it is the amount paid', () => {
    const reason = 'حافز الالتزام بالمواعيد 400 من 500 جنيه';
    expect(ratedIncentive([incentive(reason, 400)])).toEqual({
      title: 'حافز الالتزام بالمواعيد',
      got: 400,
      max: 500,
    });
    expect(ratedIncentive([incentive(reason, 300)])).toBeNull();
    expect(ratedIncentive([incentive('حافز الشهر', 700)])).toBeNull();
  });

  it('leaves absence wording out of the reason of an incentive', () => {
    const note = 'قرار الإدارة للدورة 26/11–25/12/2026: 25 يوم حضور، وغياب مسجل 3 و4 ديسمبر، والعمل يوم راحة';
    const [line] = statementAdditions([incentive('حافز', 200, note)], new Set());
    expect(line.hint).toBe('حافز · 25 يوم حضور، والعمل يوم راحة');
  });
});
