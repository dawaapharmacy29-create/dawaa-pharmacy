import type { EmployeePayrollFinancialCompositionV2 } from './payrollFinancialCompositionService';

const cents = (n: number) => Math.round(n * 100);
const hourly = (r: number) => Math.round(r / 26 * 10000) / 10000;

// Read-only regrouping for a posted salary difference. The pay engine owns the net.
// On the summary screen the cached row has no engine hours. Require the revised
// total to match an exact hundredth of a payable hour at the referenced rate.
export function cycleRateSettlement(
  financial: EmployeePayrollFinancialCompositionV2,
  engine?: { base_payable_hours?: unknown; monthly_reference_rate?: unknown },
) {
  const rows = financial.manual_ledger?.entries ?? [];
  const reversed = new Set(rows.map(r => r.reversal_of).filter(Boolean));
  const prefix = 'cycle-rate-v1:' + financial.month_cycle + ':';
  const matches = rows.filter(r => r.entry_kind === 'adjustment' && r.category === 'salary'
    && r.id && !r.reversal_of && !reversed.has(r.id) && r.month_cycle === financial.month_cycle
    && r.staff_id === financial.staff_id && String(r.reference_note || '').startsWith(prefix));
  if (matches.length !== 1) return null;
  const entry = matches[0];
  const month = String(entry.reference_note).slice(prefix.length);
  if (!/^[1-9]\d{0,5}$/.test(month)) return null;
  const rate = Number(month);
  const amount = Number(entry.signed_amount);
  const base = cents(Number(financial.earnings.base_salary));
  const total = base + cents(amount);
  if (!(amount > 0 && base > 0 && Number.isSafeInteger(total))) return null;
  const paid = engine ? Number(engine.base_payable_hours) : Math.round(total / hourly(rate)) / 100;
  if (!(paid > 0) || cents(paid * hourly(rate)) !== total) return null;
  if (engine) {
    const previous = Number(engine.monthly_reference_rate);
    if (!(previous > 0 && rate > previous) || cents(paid * hourly(previous)) !== base) return null;
  }
  return { entry, rate, amount, total: total / 100 };
}

export function cyclePayDisplay(row: EmployeePayrollFinancialCompositionV2) {
  const settlement = cycleRateSettlement(row);
  return {
    settlement,
    base: settlement?.total ?? row.earnings.base_salary,
    adjustments: settlement ? cents(row.adjustments.manual_adjustment - settlement.amount) / 100 : row.adjustments.manual_adjustment,
  };
}
