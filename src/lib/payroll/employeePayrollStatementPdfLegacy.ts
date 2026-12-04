import { getEmployeePayrollStatementV1, type EmployeePayrollStatementV1 } from './payrollStatementService';
import { getEvaluationApproval } from '@/lib/evaluationLab/cycleApproval';
import { supabase } from '@/lib/supabase';
import { withPayrollRetry } from './payrollRetry';
import { ruleCounts, rulesForGroup, workRuleGroupOf, WORK_RULE_GROUP_LABEL, WORK_RULES_APPLICATION, type WorkRule } from './workRulesService';
import { STAFF_DEBT_CATEGORIES, STAFF_DEBT_LABELS, remainingInstallments, staffDebtSum, staffDebtTotals } from './staffDebts';

// Employee payroll statement PDF (owner decisions 2026-11-24 and 2026-12-02):
//   1) the salary (the net in whole pounds) and the month day by day — every day is approved, so no lateness, early
//      leave or «under review» is printed, and an absence, a leave or a day off is a blank coloured day;
//   2) the month's performance — for a doctor: sales, average invoice, follow-ups, customer requests, the branch
//      against its target, every list item sold — and how the incentives add up; for delivery staff the delivery pay;
//   3) doctors only: every doctor's rank, score, sales and share of the branch.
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
  branch_sales_total: number; branch_target: number; branch_target_pct: number | null; sales_share_pct: number;
  branch_followups: number; branch_requests: number;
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
  approved: 'معتمد', active: 'فعال', pending: 'معلق', pending_review: 'معلق', rejected: 'مرفوض', cancelled: 'ملغي', paid: 'مدفوع',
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

type LedgerRow = Record<string, unknown>;
const ledgerRows = (data: EmployeePayrollStatementV1) => (data.financial.manual_ledger?.entries || []).map((raw) => raw as LedgerRow);

/**
 * An owner recalculation on the actual fingerprint hours (a settlement whose metadata carries actual_hours): the
 * month is paid hours × rate with no lateness, early leave or separate overtime, so the statement shows that one
 * amount as the base instead of base + overtime + settlement.
 */
function fingerprintRecalc(data: EmployeePayrollStatementV1) {
  const entry = ledgerRows(data).find((l) => l.entry_kind === 'adjustment' && num(obj(l.metadata).actual_hours) > 0);
  if (!entry) return null;
  const meta = obj(entry.metadata);
  const e = data.financial.earnings;
  return {
    entry,
    hours: num(meta.actual_hours),
    hourly: num(meta.hourly),
    amount: num(entry.signed_amount),
    total: Math.round((num(e.base_salary) + num(e.approved_overtime) + num(entry.signed_amount)) * 100) / 100,
  };
}

/** The hours the base salary was paid on, and the rate — the delivery pay for delivery staff, the engine otherwise. */
function paidHours(data: EmployeePayrollStatementV1) {
  const engine = data.payroll_engine;
  const recalc = fingerprintRecalc(data);
  if (recalc) return { paid: recalc.hours, actual: recalc.hours, rate: recalc.hourly || num(engine.true_hourly_rate) };
  if (data.delivery_mode) {
    const preview = obj(data.financial.delivery_breakdown?.preview);
    const hours = obj(preview.attendance_hours);
    const rates = obj(preview.rates);
    return { paid: num(hours.base_payable_hours), actual: num(hours.actual_worked_hours), rate: num(rates.hourly_rate) };
  }
  return { paid: num(engine.base_payable_hours), actual: num(engine.actual_worked_hours), rate: num(engine.true_hourly_rate) };
}

/**
 * The monthly hour rate written in the employee's file (e.g. 800): one hour every day of the month.
 * The pay for one worked hour is this rate / 26.
 */
function monthlyHourRate(data: EmployeePayrollStatementV1) {
  const reference = num(data.payroll_engine.monthly_reference_rate);
  if (reference > 0) return reference;
  const rate = paidHours(data).rate;
  return rate > 0 ? Math.round(rate * 26 * 100) / 100 : 0;
}

/** Page bitmap resolution and JPEG quality of the statement PDF. */
const STATEMENT_SCALE = 1.6;
const STATEMENT_JPEG_QUALITY = 0.8;

/** The net is paid in whole pounds (owner decision 2026-12-02): 7,000.58 is paid as 7,000. */
const wholeNet = (value: unknown) => Math.trunc(Math.round(num(value) * 100) / 100);

/**
 * One attendance day: the colour family and a short tag. Every day of the cycle is approved, so the statement
 * never says «under review», lateness or early leave (owner decision 2026-12-02). An absence, a leave or a day off
 * is left blank: only its colour tells it apart.
 */
function dayLook(d: Day) {
  const r = String(d.resolution_status || '');
  const punched = Boolean(d.first_in) || Boolean(d.last_out);
  if (punched) {
    if (Boolean(d.first_in) !== Boolean(d.last_out)) return { tone: 'amber', tag: 'بصمة واحدة' };
    return { tone: 'teal', tag: r === 'worked_on_off' ? 'شغل يوم راحة' : 'حضور' };
  }
  if (/absence/.test(r)) return { tone: 'red', tag: '' };
  if (/time_off|annual_leave|unpaid_leave|sick/.test(r)) return { tone: 'blue', tag: '' };
  return { tone: 'grey', tag: '' };
}
const TONES: Record<string, { bg: string; fg: string; bar: string }> = {
  teal: { bg: '#ffffff', fg: C.teal, bar: C.teal },
  amber: { bg: '#fffaf0', fg: C.amber, bar: '#e3a72f' },
  red: { bg: '#f9dede', fg: C.red, bar: C.red },
  blue: { bg: '#dce8f8', fg: C.blue, bar: C.blue },
  grey: { bg: '#eceff0', fg: C.grey, bar: '#c9d3d6' },
};

// ---------- building blocks ----------
const h2 = (title: string, aside = '') =>
  '<div style="display:flex;align-items:baseline;justify-content:space-between;margin:0 0 7px">' +
    '<div style="font-size:13px;font-weight:800;color:' + C.ink + '"><span style="display:inline-block;width:4px;height:13px;border-radius:2px;background:' + C.teal + ';margin-left:7px;vertical-align:-1px"></span>' + esc(title) + '</div>' +
    (aside ? '<div style="font-size:9px;color:' + C.muted + '">' + aside + '</div>' : '') +
  '</div>';
