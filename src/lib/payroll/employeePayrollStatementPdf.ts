import { buildEmployeePayrollStatementPdf as buildLegacyEmployeePayrollStatementPdf } from './employeePayrollStatementPdfLegacy';
export { createStatementRenderer, fetchEmployeePayrollStatementData, type StatementRenderer } from './employeePayrollStatementPdfLegacy';

const num = (value: unknown) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

const money = (value: unknown) => num(value).toLocaleString('ar-EG', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ج.م';

function get(obj: unknown, key: string): unknown {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return undefined;
  return (obj as Record<string, unknown>)[key];
}

function esc(value: unknown) {
  return String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

export function deliveryPageHtml(statement: Awaited<ReturnType<typeof buildLegacyEmployeePayrollStatementPdf>>['statement']) {
  const financial = statement.financial;
  const breakdown = financial.delivery_breakdown || {};
  const preview = (breakdown.preview || statement.delivery_preview || {}) as Record<string, unknown>;
  const classification = (breakdown.classification || statement.delivery_classification || {}) as Record<string, unknown>;
  const classInfo = (get(classification, 'classification') || {}) as Record<string, unknown>;
  const rates = (get(classification, 'rates') || get(preview, 'rates') || {}) as Record<string, unknown>;
  const activity = (breakdown.activity || get(preview, 'delivery_activity') || {}) as Record<string, unknown>;
  const attendance = (get(classification, 'attendance') || {}) as Record<string, unknown>;
  const earnings = (get(preview, 'earnings_preview') || {}) as Record<string, unknown>;
  const approval = get(preview, 'owner_evaluation_approval') as Record<string, unknown> | undefined;
  const blockers = financial.frozen ? [] : statement.finalization?.blockers || [];

  const orderRate = num(get(rates, 'order_rate'));
  const tripRate = num(get(rates, 'trip_rate'));
  const hourly = num(get(rates, 'hourly_rate'));
  const x1 = num(get(activity, 'orders_x1'));
  const x15 = num(get(activity, 'orders_x1_5'));
  const trips = num(get(activity, 'trip_weighted_units'));
  const excluded = Math.max(0, num(get(activity, 'orders_total')) - num(get(activity, 'orders_counted')));
  const pending = num(get(activity, 'orders_pending')) + num(get(activity, 'trips_pending'));
  const baseHours = num(get(earnings, 'base_hours'));
  const terms = (get(classification, 'cycle_terms') || {}) as Record<string, unknown>;
  const byFingerprint = get(terms, 'hours_mode') === 'fingerprint';
  // Orders and trips the owner added by hand (no delivery-app account, or counted outside it) and other additions.
  const manual = (financial.manual_ledger?.entries || [])
    .map((entry) => entry as Record<string, unknown>)
    .filter((entry) => entry.entry_kind === 'earning');
  const manualTotal = manual.reduce((sum, entry) => sum + num(entry.signed_amount), 0);
  const total =
    num(breakdown.base_salary) + num(breakdown.approved_overtime) + num(breakdown.order_pay) + num(breakdown.trip_pay) +
    num(breakdown.monthly_incentive) + num(breakdown.quarterly_incentive) + manualTotal;
  const plain = (value: number, digits = 0) => value.toLocaleString('ar-EG', { maximumFractionDigits: digits });

  const th = 'padding:7px 8px;font-size:9.5px;font-weight:800;color:#fff;background:#0b8c86;text-align:center';
  const td = 'padding:6px 8px;font-size:10px;border-bottom:1px solid #e3eaec;text-align:center';
  const line = (label: string, count: string, rate: string, amount: unknown, note = '') =>
    '<tr><td style="' + td + ';text-align:right;font-weight:700">' + esc(label) +
    (note ? '<div style="font-size:8px;color:#6b7f86;font-weight:400">' + esc(note) + '</div>' : '') + '</td>' +
    '<td style="' + td + '">' + esc(count) + '</td><td style="' + td + '">' + esc(rate) + '</td>' +
    '<td style="' + td + ';font-weight:800">' + esc(money(amount)) + '</td></tr>';
  const rows = [
    line(byFingerprint ? 'ساعات الشغل بالبصمة' : 'ساعات الشغل', baseHours ? plain(baseHours, 2) + ' س' : '-', hourly ? money(hourly) : '-', breakdown.base_salary, byFingerprint ? 'محسوبة بالساعات الفعلية من البصمة' : ''),
    num(breakdown.approved_overtime) ? line('أوفر تايم معتمد', '-', '-', breakdown.approved_overtime) : '',
    x1 || !manual.length ? line('أوردرات عادية', plain(x1), money(orderRate), x1 * orderRate) : '',
    x15 ? line('أوردرات بـ 1.5', plain(x15), money(orderRate * 1.5), x15 * orderRate * 1.5) : '',
    trips || !manual.length ? line('مشاوير معتمدة', plain(trips), money(tripRate), breakdown.trip_pay) : '',
    ...manual.map((entry) => {
      const meta = (entry.metadata || {}) as Record<string, unknown>;
      const count = num(meta.count);
      const rate = num(meta.rate);
      const name = meta.kind === 'orders' ? 'أوردرات (تسجيل يدوي)' : meta.kind === 'trips' ? 'مشاوير (تسجيل يدوي)' : String(entry.reason || 'إضافة');
      return line(name, count ? plain(count) : '-', rate ? money(rate) : '-', entry.signed_amount, 'إضافة بقرار الإدارة');
    }),
    num(breakdown.monthly_incentive) ? line('حافز الشهر', '-', '-', breakdown.monthly_incentive, approval ? 'معتمد من الإدارة' : '') : '',
    num(breakdown.quarterly_incentive) ? line('حافز 3 شهور', '-', '-', breakdown.quarterly_incentive, approval ? 'معتمد من الإدارة' : '') : '',
  ].join('');

  // The month's orders and trips in one line, the app's and the hand-recorded ones together.
  const manualOf = (kind: string) => manual.filter((entry) => ((entry.metadata || {}) as Record<string, unknown>).kind === kind);
  const manualCount = (kind: string) => manualOf(kind).reduce((sum, entry) => sum + num(((entry.metadata || {}) as Record<string, unknown>).count), 0);
  const manualPay = (kind: string) => manualOf(kind).reduce((sum, entry) => sum + num(entry.signed_amount), 0);
  const ordersAll = x1 + x15 + manualCount('orders');
  const ordersPay = num(breakdown.order_pay) + manualPay('orders');
  const tripsAll = trips + manualCount('trips');
  const tripsPay = num(breakdown.trip_pay) + manualPay('trips');
  const chip = (label: string, value: string, sub: string) =>
    '<div style="flex:1;border:1px solid #d9e4e5;border-radius:10px;padding:7px 10px;background:#f5faf9">' +
      '<div style="font-size:8.5px;color:#6b7f86">' + esc(label) + '</div>' +
      '<div style="font-size:15px;font-weight:900;color:#0b6f6a">' + esc(value) + '</div>' +
      '<div style="font-size:8.5px;color:#6b7f86">' + esc(sub) + '</div></div>';
  const activitySummary = '<div style="display:flex;gap:8px;margin-bottom:9px">' +
    chip('الأوردرات اللي عملتها', plain(ordersAll) + ' أوردر', 'حسابها ' + money(ordersPay)) +
    chip('المشاوير اللي عملتها', plain(tripsAll) + ' مشوار', 'حسابها ' + money(tripsPay)) +
    chip('الأوردرات والمشاوير مع بعض', money(ordersPay + tripsPay), x15 ? 'منهم ' + plain(x15) + ' أوردر بـ 1.5' : 'المعتمد بس') +
  '</div>';

  const blockerRows = blockers.slice(0, 6).map((item) => {
    const row = item as Record<string, unknown>;
    return '<div style="padding:3px 0">• ' + esc(row.label || row.code || 'مراجعة مطلوبة') + '</div>';
  }).join('');

  return '<div class="delivery-statement-block" style="margin-bottom:9px">' +
    '<div style="display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2px solid #0b8c86;padding-bottom:6px;margin-bottom:9px">' +
      '<div style="font-size:13px;font-weight:900">تفاصيل راتب الدليفري</div>' +
      '<div style="font-size:9px;color:#6b7f86">' +
        esc(String(get(classInfo, 'display_name') || '')) +
        (num(get(attendance, 'attended_days')) ? ' · ' + esc(plain(num(get(attendance, 'attended_days')))) + ' يوم حضور' : '') +
      '</div>' +
    '</div>' +
    activitySummary +
    '<table style="width:100%;border-collapse:collapse;border:1px solid #d9e4e5;border-radius:10px;overflow:hidden">' +
      '<thead><tr><th style="' + th + ';text-align:right">البند</th><th style="' + th + '">العدد</th><th style="' + th + '">السعر</th><th style="' + th + '">المبلغ</th></tr></thead>' +
      '<tbody>' + rows + '</tbody>' +
      '<tfoot><tr><td colspan="3" style="' + td + ';text-align:right;font-weight:900;background:#e7f5f3">إجمالي المستحقات قبل الخصومات</td>' +
      '<td style="' + td + ';font-weight:900;background:#e7f5f3">' + esc(money(total)) + '</td></tr></tfoot>' +
    '</table>' +
    '<div style="margin-top:6px;font-size:8.5px;color:#6b7f86">الأوردرات والمشاوير المعتمدة بس من برنامج الدليفري' +
      (excluded ? ' · مستبعد أو مرفوض: ' + esc(plain(excluded)) : '') + (pending ? ' · لسه بيتراجع: ' + esc(plain(pending)) : '') + '</div>' +
    (blockerRows
      ? '<div style="margin-top:8px;border:1px solid #efca78;background:#fff9ec;border-radius:10px;padding:8px 10px;font-size:9px;line-height:1.6"><b style="color:#8b5d00">محتاج مراجعة قبل القفل:</b>' + blockerRows + '</div>'
      : '') +
  '</div>';
}

// Delivery staff get their delivery breakdown alongside the incentive summary.
export async function buildEmployeePayrollStatementPdf(
  staffId: string,
  monthCycle: string,
  options: Omit<NonNullable<Parameters<typeof buildLegacyEmployeePayrollStatementPdf>[2]>, 'page2Extra'> = {}
) {
  return buildLegacyEmployeePayrollStatementPdf(staffId, monthCycle, {
    ...options,
    page2Extra: (statement) => (statement.delivery_mode ? deliveryPageHtml(statement) : ''),
  });
}
