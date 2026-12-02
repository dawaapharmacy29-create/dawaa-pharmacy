import { getEmployeePayrollStatementV1, type EmployeePayrollStatementV1 } from './payrollStatementService';
import { getEvaluationApproval } from '@/lib/evaluationLab/cycleApproval';
import { supabase } from '@/lib/supabase';
import { withPayrollRetry } from './payrollRetry';
import { STAFF_DEBT_CATEGORIES, STAFF_DEBT_LABELS, staffDebtSum, staffDebtTotals } from './staffDebts';

// Employee payroll statement PDF — never more than two A4 pages (owner decisions 2026-11-24 and 2026-12-02):
//   1) the salary and the month day by day (attendance calendar, lateness and early leave by day);
//   2) the month's performance — for a doctor: sales, average invoice, follow-ups, customer requests, list sales,
//      attendance and the rank in the branch — and how the incentives add up; for delivery staff the delivery pay.
// Drawn as HTML in the app's Cairo font, rendered with html2canvas and saved as compressed JPEG pages.

type EvaluationApproval = Awaited<ReturnType<typeof getEvaluationApproval>> | null;
type Day = EmployeePayrollStatementV1['attendance']['days'][number];

/** One doctor's month from get_payroll_doctor_scorecard_v1. */
export type DoctorScorecardRow = {
  id: string; name: string; branch: string | null;
  sales_total: number; invoices: number; avg_invoice: number;
  followups: number; customer_requests: number;
  list_units: number; list_incentive: number; list_items: number;
  worked_days: number; hours: number; late_minutes: number; late_days: number; early_minutes: number;
  absence_days: number; missing_punch_days: number;
  score: number; rank_in_branch: number; branch_size: number;
  sales_rank: number; avg_invoice_rank: number; followups_rank: number; requests_rank: number; list_rank: number; punctuality_rank: number;
};
type Scorecard = { rows: DoctorScorecardRow[]; weights?: Record<string, number> };

const C = {
  ink: '#0f2a33', muted: '#6b7f86', faint: '#9aabb1', line: '#e3eaec', soft: '#f5f8f9',
  teal: '#0b8c86', tealDark: '#07605c', tealSoft: '#e7f5f3',
  red: '#c0444b', redSoft: '#fdeeee', amber: '#b7790c', amberSoft: '#fff5e0', blue: '#3b6fb6', blueSoft: '#eaf1fb',
  grey: '#8b9a9f', greySoft: '#f0f3f4',
};
const FONT = "Cairo, Tajawal, 'Segoe UI', Tahoma, sans-serif";

const esc = (value: unknown) => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const num = (value: unknown) => { const n = Number(value ?? 0); return Number.isFinite(n) ? n : 0; };
const ar = (value: unknown, digits = 0) => num(value).toLocaleString('ar-EG', { maximumFractionDigits: digits });
/** «٣٬٦٧٨٫٧٧ ج» — no «.٠٠» on round amounts. */
const money = (value: unknown) => {
  const n = num(value);
  return n.toLocaleString('ar-EG', { minimumFractionDigits: Number.isInteger(Math.round(n * 100) / 100) ? 0 : 2, maximumFractionDigits: 2 }) + ' ج';
};
/** «١٣٥ س ٥٢ د». */
const hm = (hours: unknown) => {
  const total = Math.max(0, Math.round(num(hours) * 60));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (!h) return ar(m) + ' د';
  return ar(h) + ' س' + (m ? ' ' + ar(m) + ' د' : '');
};
const clock = (value?: string | null) => {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('ar-EG', { timeZone: 'Africa/Cairo', hour: 'numeric', minute: '2-digit' });
};
const longDate = (value: string, withYear = false) => {
  const d = new Date(value + 'T12:00:00Z');
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString('ar-EG', { day: 'numeric', month: 'long', ...(withYear ? { year: 'numeric' } : {}), timeZone: 'UTC' });
};
const shortDate = (value: string) => {
  const d = new Date(value + 'T12:00:00Z');
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString('ar-EG', { day: 'numeric', month: 'short', timeZone: 'UTC' });
};
const cairoDateTime = (value?: string | null) => {
  if (!value) return '-';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleString('ar-EG', { timeZone: 'Africa/Cairo', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });
};
const monthTitle = (monthCycle: string) => {
  const [y, m] = monthCycle.split('-').map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, 15)).toLocaleDateString('ar-EG', { month: 'long', year: 'numeric', timeZone: 'UTC' });
};
const shortFingerprint = (value?: string | null) => value ? String(value).slice(0, 12) + '…' : '-';
const obj = (value: unknown) => (value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {});

const LABELS: Record<string, string> = {
  approved: 'معتمد', active: 'فعال', pending: 'معلق', pending_review: 'تحت المراجعة', rejected: 'مرفوض', cancelled: 'ملغي', paid: 'مدفوع',
  reward: 'مكافأة', bonus: 'مكافأة', deduction: 'خصم', penalty: 'جزاء', points: 'نقاط', adjustment: 'تسوية',
};
const label = (value?: string | null) => LABELS[String(value || '')] || String(value || '');

/** Delivery staff whose cycle is paid on fingerprint hours only (owner terms): no lateness, early leave or overtime. */
function fingerprintHours(data: EmployeePayrollStatementV1) {
  const breakdown = data.financial.delivery_breakdown;
  const classification = obj(breakdown?.classification);
  const terms = obj(classification.cycle_terms ?? obj(obj(breakdown?.preview).classification).cycle_terms);
  return data.delivery_mode === true && terms.hours_mode === 'fingerprint';
}

/** The hours the base salary was paid on, and the rate — the delivery pay for delivery staff, the engine otherwise. */
function paidHours(data: EmployeePayrollStatementV1) {
  const engine = data.payroll_engine;
  if (data.delivery_mode) {
    const preview = obj(data.financial.delivery_breakdown?.preview);
    const hours = obj(preview.attendance_hours);
    const rates = obj(preview.rates);
    return { paid: num(hours.base_payable_hours), actual: num(hours.actual_worked_hours), rate: num(rates.hourly_rate) };
  }
  return { paid: num(engine.base_payable_hours), actual: num(engine.actual_worked_hours), rate: num(engine.true_hourly_rate) };
}

