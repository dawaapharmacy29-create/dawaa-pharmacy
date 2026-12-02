import { describe, expect, it } from 'vitest';
import { payrollCycleTotals } from '../payrollCycleTotals';

const row = (net: number, deductions: number, entries: unknown[] = []) => ({
  display_net_salary: net,
  adjustments: { deductions_total: deductions },
  manual_ledger: { entries },
});

describe('payrollCycleTotals', () => {
  it('pays whole pounds, splits the debts, and carries the negatives and installments over', () => {
    const t = payrollCycleTotals([
      { name: 'أ', row: row(7000.58, 0) },
      {
        name: 'ب ',
        row: row(-708.84, 11475, [
          { entry_kind: 'deduction', category: 'advance_installment', signed_amount: -1000, reason: 'أقساط سلف: قسط سلفة · فاضل 5000' },
          { entry_kind: 'deduction', category: 'cash_advance', signed_amount: -5500 },
          { entry_kind: 'deduction', category: 'medicine_withdrawal', signed_amount: -3975 },
        ]),
      },
      { name: 'ج', row: row(1867.66, 1000, [{ entry_kind: 'deduction', category: 'advance_installment', signed_amount: -1000, reason: 'فاضل 3000' }]) },
    ]);
    expect(t.net).toBe(7000 - 708 + 1867);
    expect(t.paidOut).toBe(8867);
    expect(t.owedNextMonth).toBe(708);
    expect(t.debts).toBe(11475);  // 10475 on ب + 1000 on ج
    expect(t.otherDeductions).toBe(1000);
    expect(t.gross).toBe(Math.round((7000.58 + 10766.16 + 2867.66) * 100) / 100);
    expect(t.installmentsLeft).toBe(8000);
    expect(t.carry).toEqual([
      { name: 'ب', owed: 708, installments: 5000 },
      { name: 'ج', owed: 0, installments: 3000 },
    ]);
  });
});
