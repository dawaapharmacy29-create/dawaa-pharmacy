import type { monthSummary } from './ledger';

// The target follows the calendar in Cairo, independently of payroll and supplier cycles.
export const PURCHASE_TARGET = 1_500_000;

export function progress(net: number, target = PURCHASE_TARGET) {
  if (!Number.isFinite(net) || !Number.isFinite(target) || target <= 0)
    throw new Error('قيمة المشتريات أو الهدف غير متاحة');
  const diff = Math.round((net - target) * 100) / 100;
  return {
    target,
    percent: net * 100 / target,
    remaining: Math.max(0, -diff),
    above: Math.max(0, diff),
  };
}

export function searchText(value: string) {
  return value.replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).trim().toLowerCase();
}

type SupplierLine = ReturnType<typeof monthSummary>['suppliers'][number];

type SupplierRow = Pick<SupplierLine, 'code' | 'name' | 'invoices' | 'net'> & {
  branches: SupplierLine[];
};

// Group the ledger's included purchases only. Amounts stay unrounded and
// settlement records keep their original branch and supplier identities.
export function supplierRows(lines: SupplierLine[], branch = '', query = '') {
  const search = searchText(query);
  const groups = new Map<string, SupplierRow>();
  for (const line of lines) {
    if (branch && line.branch !== branch) continue;
    if (search && !searchText(line.name).includes(search) && !searchText(line.code).includes(search)) continue;
    let row = groups.get(line.code);
    if (!row) {
      row = { code: line.code, name: line.name, net: 0, invoices: 0, branches: [] };
      groups.set(line.code, row);
    }
    row.net += line.net;
    row.invoices += line.invoices;
    row.branches.push(line);
  }
  return [...groups.values()].sort((a, b) => b.net - a.net || a.code.localeCompare(b.code));
}

export const displayNumber = (v: number | null | undefined) =>
  v == null ? '—' : v.toLocaleString('ar-EG', { maximumFractionDigits: 2 });
export const egp = (v: number | null) => v == null ? 'غير متاح' : displayNumber(v) + ' ج';