/** One attendance day: the colour family, a short tag and whether it counts as a worked day. */
function dayLook(d: Day, byFingerprint: boolean) {
  const r = String(d.resolution_status || '');
  const pending = d.status === 'pending_review';
  const late = Math.round(num(d.late_minutes));
  const early = Math.round(num(d.early_leave_minutes));
  const punched = Boolean(d.first_in) || Boolean(d.last_out);
  if (byFingerprint && punched) {
    return Boolean(d.first_in) !== Boolean(d.last_out) ? { tone: 'amber', tag: 'بصمة ناقصة' } : { tone: 'teal', tag: 'حضور بالبصمة' };
  }
  if (/absence/.test(r) && !punched) return { tone: 'red', tag: pending ? 'غياب · مراجعة' : 'غياب' };
  if (/time_off|annual_leave|unpaid_leave/.test(r)) return { tone: 'blue', tag: /unpaid/.test(r) ? 'إجازة بدون أجر' : 'إجازة / إذن' };
  if (r === 'off_day') return { tone: 'grey', tag: 'راحة' };
  if (r === 'employment_ended' || r === 'no_schedule' || r === 'flexible_no_activity') return { tone: 'grey', tag: r === 'employment_ended' ? '—' : 'بدون شيفت' };
  // missing_punch is also set on many early-leave review days that have both punches, so only a day with one punch
  // and not the other (or a missing-checkout resolution) is a missing punch.
  if (Boolean(d.first_in) !== Boolean(d.last_out) || /missing_check/.test(r)) return { tone: 'amber', tag: 'بصمة ناقصة' };
  if (pending || /needs_event_review|invalid/.test(r)) return { tone: 'amber', tag: 'تحت المراجعة' };
  if (late > 0 && early > 0) return { tone: 'amber', tag: 'تأخير ' + ar(late) + 'د · بدري ' + ar(early) + 'د' };
  if (late > 0) return { tone: 'amber', tag: 'تأخير ' + ar(late) + 'د' };
  if (early > 0) return { tone: 'amber', tag: 'خروج بدري ' + ar(early) + 'د' };
  if (r === 'worked_on_off') return { tone: 'teal', tag: 'شغل يوم راحة' };
  return { tone: 'teal', tag: 'في الميعاد' };
}
const TONES: Record<string, { bg: string; fg: string; bar: string }> = {
  teal: { bg: '#ffffff', fg: C.teal, bar: C.teal },
  amber: { bg: '#fffaf0', fg: C.amber, bar: '#e3a72f' },
  red: { bg: C.redSoft, fg: C.red, bar: C.red },
  blue: { bg: C.blueSoft, fg: C.blue, bar: C.blue },
  grey: { bg: C.greySoft, fg: C.grey, bar: '#c9d3d6' },
};

// ---------- building blocks ----------
const h2 = (title: string, aside = '') =>
  '<div style="display:flex;align-items:baseline;justify-content:space-between;margin:0 0 7px">' +
    '<div style="font-size:13px;font-weight:800;color:' + C.ink + '"><span style="display:inline-block;width:4px;height:13px;border-radius:2px;background:' + C.teal + ';margin-left:7px;vertical-align:-1px"></span>' + esc(title) + '</div>' +
    (aside ? '<div style="font-size:9px;color:' + C.muted + '">' + aside + '</div>' : '') +
  '</div>';
const box = (inner: string, extra = '') => '<div style="border:1px solid ' + C.line + ';border-radius:14px;padding:12px 14px;background:#fff;' + extra + '">' + inner + '</div>';
const row = (name: string, value: string, opts: { hint?: string; strong?: boolean; color?: string } = {}) =>
  '<div style="display:flex;justify-content:space-between;align-items:baseline;gap:10px;padding:5px 0;border-bottom:1px dashed ' + C.line + '">' +
    '<div style="font-size:10.5px;color:' + C.ink + ';font-weight:' + (opts.strong ? 800 : 500) + '">' + esc(name) + (opts.hint ? '<div style="font-size:8.5px;color:' + C.muted + ';font-weight:400">' + esc(opts.hint) + '</div>' : '') + '</div>' +
    '<div style="font-size:' + (opts.strong ? 12.5 : 11) + 'px;font-weight:' + (opts.strong ? 900 : 700) + ';color:' + (opts.color || C.ink) + ';white-space:nowrap">' + esc(value) + '</div>' +
  '</div>';
const stat = (name: string, value: string, hint = '', color: string = C.ink) =>
  '<div style="flex:1;min-width:0;padding:2px 9px;border-left:1px solid ' + C.line + '">' +
    '<div style="font-size:8.5px;color:' + C.muted + ';white-space:nowrap">' + esc(name) + '</div>' +
    '<div style="font-size:15px;font-weight:900;color:' + color + ';line-height:1.35;white-space:nowrap">' + esc(value) + '</div>' +
    (hint ? '<div style="font-size:8px;color:' + C.faint + ';white-space:nowrap">' + esc(hint) + '</div>' : '') +
  '</div>';
