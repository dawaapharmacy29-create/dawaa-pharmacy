// The incentive decided by management is recorded in the manual ledger on top of (or cancelling) the automated one.
// The statement shows one incentive amount, so those lines are taken out of the additions and settlements.

type LedgerRow = Record<string, unknown>;

const num = (value: unknown) => {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
};
const cents = (value: number) => Math.round(value * 100) / 100;

const isMonthly = (row: LedgerRow) =>
  String(row.reference_note || '').startsWith('doctor-incentive-');
const isTargetCancel = (row: LedgerRow) =>
  ((row.metadata || {}) as Record<string, unknown>).cancels === 'automated_target_bonus';

export type StatementIncentives = {
  /** The ledger lines that belong to the month's incentive. */
  lines: Set<LedgerRow>;
  /** True when management set the month's incentive total (the new incentive scheme). */
  monthly: boolean;
  /** What the lines add to the automated incentive (negative when they reduce it). */
  total: number;
  /** The part counted by the payroll under the manual additions. */
  fromAdditions: number;
  /** The part counted by the payroll under the settlements. */
  fromSettlements: number;
  /** The cancelled part of the automated branch target (zero or negative). */
  targetCancelled: number;
};

export function statementIncentives(entries: LedgerRow[]): StatementIncentives {
  const rows = entries.filter(
    (row) =>
      row.category === 'incentive' &&
      (row.entry_kind === 'earning' || row.entry_kind === 'adjustment') &&
      (isMonthly(row) || isTargetCancel(row))
  );
  const sum = (keep: (row: LedgerRow) => boolean) =>
    cents(rows.filter(keep).reduce((s, row) => s + num(row.signed_amount), 0));
  return {
    lines: new Set(rows),
    monthly: rows.some(isMonthly),
    total: sum(() => true),
    fromAdditions: sum((row) => row.entry_kind === 'earning'),
    fromSettlements: sum((row) => row.entry_kind === 'adjustment'),
    targetCancelled: sum(isTargetCancel),
  };
}
