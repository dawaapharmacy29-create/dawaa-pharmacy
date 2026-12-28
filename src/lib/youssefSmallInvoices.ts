import { cairoToday, periodLabel, validPeriod, type Branch, type Period } from './youssefConversation';
import type { Outcome } from './youssefLookup';

// The canonical procurement RPC applies supplier exclusions and the inclusive ceiling.
export async function smallInvoices(period: Period, branch: Branch, ceiling?: number): Promise<Outcome> {
  if (!validPeriod(period, cairoToday()) || (ceiling !== undefined && (!Number.isFinite(ceiling) || ceiling < 0)))
    throw Error('Invalid invoice filters');
  const { listProcurementSmallInvoices } = await import('./purchaseReview/api');
  const report = await listProcurementSmallInvoices({
    from: period.startDate, to: period.endDate, branch, value_limit: ceiling, limit: 20,
  });
  const summary = report.summary;
  if (!report.complete || !(summary?.all_invoice_count > 0) || !Number.isFinite(summary.all_value)) throw Error('No invoice evidence');
  const count = ceiling === undefined ? summary.small_invoice_count : summary.under_limit_count;
  const value = ceiling === undefined ? summary.small_value : summary.under_limit_value;
  if (!Number.isInteger(count) || count < 0 || count > summary.all_invoice_count ||
      !Number.isFinite(value) || report.total !== count || report.rows.length !== Math.min(count, 20) ||
      report.rows.some(row => (branch && row.branch !== branch) || !row.invoice_day ||
        row.invoice_day < period.startDate || row.invoice_day > period.endDate ||
        !Number.isFinite(row.items) || row.items >= 3 || !Number.isFinite(row.net) ||
        (ceiling !== undefined && row.net > ceiling))) throw Error('Inconsistent procurement data');
  const format = (n: number) => n.toLocaleString('ar-EG', { maximumFractionDigits: 2 });
  return {
    text: [
      'فواتير المشتريات الصغيرة · ' + (branch || 'الفرعين') + ' · ' + periodLabel(period),
      'أقل من ٣ بنود حسب تاريخ الفاتورة' + (ceiling === undefined ? '' : ' · حتى ' + format(ceiling) + ' ج شامل الحد'),
      format(count) + ' من ' + format(summary.all_invoice_count) + ' فاتورة · ' +
        format(100 * count / summary.all_invoice_count) + '٪ من العدد · صافي ' + format(value) + ' ج',
      'صافي كل فواتير الشراء في الفترة ' + format(summary.all_value) + ' ج',
      count > 20 ? 'الجدول يعرض أحدث ٢٠ فاتورة مطابقة.' : '',
    ].filter(Boolean).join('\n'),
    table: count ? {
      headers: ['التاريخ', 'الفرع', 'رقم الفاتورة', 'المورد', 'البنود', 'الصافي'],
      rows: report.rows.map(row => [row.invoice_day, row.branch, row.serial, row.supplier_name, row.items, row.net]),
      metric: 5,
    } : undefined,
  };
}