const box = (inner: string, extra = '') => '<div style="border:1px solid ' + C.line + ';border-radius:14px;padding:10px 13px;background:#fff;box-sizing:border-box;' + extra + '">' + inner + '</div>';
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
function table(rows: string[][], headers: string[], widths: string[], highlight = -1) {
  return '<table style="width:100%;table-layout:fixed;border-collapse:collapse;font-size:9.5px">' +
    '<colgroup>' + widths.map((w) => '<col style="width:' + w + '"/>').join('') + '</colgroup>' +
    '<thead><tr>' + headers.map((h) => '<th style="text-align:right;padding:5px 6px;font-size:8.5px;font-weight:700;color:' + C.muted + ';border-bottom:1px solid ' + C.line + '">' + esc(h) + '</th>').join('') + '</tr></thead>' +
    '<tbody>' + rows.map((cells, i) => '<tr style="' + (i === highlight ? 'background:' + C.tealSoft + ';font-weight:800' : '') + '">' + cells.map((cell) => '<td style="padding:3.5px 6px;border-bottom:1px solid ' + C.soft + ';overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + cell + '</td>').join('') + '</tr>').join('') + '</tbody></table>';
}
const more = (count: number, what: string) => count > 0 ? '<div style="font-size:8.5px;color:' + C.muted + ';margin-top:4px">و' + ar(count) + ' ' + what + ' كمان في صفحة المرتبات</div>' : '';
const bar = (pct: number, color: string = C.teal, height = 7) =>
  '<div style="height:' + height + 'px;border-radius:99px;background:' + C.soft + ';overflow:hidden"><div style="height:100%;width:' + Math.max(0, Math.min(100, pct)) + '%;background:' + color + ';border-radius:99px"></div></div>';

function pageShell(data: EmployeePayrollStatementV1, title: string, body: string, pageNo: string, status: string) {
  const monthly = monthlyHourRate(data);
  const ratePill = monthly
    ? '<div style="margin-top:6px;display:inline-block;padding:2px 10px;border-radius:999px;background:rgba(255,255,255,.18);font-size:9.5px;font-weight:700;line-height:1.7">سعر الساعة الشهرية ' + esc(money(monthly)) + ' · الساعة الفعلية ' + esc(money(monthly / 26)) + '</div>'
    : '';
  return '<section class="statement-page" style="position:relative;width:794px;height:1123px;box-sizing:border-box;padding:0 0 40px;background:#fff;color:' + C.ink + ';font-family:' + FONT + ';direction:rtl;overflow:hidden">' +
    '<header style="background:linear-gradient(135deg,' + C.tealDark + ',' + C.teal + ');color:#fff;padding:18px 32px 16px;display:flex;align-items:center;justify-content:space-between;gap:16px">' +
      '<div>' +
        '<div style="font-size:10px;opacity:.85;font-weight:600">' + esc(title) + '</div>' +
        '<div style="font-size:22px;font-weight:900;line-height:1.3">' + esc(data.staff.name) + '</div>' +
        '<div style="font-size:10px;opacity:.9;margin-top:2px">' + esc(data.staff.branch || '') + ' · كشف مرتب ' + esc(monthTitle(data.cycle.month_cycle)) + ' · من ' + esc(longDate(data.cycle.start)) + ' لـ ' + esc(longDate(data.cycle.end, true)) + '</div>' +
        ratePill +
      '</div>' +
      '<div style="display:flex;align-items:center;gap:10px">' +
        '<div style="text-align:left"><div style="font-size:12px;font-weight:800">صيدليات دواء</div><div style="margin-top:5px;display:inline-block;padding:3px 12px;border-radius:999px;border:1px solid rgba(255,255,255,.55);font-size:9.5px;font-weight:700;line-height:1.6">' + esc(status) + '</div></div>' +
        '<div style="width:56px;height:56px;border-radius:14px;background:#fff;overflow:hidden;display:flex;align-items:center;justify-content:center"><img src="/dawaa-logo-full.jpeg" alt="صيدليات دواء" style="width:56px;height:76px;object-fit:contain;transform:translateY(-6px)"/></div>' +
      '</div>' +
    '</header>' +
    // border-box: when a long page is scaled to fit, its width (padding included) still matches the page.
    '<div class="statement-fit" style="box-sizing:border-box;padding:14px 32px 0">' + body + '</div>' +
    '<footer style="position:absolute;bottom:14px;right:32px;left:32px;border-top:1px solid ' + C.line + ';padding-top:6px;font-size:8px;color:' + C.faint + ';display:flex;justify-content:space-between"><span>صيدليات دواء · كشف المرتب الشهري</span><span>' + esc(pageNo) + '</span></footer>' +
  '</section>';
}

// ---------- page 1: salary and the month day by day ----------
function salaryPage(data: EmployeePayrollStatementV1, status: string, pageNo: string) {
  const f = data.financial;
  const e = f.earnings;
  const a = f.adjustments;
  const overtime = data.overtime.summary;
  const days = data.attendance.days;
  const byFingerprint = fingerprintHours(data);
  const recalc = fingerprintRecalc(data);
  const actualHours = byFingerprint || Boolean(recalc);
  const hours = paidHours(data);
  const baseShown = recalc ? recalc.total : num(e.base_salary);
  const overtimeShown = recalc ? 0 : num(e.approved_overtime);
  const settlement = Math.round((num(a.manual_adjustment) - (recalc ? recalc.amount : 0)) * 100) / 100;
  const earnings = baseShown + num(e.automated_incentives_total) + num(e.list_incentive) + overtimeShown + num(e.manual_other_incentives);
  const exactNet = num(f.display_net_salary);
  const net = wholeNet(exactNet);
  const fraction = Math.round((exactNet - net) * 100) / 100;
  const looks = days.map((d) => dayLook(d));
  const count = (tone: string) => looks.filter((l) => l.tone === tone).length;
  const worked = days.filter((d) => d.first_in || d.last_out).length;
  const scheduled = days.length - count('grey');

  const audit = f.frozen
    ? '<div style="font-size:8px;color:' + C.muted + ';margin:-6px 0 10px">مرجع الاعتماد: ' + esc(data.finalization.snapshot_id || '-') + ' · Fingerprint ' + esc(shortFingerprint(data.finalization.snapshot_fingerprint || f.snapshot_fingerprint)) + ' · ' + esc(cairoDateTime(data.finalization.finalized_at || f.finalized_at)) + '</div>'
    : '';

  // The equation: every term the net is made of, in one line.
  const term = (name: string, value: number, sign: string, color: string = C.ink) =>
    '<div style="text-align:center;min-width:0"><div style="font-size:8.5px;color:' + C.muted + ';white-space:nowrap">' + esc(name) + '</div><div style="font-size:12.5px;font-weight:800;color:' + color + ';white-space:nowrap">' + esc(sign + money(value)) + '</div></div>';
  const op = (s: string) => '<div style="font-size:15px;color:' + C.faint + ';font-weight:700;padding:0 2px">' + s + '</div>';
  const terms: string[] = [term('الأساسي', baseShown, '')];
  if (num(e.automated_incentives_total)) terms.push(op('+'), term(data.delivery_mode ? 'أوردرات ومشاوير وحوافز' : 'الحوافز', num(e.automated_incentives_total), '', C.teal));
  if (num(e.list_incentive)) terms.push(op('+'), term('حافز اللستة', num(e.list_incentive), '', C.teal));
  if (overtimeShown) terms.push(op('+'), term('أوفر تايم', overtimeShown, '', C.teal));
  if (num(e.manual_other_incentives)) terms.push(op('+'), term('إضافات', num(e.manual_other_incentives), '', C.teal));
  if (num(a.deductions_total)) terms.push(op('−'), term('الخصومات', num(a.deductions_total), '', C.red));
  if (settlement) terms.push(op(settlement > 0 ? '+' : '−'), term('تسوية', Math.abs(settlement), '', C.ink));
  if (fraction) terms.push(op('−'), term('كسور', Math.abs(fraction), '', C.muted));

  const hero =
    '<div style="display:flex;gap:10px;margin-bottom:9px">' +
      '<div style="flex:0 0 205px;border-radius:16px;background:' + C.tealSoft + ';padding:13px 16px">' +
        '<div style="font-size:10px;color:' + C.tealDark + ';font-weight:700">صافي المرتب</div>' +
        '<div style="font-size:30px;font-weight:900;color:' + (net < 0 ? C.red : C.tealDark) + ';line-height:1.25">' + esc(money(net)) + '</div>' +
        '<div style="font-size:8.5px;color:' + C.muted + '">' + (f.frozen ? 'نهائي ومعتمد' : net < 0 ? 'الفرق بيترحل على الشهر الجاي' : 'محسوب لآخر الدورة') + (fraction ? ' · مقرّب لأقرب جنيه' : '') + '</div>' +
      '</div>' +
      '<div style="flex:1;min-width:0;border:1px solid ' + C.line + ';border-radius:16px;padding:12px 14px;display:flex;flex-direction:column;justify-content:center">' +
        '<div style="font-size:9px;color:' + C.muted + ';margin-bottom:6px">المرتب اتحسب كده</div>' +
        '<div style="display:flex;align-items:center;justify-content:space-between;gap:4px;flex-wrap:nowrap">' + terms.join('') + op('=') + term('الصافي', net, '', C.tealDark) + '</div>' +
      '</div>' +
    '</div>';

  // Advances, installments, the savings circle and debts sit inside other_deduction; each gets its own line.
  const entries = ledgerRows(data);
  const debts = staffDebtTotals(entries);
  const stillOwed = remainingInstallments(entries);
  const deductionRows = [
    ['عجز / إكسبير', a.expiry_shortage_deduction], ['خصم عام على الفرع', a.branch_general_deduction],
    ['خصم فردي', a.individual_deduction],
    ...STAFF_DEBT_CATEGORIES.map((key) => [STAFF_DEBT_LABELS[key], debts[key]] as const),
    ['خصومات أخرى', num(a.other_deduction) - staffDebtSum(debts)],
  ].filter(([, v]) => Math.abs(num(v)) >= 0.005);
  // Deductions are already itemised above; the ledger lines shown are the additions and the settlements.
  const additions = entries.filter((l) => l.entry_kind === 'earning').map((l) => String(l.reason || '')).filter(Boolean);
  const ledger = entries.filter((l) => l.entry_kind === 'adjustment' && l !== recalc?.entry);
  const baseHint = hours.paid && hours.rate
    ? hm(hours.paid) + ' × ' + money(hours.rate) + ' للساعة'
      + (Math.abs(monthlyHourRate(data) / 26 - hours.rate) < 0.01 ? ' (سعر الساعة الشهرية ' + money(monthlyHourRate(data)) + ' ÷ ٢٦)' : '')
      + (actualHours ? ' · بساعات البصمة الفعلية' : '')
    : '';
  const details =
    '<div style="display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,.85fr);gap:10px;margin-bottom:9px">' +
      box(h2('المستحقات', esc(money(earnings))) +
        row('الأساسي', money(baseShown), { hint: baseHint }) +
        row(data.delivery_mode ? 'الأوردرات والمشاوير والحوافز' : 'حافز الأداء والتقييم', money(e.automated_incentives_total), { hint: 'تفصيله في الصفحة التانية' }) +
        (num(e.list_incentive) || !data.delivery_mode ? row('حافز اللستة', money(e.list_incentive)) : '') +
        (overtimeShown ? row('أوفر تايم معتمد', money(overtimeShown), { hint: num(overtime.approved_hours) ? hm(overtime.approved_hours) : '' }) : '') +
        (num(e.manual_other_incentives) ? row('إضافات بقرار الإدارة', money(e.manual_other_incentives), { hint: additions.join(' · ') }) : '')) +
      box(h2('الخصومات والتسويات', esc(money(a.deductions_total))) +
        (deductionRows.length ? deductionRows.map(([n, v]) => row(String(n), money(v), { color: C.red })).join('') : '<div style="font-size:10px;color:' + C.muted + ';padding:6px 0">مفيش خصومات على الشهر ده.</div>') +
        (stillOwed ? row('باقي الأقساط', money(stillOwed), { hint: 'للعلم: بيتخصم على الشهور الجاية', color: C.muted }) : '') +
        (ledger.length ? '<div style="margin-top:6px;font-size:9px;font-weight:700;color:' + C.ink + '">التسويات المالية اليدوية</div>' +
          ledger.slice(0, 3).map((l) => row('تسوية', money(l.signed_amount), { hint: String(l.reason || '') })).join('') + more(ledger.length - 3, 'بند')
          : settlement ? row('تسوية', money(settlement)) : '')) +
    '</div>' + audit;

  const stats =
    '<div style="display:flex;border:1px solid ' + C.line + ';border-radius:14px;padding:7px 2px;margin-bottom:9px">' +
      stat('أيام الحضور', ar(worked), 'من ' + ar(scheduled) + ' يوم شغل') +
      stat('الساعات الفعلية', hm(hours.actual)) +
      stat('ساعات الأساسي المحتسبة', hm(hours.paid)) +
      stat('غياب', ar(count('red')), 'يوم', count('red') ? C.red : C.ink) +
      stat('إجازات', ar(count('blue')), 'يوم', count('blue') ? C.blue : C.ink) +
      stat('راحة', ar(count('grey')), 'يوم') +
      stat('بصمة واحدة', ar(count('amber')), num(data.missing_punch.summary.deduction_amount) ? 'خصم ' + money(data.missing_punch.summary.deduction_amount) : 'بدون خصم', count('amber') ? C.amber : C.ink) +
    '</div>';

  // Attendance calendar: weeks start on Saturday. A day off, a leave and an absence stay blank, coloured only.
  const WEEK = ['السبت', 'الأحد', 'الاتنين', 'التلات', 'الأربع', 'الخميس', 'الجمعة'];
  const firstCol = days.length ? (new Date(days[0].date + 'T12:00:00Z').getUTCDay() + 1) % 7 : 0;
  const cells: string[] = Array.from({ length: firstCol }, () => '<div></div>');
  const dayHoursOf = (d: Day) => num(actualHours ? d.candidate_hours : d.payroll_eligible_hours ?? d.candidate_hours);
  days.forEach((d, i) => {
    const look = looks[i];
    const tone = TONES[look.tone];
    const blank = !look.tag;
    const inOut = d.first_in || d.last_out ? (clock(d.first_in) || '؟') + ' ← ' + (clock(d.last_out) || '؟') : '';
    const dayHours = blank ? 0 : dayHoursOf(d);
    cells.push(
      '<div style="border:1px solid ' + (blank ? tone.bg : C.line) + ';border-top:3px solid ' + tone.bar + ';border-radius:8px;background:' + tone.bg + ';padding:3px 6px;height:44px;box-sizing:border-box;overflow:hidden">' +
        '<div style="display:flex;justify-content:space-between;align-items:baseline"><b style="font-size:12px;color:' + (blank ? tone.fg : C.ink) + '">' + ar(Number(d.date.slice(8, 10))) + '</b>' + (dayHours ? '<b style="font-size:10px;color:' + C.ink + '">' + esc(hm(dayHours)) + '</b>' : '') + '</div>' +
        (blank ? '' :
          '<div style="font-size:7.5px;color:' + C.muted + ';white-space:nowrap;height:11px">' + esc(inOut) + '</div>' +
          '<div style="font-size:8px;font-weight:700;color:' + tone.fg + ';white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(look.tag) + '</div>') +
      '</div>');
  });
  const legend = [['teal', 'حضور'], ['amber', 'بصمة واحدة'], ['red', 'غياب'], ['blue', 'إجازة / إذن'], ['grey', 'راحة']]
    .map(([t, n]) => '<span style="margin-left:12px"><span style="display:inline-block;width:9px;height:9px;border-radius:3px;background:' + TONES[t].bar + ';vertical-align:-1px;margin-left:4px"></span>' + esc(n) + '</span>').join('');
  const calendar = box(
    h2('الحضور يوم بيوم', 'الدخول / الخروج والساعات المحتسبة لكل يوم') +
    '<div style="display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:5px">' +
      WEEK.map((w) => '<div style="text-align:center;font-size:8.5px;font-weight:700;color:' + C.muted + '">' + w + '</div>').join('') +
      cells.join('') +
    '</div>' +
    '<div style="font-size:8.5px;color:' + C.muted + ';margin-top:8px">' + legend + '</div>', 'margin-bottom:9px');

  const timeOff = data.time_off.requests.map((r) =>
    esc(r.label || r.kind) + ' ' + esc(shortDate(r.start_date)) + (r.end_date && r.end_date !== r.start_date ? ' – ' + esc(shortDate(r.end_date)) : '') +
    ' <span style="color:' + C.muted + '">(' + esc(r.duration_minutes ? ar(r.duration_minutes) + ' د' : 'يوم كامل') + ')</span>');
  const pendingTx = num(data.transactions.summary.pending_rows) > 0 ? ar(data.transactions.summary.pending_rows) + ' حركة معلقة مش داخلة الصافي لحد ما تتعتمد' : '';
  // No week-by-week hours box (owner decision 2026-12-02): the calendar above already shows every day.
  const bottom =
    box(h2('الإجازات والأذونات خلال الدورة') + '<div style="display:grid;grid-template-columns:1fr 1fr;column-gap:16px;font-size:9.5px;line-height:1.8">' +
      (timeOff.length ? timeOff.slice(0, 8).map((t) => '<div>' + t + '</div>').join('') + (timeOff.length > 8 ? '<div style="color:' + C.muted + '">و' + ar(timeOff.length - 8) + ' طلب تاني</div>' : '') : '<span style="color:' + C.muted + '">مفيش طلبات إجازة أو إذن.</span>') + '</div>' +
      (pendingTx ? '<div style="font-size:9px;margin-top:6px;color:' + C.amber + '">• ' + esc(pendingTx) + '</div>' : ''));

  return pageShell(data, 'كشف المرتب · المرتب والحضور', hero + details + stats + calendar + bottom, pageNo, status);
}

// ---------- page 2: the month's performance and the incentives ----------
function incentivePage(data: EmployeePayrollStatementV1, evaluation: EvaluationApproval, scorecard: Scorecard | null, extra: string, status: string, pageNo: string, out: { advice?: string } = {}) {
  const f = data.financial;
  const e = f.earnings;
  const approval = evaluation?.approved ? evaluation.approval : null;
  const listItems = evaluation?.list_items || [];
  const kpi = data.kpi;
  const looks = data.attendance.days.map((d) => dayLook(d));
  const advice: Array<{ kind: string; text: string }> = [];
  const me = data.delivery_mode ? null : scorecard?.rows.find((r) => r.id === data.staff.id) || null;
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
    const best = (key: keyof DoctorScorecardRow) => {
      const values = peers.map((p) => num(p[key]));
      return values.length ? Math.max(...values) : 0;
    };
    const scoreColor = me.score >= 70 ? C.teal : me.score >= 40 ? C.amber : C.red;
    top =
      '<div style="display:grid;grid-template-columns:1.1fr 1fr 1.15fr 1fr;gap:10px;margin-bottom:9px">' +
        card('ترتيبك في الفرع', of(me.rank_in_branch, me.branch_size), me.branch || '', 'teal') +
        card('درجة أداء الشهر', '<span style="color:' + scoreColor + '">' + ar(me.score) + '</span> <span style="font-size:11px;color:' + C.muted + '">من ١٠٠</span>', 'مقارنة بأحسن دكتور في الفرع') +
        card('مبيعاتك', esc(money(me.sales_total)), ar(num(me.sales_share_pct), 1) + '٪ من مبيعات الفرع · ' + ar(me.invoices) + ' فاتورة') +
        card('متوسط فاتورتك', esc(money(me.avg_invoice)), 'ترتيبك ' + ar(me.avg_invoice_rank) + ' في الفرع') +
      '</div>';

    // The branch's month: sales against the target; follow-ups and requests as counts, with no target.
    const target = num(me.branch_target);
    const pct = target ? (num(me.branch_sales_total) / target) * 100 : 0;
    const cell = (name: string, value: string, hint: string, extraHtml = '') =>
      '<div style="padding:0 8px;border-left:1px solid ' + C.line + '"><div style="font-size:8.5px;color:' + C.muted + '">' + esc(name) + '</div>' +
      '<div style="font-size:12.5px;font-weight:900;line-height:1.5">' + value + '</div>' + extraHtml +
      '<div style="font-size:8px;color:' + C.faint + ';margin-top:2px">' + esc(hint) + '</div></div>';
    // Your part of the branch, «200 من 500»: sales of the target, follow-ups, requests, and the average invoice against
    // the branch doctors' average (owner decision 2026-12-02).
    const share = (mine: number, all: number) => (all > 0 ? (mine / all) * 100 : 0);
    const peerInvoices = peers.reduce((sum, p) => sum + num(p.invoices), 0);
    const branchAvg = peerInvoices ? peers.reduce((sum, p) => sum + num(p.sales_total), 0) / peerInvoices : 0;
    const ofBranch = (mine: string, all: string) => mine + ' <span style="font-size:10px;color:' + C.muted + ';font-weight:700">من ' + all + '</span>';
    const partBar = (pct: number) => '<div style="margin-top:3px">' + bar(pct, C.teal, 6) + '</div>';
    const followPct = share(num(me.followups), num(me.branch_followups));
    const reqPct = share(num(me.customer_requests), num(me.branch_requests));
    const avgPct = branchAvg ? (num(me.avg_invoice) / branchAvg) * 100 : 0;
    top += box(h2('فرعك الشهر ده ونصيبك منه', esc(me.branch || '')) +
      '<div style="display:grid;grid-template-columns:1.5fr 1fr 1fr 1fr 1fr">' +
        cell('مبيعات الفرع من التارجت', esc(money(me.branch_sales_total)) + (target ? ' <span style="font-size:10px;color:' + C.muted + '">من ' + esc(money(target)) + '</span>' : ''),
          target ? 'اتحقق ' + ar(pct, 1) + '٪ من التارجت' : 'مفيش تارجت متسجل للفرع',
          target ? '<div style="margin-top:3px">' + bar(pct, pct >= 100 ? C.teal : pct >= 85 ? C.amber : C.red, 8) + '</div>' : '') +
        cell('مبيعاتك من الفرع', ofBranch(esc(money(me.sales_total)), esc(money(me.branch_sales_total))), ar(num(me.sales_share_pct), 1) + '٪ من مبيعات الفرع', partBar(num(me.sales_share_pct))) +
        cell('متابعاتك من الفرع', ofBranch(ar(me.followups), ar(me.branch_followups)), ar(followPct, 1) + '٪ من متابعات الفرع', partBar(followPct)) +
        cell('طلباتك من الفرع', ofBranch(ar(me.customer_requests), ar(me.branch_requests)), ar(reqPct, 1) + '٪ من طلبات الفرع', partBar(reqPct)) +
        cell('متوسط فاتورتك', ofBranch(esc(money(me.avg_invoice)), esc(money(branchAvg))), branchAvg ? (avgPct >= 100 ? 'أعلى' : 'أقل') + ' من متوسط دكاترة الفرع' : '', partBar(Math.min(100, avgPct))) +
      '</div>', 'margin-bottom:9px');

    const rankChip = (rank: number) => {
      const color = rank === 1 ? C.teal : rank <= Math.ceil(me.branch_size / 2) ? C.blue : C.amber;
      return '<b style="color:' + color + '">' + ar(rank) + '</b> <span style="color:' + C.faint + '">/ ' + ar(me.branch_size) + '</span>';
    };
    const metric = (name: string, mine: string, rank: number, bestValue: string, hint = '') => [
      '<b>' + esc(name) + '</b>' + (hint ? ' <span style="color:' + C.faint + ';font-size:8px">' + esc(hint) + '</span>' : ''),
      '<b>' + esc(mine) + '</b>', rankChip(rank), '<span style="color:' + C.muted + '">' + esc(bestValue) + '</span>',
    ];
    const daysRank = 1 + peers.filter((p) => num(p.worked_days) > num(me.worked_days)).length;
    const rows = [
      metric('المتابعات', ar(me.followups), me.followups_rank, ar(best('followups')), 'وزن ٣٥'),
      metric('المبيعات', money(me.sales_total), me.sales_rank, money(best('sales_total')), 'وزن ٢٥'),
      metric('طلبات العملاء اللي سجلتها', ar(me.customer_requests), me.requests_rank, ar(best('customer_requests')), 'وزن ١٥'),
      metric('متوسط الفاتورة', money(me.avg_invoice), me.avg_invoice_rank, money(best('avg_invoice')), 'وزن ١٥'),
      metric('مبيعات اللستة', ar(me.list_units, 1) + ' علبة · ' + ar(me.list_items) + ' صنف', me.list_rank, ar(best('list_units'), 1) + ' علبة', 'وزن ١٠'),
      metric('الالتزام والحضور', ar(me.worked_days) + ' يوم · ' + hm(me.hours) + (me.absence_days ? ' · ' + ar(me.absence_days) + ' غياب' : ''), daysRank, ar(best('worked_days')) + ' يوم'),
    ];
    top += box(h2('أداءك الشهر ده مقارنة بالفرع', 'ترتيبك من ' + ar(me.branch_size) + ' دكاترة في ' + esc(me.branch || 'الفرع')) +
      table(rows, ['البند', 'رقمك', 'ترتيبك', 'الأحسن في الفرع'], ['30%', '30%', '15%', '25%']) +
      '<div style="font-size:8px;color:' + C.faint + ';margin-top:4px">درجة الأداء = كل بند كنسبة من أحسن دكتور في الفرع × وزنه · ترتيب كل الدكاترة في الصفحة التالتة.</div>', 'margin-bottom:9px');

    // What to keep and what to work on, from the ranks.
    const ranked: Array<[string, number]> = [['المتابعات', me.followups_rank], ['المبيعات', me.sales_rank], ['طلبات العملاء', me.requests_rank], ['متوسط الفاتورة', me.avg_invoice_rank], ['اللستة', me.list_rank]];
    ranked.filter(([, r]) => r === 1).forEach(([n]) => advice.push({ kind: 'strength', text: 'الأول في الفرع في ' + n + '. حافظ على المستوى ده.' }));
    ranked.filter(([, r]) => r > Math.ceil(me.branch_size / 2)).slice(0, 3)
      .forEach(([n, r]) => advice.push({ kind: 'improve', text: n + ': ترتيبك ' + ar(r) + ' من ' + ar(me.branch_size) + ' في الفرع. ده أسرع بند يرفع درجتك.' }));
  } else if (approval && approval.score !== null && approval.score !== undefined) {
    const score = num(approval.score);
    const scoreColor = score >= 85 ? C.teal : score >= 60 ? C.amber : C.red;
    top =
      '<div style="display:grid;grid-template-columns:1.3fr 1fr 1fr;gap:10px;margin-bottom:9px">' +
        card('التقييم الشهري', '<span style="color:' + scoreColor + '">' + ar(score) + '</span> <span style="font-size:11px;color:' + C.muted + '">من ١٠٠</span>', approval.tier_label || '', 'teal') +
        card('ترتيبك في الفرع', approval.rank_in_branch ? of(approval.rank_in_branch, num(approval.rank_in_branch_of)) : '—', approval.branch || '') +
        card('ترتيبك في الصيدليات', approval.rank_overall ? of(approval.rank_overall, num(approval.rank_overall_of)) : '—', 'الكل') +
      '</div>';
    advice.push(...((approval.recommendations || []) as Array<{ kind: string; text: string }>));
  } else {
    const sales = kpi?.employee_sales_kpi;
    if (sales && num(sales.invoices_count)) {
      top = '<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;margin-bottom:9px">' +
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
  // One strip, so the list below it always has room: each incentive as it is paid, then the total.
  const calcCells: Array<[string, unknown, string, string?]> = [
    ['حافز التقييم الشهري', e.performance_incentive_included_in_automated_total, tierHint],
    ...(num(e.target_bonus_included_in_automated_total) ? [['حافز التارجت', e.target_bonus_included_in_automated_total, ''] as [string, unknown, string]] : []),
    ...(followups ? [['المتابعات وطلبات العملاء', followups, ''] as [string, unknown, string]] : []),
    ...(num(e.branch_star_bonus_included_in_automated_total) ? [['نجم الفرع', e.branch_star_bonus_included_in_automated_total, '', C.amber] as [string, unknown, string, string]] : []),
    ['حافز اللستة', e.list_incentive, listItems.length ? ar(listItems.length) + ' صنف' : ''],
  ];
  const calc = data.delivery_mode ? '' : box(h2('حوافزك الشهر ده') +
    '<div style="display:grid;grid-template-columns:repeat(' + (calcCells.length + 1) + ',minmax(0,1fr))">' +
      calcCells.map(([name, value, hint, color]) =>
        '<div style="padding:0 10px;border-left:1px solid ' + C.line + '"><div style="font-size:8.5px;color:' + C.muted + '">' + esc(name) + '</div>' +
        '<div style="font-size:13px;font-weight:800;color:' + (color || C.ink) + '">' + esc(money(value)) + '</div>' +
        (hint ? '<div style="font-size:8px;color:' + C.faint + '">' + esc(hint) + '</div>' : '') + '</div>').join('') +
      '<div style="padding:4px 10px;border-radius:10px;background:' + C.tealSoft + '"><div style="font-size:8.5px;color:' + C.tealDark + '">إجمالي حوافزك</div>' +
        '<div style="font-size:15px;font-weight:900;color:' + C.tealDark + '">' + esc(money(incentiveTotal)) + '</div></div>' +
    '</div>');

  // Every list item sold, with its count and incentive (owner decision 2026-12-02: all of them, not the top few).
  const listUnits = listItems.reduce((s, i) => s + num(i.quantity), 0);
  const listTable = (items: typeof listItems) => table(
    items.map((i) => [esc(i.product_name), ar(i.quantity, 1), '<b>' + esc(money(i.incentive_total)) + '</b>']),
    ['الصنف', 'الكمية', 'الحافز'], ['62%', '14%', '24%']);
  const half = Math.ceil(listItems.length / 2);
  const listBox = data.delivery_mode ? '' : box(h2('أصناف اللستة ومبيعاتها', listItems.length ? ar(listItems.length) + ' صنف · ' + ar(listUnits, 1) + ' علبة · ' + esc(money(e.list_incentive)) : '') +
    (!listItems.length
      ? '<div style="font-size:10px;color:' + C.muted + ';padding:4px 0">مفيش أصناف لستة اتباعت باسمك في الدورة دي.</div>'
      : listItems.length <= 8
        ? listTable(listItems)
        : '<div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:14px">' + listTable(listItems.slice(0, half)) + listTable(listItems.slice(half)) + '</div>'), 'margin-bottom:9px');

  // No points box («الحوافز والخصومات والنقاط»): the attendance-streak points confused the team and are not
  // salary; every amount that is paid is already in the incentives above (owner decision 2026-12-02).

  const missing = looks.filter((l) => l.tone === 'amber').length;
  const absent = looks.filter((l) => l.tone === 'red').length;
  if (missing > 0) advice.push({ kind: 'note', text: 'عندك ' + ar(missing) + ' يوم ببصمة واحدة. بصّم دخول وخروج كل يوم.' });
  if (absent > 0) advice.push({ kind: 'note', text: 'غبت ' + ar(absent) + ' يوم. أي غياب من غير إذن معتمد بيخصم من الحافز.' });
  if (!advice.length) advice.push({ kind: 'strength', text: 'شهر منضبط، كمّل على نفس المستوى.' });
  const KIND: Record<string, { color: string; bg: string; mark: string }> = {
    strength: { color: C.teal, bg: C.tealSoft, mark: 'ممتاز' },
    improve: { color: C.amber, bg: C.amberSoft, mark: 'حسّن' },
    note: { color: C.blue, bg: C.blueSoft, mark: 'خلي بالك' },
  };
  const adviceBox = box(h2('توصيات الشهر الجاي') +
    '<div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:7px">' +
    advice.slice(0, 4).map((item) => {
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
  const middle = data.delivery_mode ? '' : '<div style="margin-bottom:9px">' + calc + '</div>' + listBox;
  // A doctor's recommendations go on the ranking page, so this page never has to shrink to fit.
  const moveAdvice = Boolean(me);
  if (moveAdvice) out.advice = adviceBox;
  const body = top + middle + (!data.delivery_mode && extra ? '<div style="margin-bottom:9px">' + extra + '</div>' : '') + (moveAdvice ? '' : adviceBox) + blockerNote + signed;
  return pageShell(data, data.delivery_mode ? 'كشف المرتب · حساب الدليفري' : 'كشف المرتب · الأداء والحوافز', body, pageNo, status);
}

// ---------- page 3 (doctors): every doctor's rank, score and sales ----------
function rankingPage(data: EmployeePayrollStatementV1, scorecard: Scorecard, status: string, pageNo: string, advice = '') {
  const mine = scorecard.rows.find((r) => r.id === data.staff.id);
  // Only the doctor's own branch (owner decision 2026-12-02).
  const branches = [mine?.branch || ''];
  const medal = (rank: number) => {
    const color = rank === 1 ? '#c9971c' : rank === 2 ? '#8d9aa0' : rank === 3 ? '#b0703a' : C.faint;
    return '<span style="display:inline-block;min-width:20px;height:20px;line-height:20px;border-radius:99px;text-align:center;font-weight:900;color:#fff;background:' + color + '">' + ar(rank) + '</span>';
  };
  const sections = branches.map((branch) => {
    const rows = scorecard.rows.filter((r) => (r.branch || '') === branch).sort((x, y) => x.rank_in_branch - y.rank_in_branch);
    const first = rows[0];
    const target = num(first?.branch_target);
    const pct = target ? (num(first?.branch_sales_total) / target) * 100 : 0;
    const highlight = rows.findIndex((r) => r.id === data.staff.id);
    const body = rows.map((r) => [
      medal(r.rank_in_branch),
      '<b>' + esc(r.name) + '</b>',
      '<div style="display:flex;align-items:center;gap:5px"><b style="min-width:26px">' + ar(r.score) + '</b><div style="flex:1">' + bar(num(r.score), r.score >= 70 ? C.teal : r.score >= 40 ? '#e3a72f' : C.red, 6) + '</div></div>',
      esc(money(r.sales_total)),
      ar(num(r.sales_share_pct), 1) + '٪',
      esc(money(r.avg_invoice)),
      ar(r.followups),
      ar(r.customer_requests),
      ar(r.list_units, 1),
    ]);
    return box(
      h2(branch || 'الفرع', target ? 'مبيعات الفرع ' + esc(money(first.branch_sales_total)) + ' من تارجت ' + esc(money(target)) + ' · ' + ar(pct, 1) + '٪' : '') +
      (target ? '<div style="margin:-2px 0 8px">' + bar(pct, pct >= 100 ? C.teal : pct >= 85 ? '#e3a72f' : C.red, 6) + '</div>' : '') +
      table(body, ['#', 'الدكتور', 'الدرجة من ١٠٠', 'المبيعات', 'من الفرع', 'متوسط الفاتورة', 'المتابعات', 'الطلبات', 'اللستة'],
        ['6%', '17%', '17%', '14%', '8%', '12%', '9%', '8%', '9%'], highlight) +
      '<div style="font-size:8px;color:' + C.faint + ';margin-top:5px">متابعات الفرع ' + ar(num(first?.branch_followups)) + ' · طلبات العملاء المسجلة ' + ar(num(first?.branch_requests)) + '</div>',
      'margin-bottom:9px');
  });
  const note = '<div style="font-size:8.5px;color:' + C.muted + ';line-height:1.7">الدرجة من ١٠٠ = المتابعات ٣٥ + المبيعات ٢٥ + طلبات العملاء ١٥ + متوسط الفاتورة ١٥ + اللستة ١٠، كل بند كنسبة من أحسن دكتور في نفس الفرع. «من الفرع» = نسبة مبيعات الدكتور من مبيعات فرعه في الدورة. اسمك متعلّم في الجدول.</div>';
  return pageShell(data, 'كشف المرتب · ترتيب الدكاترة', sections.join('') + note + (advice ? '<div style="margin-top:12px">' + advice + '</div>' : ''), pageNo, status);
}

// ---------- last page: the work rules of the employee's role and what was applied this cycle ----------
export type WorkRulesStatement = {
  role: string | null;
  name: string | null;
  rules: WorkRule[];
  incidents: { rule_code: string; status: 'charged' | 'warning' | 'capped' | 'reversed'; applied_amount: number; incident_date: string; doubled: boolean }[];
};

function workRulesPage(data: EmployeePayrollStatementV1, rules: WorkRulesStatement, status: string, pageNo: string) {
  const group = workRuleGroupOf({ name: rules.name || data.staff.name, role: rules.role, delivery: data.delivery_mode });
  const mine = rulesForGroup(rules.rules, group);
  if (!group || !mine.length) return '';
  const counts = ruleCounts(rules.incidents);
  const byCode = new Map(rules.rules.map((r) => [r.code, r] as const));
  const live = rules.incidents
    .filter((i) => i.status !== 'reversed' && byCode.has(i.rule_code))
    .sort((x, y) => x.incident_date.localeCompare(y.incident_date));
  const kindOf = (code: string) => byCode.get(code)?.rule_kind;
  const charged = (kind: 'penalty' | 'reward') => live.filter((i) => i.status === 'charged' && kindOf(i.rule_code) === kind);
  const total = (kind: 'penalty' | 'reward') => charged(kind).reduce((t, i) => t + num(i.applied_amount), 0);
  const penalties = total('penalty');
  const rewards = total('reward');
  const warnings = live.filter((i) => i.status === 'warning').length;
  const notYet = data.cycle.month_cycle < '2026-12';

  // 1. The month in three numbers.
  const card = (title: string, value: string, sub: string, fg: string, bg: string) =>
    '<div style="flex:1;min-width:0;border-radius:14px;background:' + bg + ';padding:10px 14px">' +
      '<div style="font-size:9.5px;font-weight:700;color:' + fg + '">' + esc(title) + '</div>' +
      '<div style="font-size:21px;font-weight:900;color:' + fg + ';line-height:1.35;white-space:nowrap">' + esc(value) + '</div>' +
      '<div style="font-size:8.5px;color:' + C.muted + '">' + esc(sub) + '</div>' +
    '</div>';
  const balance = rewards - penalties;
  const summary = '<div style="display:flex;gap:9px;margin-bottom:10px">' +
    card('الجزاءات', penalties ? '−' + money(penalties) : money(0), charged('penalty').length ? ar(charged('penalty').length) + ' مرة اتخصمت' : 'مفيش خصم الشهر ده', C.red, C.redSoft) +
    card('المكافآت', rewards ? '+' + money(rewards) : money(0), charged('reward').length ? ar(charged('reward').length) + ' مرة اتضافت' : 'مفيش مكافآت الشهر ده', C.teal, C.tealSoft) +
    card('الصافي على المرتب', (balance > 0 ? '+' : balance < 0 ? '−' : '') + money(Math.abs(balance)), warnings ? ar(warnings) + ' تنبيه من غير خصم' : 'من القواعد بس', balance < 0 ? C.red : C.tealDark, C.soft) +
  '</div>';

  // 2. What happened, day by day.
  const statusTag = (i: (typeof live)[number], color: string) => {
    if (i.status === 'warning') return '<span style="color:' + C.amber + ';font-weight:700">تنبيه · بدون خصم</span>';
    if (i.status === 'capped') return '<span style="color:' + C.muted + ';font-weight:700">فوق الحد · ماتحسبش</span>';
    const sign = kindOf(i.rule_code) === 'reward' ? '+' : '−';
    return '<b style="color:' + color + '">' + sign + esc(money(i.applied_amount)) + '</b>' + (i.doubled ? ' <span style="font-size:8px;color:' + C.red + ';font-weight:700">(ضعف)</span>' : '');
  };
  const day = (d: string) => ar(Number(d.slice(8, 10))) + '/' + ar(Number(d.slice(5, 7)));
  const happened = live.length
    ? box(h2('اللي اتسجل عليك الشهر ده', ar(live.length) + ' بند') +
        live.map((i) => {
          const reward = kindOf(i.rule_code) === 'reward';
          const color = reward ? C.teal : C.red;
          return '<div style="display:flex;align-items:center;gap:10px;padding:5px 0;border-bottom:1px dashed ' + C.line + ';font-size:10px">' +
            '<div style="flex:0 0 38px;color:' + C.muted + ';font-weight:700">' + esc(day(i.incident_date)) + '</div>' +
            '<div style="flex:0 0 54px"><span style="display:inline-block;padding:1px 8px;border-radius:999px;font-size:8.5px;font-weight:800;background:' + (reward ? C.tealSoft : C.redSoft) + ';color:' + color + '">' + (reward ? 'مكافأة' : 'جزاء') + '</span></div>' +
            '<div style="flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(byCode.get(i.rule_code)?.title || i.rule_code) + '</div>' +
            '<div style="flex:0 0 auto;white-space:nowrap">' + statusTag(i, color) + '</div>' +
          '</div>';
        }).join(''), 'margin-bottom:10px')
    : '<div style="margin-bottom:10px;padding:12px 14px;border-radius:14px;background:' + C.tealSoft + ';font-size:11px;font-weight:700;color:' + C.tealDark + ';text-align:center">مفيش ولا جزاء ولا مكافأة اتسجلت عليك الشهر ده.</div>';

  // 3. The rules themselves: penalties and rewards side by side, the ones applied this month marked.
  const column = (kind: 'penalty' | 'reward') => {
    const items = mine.filter((r) => r.rule_kind === kind);
    const color = kind === 'reward' ? C.teal : C.red;
    const soft = kind === 'reward' ? C.tealSoft : C.redSoft;
    const lines = items.map((r) => {
      const c = counts.get(r.code);
      return '<div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;padding:4px 0;border-bottom:1px solid ' + C.soft + '">' +
        '<div style="min-width:0;font-size:9.5px;line-height:1.45;color:' + C.ink + ';font-weight:' + (c ? 800 : 500) + '">' + esc(r.title) +
          (r.details && r.code !== 'doctor_handover_error' ? '<div style="font-size:7.5px;color:' + C.muted + ';font-weight:400">' + esc(r.details) + '</div>' : '') +
        '</div>' +
        '<div style="flex:0 0 auto;text-align:left;white-space:nowrap">' +
          '<span style="display:inline-block;padding:1px 7px;border-radius:999px;background:' + soft + ';color:' + color + ';font-size:9px;font-weight:800">' + (kind === 'reward' ? '+' : '−') + ar(r.amount) + '</span>' +
          (c ? '<div style="font-size:7.5px;color:' + color + ';font-weight:700;margin-top:1px">اتطبق ' + ar(c.times) + ' مرة</div>' : '') +
        '</div>' +
      '</div>';
    }).join('');
    return '<div style="flex:1;min-width:0;border:1px solid ' + C.line + ';border-top:3px solid ' + color + ';border-radius:12px;padding:8px 11px">' +
      '<div style="font-size:11px;font-weight:800;color:' + color + ';margin-bottom:3px">' + (kind === 'reward' ? 'المكافآت' : 'الجزاءات') + '</div>' +
      (lines || '<div style="font-size:9px;color:' + C.muted + '">-</div>') +
    '</div>';
  };
  const ruleBook = box(h2('قواعد ' + WORK_RULE_GROUP_LABEL[group], 'البنود اللي اتطبقت عليك مكتوبة بالبولد') +
    '<div style="display:flex;gap:9px;align-items:flex-start">' + column('penalty') + column('reward') + '</div>', 'margin-bottom:10px');

  const handover = group === 'doctor' ? box(h2('تسليم الشيفت', 'أي حاجة ناقصة = خطأ تسليم شيفت') +
    '<div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:7px">' +
    ['النقدية تتعد وتتكتب في الجروب برقمها', 'أجهزة الضغط والسكر والاستنشاق', 'الريون منظم', 'الاسكانر والشاحن']
      .map((t) => '<div style="background:' + C.tealSoft + ';border-radius:10px;padding:6px 9px;font-size:9px;font-weight:700;color:' + C.tealDark + '">✓ ' + esc(t) + '</div>').join('') +
    '</div>', 'margin-bottom:10px') : '';
  const how = box(h2('إزاي القواعد بتتطبق') +
    '<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px 14px;font-size:9px;line-height:1.6;color:' + C.ink + '">' +
    WORK_RULES_APPLICATION.map((line) => '<div>• ' + esc(line) + '</div>').join('') + '</div>');
  const intro = notYet
    ? '<div style="margin-bottom:10px;padding:8px 12px;border-radius:12px;background:' + C.amberSoft + ';font-size:10px;line-height:1.7;color:' + C.ink + '"><b>القواعد دي بتبدأ من دورة ديسمبر (٢٦/١١ – ٢٥/١٢).</b> أول أسبوع تنبيه بس من غير خصم. اقرأها كويس عشان تعرف المطلوب منك ومكافآت الشغل الكويس.</div>'
    : '';
  return pageShell(data, 'كشف المرتب · الجزاءات والمكافآت', intro + (notYet ? '' : summary + happened) + ruleBook + handover + how, pageNo, status);
}

export function buildStatementPages(data: EmployeePayrollStatementV1, evaluation: EvaluationApproval, scorecard: Scorecard | null, page2Extra = '', workRules: WorkRulesStatement | null = null) {
  const status = data.financial.frozen ? 'نهائي ومعتمد' : data.finalization.ready ? 'جاهز للاعتماد' : 'معاينة';
  // Doctors get a third page with every doctor's rank (owner decision 2026-12-02); everyone else stays at two.
  const ranked = !data.delivery_mode && scorecard && scorecard.rows.some((r) => r.id === data.staff.id) ? scorecard : null;
  const hasRules = Boolean(workRules && workRulesPage(data, workRules, status, ''));
  const total = (ranked ? 3 : 2) + (hasRules ? 1 : 0);
  const label = (n: number) => 'صفحة ' + ar(n) + ' من ' + ar(total);
  const out: { advice?: string } = {};
  const pages = [salaryPage(data, status, label(1)), incentivePage(data, evaluation, scorecard, page2Extra, status, label(2), out)];
  if (ranked) pages.push(rankingPage(data, ranked, status, label(3), out.advice));
  if (hasRules && workRules) pages.push(workRulesPage(data, workRules, status, label(pages.length + 1)));
  return pages;
}

type StatementData = { data: EmployeePayrollStatementV1; evaluation: EvaluationApproval; scorecard: Scorecard | null; workRules?: WorkRulesStatement | null };

async function getWorkRulesStatement(staffId: string, monthCycle: string): Promise<WorkRulesStatement | null> {
  const { data, error } = await supabase.rpc('get_work_rules_statement_v1' as never, { p_staff_id: staffId, p_month_cycle: monthCycle } as never);
  if (error || !data) return null;
  const value = data as unknown as WorkRulesStatement;
  return Array.isArray(value.rules) ? { ...value, rules: value.rules.map((r) => ({ ...r, amount: num(r.amount) })) } : null;
}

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
  const [data, evaluation, scorecard, workRules] = await Promise.all([
    withPayrollRetry(() => getEmployeePayrollStatementV1(staffId, monthCycle)),
    // The statement still prints without the evaluation (none approved yet, or not allowed to read it).
    getEvaluationApproval(staffId, monthCycle).catch(() => null),
    getDoctorScorecard(monthCycle),
    // And without the work rules page when they cannot be read.
    getWorkRulesStatement(staffId, monthCycle).catch(() => null),
  ]);
  return { data, evaluation, scorecard, workRules };
}

/** The employee's name only, short (owner decision 2026-12-02): «د اميرة.pdf», «د مغازي.pdf», «احمد وجيه.pdf». */
export function statementFileName(name: string) {
  const clean = Array.from(name, (char) => (char.charCodeAt(0) < 32 ? ' ' : char)).join('')
    .replace(/^\s*د\s*[/\\.]\s*/, 'د ')
    .replace(/[<>:"/\\|?*]/g, ' ').replace(/\s+/g, ' ').trim();
  return (clean || 'كشف مرتب') + '.pdf';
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
      // 1.6x at quality 0.8 (~150 dpi on A4) keeps the text sharp at about a third of the 2x / 0.9 size.
      const pdf = new jsPDF({ orientation: 'p', unit: 'mm', format: 'a4', compress: true });
      const elements = Array.from(host.querySelectorAll('.statement-page')) as HTMLElement[];
      for (let index = 0; index < elements.length; index += 1) {
        const canvas = await html2canvas(elements[index], { scale: STATEMENT_SCALE, backgroundColor: '#fff', logging: false, useCORS: true });
        if (index > 0) pdf.addPage();
        pdf.addImage(canvas.toDataURL('image/jpeg', STATEMENT_JPEG_QUALITY), 'JPEG', 0, 0, 210, 297, undefined, 'FAST');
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
  const { data, evaluation, scorecard, workRules } = options.prefetched ?? (await fetchEmployeePayrollStatementData(staffId, monthCycle));
  if (options.requireFinalized && (data.statement_mode !== 'finalized_snapshot_v2' || data.financial.frozen !== true)) {
    throw new Error('finalized_payroll_statement_not_frozen');
  }
  const renderer = options.renderer ?? (await createStatementRenderer());
  try {
    const pdf = await renderer.render(buildStatementPages(data, evaluation, scorecard, options.page2Extra ? options.page2Extra(data) : '', workRules ?? null));
    return {
      pdf,
      fileName: statementFileName(data.staff.name),
      statement: data,
    };
  } finally {
    if (!options.renderer) renderer.dispose();
  }
}
