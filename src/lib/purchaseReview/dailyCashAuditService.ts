import { loadAccountantReport, type AccountantReport } from '../accountantReport';
import { loadMonthHandovers } from '../shiftLedgerComparison';
import { loadSalesAnalyticsSummary } from '../salesAnalyticsSummaryService';
import { monthRange } from './ledger';
import type { AuditMonth } from './dailyCashAudit';

/** Month-bounded canonical reads; no direct table reads or write access added. */
export async function loadCashAuditMonth(
  month: string,
  current: AccountantReport,
  salesAllowed: boolean,
  refresh = false
): Promise<AuditMonth> {
  const report = !refresh && current.month === month ? current : await loadAccountantReport(month);
  if (report.month !== month) throw new Error('الشهر المستلم مختلف عن المطلوب');
  const end = monthRange(month + '-01').to;
  const [shifts, sales] = await Promise.all([
    loadMonthHandovers(month),
    salesAllowed
      ? loadSalesAnalyticsSummary(
          { startDate: month + '-01', endDate: end < report.today ? end : report.today },
          true,
          { includeCustomerCards: false }
        )
          .then((r) => (r.errorsBySection?.sales ? null : r.dailySales))
          .catch(() => null)
      : null,
  ]);
  return { report, shifts, sales };
}
