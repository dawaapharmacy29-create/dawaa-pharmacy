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
