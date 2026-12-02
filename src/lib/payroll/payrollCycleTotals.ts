// The cycle in one look for the owner: what the payroll costs after every incentive, what the debts take off, what
// is actually paid out (each net in whole pounds, rounded down), and what carries over to next month.
import { remainingInstallments, staffDebtSum, staffDebtTotals } from './staffDebts';

export type CycleTotalsInput = {
  name: string;
  row: {
    display_net_salary: number | null | undefined;
    adjustments: { deductions_total: number | null | undefined };
    manual_ledger?: { entries?: ReadonlyArray<unknown> | null } | null;
  };
};

export type CarryOver = { name: string; owed: number; installments: number };

export type CycleTotals = {
  employees: number;
  /** Everything earned: base, overtime, every incentive and addition. */
  gross: number;
  /** Advances, installments, savings circle, debts and medicine withdrawals taken off this month. */
  debts: number;
  /** Every other deduction. */
  otherDeductions: number;
  /** Sum of the whole-pound nets (negative ones included). */
  net: number;
  /** What leaves the safe: the positive nets only. */
  paidOut: number;
  /** Negative nets: what the employees still owe after this month. */
  owedNextMonth: number;
  /** Advance installments still to be deducted in the coming months. */
  installmentsLeft: number;
  carry: CarryOver[];
};

const num = (value: unknown) => {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
};
const r2 = (value: number) => Math.round(value * 100) / 100;

export function payrollCycleTotals(rows: ReadonlyArray<CycleTotalsInput>): CycleTotals {
  const totals: CycleTotals = { employees: rows.length, gross: 0, debts: 0, otherDeductions: 0, net: 0, paidOut: 0, owedNextMonth: 0, installmentsLeft: 0, carry: [] };
  for (const { name, row } of rows) {
    const exactNet = num(row.display_net_salary);
    const deductions = num(row.adjustments.deductions_total);
    const entries = row.manual_ledger?.entries;
    const debts = staffDebtSum(staffDebtTotals(entries));
    // Whole pounds, rounded down (owner decision 2026-12-02), the same as the statement and the accountant sheet.
    const net = Math.trunc(r2(exactNet));
    const installments = remainingInstallments(entries);
    totals.gross += exactNet + deductions;
    totals.debts += debts;
    totals.otherDeductions += deductions - debts;
    totals.net += net;
    if (net > 0) totals.paidOut += net;
    else totals.owedNextMonth += -net;
    totals.installmentsLeft += installments;
    if (net < 0 || installments > 0) totals.carry.push({ name: name.trim(), owed: net < 0 ? -net : 0, installments });
  }
  totals.gross = r2(totals.gross);
  totals.debts = r2(totals.debts);
  totals.otherDeductions = r2(totals.otherDeductions);
  totals.installmentsLeft = r2(totals.installmentsLeft);
  totals.carry.sort((a, b) => b.owed + b.installments - (a.owed + a.installments));
  return totals;
}
