// Money the employee owes the pharmacy, taken from the salary (migrations 20261201210000, 20261201250000). They are ordinary
// deductions on the manual payroll ledger, so the engine already nets them inside other_deduction; these helpers
// only split them out for their own columns.

export const STAFF_DEBT_CATEGORIES = ['cash_advance', 'advance_installment', 'jamiya', 'debt', 'medicine_withdrawal'] as const;
export type StaffDebtCategory = (typeof STAFF_DEBT_CATEGORIES)[number];

export const STAFF_DEBT_LABELS: Record<StaffDebtCategory, string> = {
  cash_advance: 'سلف كاش',
  advance_installment: 'أقساط سلف',
  jamiya: 'جمعية',
  debt: 'ديون',
  medicine_withdrawal: 'مسحوبات أدوية',
};

export type StaffDebtTotals = Record<StaffDebtCategory, number>;

const num = (value: unknown) => {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
};

export function isStaffDebtCategory(value: unknown): value is StaffDebtCategory {
  return typeof value === 'string' && (STAFF_DEBT_CATEGORIES as readonly string[]).includes(value);
}

/**
 * What each kind took off the salary. Only deduction rows count, like the engine's other_deduction: cancelling one
 * is a reversal row (an adjustment) and shows with the adjustments, so the columns always add up to the net.
 */
export function staffDebtTotals(entries: ReadonlyArray<unknown> | null | undefined): StaffDebtTotals {
  const totals: StaffDebtTotals = { cash_advance: 0, advance_installment: 0, jamiya: 0, debt: 0, medicine_withdrawal: 0 };
  for (const raw of entries ?? []) {
    if (!raw || typeof raw !== 'object') continue;
    const row = raw as Record<string, unknown>;
    const kind = row.entry_kind ?? row.kind;
    if (kind !== 'deduction' || !isStaffDebtCategory(row.category)) continue;
    totals[row.category] = Math.round((totals[row.category] + Math.abs(num(row.signed_amount))) * 100) / 100;
  }
  return totals;
}

/**
 * What is still owed on the advance installments after this month («فاضل 3000» in the owner's list, or
 * metadata.remaining). For the employee's information only: it is not deducted this month.
 */
export function remainingInstallments(entries: ReadonlyArray<unknown> | null | undefined): number {
  let total = 0;
  for (const raw of entries ?? []) {
    if (!raw || typeof raw !== 'object') continue;
    const row = raw as Record<string, unknown>;
    if ((row.entry_kind ?? row.kind) !== 'deduction' || row.category !== 'advance_installment') continue;
    const meta = row.metadata && typeof row.metadata === 'object' ? (row.metadata as Record<string, unknown>) : {};
    const match = /فاضل\s*([\d,٬.]+)/.exec(String(row.reason ?? ''));
    total += meta.remaining !== undefined ? num(meta.remaining) : match ? num(match[1].replace(/[,٬]/g, '')) : 0;
  }
  return Math.round(total * 100) / 100;
}

export function staffDebtSum(totals: StaffDebtTotals): number {
  return Math.round(STAFF_DEBT_CATEGORIES.reduce((sum, key) => sum + totals[key], 0) * 100) / 100;
}