function table(rows: string[][], headers: string[], widths: string[]) {
  return '<table style="width:100%;table-layout:fixed;border-collapse:collapse;font-size:9.5px">' +
    '<colgroup>' + widths.map((w) => '<col style="width:' + w + '"/>').join('') + '</colgroup>' +
    '<thead><tr>' + headers.map((h) => '<th style="text-align:right;padding:5px 6px;font-size:8.5px;font-weight:700;color:' + C.muted + ';border-bottom:1px solid ' + C.line + '">' + esc(h) + '</th>').join('') + '</tr></thead>' +
    '<tbody>' + rows.map((cells) => '<tr>' + cells.map((cell) => '<td style="padding:5px 6px;border-bottom:1px solid ' + C.soft + ';overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + cell + '</td>').join('') + '</tr>').join('') + '</tbody></table>';
}
const more = (count: number, what: string) => count > 0 ? '<div style="font-size:8.5px;color:' + C.muted + ';margin-top:4px">و' + ar(count) + ' ' + what + ' كمان في صفحة المرتبات</div>' : '';

function pageShell(data: EmployeePayrollStatementV1, title: string, body: string, pageNo: string, status: string) {
  return '<section class="statement-page" style="position:relative;width:794px;height:1123px;box-sizing:border-box;padding:0 0 40px;background:#fff;color:' + C.ink + ';font-family:' + FONT + ';direction:rtl;overflow:hidden">' +
    '<header style="background:linear-gradient(135deg,' + C.tealDark + ',' + C.teal + ');color:#fff;padding:18px 32px 16px;display:flex;align-items:center;justify-content:space-between;gap:16px">' +
      '<div>' +
        '<div style="font-size:10px;opacity:.85;font-weight:600">' + esc(title) + '</div>' +
        '<div style="font-size:22px;font-weight:900;line-height:1.3">' + esc(data.staff.name) + '</div>' +
        '<div style="font-size:10px;opacity:.9;margin-top:2px">' + esc(data.staff.branch || '') + ' · كشف مرتب ' + esc(monthTitle(data.cycle.month_cycle)) + ' · من ' + esc(longDate(data.cycle.start)) + ' لـ ' + esc(longDate(data.cycle.end, true)) + '</div>' +
      '</div>' +
      '<div style="display:flex;align-items:center;gap:10px">' +
        '<div style="text-align:left"><div style="font-size:12px;font-weight:800">صيدليات دواء</div><div style="margin-top:5px;display:inline-block;padding:3px 12px;border-radius:999px;border:1px solid rgba(255,255,255,.55);font-size:9.5px;font-weight:700;line-height:1.6">' + esc(status) + '</div></div>' +
        '<div style="width:56px;height:56px;border-radius:14px;background:#fff;overflow:hidden;display:flex;align-items:center;justify-content:center"><img src="/dawaa-logo-full.jpeg" alt="صيدليات دواء" style="width:56px;height:76px;object-fit:contain;transform:translateY(-6px)"/></div>' +
      '</div>' +
    '</header>' +
    '<div class="statement-fit" style="padding:14px 32px 0">' + body + '</div>' +
    '<footer style="position:absolute;bottom:14px;right:32px;left:32px;border-top:1px solid ' + C.line + ';padding-top:6px;font-size:8px;color:' + C.faint + ';display:flex;justify-content:space-between"><span>صيدليات دواء · كشف المرتب الشهري</span><span>' + esc(pageNo) + '</span></footer>' +
  '</section>';
}

// ---------- page 1: salary and the month day by day ----------
function salaryPage(data: EmployeePayrollStatementV1, status: string) {
  const f = data.financial;
  const e = f.earnings;
  const a = f.adjustments;
  const attendance = data.attendance.summary;
  const overtime = data.overtime.summary;
  const days = data.attendance.days;
  const byFingerprint = fingerprintHours(data);
  const hours = paidHours(data);
  const earnings = num(e.base_salary) + num(e.automated_incentives_total) + num(e.list_incentive) + num(e.approved_overtime) + num(e.manual_other_incentives);
  const looks = days.map((d) => dayLook(d, byFingerprint));
  const count = (tone: string, re?: RegExp) => looks.filter((l) => l.tone === tone && (!re || re.test(l.tag))).length;
  const worked = days.filter((d) => d.first_in || d.last_out).length;
  const scheduled = days.length - count('grey');

  const audit = f.frozen
    ? '<div style="font-size:8px;color:' + C.muted + ';margin:-6px 0 10px">مرجع الاعتماد: ' + esc(data.finalization.snapshot_id || '-') + ' · Fingerprint ' + esc(shortFingerprint(data.finalization.snapshot_fingerprint || f.snapshot_fingerprint)) + ' · ' + esc(cairoDateTime(data.finalization.finalized_at || f.finalized_at)) + '</div>'
    : '';

  // The equation: every term the net is made of, in one line.
  const term = (name: string, value: number, sign: string, color: string = C.ink) =>
    '<div style="text-align:center;min-width:0"><div style="font-size:8.5px;color:' + C.muted + ';white-space:nowrap">' + esc(name) + '</div><div style="font-size:12.5px;font-weight:800;color:' + color + ';white-space:nowrap">' + esc(sign + money(value)) + '</div></div>';
  const op = (s: string) => '<div style="font-size:15px;color:' + C.faint + ';font-weight:700;padding:0 2px">' + s + '</div>';
  const terms: string[] = [term('الأساسي', num(e.base_salary), '')];
  if (num(e.automated_incentives_total)) terms.push(op('+'), term(data.delivery_mode ? 'أوردرات ومشاوير وحوافز' : 'الحوافز', num(e.automated_incentives_total), '', C.teal));
  if (num(e.list_incentive)) terms.push(op('+'), term('حافز اللستة', num(e.list_incentive), '', C.teal));
  if (num(e.approved_overtime)) terms.push(op('+'), term('أوفر تايم', num(e.approved_overtime), '', C.teal));
  if (num(e.manual_other_incentives)) terms.push(op('+'), term('إضافات', num(e.manual_other_incentives), '', C.teal));
  if (num(a.deductions_total)) terms.push(op('−'), term('الخصومات', num(a.deductions_total), '', C.red));
  if (num(a.manual_adjustment)) terms.push(op(num(a.manual_adjustment) > 0 ? '+' : '−'), term('تسوية', Math.abs(num(a.manual_adjustment)), '', C.ink));

  const hero =
    '<div style="display:flex;gap:12px;margin-bottom:12px">' +
      '<div style="flex:0 0 205px;border-radius:16px;background:' + C.tealSoft + ';padding:13px 16px">' +
        '<div style="font-size:10px;color:' + C.tealDark + ';font-weight:700">صافي المرتب</div>' +
        '<div style="font-size:30px;font-weight:900;color:' + (num(f.display_net_salary) < 0 ? C.red : C.tealDark) + ';line-height:1.25">' + esc(money(f.display_net_salary)) + '</div>' +
        '<div style="font-size:8.5px;color:' + C.muted + '">' + (f.frozen ? 'نهائي ومعتمد' : num(f.display_net_salary) < 0 ? 'الفرق بيترحل على الشهر الجاي' : 'محسوب لآخر الدورة') + '</div>' +
      '</div>' +
      '<div style="flex:1;min-width:0;border:1px solid ' + C.line + ';border-radius:16px;padding:12px 14px;display:flex;flex-direction:column;justify-content:center">' +
        '<div style="font-size:9px;color:' + C.muted + ';margin-bottom:6px">المرتب اتحسب كده</div>' +
        '<div style="display:flex;align-items:center;justify-content:space-between;gap:4px;flex-wrap:nowrap">' + terms.join('') + op('=') + term('الصافي', num(f.display_net_salary), '', C.tealDark) + '</div>' +
      '</div>' +
    '</div>';

  // Advances, installments, the savings circle and debts sit inside other_deduction; each gets its own line.
  const debts = staffDebtTotals(f.manual_ledger?.entries);
  const deductionRows = [
    ['عجز / إكسبير', a.expiry_shortage_deduction], ['خصم عام على الفرع', a.branch_general_deduction],
    ['خصم فردي', a.individual_deduction],
    ...STAFF_DEBT_CATEGORIES.map((key) => [STAFF_DEBT_LABELS[key], debts[key]] as const),
    ['خصومات أخرى', num(a.other_deduction) - staffDebtSum(debts)],
  ].filter(([, v]) => Math.abs(num(v)) >= 0.005);
  // Deductions are already itemised above; the ledger lines shown are the additions and the settlements.
  const entries = (f.manual_ledger?.entries || []).map((raw) => raw as Record<string, unknown>);
  const additions = entries.filter((l) => l.entry_kind === 'earning').map((l) => String(l.reason || '')).filter(Boolean);
  const ledger = entries.filter((l) => l.entry_kind === 'adjustment');
  const baseHint = hours.paid && hours.rate ? hm(hours.paid) + ' × ' + money(hours.rate) + ' للساعة' + (byFingerprint ? ' (بالبصمة)' : '') : '';
  const details =
    '<div style="display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,.85fr);gap:12px;margin-bottom:12px">' +
      box(h2('المستحقات', esc(money(earnings))) +
        row('الأساسي', money(e.base_salary), { hint: baseHint }) +
        row(data.delivery_mode ? 'الأوردرات والمشاوير والحوافز' : 'حافز الأداء والتقييم', money(e.automated_incentives_total), { hint: 'تفصيله في الصفحة التانية' }) +
        (num(e.list_incentive) || !data.delivery_mode ? row('حافز اللستة', money(e.list_incentive)) : '') +
        (num(e.approved_overtime) ? row('أوفر تايم معتمد', money(e.approved_overtime), { hint: num(overtime.approved_hours) ? hm(overtime.approved_hours) : '' }) : '') +
        (num(e.manual_other_incentives) ? row('إضافات بقرار الإدارة', money(e.manual_other_incentives), { hint: additions.join(' · ') }) : '')) +
      box(h2('الخصومات والتسويات', esc(money(a.deductions_total))) +
        (deductionRows.length ? deductionRows.map(([n, v]) => row(String(n), money(v), { color: C.red })).join('') : '<div style="font-size:10px;color:' + C.muted + ';padding:6px 0">مفيش خصومات على الشهر ده.</div>') +
        (ledger.length ? '<div style="margin-top:6px;font-size:9px;font-weight:700;color:' + C.ink + '">التسويات المالية اليدوية</div>' +
          ledger.slice(0, 3).map((l) => row('تسوية', money(l.signed_amount), { hint: String(l.reason || '') })).join('') + more(ledger.length - 3, 'بند')
          : num(a.manual_adjustment) ? row('تسوية', money(a.manual_adjustment)) : '')) +
    '</div>' + audit;

  const lateDays = days.filter((d) => d.first_in && num(d.late_minutes) > 0);
  const earlyDays = days.filter((d) => d.last_out && num(d.early_leave_minutes) > 0);
  const lateTotal = lateDays.reduce((s, d) => s + num(d.late_minutes), 0);
  const earlyTotal = earlyDays.reduce((s, d) => s + num(d.early_leave_minutes), 0);
  const stats =
    '<div style="display:flex;border:1px solid ' + C.line + ';border-radius:14px;padding:9px 2px;margin-bottom:12px">' +
      stat('أيام الحضور', ar(worked), 'من ' + ar(scheduled) + ' يوم شغل') +
      stat('الساعات الفعلية', hm(hours.actual)) +
      stat('ساعات الأساسي المحتسبة', hm(hours.paid)) +
      (byFingerprint
        ? stat('التأخير والبدري', 'مش محسوب', 'بقرار الإدارة للدورة دي', C.teal)
        : stat('التأخير', ar(lateTotal) + ' د', 'في ' + ar(lateDays.length) + ' يوم', lateTotal ? C.amber : C.ink) +
          stat('خروج بدري', ar(earlyTotal) + ' د', 'في ' + ar(earlyDays.length) + ' يوم', earlyTotal ? C.amber : C.ink)) +
      stat('غياب', ar(count('red')), '', count('red') ? C.red : C.ink) +
      stat('بصمة ناقصة', ar(count('amber', /بصمة ناقصة/)), num(data.missing_punch.summary.deduction_amount) ? 'خصم ' + money(data.missing_punch.summary.deduction_amount) : 'بدون خصم', count('amber', /بصمة ناقصة/) ? C.amber : C.ink) +
      stat('إجازات', ar(count('blue'))) +
    '</div>';

  // Attendance calendar: weeks start on Saturday.
  const WEEK = ['السبت', 'الأحد', 'الاتنين', 'التلات', 'الأربع', 'الخميس', 'الجمعة'];
  const firstCol = days.length ? (new Date(days[0].date + 'T12:00:00Z').getUTCDay() + 1) % 7 : 0;
  const cells: string[] = Array.from({ length: firstCol }, () => '<div></div>');
  days.forEach((d, i) => {
    const look = looks[i];
    const tone = TONES[look.tone];
    const inOut = d.first_in || d.last_out ? (clock(d.first_in) || '؟') + ' ← ' + (clock(d.last_out) || '؟') : '';
    const dayHours = num(byFingerprint ? d.candidate_hours : d.payroll_eligible_hours ?? d.candidate_hours);
    cells.push(
      '<div style="border:1px solid ' + C.line + ';border-top:3px solid ' + tone.bar + ';border-radius:8px;background:' + tone.bg + ';padding:4px 6px;height:58px;box-sizing:border-box;overflow:hidden">' +
        '<div style="display:flex;justify-content:space-between;align-items:baseline"><b style="font-size:12px">' + ar(Number(d.date.slice(8, 10))) + '</b>' + (dayHours ? '<b style="font-size:10px;color:' + C.ink + '">' + esc(hm(dayHours)) + '</b>' : '') + '</div>' +
        '<div style="font-size:7.5px;color:' + C.muted + ';white-space:nowrap;height:11px">' + esc(inOut) + '</div>' +
        '<div style="font-size:8px;font-weight:700;color:' + tone.fg + ';white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(look.tag) + '</div>' +
      '</div>');
  });
  const legend = [['teal', byFingerprint ? 'حضور' : 'في الميعاد'], ['amber', byFingerprint ? 'بصمة ناقصة' : 'تأخير / بدري / بصمة ناقصة'], ['red', 'غياب'], ['blue', 'إجازة / إذن'], ['grey', 'راحة']]
    .map(([t, n]) => '<span style="margin-left:12px"><span style="display:inline-block;width:9px;height:9px;border-radius:3px;background:' + TONES[t].bar + ';vertical-align:-1px;margin-left:4px"></span>' + esc(n) + '</span>').join('');
  const calendar = box(
    h2('الحضور يوم بيوم', 'الدخول / الخروج والساعات المحتسبة لكل يوم') +
    '<div style="display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:5px">' +
      WEEK.map((w) => '<div style="text-align:center;font-size:8.5px;font-weight:700;color:' + C.muted + '">' + w + '</div>').join('') +
      cells.join('') +
    '</div>' +
    '<div style="font-size:8.5px;color:' + C.muted + ';margin-top:8px">' + legend + '</div>', 'margin-bottom:12px');

  // Lateness and early leave by day, the longest first, so the employee sees exactly which days cost them.
  const list = (items: Day[], key: 'late_minutes' | 'early_leave_minutes') =>
    [...items].sort((x, y) => num(y[key]) - num(x[key])).slice(0, 10)
      .map((d) => '<span style="display:inline-block;margin:0 0 3px 6px;padding:1px 7px;border-radius:999px;background:' + C.amberSoft + ';color:' + C.amber + ';font-weight:700">' + esc(shortDate(d.date)) + ' · ' + esc(ar(num(d[key]))) + 'د</span>').join('') +
    (items.length > 10 ? '<span style="color:' + C.muted + '">و' + ar(items.length - 10) + ' يوم تاني</span>' : '');
  const discipline = byFingerprint
    ? '<div style="font-size:9.5px;line-height:1.8;color:' + C.teal + '">الدورة دي اتحسبت بساعات البصمة الفعلية: مفيش خصم تأخير ولا خروج بدري، ومفيش أوفر تايم منفصل.</div>'
    : (lateDays.length || earlyDays.length
      ? (lateDays.length ? '<div style="font-size:9px;font-weight:700;margin-bottom:3px">التأخير (' + ar(lateTotal) + ' د في ' + ar(lateDays.length) + ' يوم)</div><div style="font-size:8.5px;line-height:1.5;margin-bottom:5px">' + list(lateDays, 'late_minutes') + '</div>' : '') +
        (earlyDays.length ? '<div style="font-size:9px;font-weight:700;margin-bottom:3px">الخروج البدري (' + ar(earlyTotal) + ' د في ' + ar(earlyDays.length) + ' يوم)</div><div style="font-size:8.5px;line-height:1.5">' + list(earlyDays, 'early_leave_minutes') + '</div>' : '')
      : '<div style="font-size:9.5px;color:' + C.teal + '">مفيش تأخير ولا خروج بدري الشهر ده.</div>');

  const timeOff = data.time_off.requests.map((r) =>
    esc(r.label || r.kind) + ' ' + esc(shortDate(r.start_date)) + (r.end_date && r.end_date !== r.start_date ? ' – ' + esc(shortDate(r.end_date)) : '') +
    ' <span style="color:' + C.muted + '">(' + esc(r.duration_minutes ? ar(r.duration_minutes) + ' د' : 'يوم كامل') + '، ' + esc(label(r.status)) + ')</span>');
  const pending = [
    num(data.payroll_engine.pending_review_days) > 0 && !byFingerprint ? ar(data.payroll_engine.pending_review_days) + ' يوم حضور تحت المراجعة' : '',
    num(overtime.pending_cases) > 0 && !byFingerprint ? ar(overtime.pending_cases) + ' حالة أوفر تايم مستنية قرار (' + hm(overtime.pending_hours) + ')' : '',
    num(data.transactions.summary.pending_rows) > 0 ? ar(data.transactions.summary.pending_rows) + ' حركة معلقة' : '',
  ].filter(Boolean);
  const bottom =
    '<div style="display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,.8fr);gap:12px">' +
      box(h2(byFingerprint ? 'حساب الساعات' : 'التأخير والخروج البدري بالأيام') + discipline) +
      box(h2('الإجازات والأذونات خلال الدورة') + '<div style="font-size:9.5px;line-height:1.8">' + (timeOff.length ? timeOff.slice(0, 4).join('<br/>') + (timeOff.length > 4 ? '<br/><span style="color:' + C.muted + '">و' + ar(timeOff.length - 4) + ' طلب تاني</span>' : '') : '<span style="color:' + C.muted + '">مفيش طلبات إجازة أو إذن.</span>') + '</div>' +
        (pending.length ? '<div style="font-size:9px;line-height:1.7;margin-top:6px;color:' + C.amber + '">' + pending.map((p) => '• ' + esc(p)).join('<br/>') + '<div style="font-size:8px;color:' + C.faint + '">المعلق مش داخل الصافي لحد ما يتعتمد.</div></div>' : '')) +
    '</div>';

  return pageShell(data, 'كشف المرتب · المرتب والحضور', hero + details + stats + calendar + bottom, 'صفحة ١ من ٢', status);
}

// ---------- page 2: the month's performance and the incentives ----------
function incentivePage(data: EmployeePayrollStatementV1, evaluation: EvaluationApproval, scorecard: Scorecard | null, extra: string, status: string) {
  const f = data.financial;
  const e = f.earnings;
  const approval = evaluation?.approved ? evaluation.approval : null;
  const listItems = evaluation?.list_items || [];
  const kpi = data.kpi;
  const days = data.attendance.days;
  const byFingerprint = fingerprintHours(data);
  const looks = days.map((d) => dayLook(d, byFingerprint));
  const advice: Array<{ kind: string; text: string }> = [];
  const me = scorecard?.rows.find((r) => r.id === data.staff.id) || null;
  const peers = me ? (scorecard?.rows || []).filter((r) => r.branch === me.branch) : [];
  let top = '';

  const card = (name: string, value: string, hint: string, tone: 'teal' | 'plain' = 'plain') =>
    '<div style="border-radius:14px;padding:10px 12px;text-align:center;' + (tone === 'teal' ? 'background:' + C.tealSoft : 'border:1px solid ' + C.line) + '">' +
      '<div style="font-size:9px;color:' + (tone === 'teal' ? C.tealDark : C.muted) + ';font-weight:700">' + esc(name) + '</div>' +
      '<div style="font-size:20px;font-weight:900;line-height:1.4;color:' + (tone === 'teal' ? C.tealDark : C.ink) + '">' + value + '</div>' +
      '<div style="font-size:8.5px;color:' + C.faint + '">' + esc(hint) + '</div></div>';
  const of = (rank: number, size: number) => ar(rank) + ' <span style="font-size:11px;color:' + C.muted + '">من ' + ar(size) + '</span>';

  if (data.delivery_mode) {
    top = extra;
  } else if (me) {
    const best = (key: keyof DoctorScorecardRow, low = false) => {
      const values = peers.map((p) => num(p[key]));
      return values.length ? (low ? Math.min(...values) : Math.max(...values)) : 0;
    };
    const scoreColor = me.score >= 70 ? C.teal : me.score >= 40 ? C.amber : C.red;
    top =
      '<div style="display:grid;grid-template-columns:1.2fr 1fr 1fr 1fr;gap:10px;margin-bottom:12px">' +
        card('ترتيبك في الفرع', of(me.rank_in_branch, me.branch_size), me.branch || '', 'teal') +
        card('درجة أداء الشهر', '<span style="color:' + scoreColor + '">' + ar(me.score) + '</span> <span style="font-size:11px;color:' + C.muted + '">من ١٠٠</span>', 'مقارنة بأحسن دكتور في الفرع') +
        card('مبيعاتك', esc(money(me.sales_total)), ar(me.invoices) + ' فاتورة') +
        card('متوسط فاتورتك', esc(money(me.avg_invoice)), 'ترتيبك ' + ar(me.avg_invoice_rank) + ' في الفرع') +
      '</div>';
    const rankChip = (rank: number) => {
      const color = rank === 1 ? C.teal : rank <= Math.ceil(me.branch_size / 2) ? C.blue : C.amber;
      return '<b style="color:' + color + '">' + ar(rank) + '</b> <span style="color:' + C.faint + '">/ ' + ar(me.branch_size) + '</span>';
    };
    const metric = (name: string, mine: string, rank: number, bestValue: string, hint = '') => [
      '<b>' + esc(name) + '</b>' + (hint ? ' <span style="color:' + C.faint + ';font-size:8px">' + esc(hint) + '</span>' : ''),
      '<b>' + esc(mine) + '</b>', rankChip(rank), '<span style="color:' + C.muted + '">' + esc(bestValue) + '</span>',
    ];
    const rows = [
      metric('المتابعات', ar(me.followups), me.followups_rank, ar(best('followups')), 'وزن ٣٥'),
      metric('المبيعات', money(me.sales_total), me.sales_rank, money(best('sales_total')), 'وزن ٢٥'),
      metric('طلبات العملاء اللي سجلتها', ar(me.customer_requests), me.requests_rank, ar(best('customer_requests')), 'وزن ١٥'),
      metric('متوسط الفاتورة', money(me.avg_invoice), me.avg_invoice_rank, money(best('avg_invoice')), 'وزن ١٥'),
      metric('مبيعات اللستة', ar(me.list_units, 1) + ' علبة · ' + ar(me.list_items) + ' صنف', me.list_rank, ar(best('list_units'), 1) + ' علبة', 'وزن ١٠'),
      metric('الالتزام بالمواعيد', ar(me.late_minutes) + ' د تأخير · ' + ar(me.absence_days) + ' غياب', me.punctuality_rank, ar(best('late_minutes', true)) + ' د'),
    ];
    top += box(h2('أداءك الشهر ده مقارنة بالفرع', 'ترتيبك من ' + ar(me.branch_size) + ' دكاترة في ' + esc(me.branch || 'الفرع')) +
      table(rows, ['البند', 'رقمك', 'ترتيبك', 'الأحسن في الفرع'], ['30%', '30%', '15%', '25%']) +
      '<div style="font-size:8px;color:' + C.faint + ';margin-top:5px">درجة الأداء = كل بند كنسبة من أحسن دكتور في الفرع × وزنه. المبيعات من فواتير برنامج الصيدلية باسمك، والمتابعات وطلبات العملاء من سجلاتها في البرنامج.</div>', 'margin-bottom:12px');

    // What to keep and what to work on, from the ranks.
    const ranked: Array<[string, number]> = [['المتابعات', me.followups_rank], ['المبيعات', me.sales_rank], ['طلبات العملاء', me.requests_rank], ['متوسط الفاتورة', me.avg_invoice_rank], ['اللستة', me.list_rank]];
    ranked.filter(([, r]) => r === 1).forEach(([n]) => advice.push({ kind: 'strength', text: 'الأول في الفرع في ' + n + '. حافظ على المستوى ده.' }));
    ranked.filter(([, r]) => r > Math.ceil(me.branch_size / 2)).slice(0, 3)
      .forEach(([n]) => advice.push({ kind: 'improve', text: n + ': ترتيبك ' + ar(ranked.find(([x]) => x === n)?.[1] || 0) + ' من ' + ar(me.branch_size) + ' في الفرع. ده أسرع بند يرفع درجتك.' }));
  } else if (approval && approval.score !== null && approval.score !== undefined) {
    const score = num(approval.score);
    const scoreColor = score >= 85 ? C.teal : score >= 60 ? C.amber : C.red;
    top =
      '<div style="display:grid;grid-template-columns:1.3fr 1fr 1fr;gap:10px;margin-bottom:12px">' +
        card('التقييم الشهري', '<span style="color:' + scoreColor + '">' + ar(score) + '</span> <span style="font-size:11px;color:' + C.muted + '">من ١٠٠</span>', approval.tier_label || '', 'teal') +
        card('ترتيبك في الفرع', approval.rank_in_branch ? of(approval.rank_in_branch, num(approval.rank_in_branch_of)) : '—', approval.branch || '') +
        card('ترتيبك في الصيدليات', approval.rank_overall ? of(approval.rank_overall, num(approval.rank_overall_of)) : '—', 'الكل') +
      '</div>';
    advice.push(...((approval.recommendations || []) as Array<{ kind: string; text: string }>));
  } else {
    const sales = kpi?.employee_sales_kpi;
    if (sales && num(sales.invoices_count)) {
      top = '<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;margin-bottom:12px">' +
        card('مبيعاتك', esc(money(sales.sales_total)), '', 'teal') +
        card('فواتيرك', ar(sales.invoices_count), '') +
        card('متوسط فاتورتك', esc(money(sales.avg_invoice)), '') +
      '</div>';
    }
  }

  // The incentives exactly as they are paid (the payroll's own numbers, never a formula re-run here).
  const followups = num(e.followup_bonus_included_in_automated_total) + num(e.customer_request_bonus_included_in_automated_total);
  const incentiveTotal = num(e.automated_incentives_total) + num(e.list_incentive);
  const tierHint = approval && approval.tier_percent !== null && approval.tier_percent !== undefined ? 'شريحة ' + ar(approval.tier_percent) + '٪' + (approval.tier_label ? ' · ' + approval.tier_label : '') : 'بقرار الإدارة';
  const calc = data.delivery_mode ? '' : box(h2('حوافزك الشهر ده', esc(money(incentiveTotal))) +
    row('حافز التقييم الشهري', money(e.performance_incentive_included_in_automated_total), { hint: tierHint }) +
    (num(e.target_bonus_included_in_automated_total) ? row('حافز التارجت', money(e.target_bonus_included_in_automated_total)) : '') +
    (followups ? row('المتابعات وطلبات العملاء', money(followups)) : '') +
    (num(e.branch_star_bonus_included_in_automated_total) ? row('نجم الفرع', money(e.branch_star_bonus_included_in_automated_total), { color: C.amber }) : '') +
    row('حافز اللستة', money(e.list_incentive), { hint: listItems.length ? ar(listItems.length) + ' صنف' : '' }) +
    row('إجمالي حوافزك', money(incentiveTotal), { strong: true, color: C.tealDark }));

  const listBox = data.delivery_mode ? '' : box(h2('أصناف اللستة اللي بعتها', listItems.length ? ar(listItems.length) + ' صنف' : '') +
    (listItems.length
      ? table(listItems.slice(0, 7).map((i) => [esc(i.product_name), ar(i.quantity, 1), '<b>' + esc(money(i.incentive_total)) + '</b>']), ['الصنف', 'الكمية', 'الحافز'], ['60%', '15%', '25%']) +
        more(listItems.length - 7, 'صنف')
      : '<div style="font-size:10px;color:' + C.muted + ';padding:4px 0">مفيش أصناف لستة اتباعت باسمك في الدورة دي.</div>'));

  const tx = data.transactions.items.filter((t) => t.employee_visible !== false && (num(t.amount) || num(t.points)));
  const txBox = box(h2('الحوافز والخصومات والنقاط', tx.length ? ar(tx.length) + ' حركة' : '') +
    (tx.length
      ? table(tx.slice(0, 5).map((t) => [
          esc(t.date ? shortDate(String(t.date).slice(0, 10)) : '-'),
          esc(t.title || label(t.type || t.source) || 'حركة'),
          esc(label(t.status)),
          num(t.amount) ? '<b style="color:' + (num(t.amount) < 0 ? C.red : C.ink) + '">' + esc(money(t.amount)) + '</b>' : '<span style="color:' + C.faint + '">—</span>',
          num(t.points) ? '<b>' + esc(ar(t.points)) + '</b>' : '<span style="color:' + C.faint + '">—</span>',
        ]), ['التاريخ', 'البند', 'الحالة', 'المبلغ', 'النقاط'], ['15%', '42%', '15%', '16%', '12%']) + more(tx.length - 5, 'حركة')
      : '<div style="font-size:10px;color:' + C.muted + ';padding:4px 0">مفيش حركات على الشهر ده.</div>'), 'margin-bottom:12px');

  const late = num(data.attendance.summary.late_minutes);
  const missing = looks.filter((l) => /بصمة ناقصة/.test(l.tag)).length;
  const absent = looks.filter((l) => l.tone === 'red').length;
  if (!byFingerprint && late >= 30) advice.push({ kind: 'note', text: 'اتأخرت ' + ar(late) + ' دقيقة الشهر ده. الالتزام بالميعاد بيحمي حافزك ومرتبك.' });
  if (missing > 0) advice.push({ kind: 'note', text: 'عندك ' + ar(missing) + ' يوم ببصمة ناقصة. بصّم دخول وخروج كل يوم.' });
  if (absent > 0) advice.push({ kind: 'note', text: 'غبت ' + ar(absent) + ' يوم. أي غياب من غير إذن معتمد بيخصم من الحافز.' });
  if (!advice.length) advice.push({ kind: 'strength', text: 'شهر منضبط، كمّل على نفس المستوى.' });
  const KIND: Record<string, { color: string; bg: string; mark: string }> = {
    strength: { color: C.teal, bg: C.tealSoft, mark: 'ممتاز' },
    improve: { color: C.amber, bg: C.amberSoft, mark: 'حسّن' },
    note: { color: C.blue, bg: C.blueSoft, mark: 'خلي بالك' },
  };
  const adviceBox = box(h2('توصيات الشهر الجاي') +
    '<div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:7px">' +
    advice.slice(0, 6).map((item) => {
      const k = KIND[item.kind] || KIND.note;
      return '<div style="display:flex;gap:8px;align-items:flex-start;background:' + k.bg + ';border-radius:10px;padding:7px 10px">' +
        '<div style="flex:0 0 auto;padding:0 7px;border-radius:999px;background:' + k.color + ';color:#fff;font-size:8.5px;font-weight:800;line-height:17px;white-space:nowrap">' + k.mark + '</div>' +
        '<div style="font-size:9.5px;line-height:1.6;color:' + C.ink + '">' + esc(item.text) + '</div></div>';
    }).join('') + '</div>');

  const blockers = f.frozen ? [] : (data.finalization.blockers ?? []);
  const blockerNote = blockers.length
    ? '<div style="margin-top:8px;border:1px solid #efca78;background:#fff9ec;border-radius:10px;padding:7px 10px;font-size:9px;line-height:1.6"><b style="color:#8b5d00">محتاج مراجعة قبل القفل:</b> ' +
      blockers.slice(0, 4).map((b) => esc((b as Record<string, unknown>).label || (b as Record<string, unknown>).code || 'مراجعة مطلوبة')).join(' · ') + '</div>'
    : '';
  const signed = approval ? '<div style="font-size:8px;color:' + C.faint + ';margin-top:8px">اعتمد الحوافز: ' + esc(approval.approved_by_name || '-') + ' · ' + esc(cairoDateTime(approval.approved_at)) + '</div>' : '';
  const middle = data.delivery_mode ? '' : '<div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px;margin-bottom:12px">' + calc + listBox + '</div>';
  const body = top + middle + (!data.delivery_mode && extra ? '<div style="margin-bottom:12px">' + extra + '</div>' : '') + txBox + adviceBox + blockerNote + signed;
  return pageShell(data, data.delivery_mode ? 'كشف المرتب · حساب الدليفري' : 'كشف المرتب · الأداء والحوافز', body, 'صفحة ٢ من ٢', status);
}

export function buildStatementPages(data: EmployeePayrollStatementV1, evaluation: EvaluationApproval, scorecard: Scorecard | null, page2Extra = '') {
  const status = data.financial.frozen ? 'نهائي ومعتمد' : data.finalization.ready ? 'جاهز للاعتماد' : 'معاينة';
  return [salaryPage(data, status), incentivePage(data, evaluation, scorecard, page2Extra, status)];
}

type StatementData = { data: EmployeePayrollStatementV1; evaluation: EvaluationApproval; scorecard: Scorecard | null };

// One read of the doctors' scorecard per cycle serves every statement of an archive.
const scorecards = new Map<string, Promise<Scorecard | null>>();
function getDoctorScorecard(monthCycle: string) {
  let pending = scorecards.get(monthCycle);
  if (!pending) {
    pending = Promise.resolve(supabase.rpc('get_payroll_doctor_scorecard_v1' as never, { p_month_cycle: monthCycle } as never))
      .then(({ data, error }) => {
        if (error || !data) throw error || new Error('doctor_scorecard_unavailable');
        const value = data as unknown as Scorecard;
        return Array.isArray(value.rows) ? value : null;
      })
      .catch(() => {
        scorecards.delete(monthCycle);
        return null;
      });
    scorecards.set(monthCycle, pending);
    // Fresh numbers on the next export after a few minutes.
    setTimeout(() => scorecards.delete(monthCycle), 5 * 60_000);
  }
  return pending;
}

/** The statement, the approved evaluation and the doctors' scorecard of one employee (retried when it times out). */
export async function fetchEmployeePayrollStatementData(staffId: string, monthCycle: string): Promise<StatementData> {
  const [data, evaluation, scorecard] = await Promise.all([
    withPayrollRetry(() => getEmployeePayrollStatementV1(staffId, monthCycle)),
    // The statement still prints without the evaluation (none approved yet, or not allowed to read it).
    getEvaluationApproval(staffId, monthCycle).catch(() => null),
    getDoctorScorecard(monthCycle),
  ]);
  return { data, evaluation, scorecard };
}

/** «كشف مرتب نوفمبر ٢٠٢٦ - أحمد وجيه.pdf». */
export function statementFileName(name: string, monthCycle: string, frozen: boolean) {
  const clean = Array.from(name, (char) => (char.charCodeAt(0) < 32 ? '-' : char)).join('').replace(/[<>:"/\\|?*]/g, '-').replace(/\s+/g, ' ').trim();
  return (frozen ? '' : 'معاينة ') + 'كشف مرتب ' + monthTitle(monthCycle) + ' - ' + clean + '.pdf';
}

const STATEMENT_FONTS =
  'https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;800;900&family=Tajawal:wght@400;500;700;800&display=swap';

export type StatementRenderer = {
  render: (pagesHtml: string[]) => Promise<import('jspdf').jsPDF>;
  dispose: () => void;
};

/**
 * Draws statement pages inside a small frame of their own. html2canvas copies the whole document of the element it
 * draws; drawn from the app page that was the entire app (its stylesheets and module preloads fetched again) for
 * every page of every employee, which made «all statements» slow and could bring the tab down. The frame holds only
 * the statement and the Cairo font, and one frame serves a whole export.
 */
export async function createStatementRenderer(): Promise<StatementRenderer> {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas'), import('jspdf')]);
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.style.cssText = 'position:fixed;left:-12000px;top:0;width:794px;height:1123px;border:0';
  document.body.appendChild(frame);
  const doc = frame.contentDocument;
  if (!doc) {
    frame.remove();
    throw new Error('statement_renderer_unavailable');
  }
  doc.open();
  doc.write(
    '<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><base href="' + esc(window.location.origin) + '/">' +
      '<link id="statement-fonts" rel="stylesheet" href="' + STATEMENT_FONTS + '">' +
      '<style>html,body{margin:0;padding:0;background:#fff}</style></head><body></body></html>',
  );
  doc.close();
  const link = doc.getElementById('statement-fonts') as HTMLLinkElement | null;
  if (link && !link.sheet) {
    await new Promise<void>((resolve) => {
      const done = () => resolve();
      link.addEventListener('load', done, { once: true });
      link.addEventListener('error', done, { once: true });
      setTimeout(done, 5000);
    });
  }
  // The Cairo font must be loaded before the pages are drawn, or html2canvas falls back to a system font.
  if (doc.fonts?.load) {
    await Promise.all(['400', '600', '700', '800', '900'].map((w) => doc.fonts.load(w + ' 12px Cairo').catch(() => undefined)));
    await doc.fonts.ready;
  }

  return {
    async render(pagesHtml) {
      doc.body.innerHTML = '<div dir="rtl" style="width:794px;background:#fff">' + pagesHtml.join('') + '</div>';
      const host = doc.body.firstElementChild as HTMLElement;
      await Promise.all(
        Array.from(host.querySelectorAll('img')).map((img) => (img.decode ? img.decode().catch(() => undefined) : Promise.resolve())),
      );
      // Fit the summary to its layout. Additional statement details have their own pages.
      host.querySelectorAll('.statement-page').forEach((page) => {
        const fit = page.querySelector('.statement-fit') as HTMLElement | null;
        if (!fit) return;
        const room = 1123 - 40 - fit.offsetTop;
        const needed = fit.scrollHeight;
        if (needed > room) {
          const k = Math.max(0.7, room / needed);
          fit.style.transform = 'scale(' + k + ')';
          fit.style.transformOrigin = 'top right';
          fit.style.width = 100 / k + '%';
        }
      });
      // JPEG + compression: PNG pages at 2x were ~10 MB each (an 8-page statement came out at 85 MB).
      const pdf = new jsPDF({ orientation: 'p', unit: 'mm', format: 'a4', compress: true });
      const elements = Array.from(host.querySelectorAll('.statement-page')) as HTMLElement[];
      for (let index = 0; index < elements.length; index += 1) {
        const canvas = await html2canvas(elements[index], { scale: 2, backgroundColor: '#fff', logging: false, useCORS: true });
        if (index > 0) pdf.addPage();
        pdf.addImage(canvas.toDataURL('image/jpeg', 0.9), 'JPEG', 0, 0, 210, 297, undefined, 'FAST');
        // Let the browser drop the page bitmap now rather than after the whole archive.
        canvas.width = 0;
        canvas.height = 0;
      }
      doc.body.innerHTML = '';
      return pdf;
    },
    dispose() {
      frame.remove();
    },
  };
}

export async function buildEmployeePayrollStatementPdf(
  staffId: string,
  monthCycle: string,
  options: {
    requireFinalized?: boolean;
    page2Extra?: (statement: EmployeePayrollStatementV1) => string;
    /** Already read (the archive reads the next employee while it draws this one). */
    prefetched?: StatementData;
    /** Shared by a whole archive; created and removed here when not given. */
    renderer?: StatementRenderer;
  } = {}
) {
  const { data, evaluation, scorecard } = options.prefetched ?? (await fetchEmployeePayrollStatementData(staffId, monthCycle));
  if (options.requireFinalized && (data.statement_mode !== 'finalized_snapshot_v2' || data.financial.frozen !== true)) {
    throw new Error('finalized_payroll_statement_not_frozen');
  }
  const renderer = options.renderer ?? (await createStatementRenderer());
  try {
    const pdf = await renderer.render(buildStatementPages(data, evaluation, scorecard, options.page2Extra ? options.page2Extra(data) : ''));
    return {
      pdf,
      fileName: statementFileName(data.staff.name, data.cycle.month_cycle, data.financial.frozen === true),
      statement: data,
    };
  } finally {
    if (!options.renderer) renderer.dispose();
  }
}
