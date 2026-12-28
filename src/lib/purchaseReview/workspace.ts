import type { monthSummary } from './ledger';

// Monthly purchasing bonus ceilings: lower included spend earns the larger bonus.
export const PURCHASE_BONUS_TIERS = [
  { maxSpend: 1_400_000, amount: 2_000 },
  { maxSpend: 1_500_000, amount: 1_000 },
] as const;

export function purchaseBonus(net: number) {
  if (!Number.isFinite(net) || net < 0)
    throw new Error('إجمالي المشتريات غير متاح');
  const tier = PURCHASE_BONUS_TIERS.find(({ maxSpend }) => net <= maxSpend);
  return {
    amount: tier?.amount ?? 0,
    maxSpend: tier?.maxSpend ?? null,
    exceededBy: tier ? 0 : Math.round((net - PURCHASE_BONUS_TIERS[1].maxSpend) * 100) / 100,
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

export const DIRECT_BRANCH_PURCHASE_SUPPLIERS = [
  { code: '399', label: 'الشحن الخارجي' },
  { code: '471', label: 'المعداوي' },
  { code: '208', label: 'الحياة' },
  { code: '290', label: 'الحياة — الإكسسوار' },
  { code: '111', label: 'الصيدليات' },
] as const;

export function procurementAttribution(month: ReturnType<typeof monthSummary>) {
  const directCodes = new Set<string>(DIRECT_BRANCH_PURCHASE_SUPPLIERS.map((s) => s.code));
  const directRows = month.suppliers.filter((s) => directCodes.has(s.code));
  const directNet = directRows.reduce((sum, s) => sum + s.net, 0);
  const directInvoices = directRows.reduce((sum, s) => sum + s.invoices, 0);
  const directSuppliers = DIRECT_BRANCH_PURCHASE_SUPPLIERS.map((source) => {
    const rows = directRows.filter((s) => s.code === source.code);
    return {
      ...source,
      name: rows[0]?.name ?? source.label,
      net: rows.reduce((sum, s) => sum + s.net, 0),
      invoices: rows.reduce((sum, s) => sum + s.invoices, 0),
      branches: month.branches.map((branch) => {
        const row = rows.find((s) => s.branch === branch.branch);
        return { branch: branch.branch, net: row?.net ?? 0, invoices: row?.invoices ?? 0 };
      }),
    };
  });
  return {
    totalNet: month.total.net,
    totalInvoices: month.total.invoices,
    directNet,
    directInvoices,
    managedNet: Math.max(0, month.total.net - directNet),
    managedInvoices: Math.max(0, month.total.invoices - directInvoices),
    directSuppliers,
    branches: month.branches.map((branch) => {
      const branchDirect = directRows.filter((s) => s.branch === branch.branch);
      const branchDirectNet = branchDirect.reduce((sum, s) => sum + s.net, 0);
      const branchDirectInvoices = branchDirect.reduce((sum, s) => sum + s.invoices, 0);
      return {
        branch: branch.branch,
        totalNet: branch.net,
        totalInvoices: branch.invoices,
        directNet: branchDirectNet,
        directInvoices: branchDirectInvoices,
        managedNet: Math.max(0, branch.net - branchDirectNet),
        managedInvoices: Math.max(0, branch.invoices - branchDirectInvoices),
      };
    }),
  };
}

export const displayNumber = (v: number | null | undefined) =>
  v == null ? '—' : v.toLocaleString('ar-EG', { maximumFractionDigits: 2 });
export const egp = (v: number | null) => v == null ? 'غير متاح' : displayNumber(v) + ' ج';
