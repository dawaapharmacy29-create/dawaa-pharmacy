import { describe, expect, it } from 'vitest';
import { staffDebtSum, staffDebtTotals } from '../staffDebts';

describe('staffDebtTotals', () => {
  it('splits advances, installments, the savings circle and debts out of the ledger', () => {
    const totals = staffDebtTotals([
      { id: 'a', entry_kind: 'deduction', category: 'cash_advance', signed_amount: -4000 },
      { id: 'b', entry_kind: 'deduction', category: 'advance_installment', signed_amount: -2000 },
      { id: 'c', entry_kind: 'deduction', category: 'jamiya', signed_amount: -2000 },
      { id: 'd', entry_kind: 'deduction', category: 'debt', signed_amount: -5100 },
      { id: 'e', entry_kind: 'deduction', category: 'cash_advance', signed_amount: -150.5 },
    ]);
    expect(totals).toEqual({
      cash_advance: 4150.5,
      advance_installment: 2000,
      jamiya: 2000,
      debt: 5100,
      medicine_withdrawal: 0,
    });
    expect(staffDebtSum(totals)).toBe(13250.5);
  });

  it('splits medicine withdrawals into their own column', () => {
    const totals = staffDebtTotals([
      { id: 'a', entry_kind: 'deduction', category: 'medicine_withdrawal', signed_amount: -880 },
      { id: 'b', entry_kind: 'deduction', category: 'jamiya', signed_amount: -1000 },
    ]);
    expect(totals.medicine_withdrawal).toBe(880);
    expect(staffDebtSum(totals)).toBe(1880);
  });

  it('leaves other deductions, earnings and reversals out, like the engine', () => {
    const totals = staffDebtTotals([
      { id: 'a', entry_kind: 'deduction', category: 'individual', signed_amount: -300 },
      { id: 'b', entry_kind: 'earning', category: 'cash_advance', signed_amount: 500 },
      { id: 'c', entry_kind: 'deduction', category: 'debt', signed_amount: -1100 },
      { id: 'd', entry_kind: 'adjustment', category: 'debt', signed_amount: 1100, reversal_of: 'c' },
    ]);
    expect(totals).toEqual({ cash_advance: 0, advance_installment: 0, jamiya: 0, debt: 1100, medicine_withdrawal: 0 });
  });

  it('reads the page ledger shape (kind) and tolerates missing data', () => {
    expect(staffDebtTotals([{ kind: 'deduction', category: 'jamiya', signed_amount: -1000 }]).jamiya).toBe(1000);
    expect(staffDebtSum(staffDebtTotals(undefined))).toBe(0);
    expect(staffDebtSum(staffDebtTotals([null, 3, 'x']))).toBe(0);
  });
});
