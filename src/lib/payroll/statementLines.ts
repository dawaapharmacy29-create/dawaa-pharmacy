import { STAFF_DEBT_LABELS, isStaffDebtCategory } from './staffDebts';

// Every deduction and addition of the statement with its own reason, read from the manual payroll ledger. A deduction
// that was cancelled is netted against its cancellation, so the employee sees what was really taken off the salary
// and never a deduction beside the settlement that returns it.

type LedgerRow = Record<string, unknown>;
export type StatementLine = { title: string; hint: string; amount: number };

const num = (value: unknown) => {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
};
const cents = (value: number) => Math.round(value * 100) / 100;
const text = (value: unknown) => String(value ?? '').trim();
const meta = (row: LedgerRow) =>
  row.metadata && typeof row.metadata === 'object' ? (row.metadata as LedgerRow) : {};

/** «فاتورة 123 يوم 5/12 — …»: the number and the day only; the note also names the customer. */
const INVOICE = /فاتورة\s+(\d+)\s+يوم\s+([\d/]+)/;

/** The extra lateness deduction; its reason lists every day, which the attendance calendar marks instead. */
const LATE_MULTIPLIER = 'مضاعفة التأخير';
const isLateMultiplier = (row: LedgerRow) =>
  row.entry_kind === 'deduction' && text(row.reason).startsWith(LATE_MULTIPLIER);

function describe(row: LedgerRow): { key: string; title: string; hint: string } {
  const reason = text(row.reason).replace(/\s*—\s*كود بي كونكت\s*\d+/g, '');
  const note = text(row.reference_note);
  const id = text(row.id);
  if (isStaffDebtCategory(row.category)) {
    const title = STAFF_DEBT_LABELS[row.category];
    const hint = reason.replace(new RegExp('^' + title + '\\s*:?\\s*'), '');
    // Several cash advances in one month are one line (owner decision 2026-12-29).
    return row.category === 'cash_advance'
      ? { key: 'cash_advance', title, hint }
      : { key: id, title, hint };
  }
  const invoice = meta(row).source === 'held_sales_invoice' ? INVOICE.exec(note) : null;
  if (invoice)
    return {
      key: 'held:' + invoice[1],
      title: 'فاتورة معلقة رقم ' + invoice[1],
      hint: 'من غير متابعة · فاتورة يوم ' + invoice[2],
    };
  if (isLateMultiplier(row))
    return { key: id, title: LATE_MULTIPLIER, hint: 'أيام التأخير متعلّمة في الحضور يوم بيوم' };
  return { key: id, title: reason || 'خصم', hint: '' };
}

/** The ledger's rows after following each cancellation (and a cancelled cancellation) back to the row it cancels. */
function netted(entries: LedgerRow[]) {
  const byId = new Map(entries.filter((row) => row.id).map((row) => [text(row.id), row] as const));
  const root = (row: LedgerRow): LedgerRow | null => {
    let current = row;
    for (let step = 0; step < 10; step += 1) {
      const target = byId.get(text(current.reversal_of || meta(current).reversal_of));
      if (!target) return null;
      if (target.entry_kind !== 'adjustment') return target;
      current = target;
    }
    return null;
  };
  const cancelled = new Map<LedgerRow, number>();
  const settledRows = new Set<LedgerRow>();
  for (const row of entries) {
    if (row.entry_kind !== 'adjustment') continue;
    const target = root(row);
    if (target?.entry_kind !== 'deduction') continue;
    cancelled.set(target, cents((cancelled.get(target) || 0) + num(row.signed_amount)));
    settledRows.add(row);
  }
  return { cancelled, settledRows };
}

export type StatementDeductions = {
  lines: StatementLine[];
  /** What the lines add up to. */
  total: number;
  /** The part of the payroll's deductions that was cancelled, counted by the payroll as a settlement. */
  cancelled: number;
  /** The cancellation rows, already inside the lines. */
  settledRows: Set<LedgerRow>;
};

/** Null when the ledger does not explain the payroll's deductions to the piastre: the statement then shows its groups. */
export function statementDeductions(
  entries: LedgerRow[],
  payrollTotal: unknown
): StatementDeductions | null {
  const rows = entries.filter((row) => row.entry_kind === 'deduction');
  const gross = cents(rows.reduce((sum, row) => sum + Math.abs(num(row.signed_amount)), 0));
  if (Math.abs(gross - num(payrollTotal)) >= 0.01) return null;
  const { cancelled, settledRows } = netted(entries);
  const lines = new Map<string, StatementLine>();
  for (const row of rows) {
    const amount = cents(Math.abs(num(row.signed_amount)) - (cancelled.get(row) || 0));
    if (Math.abs(amount) < 0.005) continue;
    const { key, title, hint } = describe(row);
    const line = lines.get(key);
    if (line) {
      line.amount = cents(line.amount + amount);
      if (key === 'cash_advance') line.hint = 'مجموع سلف الشهر';
    }
    else lines.set(key, { title, hint, amount });
  }
  const back = cents([...cancelled.values()].reduce((sum, value) => sum + value, 0));
  return { lines: [...lines.values()], total: cents(gross - back), cancelled: back, settledRows };
}

