import type { AccountantTransaction, AccountantVault, accountantFilter } from './accountantReport';

type Filters = Parameters<typeof accountantFilter>[1];
export type LedgerSelection = Partial<Omit<Filters, 'vault'>>;

// Only the ledger has search/date/item controls. Other tabs and their exports
// use the full selected calendar month in the same vault scope.
export function filtersForView(tab: string, filters: Filters): Filters {
  if (tab === 'ledger') return filters;
  return { vault: filters.vault, direction: '', category: '', query: '', from: '', to: '' };
}

type Group = {
  name: string;
  count: number;
  total: number;
  items: Map<string, { total: number; count: number }>;
};
type Flow = { incoming: number; outgoing: number };

export function summarizeMovements(rows: AccountantTransaction[]) {
  const totals: Flow = { incoming: 0, outgoing: 0 };
  const days = new Map<string, Flow & { date: string }>();
  const groups = { in: new Map<string, Group>(), out: new Map<string, Group>() };
  for (const row of rows) {
    const amount = Number(row.amount);
    const field = row.direction === 'in' ? 'incoming' : 'outgoing';
    const day = days.get(row.date) ?? { date: row.date, incoming: 0, outgoing: 0 };
    totals[field] += amount;
    day[field] += amount;
    days.set(row.date, day);

    const bucket = groups[row.direction];
    const group = bucket.get(row.classification) ?? {
      name: row.classification, count: 0, total: 0, items: new Map<string, { total: number; count: number }>(),
    };
    group.total += amount;
    group.count++;
    const name = row.category_name || 'بدون بند';
    const item = group.items.get(name) ?? { total: 0, count: 0 };
    item.total += amount;
    item.count++;
    group.items.set(name, item);
    bucket.set(row.classification, group);
  }
  const ranked = (bucket: Map<string, Group>) =>
    [...bucket.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'ar'));
  return {
    ...totals,
    count: rows.length,
    net: totals.incoming - totals.outgoing,
    daily: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)),
    groups: { in: ranked(groups.in), out: ranked(groups.out) },
  };
}

// A current balance is supplied by the ledger across all dates, even when
// looking at an earlier month. Do not infer it from filtered transactions.
export function currentBalance(vaults: Pick<AccountantVault, 'balance'>[]) {
  if (!vaults.length || vaults.some(v => v.balance == null || !Number.isFinite(Number(v.balance))))
    return null;
  return vaults.reduce((sum, v) => sum + Number(v.balance), 0);
}

export const movementRowId = (id: string) => 'treasury-entry-' + id;

// Reverse only this entry's signed effect on its posted running balance.
// The previous visible row can be filtered out or belong to a different vault.
export function balanceBeforeMovement(
  entry: Pick<AccountantTransaction, 'direction' | 'amount' | 'running_balance'>
) {
  const { amount, running_balance: after, direction } = entry;
  if (!Number.isFinite(amount) || !Number.isFinite(after) ||
      (direction !== 'in' && direction !== 'out')) return null;
  const change = Math.round(amount * 100);
  const balance = Math.round(after * 100);
  const before = balance + (direction === 'in' ? -change : change);
  if (![balance, change, before].every(Number.isSafeInteger) ||
      change / 100 !== amount || balance / 100 !== after) return null;
  return before / 100;
}

export const money = (value: number | null | undefined) =>
  value == null || !Number.isFinite(Number(value))
    ? 'غير متاح'
    : Number(value).toLocaleString('ar-EG', { maximumFractionDigits: 2 }) + ' ج.م';
export const monthLabel = (month: string) =>
  new Date(month + '-15T12:00:00').toLocaleDateString('ar-EG', { month: 'long', year: 'numeric' });
export const signedClass = (value: number) => (value < 0 ? 'treasury-negative' : 'treasury-positive');