/** The late minutes behind the extra lateness deduction, by «month-day» as in an ISO date («12-07»). */
export function multipliedLateDays(entries: LedgerRow[]): Map<string, number> {
  const { cancelled } = netted(entries);
  const days = new Map<string, number>();
  for (const row of entries) {
    if (!isLateMultiplier(row)) continue;
    if (Math.abs(num(row.signed_amount)) - (cancelled.get(row) || 0) < 0.005) continue;
    for (const [, day, month, minutes] of text(row.reason).matchAll(/(\d+)\/(\d+) \((\d+) د\)/g))
      days.set(month.padStart(2, '0') + '-' + day.padStart(2, '0'), Number(minutes));
  }
  return days;
}

/** Additions cancelled in full, with the rows that cancelled them, and what they add up to. */
export function cancelledAdditions(entries: LedgerRow[]) {
  const undone = new Set(entries.map((row) => text(row.reversal_of)).filter(Boolean));
  const rows = new Set<LedgerRow>();
  let amount = 0;
  for (const row of entries) {
    if (row.entry_kind !== 'earning' || !text(row.id)) continue;
    const by = entries.filter(
      (other) =>
        other.entry_kind === 'adjustment' &&
        text(other.reversal_of) === text(row.id) &&
        !undone.has(text(other.id))
    );
    if (by.length !== 1 || Math.abs(num(by[0].signed_amount) + num(row.signed_amount)) >= 0.005) continue;
    rows.add(row).add(by[0]);
    amount = cents(amount + num(row.signed_amount));
  }
  return { rows, amount };
}

const ADDITION_TITLES: Record<string, string> = {
  incentive: 'مكافأة',
  attendance: 'ساعات وأذونات',
  work_rule: 'مكافأة قواعد الشغل',
};

/** Management's reasoning without the part about an unpaid day: the statement calls every unpaid day a rest. */
const withoutAbsence = (why: string) =>
  why
    .split('،')
    .map((part) => part.trim())
    .filter((part) => !part.includes('غياب'))
    .join('، ')
    .replace(/^و(?=ال)/, '');

/** One line for each addition, titled by what it is and explained by its reason. */
export function statementAdditions(
  entries: LedgerRow[],
  skip: ReadonlySet<LedgerRow>
): StatementLine[] {
  return entries
    .filter((row) => row.entry_kind === 'earning' && !skip.has(row))
    .map((row) => {
      // Management's reasoning for a rewarded cycle is written as «قرار الإدارة للدورة …: السبب».
      const why =
        row.category === 'incentive'
          ? /^قرار الإدارة للدورة[^:]*:\s*(.+)$/.exec(text(row.reference_note))?.[1]
          : '';
      return {
        title:
          text((row.metadata as LedgerRow | null)?.source) === 'extra_days_over_26'
            ? 'أيام زيادة عن 26'
            : ADDITION_TITLES[text(row.category)] || 'إضافة',
        hint: [text(row.reason), withoutAbsence(why || '')].filter(Boolean).join(' · '),
        amount: num(row.signed_amount),
      };
    });
}

/** «حافز الالتزام بالمواعيد 400 من 500 جنيه»: what an assistant earned of an incentive and the most it could be. */
export function ratedIncentive(entries: LedgerRow[]) {
  for (const row of entries) {
    if (row.entry_kind !== 'earning' || row.category !== 'incentive') continue;
    const match = /^(حافز [^\d]+?)\s+(\d+) من (\d+) جنيه$/.exec(text(row.reason));
    if (match && Number(match[3]) > 0 && Number(match[2]) === num(row.signed_amount))
      return { title: match[1], got: Number(match[2]), max: Number(match[3]) };
  }
  return null;
}

/** Orders and trips paid by hand to an assistant who also delivers. */
export const hasDeliveryWork = (entries: LedgerRow[]) =>
  entries.some(
    (row) => row.entry_kind === 'earning' && text(row.reason).startsWith('مستحق نشاط الدليفري')
  );
