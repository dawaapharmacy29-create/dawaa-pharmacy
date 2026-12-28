import { cycleRateSettlement as settledRate } from './cycleRateSettlement';
import { getEmployeePayrollStatementV1, type EmployeePayrollStatementV1 } from './payrollStatementService';
import { getEvaluationApproval } from '@/lib/evaluationLab/cycleApproval';
import { supabase } from '@/lib/supabase';
import { withPayrollRetry } from './payrollRetry';
import { ruleCounts, rulesForGroup, workRuleGroupOf, WORK_RULE_GROUP_LABEL, WORK_RULES_APPLICATION, type WorkRule } from './workRulesService';
import { STAFF_DEBT_CATEGORIES, STAFF_DEBT_LABELS, remainingInstallments, staffDebtSum, staffDebtTotals } from './staffDebts';
import { statementIncentives } from './statementIncentives';
import { hasDeliveryWork, statementAdditions, statementDeductions, type StatementLine } from './statementLines';
import { breakdownFromScheme, getIncentiveBreakdown, type IncentiveBreakdown } from './incentiveBreakdown';
import { DELIVERY_LEVELS, PROMOTION, deliveryLevelByOrderRate } from './deliveryLevels';
import { statementDayLook } from './statementDayLook';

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
/** Reasons are typed with either digits; the statement prints one kind. */
const arabicDigits = (value: string) => value.replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);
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

function cycleRateSettlement(data: EmployeePayrollStatementV1) {
  if (data.delivery_mode || fingerprintRecalc(data)) return null;
  return settledRate(data.financial, data.payroll_engine);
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

/** The days a late arrival cost more than its own time (20 minutes ×2, 60 without a permission ×4), as the engine counted them. */
function lateMultiplierHint(data: EmployeePayrollStatementV1) {
  const source = data.delivery_mode ? obj(obj(data.financial.delivery_breakdown?.preview).attendance_hours) : obj(data.payroll_engine);
  const days = Array.isArray(source.late_multiplier_days) ? source.late_multiplier_days.map(obj) : [];
  if (!days.length) return '';
  const extra = days.reduce((sum, day) => sum + num(day.extra_minutes), 0);
  const list = days.slice(0, 8).map((day) => {
    const [, month, date] = String(day.work_date).split('-');
    return ar(Number(date)) + '/' + ar(Number(month)) + ' (' + ar(num(day.late_minutes)) + ' د ×' + ar(num(day.multiplier)) + ')';
  });
  return ' · مضاعفة التأخير شالت ' + hm(extra / 60) + ': ' + list.join('، ') + (days.length > 8 ? ' و' + ar(days.length - 8) + ' أيام تانية' : '');
}

/**
 * The monthly hour rate written in the employee's file (e.g. 800): one hour every day of the month.
 * The pay for one worked hour is this rate / 26.
 */
function monthlyHourRate(data: EmployeePayrollStatementV1) {
  const settled = cycleRateSettlement(data);
  if (settled) return settled.rate;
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
    ? ' <span style="margin-right:6px;display:inline-block;padding:0 9px;border-radius:999px;background:rgba(255,255,255,.18);font-size:9.5px;font-weight:700;line-height:1.7">سعر الساعة الشهرية ' + esc(money(monthly)) + ' · الساعة الفعلية ' + esc(money(monthly / 26)) + '</span>'
    : '';
  return '<section class="statement-page" style="position:relative;width:794px;height:1123px;box-sizing:border-box;padding:0 0 40px;background:#fff;color:' + C.ink + ';font-family:' + FONT + ';direction:rtl;overflow:hidden">' +
    '<header style="background:linear-gradient(135deg,' + C.tealDark + ',' + C.teal + ');color:#fff;padding:18px 32px 16px;display:flex;align-items:center;justify-content:space-between;gap:16px">' +
      '<div>' +
        '<div style="font-size:10px;opacity:.85;font-weight:600">' + esc(title) + '</div>' +
        '<div style="font-size:22px;font-weight:900;line-height:1.3">' + esc(data.staff.name) + '</div>' +
        '<div style="font-size:10px;opacity:.9;margin-top:2px">' + esc(data.staff.branch || '') + ' · كشف مرتب ' + esc(monthTitle(data.cycle.month_cycle)) + ' · من ' + esc(longDate(data.cycle.start)) + ' لـ ' + esc(longDate(data.cycle.end, true)) + ratePill + '</div>' +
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
function purchaseServiceReport(data: EmployeePayrollStatementV1, evaluation: EvaluationApproval) {
  const report = evaluation?.approved ? evaluation.approval?.details?.work_report : null;
  if (data.delivery_mode || !report || typeof report !== 'object' || Array.isArray(report)) return null;
  const details = report as Record<string, unknown>;
  return details.focus === 'purchases_customer_service' ? details : null;
}

function salaryPage(data: EmployeePayrollStatementV1, status: string, pageNo: string, rulesStrip = '', serviceReport = false) {
  const f = data.financial;
  const e = f.earnings;
  const a = f.adjustments;
  const overtime = data.overtime.summary;
  const days = data.attendance.days;
  const byFingerprint = fingerprintHours(data);
  const recalc = fingerprintRecalc(data);
  const actualHours = byFingerprint || Boolean(recalc);
  const hours = paidHours(data);
  const settled = cycleRateSettlement(data);
  const roomy = serviceReport || Boolean(settled);
  const baseShown = recalc ? recalc.total : (settled?.total ?? num(e.base_salary));
  const overtimeShown = recalc ? 0 : num(e.approved_overtime);
  // The incentive management recorded by hand is shown with the incentives, not as an addition or a settlement.
  const incentive = statementIncentives(ledgerRows(data));
  const incentiveShown = Math.round((num(e.automated_incentives_total) + incentive.total) * 100) / 100;
  const additionsShown = Math.round((num(e.manual_other_incentives) - incentive.fromAdditions) * 100) / 100;
  // Each deduction with its reason; what was cancelled leaves both the deductions and the settlements.
  const itemised = statementDeductions(ledgerRows(data), a.deductions_total);
  const deductionsShown = itemised ? itemised.total : num(a.deductions_total);
  const settlement = Math.round((num(a.manual_adjustment) - (itemised?.cancelled ?? 0) - incentive.fromSettlements - (recalc ? recalc.amount : 0) - (settled?.amount ?? 0)) * 100) / 100;
  const earnings = baseShown + incentiveShown + num(e.list_incentive) + overtimeShown + additionsShown;
  const exactNet = num(f.display_net_salary);
  const net = wholeNet(exactNet);
  const fraction = Math.round((exactNet - net) * 100) / 100;
  const looks = days.map((d) => statementDayLook(d));
  const count = (tone: string) => looks.filter((l) => l.tone === tone).length;
  const worked = looks.filter((look) => look.tone === 'teal' || look.tone === 'amber').length;
  const scheduled = days.length - count('grey');

  const audit = f.frozen
    ? '<div style="font-size:8px;color:' + C.muted + ';margin:-6px 0 10px">مرجع الاعتماد: ' + esc(data.finalization.snapshot_id || '-') + ' · Fingerprint ' + esc(shortFingerprint(data.finalization.snapshot_fingerprint || f.snapshot_fingerprint)) + ' · ' + esc(cairoDateTime(data.finalization.finalized_at || f.finalized_at)) + '</div>'
    : '';

  // The equation: every term the net is made of, in one line.
  const term = (name: string, value: number, sign: string, color: string = C.ink) =>
    '<div style="text-align:center;min-width:0"><div style="font-size:8.5px;color:' + C.muted + ';white-space:nowrap">' + esc(name) + '</div><div style="font-size:12.5px;font-weight:800;color:' + color + ';white-space:nowrap">' + esc(sign + money(value)) + '</div></div>';
  const op = (s: string) => '<div style="font-size:15px;color:' + C.faint + ';font-weight:700;padding:0 2px">' + s + '</div>';
  const terms: string[] = [term('الأساسي', baseShown, '')];
  if (incentiveShown) terms.push(op('+'), term(data.delivery_mode ? 'أوردرات ومشاوير وحوافز' : 'الحوافز', incentiveShown, '', C.teal));
  if (num(e.list_incentive)) terms.push(op('+'), term('حافز اللستة', num(e.list_incentive), '', C.teal));
  if (overtimeShown) terms.push(op('+'), term('أوفر تايم', overtimeShown, '', C.teal));
  if (additionsShown) terms.push(op('+'), term('إضافات', additionsShown, '', C.teal));
  if (deductionsShown) terms.push(op('−'), term('الخصومات', deductionsShown, '', C.red));
  if (settlement) terms.push(op(settlement > 0 ? '+' : '−'), term('تسوية', Math.abs(settlement), '', C.ink));
  if (fraction) terms.push(op(fraction > 0 ? '−' : '+'), term('كسور', Math.abs(fraction), '', C.muted));

  const hero =
    '<div style="display:flex;gap:10px;margin-bottom:9px">' +
      '<div style="flex:0 0 205px;border-radius:16px;background:' + C.tealSoft + ';padding:13px 16px">' +
        '<div style="font-size:10px;color:' + C.tealDark + ';font-weight:700">' + (settled ? 'صافي الصرف بالجنيه الصحيح' : 'صافي المرتب') + '</div>' +
        '<div style="font-size:30px;font-weight:900;color:' + (net < 0 ? C.red : C.tealDark) + ';line-height:1.25' + (roomy ? ';margin-bottom:10px' : '') + '">' + esc(money(net)) + '</div>' +
        '<div style="font-size:8.5px;color:' + C.muted + '">' + (settled ? 'الصافي قبل استبعاد الكسور ' + esc(money(exactNet)) : (f.frozen ? 'نهائي ومعتمد' : net < 0 ? 'الفرق بيترحل على الشهر الجاي' : 'محسوب لآخر الدورة') + (fraction ? (roomy ? ' · بعد استبعاد الكسور' : ' · مقرّب لأقرب جنيه') : '')) + '</div>' +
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
  const groups = [
    ['عجز / إكسبير', a.expiry_shortage_deduction], ['خصم عام على الفرع', a.branch_general_deduction],
    ['خصم فردي', a.individual_deduction],
    ...STAFF_DEBT_CATEGORIES.map((key) => [STAFF_DEBT_LABELS[key], debts[key]] as const),
    ['خصومات أخرى', num(a.other_deduction) - staffDebtSum(debts)],
  ].filter(([, v]) => Math.abs(num(v)) >= 0.005);
  const deductionLines: StatementLine[] = itemised ? itemised.lines : groups.map(([title, v]) => ({ title: String(title), hint: '', amount: num(v) }));
  const additions = statementAdditions(entries, incentive.lines);
  const additionsMatch = Math.abs(additions.reduce((s, l) => s + l.amount, 0) - additionsShown) < 0.01;
  // Delivery pay in its parts, when they add up to what the payroll counted.
  const delivery = data.delivery_mode ? f.delivery_breakdown : null;
  const deliveryParts: Array<[string, number]> = delivery
    ? [['أوردرات', num(delivery.order_pay)], ['مشاوير', num(delivery.trip_pay)], ['الحافز', num(delivery.monthly_incentive) + num(delivery.quarterly_incentive)]]
    : [];
  const deliverySplit = delivery && Math.abs(deliveryParts.reduce((s, [, v]) => s + v, 0) - incentiveShown) < 0.01 ? deliveryParts : null;
  // A settlement and its cancellation add up to nothing, so neither is printed.
  const cancelledIds = new Set(entries.map((l) => l.reversal_of).filter(Boolean));
  const cancelledPair = (l: Record<string, unknown>) => entries.some((o) => o !== l && num(o.signed_amount) === -num(l.signed_amount) && (o.reversal_of === l.id || l.reversal_of === o.id)) && !(l.reversal_of && cancelledIds.has(l.id));
  const ledger = entries.filter((l) => l.entry_kind === 'adjustment' && !cancelledPair(l) && l !== recalc?.entry && l !== settled?.entry && !incentive.lines.has(l) && !itemised?.settledRows.has(l));
  const baseHint = (settled
    ? ar(hours.paid, 2) + ' ساعة × (' + money(settled.rate) + ' ÷ ٢٦) · يشمل فرق السعر ' + money(settled.amount)
    : hours.paid && hours.rate
    ? hm(hours.paid) + ' × ' + money(hours.rate) + ' للساعة'
      + (Math.abs(monthlyHourRate(data) / 26 - hours.rate) < 0.01 ? ' (سعر الساعة الشهرية ' + money(monthlyHourRate(data)) + ' ÷ ٢٦)' : '')
      + (actualHours ? ' · بساعات البصمة الفعلية' : '')
    : '') + lateMultiplierHint(data);
  const details =
    '<div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:10px;margin-bottom:9px">' +
      box(h2('المستحقات', esc(money(earnings))) +
        row(settled ? 'الأساسي بعد تسوية سعر الدورة' : 'الأساسي', money(baseShown), { hint: baseHint }) +
        (deliverySplit
          ? deliverySplit.map(([n, v]) => row(n, money(v), { hint: n === 'الحافز' ? 'تفصيله في الصفحة التانية' : '' })).join('')
          : row(data.delivery_mode ? 'الأوردرات والمشاوير والحوافز' : 'حافز الأداء والتقييم', money(incentiveShown), { hint: incentiveShown ? 'تفصيله في الصفحة التانية' : '' })) +
        (num(e.list_incentive) || (!data.delivery_mode && !serviceReport) ? row('حافز اللستة', money(e.list_incentive)) : '') +
        (overtimeShown ? row('أوفر تايم معتمد', money(overtimeShown), { hint: num(overtime.approved_hours) ? hm(overtime.approved_hours) : '' }) : '') +
        (!additionsShown ? '' : additionsMatch
          ? additions.map((l) => row(l.title, money(l.amount), { hint: arabicDigits(l.hint) })).join('')
          : row('إضافات بقرار الإدارة', money(additionsShown), { hint: additions.map((l) => l.hint).join(' · ') }))) +
      box(h2('الخصومات والتسويات', esc(money(deductionsShown))) +
        (deductionLines.length ? deductionLines.map((l) => row(arabicDigits(l.title), money(l.amount), { hint: arabicDigits(l.hint), color: C.red })).join('') : '<div style="font-size:10px;color:' + C.muted + ';padding:6px 0">مفيش خصومات على الشهر ده.</div>') +
        (stillOwed ? row('باقي الأقساط', money(stillOwed), { hint: 'للعلم: بيتخصم على الشهور الجاية', color: C.muted }) : '') +
        (ledger.length ? '<div style="margin-top:6px;font-size:9px;font-weight:700;color:' + C.ink + '">التسويات المالية اليدوية</div>' +
          ledger.slice(0, settled ? ledger.length : 3).map((l) => row('تسوية', money(l.signed_amount), { hint: String(l.reason || '') })).join('') + (settled ? '' : more(ledger.length - 3, 'بند'))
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
      '<div style="border:1px solid ' + (blank ? tone.bg : C.line) + ';border-top:3px solid ' + tone.bar + ';border-radius:8px;background:' + tone.bg + ';padding:3px 6px;' + (roomy ? 'height:59px;line-height:1.4;' : 'height:44px;') + 'box-sizing:border-box;overflow:hidden">' +
        '<div style="display:flex;justify-content:space-between;align-items:baseline"><b style="font-size:12px;color:' + (blank ? tone.fg : C.ink) + '">' + ar(Number(d.date.slice(8, 10))) + '</b>' + (dayHours ? '<b style="font-size:10px;color:' + C.ink + '">' + esc(hm(dayHours)) + '</b>' : '') + '</div>' +
        (blank ? '' :
          '<div style="font-size:7.5px;color:' + C.muted + ';white-space:nowrap;' + (roomy ? 'height:15px;font-size:8.5px;' : 'height:11px;') + '">' + esc(inOut) + '</div>' +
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

  // A cancelled or refused request was never taken.
  const requests = data.time_off.requests.filter((r) => !['cancelled', 'rejected'].includes(String(r.status)));
  const KINDS: Record<string, string> = { permission: 'إذن', annual_leave: 'إجازة سنوية' };
  const timeOff = requests.map((r) =>
    esc(r.label || KINDS[String(r.kind)] || r.kind) + ' ' + esc(shortDate(r.start_date)) + (r.end_date && r.end_date !== r.start_date ? ' – ' + esc(shortDate(r.end_date)) : '') +
    ' <span style="color:' + C.muted + '">(' + esc(r.duration_minutes ? hm(num(r.duration_minutes) / 60) : r.end_date && r.end_date !== r.start_date ? 'أيام كاملة' : 'يوم كامل') + (String(r.status) === 'pending' ? ' · لسه بتتراجع' : '') + ')</span>');
  const balance = (data.annual_leave?.balances || []).filter((b) => b.configured && b.balance !== null && b.balance !== undefined).pop();
  const pendingTx = num(data.transactions.summary.pending_rows) > 0 ? ar(data.transactions.summary.pending_rows) + ' حركة معلقة مش داخلة الصافي لحد ما تتعتمد' : '';
  // No week-by-week hours box (owner decision 2026-12-02): the calendar above already shows every day.
  const leaves =
    box(h2('الإجازات والأذونات خلال الدورة', balance ? 'رصيد السنوي الباقي <b style="color:' + C.tealDark + ';font-size:11px">' + ar(balance.balance, 1) + ' يوم</b> · استخدمت ' + ar(balance.used, 1) : '') + '<div style="display:grid;grid-template-columns:' + (rulesStrip ? '1fr' : '1fr 1fr') + ';column-gap:16px;font-size:9.5px;line-height:1.8">' +
      (timeOff.length ? timeOff.slice(0, 8).map((t) => '<div>' + t + '</div>').join('') + (timeOff.length > 8 ? '<div style="color:' + C.muted + '">و' + ar(timeOff.length - 8) + ' طلب تاني</div>' : '') : '<span style="color:' + C.muted + '">مفيش طلبات إجازة أو إذن.</span>') + '</div>' +
      (pendingTx ? '<div style="font-size:9px;margin-top:6px;color:' + C.amber + '">• ' + esc(pendingTx) + '</div>' : ''));

  const bottom = rulesStrip
    ? '<div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:10px;align-items:start">' + leaves + rulesStrip + '</div>'
    : leaves;
  return pageShell(data, 'كشف المرتب · المرتب والحضور', hero + details + stats + calendar + bottom, pageNo, status);
}

// A cycle-approved work report replaces sales/rankings for purchasing and customer-service staff only.
export function workReportPage(data: EmployeePayrollStatementV1, report: Record<string, unknown>, status: string, pageNo: string) {
  const n = (key: string, digits = 0) => ar(report[key], digits);
  const cell = (label: string, value: string) =>
    '<div style="padding:7px 10px;border:1px solid '+ C.line +';border-radius:9px"><div style="font-size:9px;color:'+ C.muted +'">'+esc(label)+'</div><b style="font-size:16px;color:'+ C.tealDark +'">'+esc(value)+'</b></div>';
  const grid = (items: string[]) => '<div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px">'+items.join('')+'</div>';
  const note = (text: string) => '<div style="font-size:9px;line-height:1.6;color:'+C.muted+';margin-top:5px">'+esc(text)+'</div>';
  const tasks = Array.isArray(report.tasks) ? report.tasks.filter((t): t is Record<string, unknown> => !!t && typeof t === 'object') : [];
  const rows = tasks.map(t => [esc(t.title), ar(t.done), ar(t.assigned), num(t.assigned) > 0 ? ar(num(t.done) / num(t.assigned) * 100, 1)+'٪' : '—']);
  const e = data.financial.earnings;
  const amount = num(e.performance_incentive_included_in_automated_total);
  const summary = box(h2('الحافز المعتمد وأسباب التقييم') + grid([
    cell('الحافز المعتمد', money(amount)), cell('الحد الأقصى للحافز', money(report.incentive_max)),
    cell('نسبة الحافز', n('incentive_pct',1)+'٪')
  ])+'<div style="font-size:11px;line-height:1.8;margin-top:8px">'+esc(report.reason)+'</div>');
  const attendance = box(h2('الالتزام خلال الدورة') + grid([
    cell('الحضور', n('attendance_days')+' يوم'), cell('التأخير', n('late_minutes')+' دقيقة'),
    cell('انصراف مبكر', n('early_minutes')+' دقيقة'), cell('غياب مسجل', n('absence_days')+' يوم'),
    cell('أيام نشاط خدمة العملاء', n('activity_days')+' يوم'), cell('جودة العينات', n('quality_pct',1)+'٪')
  ])+note('جودة العمل مبنية على '+n('quality_samples')+' عينة تمت مراجعتها.'));
  const purchases = box(h2('مراجعة المشتريات والتحويلات') + grid([
    cell('فواتير بحالة مراجعة مسجلة', n('purchase_checked')), cell('سليمة', n('purchase_ok')),
    cell('تم تصحيحها', n('purchase_fixed')), cell('مشكلات قائمة في المراجعة', n('purchase_problem')),
    cell('مراجع تحويلات مختلفة', n('transfer_refs')), cell('بلاغات أخطاء', n('reported_cases'))
  ])+note('حالة البلاغات: '+n('pending_cases')+' معلقة، '+n('dismissed_cases')+' مستبعدة، '+n('deducted_cases')+' صدر بها خصم. البلاغ ليس خطأً على الموظف المراجع. لا يوجد مستهدف مشتريات فردي موثق لحساب نسبة الإنجاز.'));
  const service = box(h2('خدمة العملاء: الإنجاز والنتائج') + grid([
    cell('تحقيق المهام', n('task_achievement_pct',1)+'٪'), cell('المستهدف', n('task_target_pct')+'٪'),
    cell('عملاء مختلفون بنشاط مسجل', n('customers'))
  ])+ '<div style="margin-top:6px">'+bar(num(report.task_achievement_pct))+'</div>'+
    note(n('task_done')+' من '+n('task_cap')+' مهمة بعد مراعاة الحد اليومي وأيام الحضور من ٥ ديسمبر؛ '+String(report.task_coverage || '')+'.') +
    table(rows, ['نوع المهمة','مكتملة / محاولة','مسندة','نسبة خام'], ['48%','19%','17%','16%'])+
    note('القوائم الخام للدورة قد تتجاوز السقف اليومي، وتشمل محاولات التواصل وليست نتائج ناجحة بالضرورة.'));
  return pageShell(data, 'كشف المرتب · المشتريات وخدمة العملاء', [summary,attendance,purchases,service].join('<div style="height:6px"></div>'), pageNo, status);
}

// ---------- page 2: the month's performance and the incentives ----------
function incentivePage(data: EmployeePayrollStatementV1, evaluation: EvaluationApproval, scorecard: Scorecard | null, extra: string, status: string, pageNo: string, rulesBook = '', saved: IncentiveBreakdown | null = null) {
  const f = data.financial;
  const e = f.earnings;
  const approval = evaluation?.approved ? evaluation.approval : null;
  const report = purchaseServiceReport(data, evaluation);
  if (report) return workReportPage(data, report, status, pageNo);
  const listItems = evaluation?.list_items || [];
  const kpi = data.kpi;
  const looks = data.attendance.days.map((d) => statementDayLook(d));
  const advice: Array<{ kind: string; text: string }> = [];
  const me = data.delivery_mode ? null : scorecard?.rows.find((r) => r.id === data.staff.id) || null;
  let top = '';

  const card = (name: string, value: string, hint: string, tone: 'teal' | 'plain' = 'plain') =>
    '<div style="border-radius:14px;padding:10px 12px;text-align:center;' + (tone === 'teal' ? 'background:' + C.tealSoft : 'border:1px solid ' + C.line) + '">' +
      '<div style="font-size:9px;color:' + (tone === 'teal' ? C.tealDark : C.muted) + ';font-weight:700">' + esc(name) + '</div>' +
      '<div style="font-size:20px;font-weight:900;line-height:1.4;color:' + (tone === 'teal' ? C.tealDark : C.ink) + '">' + value + '</div>' +
      '<div style="font-size:8.5px;color:' + C.faint + '">' + esc(hint) + '</div></div>';
  const of = (rank: number, size: number) => ar(rank) + ' <span style="font-size:11px;color:' + C.muted + '">من ' + ar(size) + '</span>';

  if (data.delivery_mode) {
    top = extra;
  } else if (me && scorecard) {
    // The branch, then every doctor of the branch ranked with this doctor highlighted (owner decision 2026-12-04:
    // the ranking, sales and follow-ups sit on the same page as the incentives and the rules).
    top = branchBox(data, scorecard) + branchRankingBox(data, scorecard);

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

  // The branch's sales are a doctor's item only: delivery staff see their own work and pay (owner decision 2026-12-29).
  const deliveryWork = data.delivery_mode === true || hasDeliveryWork(ledgerRows(data));
  if (!me && !deliveryWork) top = branchBox(data, scorecard) + top;

  // The incentives exactly as they are paid (the payroll's own numbers, never a formula re-run here).
  const followups = num(e.followup_bonus_included_in_automated_total) + num(e.customer_request_bonus_included_in_automated_total);
  const incentive = statementIncentives(ledgerRows(data));
  const monthIncentive = Math.round((num(e.automated_incentives_total) + incentive.total) * 100) / 100;
  const incentiveTotal = monthIncentive + num(e.list_incentive);
  const targetBonus = num(e.target_bonus_included_in_automated_total) + incentive.targetCancelled;
  const tierHint = approval && approval.tier_percent !== null && approval.tier_percent !== undefined ? 'شريحة ' + ar(approval.tier_percent) + '٪' + (approval.tier_label ? ' · ' + approval.tier_label : '') : 'بقرار الإدارة';
  // One strip, so the list below it always has room: each incentive as it is paid, then the total.
  // A month whose incentive management set as one total is shown as that total, never split into its recording steps.
  const calcCells: Array<[string, unknown, string, string?]> = [
    ...(incentive.monthly ? [['حافز الشهر', monthIncentive, 'حسب نظام الحافز الجديد'] as [string, unknown, string]] : [
      ['حافز التقييم الشهري', e.performance_incentive_included_in_automated_total, tierHint],
      ...(targetBonus ? [['حافز التارجت', targetBonus, ''] as [string, unknown, string]] : []),
      ...(followups ? [['المتابعات وطلبات العملاء', followups, ''] as [string, unknown, string]] : []),
      ...(num(e.branch_star_bonus_included_in_automated_total) ? [['نجم الفرع', e.branch_star_bonus_included_in_automated_total, '', C.amber] as [string, unknown, string, string]] : []),
    ] as Array<[string, unknown, string, string?]>),
    ['حافز اللستة', e.list_incentive, listItems.length ? ar(listItems.length) + ' صنف' : ''],
  ];
  const strip =
    '<div style="display:grid;grid-template-columns:repeat(' + (calcCells.length + 1) + ',minmax(0,1fr))">' +
      calcCells.map(([name, value, hint, color]) =>
        '<div style="padding:0 10px;border-left:1px solid ' + C.line + '"><div style="font-size:8.5px;color:' + C.muted + '">' + esc(name) + '</div>' +
        '<div style="font-size:13px;font-weight:800;color:' + (color || C.ink) + '">' + esc(money(value)) + '</div>' +
        (hint ? '<div style="font-size:8px;color:' + C.faint + '">' + esc(hint) + '</div>' : '') + '</div>').join('') +
      '<div style="padding:4px 10px;border-radius:10px;background:' + C.tealSoft + '"><div style="font-size:8.5px;color:' + C.tealDark + '">إجمالي حوافزك</div>' +
        '<div style="font-size:15px;font-weight:900;color:' + C.tealDark + '">' + esc(money(incentiveTotal)) + '</div></div>' +
    '</div>';

  // Every list item sold, with its count and incentive (owner decision 2026-12-02: all of them, not the top few),
  // in three short columns under the incentives so the whole statement stays on two pages.
  const listUnits = listItems.reduce((s, i) => s + num(i.quantity), 0);
  const itemLine = (i: (typeof listItems)[number]) =>
    '<div style="display:flex;gap:6px;align-items:baseline;padding:2px 0;border-bottom:1px solid ' + C.soft + ';font-size:8.5px">' +
      '<span style="flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(i.product_name) + '</span>' +
      '<span style="color:' + C.muted + ';white-space:nowrap">× ' + ar(i.quantity, 1) + '</span>' +
      '<b style="white-space:nowrap;min-width:44px;text-align:left">' + esc(money(i.incentive_total)) + '</b></div>';
  const listCols = Math.min(3, Math.max(1, Math.ceil(listItems.length / 4)));
  const perCol = Math.ceil(listItems.length / listCols);
  const listHtml = !listItems.length
    ? '<div style="font-size:9.5px;color:' + C.muted + ';padding:2px 0">مفيش أصناف لستة اتباعت باسمك في الدورة دي.</div>'
    : '<div style="display:grid;grid-template-columns:repeat(' + listCols + ',minmax(0,1fr));gap:0 14px">' +
        Array.from({ length: listCols }, (_, c) => '<div>' + listItems.slice(c * perCol, (c + 1) * perCol).map(itemLine).join('') + '</div>').join('') +
      '</div>';
  const calc = data.delivery_mode ? '' : box(h2('حوافزك الشهر ده') + strip +
    '<div style="margin:8px 0 3px;font-size:9.5px;font-weight:800;color:' + C.ink + '">أصناف اللستة ومبيعاتها' +
      (listItems.length ? ' <span style="font-weight:400;color:' + C.muted + ';font-size:8.5px">' + ar(listItems.length) + ' صنف · ' + ar(listUnits, 1) + ' علبة · ' + esc(money(e.list_incentive)) + '</span>' : '') + '</div>' +
    listHtml, 'margin-bottom:8px');

  // No points box («الحوافز والخصومات والنقاط»): the attendance-streak points confused the team and are not
  // salary; every amount that is paid is already in the incentives above (owner decision 2026-12-02).

  const missing = looks.filter((l) => l.tone === 'amber').length;
  const absent = looks.filter((l) => l.tone === 'red').length;
  if (missing > 0) advice.push({ kind: 'note', text: 'عندك ' + ar(missing) + ' يوم ببصمة واحدة. بصّم دخول وخروج كل يوم.' });
  if (absent > 0) advice.push({ kind: 'note', text: 'غبت ' + ar(absent) + ' يوم. أي غياب من غير إذن معتمد بيخصم من الحافز.' });
  if (!advice.length && !deliveryWork) advice.push({ kind: 'strength', text: 'شهر منضبط، كمّل على نفس المستوى.' });
  const KIND: Record<string, { color: string; bg: string; mark: string }> = {
    strength: { color: C.teal, bg: C.tealSoft, mark: 'ممتاز' },
    improve: { color: C.amber, bg: C.amberSoft, mark: 'حسّن' },
    note: { color: C.blue, bg: C.blueSoft, mark: 'خلي بالك' },
  };
  const adviceBox = !advice.length ? '' : box(h2('توصيات الشهر الجاي') +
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
  // The items are printed only beside the amount they explain.
  const breakdown = saved ?? breakdownFromScheme(obj(approval?.details).scheme3000);
  const paidIncentive = data.delivery_mode ? num(f.delivery_breakdown?.monthly_incentive) : monthIncentive;
  const explained = breakdown && Math.abs(breakdown.total - paidIncentive) < 0.01 ? breakdown : null;
  const itemsBox = explained ? incentiveItemsBox(explained) : '';
  const orderRate = num(obj(obj(f.delivery_breakdown?.classification).rates).order_rate);
  const levels = deliveryWork ? deliveryLevelsBox(explained?.level ?? deliveryLevelByOrderRate(orderRate), explained?.promotion ?? null) : '';
  const middle = data.delivery_mode ? itemsBox + levels : itemsBox + calc + levels;
  const body = top + middle + (!data.delivery_mode && extra ? '<div style="margin-bottom:8px">' + extra + '</div>' : '') + rulesBook + adviceBox + blockerNote + signed;
  return pageShell(data, data.delivery_mode ? 'كشف المرتب · حساب الدليفري والقواعد' : 'كشف المرتب · الأداء والفرع والقواعد', body, pageNo, status);
}

/** The month's incentive item by item: what was reached, what it gave and the most it could give. */
function incentiveItemsBox(b: IncentiveBreakdown) {
  const points = b.unit === 'points';
  const got = b.items.reduce((s, i) => s + num(i.got), 0);
  const unit = (value: number) => (points ? ar(value, 1) : money(Math.round(value)));
  const rows = b.items.map((i) =>
    '<div style="display:grid;grid-template-columns:128px minmax(0,1fr) 78px 96px;gap:10px;align-items:center;padding:4px 0;border-bottom:1px dashed ' + C.line + '">' +
      '<b style="font-size:10px">' + esc(i.label) + '</b>' +
      '<span style="font-size:9px;color:' + C.muted + ';line-height:1.5">' + esc(i.detail || '') + '</span>' +
      '<div>' + bar(i.max ? (num(i.got) / i.max) * 100 : 0, num(i.got) >= i.max ? C.teal : num(i.got) > 0 ? '#e3a72f' : C.red, 6) + '</div>' +
      '<div style="font-size:10px;font-weight:800;text-align:left;white-space:nowrap">' + esc(unit(num(i.got))) + ' <span style="font-weight:400;color:' + C.muted + ';font-size:8.5px">من ' + esc(ar(i.max)) + '</span></div>' +
    '</div>').join('');
  const factor = b.factor ?? 1;
  const how = !b.items.length ? ''
    : points ? 'درجتك ' + ar(got, 1) + ' من ١٠٠ × أقصى حافز ليك ' + money(b.cap)
    : 'مجموع البنود ' + money(Math.round(got)) + (factor !== 1 ? ' × نسبة أيام الحضور ' + ar(factor * 100) + '٪' : '') + ' · أقصى حافز ' + money(b.cap);
  return box(h2('حافزك اتحسب إزاي', 'حافز الشهر <b style="color:' + C.tealDark + ';font-size:13px">' + esc(money(b.total)) + '</b>') + rows +
    '<div style="margin-top:6px;font-size:9.5px;font-weight:700;color:' + C.tealDark + ';line-height:1.6">' + esc([how, b.note].filter(Boolean).join(' · ')) + '</div>', 'margin-bottom:8px');
}

/** The three levels, the employee's own one highlighted, and the conditions that raise it. */
function deliveryLevelsBox(mine: number | null, reached: IncentiveBreakdown['promotion'] | null) {
  const cards = DELIVERY_LEVELS.map((l) => {
    const own = l.level === mine;
    const line = (name: string, value: string) => '<div style="display:flex;justify-content:space-between;font-size:9px;line-height:1.75"><span style="color:' + C.muted + '">' + name + '</span><b>' + esc(value) + '</b></div>';
    return '<div style="border-radius:11px;padding:7px 11px;border:' + (own ? '2px solid ' + C.teal + ';background:' + C.tealSoft : '1px solid ' + C.line) + '">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;font-size:10.5px;font-weight:900;color:' + (own ? C.tealDark : C.ink) + '"><span>' + l.name + '</span>' +
        (own ? '<span style="font-size:8px;color:#fff;background:' + C.teal + ';border-radius:99px;padding:0 8px;line-height:16px">مستواك</span>' : '') + '</div>' +
      line('الساعة', money(l.hour)) + line('الأوردر', money(l.order)) + line('الأوردر بمرة ونص', money(l.order * 1.5)) + line('المشوار', money(l.trip)) + line('أقصى حافز في الشهر', money(l.cap)) + '</div>';
  }).join('');
  const condition = (name: string, value: number | null | undefined, ok: (v: number) => boolean) => {
    const known = value !== null && value !== undefined;
    const good = known && ok(value);
    const color = !known ? C.muted : good ? C.teal : C.red;
    return '<div style="border-radius:9px;background:' + (!known ? C.soft : good ? C.tealSoft : C.redSoft) + ';padding:5px 9px"><div style="font-size:9px;font-weight:700;line-height:1.5">' + esc(name) + '</div>' +
      (known ? '<div style="font-size:9px;font-weight:800;color:' + color + '">' + (good ? '✓' : '✗') + ' عندك ' + esc(ar(value)) + '</div>' : '') + '</div>';
  };
  return box(h2('المستويات التلاتة وإزاي تترقى') +
    '<div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px">' + cards + '</div>' +
    '<div style="font-size:9.5px;line-height:1.7;margin:7px 0 5px">' + (mine === 1 ? 'عشان تفضل على أعلى مستوى، حقق الأربع شروط دول في الدورة:' : 'لو حققت الأربع شروط دول <b>كلهم في نفس الدورة</b>، الدورة دي بتتحسبلك على المستوى اللي فوقك:') + '</div>' +
    '<div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px">' +
      condition('حضور ' + ar(PROMOTION.days) + ' يوم أو أكتر', reached?.days, (v) => v >= PROMOTION.days) +
      condition('تأخير وخروج بدري مع بعض ' + ar(PROMOTION.minutes) + ' دقيقة بالكتير', reached?.minutes, (v) => v <= PROMOTION.minutes) +
      condition('أكتر من ' + ar(PROMOTION.moves) + ' أوردر ومشوار', reached?.moves, (v) => v > PROMOTION.moves) +
      condition(ar(PROMOTION.violations) + ' مخالفات بالكتير', null, () => true) +
    '</div>' +
    '<div style="font-size:8.5px;color:' + C.muted + ';line-height:1.6;margin-top:5px">التأخير بإذن معتمد مابيتحسبش من الدقايق، والإجازة السنوية بتتحسب حضور.</div>', 'margin-bottom:8px');
}

// ---------- page 2 (doctors): the branch's doctors ranked, the doctor's own row highlighted ----------
function branchRankingBox(data: EmployeePayrollStatementV1, scorecard: Scorecard) {
  const mine = scorecard.rows.find((r) => r.id === data.staff.id);
  if (!mine) return '';
  // Only the doctor's own branch (owner decision 2026-12-02).
  const rows = scorecard.rows.filter((r) => (r.branch || '') === (mine.branch || '')).sort((x, y) => x.rank_in_branch - y.rank_in_branch);
  const medal = (rank: number) => {
    const color = rank === 1 ? '#c9971c' : rank === 2 ? '#8d9aa0' : rank === 3 ? '#b0703a' : C.faint;
    return '<span style="display:inline-block;min-width:18px;height:18px;line-height:18px;border-radius:99px;text-align:center;font-weight:900;color:#fff;background:' + color + '">' + ar(rank) + '</span>';
  };
  const body = rows.map((r) => [
    medal(r.rank_in_branch),
    '<b>' + esc(r.name) + '</b>',
    '<div style="display:flex;align-items:center;gap:5px"><b style="min-width:22px">' + ar(r.score) + '</b><div style="flex:1">' + bar(num(r.score), r.score >= 70 ? C.teal : r.score >= 40 ? '#e3a72f' : C.red, 6) + '</div></div>',
    esc(money(r.sales_total)) + ' <span style="color:' + C.faint + '">' + ar(num(r.sales_share_pct), 1) + '٪</span>',
    esc(money(r.avg_invoice)),
    ar(r.followups),
    ar(r.customer_requests),
    ar(r.list_units, 1),
  ]);
  const scoreColor = mine.score >= 70 ? C.teal : mine.score >= 40 ? C.amber : C.red;
  return box(
    h2('ترتيب دكاترة ' + (mine.branch || 'الفرع'),
      'ترتيبك <b style="color:' + C.tealDark + ';font-size:11px">' + ar(mine.rank_in_branch) + ' من ' + ar(mine.branch_size) + '</b> · درجتك <b style="color:' + scoreColor + ';font-size:11px">' + ar(mine.score) + ' من ١٠٠</b>') +
    table(body, ['#', 'الدكتور', 'الدرجة', 'المبيعات · من الفرع', 'متوسط الفاتورة', 'المتابعات', 'الطلبات', 'اللستة'],
      ['5%', '19%', '17%', '20%', '12%', '9%', '8%', '10%'], rows.findIndex((r) => r.id === data.staff.id)) +
    '<div style="font-size:7.5px;color:' + C.faint + ';margin-top:4px">الدرجة = المتابعات ٣٥ + المبيعات ٢٥ + الطلبات ١٥ + متوسط الفاتورة ١٥ + اللستة ١٠، كل بند كنسبة من أحسن دكتور في نفس الفرع.</div>',
    'margin-bottom:8px');
}

/** The branch's month against its target, the target of the next cycle, and (doctors) the doctor's part of it. */
function branchBox(data: EmployeePayrollStatementV1, scorecard: Scorecard | null) {
  const me = scorecard?.rows.find((r) => r.id === data.staff.id) || null;
  const anyRow = me || scorecard?.rows.find((r) => (r.branch || '') === (data.staff.branch || '')) || null;
  if (!anyRow) return '';
  const target = num(anyRow.branch_target);
  const sales = num(anyRow.branch_sales_total);
  const pct = target ? (sales / target) * 100 : 0;
  // The next cycle runs from the 26th of this cycle's month to the 25th of the next.
  const [y, m] = data.cycle.month_cycle.split('-').map(Number);
  const nextEnd = new Date(Date.UTC(y, m, 25));
  const nextStart = new Date(Date.UTC(y, m - 1, 26));
  const nextDays = Math.round((nextEnd.getTime() - nextStart.getTime()) / 86400000) + 1;
  const nextLabel = monthTitle(nextEnd.getUTCFullYear() + '-' + String(nextEnd.getUTCMonth() + 1).padStart(2, '0'));
  const cell = (name: string, value: string, hint: string, extraHtml = '', bg = '') =>
    '<div style="padding:4px 9px;border-left:1px solid ' + C.line + (bg ? ';background:' + bg + ';border-radius:10px' : '') + '"><div style="font-size:8.5px;color:' + C.muted + '">' + esc(name) + '</div>' +
    '<div style="font-size:12.5px;font-weight:900;line-height:1.5">' + value + '</div>' + extraHtml +
    '<div style="font-size:7.5px;color:' + C.faint + ';margin-top:2px">' + esc(hint) + '</div></div>';
  const small = (s: string) => ' <span style="font-size:9.5px;color:' + C.muted + ';font-weight:700">' + s + '</span>';
  const cells = [
    cell('مبيعات الفرع الشهر ده', esc(money(sales)) + (target ? small('من ' + esc(money(target))) : ''),
      target ? 'اتحقق ' + ar(pct, 1) + '٪ من التارجت' : 'مفيش تارجت متسجل للفرع',
      target ? '<div style="margin-top:3px">' + bar(pct, pct >= 100 ? C.teal : pct >= 85 ? C.amber : C.red, 7) + '</div>' : ''),
    cell('تارجت ' + nextLabel, target ? esc(money(target)) : '—', target ? 'يعني ' + money(target / nextDays) + ' في اليوم · ' + ar(nextDays) + ' يوم' : '', '', C.tealSoft),
  ];
  if (me) {
    const peers = (scorecard?.rows || []).filter((r) => r.branch === me.branch);
    const share = (mine: number, all: number) => (all > 0 ? (mine / all) * 100 : 0);
    const peerInvoices = peers.reduce((s, p) => s + num(p.invoices), 0);
    const branchAvg = peerInvoices ? peers.reduce((s, p) => s + num(p.sales_total), 0) / peerInvoices : 0;
    const partBar = (p: number) => '<div style="margin-top:3px">' + bar(p, C.teal, 5) + '</div>';
    const followPct = share(num(me.followups), num(me.branch_followups));
    const reqPct = share(num(me.customer_requests), num(me.branch_requests));
    cells.push(
      cell('مبيعاتك', esc(money(me.sales_total)), ar(num(me.sales_share_pct), 1) + '٪ من الفرع · ' + ar(me.invoices) + ' فاتورة', partBar(num(me.sales_share_pct))),
      cell('متابعاتك', ar(me.followups) + small('من ' + ar(me.branch_followups)), ar(followPct, 1) + '٪ من متابعات الفرع', partBar(followPct)),
      cell('طلبات العملاء', ar(me.customer_requests) + small('من ' + ar(me.branch_requests)), ar(reqPct, 1) + '٪ من طلبات الفرع', partBar(reqPct)),
      cell('متوسط فاتورتك', esc(money(me.avg_invoice)), branchAvg ? 'متوسط الفرع ' + money(branchAvg) : '', partBar(branchAvg ? Math.min(100, (num(me.avg_invoice) / branchAvg) * 100) : 0)),
    );
  }
  return box(h2('فرعك الشهر ده والشهر الجاي', esc(anyRow.branch || '')) +
    '<div style="display:grid;grid-template-columns:' + (me ? '1.45fr 1.15fr 1fr 1fr 1fr 1fr' : '1fr 1fr') + '">' + cells.join('') + '</div>', 'margin-bottom:8px');
}

// ---------- the work rules: what was recorded (page 1) and the rules themselves (page 2) ----------
export type WorkRulesStatement = {
  role: string | null;
  name: string | null;
  rules: WorkRule[];
  incidents: { rule_code: string; status: 'charged' | 'warning' | 'capped' | 'reversed'; applied_amount: number; incident_date: string; doubled: boolean }[];
};

const HANDOVER_CHECKLIST = [
  'التسليم في ميعاده: ٩ ص · ٦ م · ٢ ص، ومحدش يغيّره من نفسه',
  'النقدية تتسجل بتفاصيلها على التطبيق بعد ما تتنفذ على بي كونكت',
  'أجهزة الضغط والسكر والاستنشاق',
  'الريون منظم · الاسكانر والشاحن',
];

function workRulesParts(data: EmployeePayrollStatementV1, rules: WorkRulesStatement | null) {
  if (!rules) return null;
  const group = workRuleGroupOf({ name: rules.name || data.staff.name, role: rules.role, delivery: data.delivery_mode });
  const mine = rulesForGroup(rules.rules, group);
  if (!group || !mine.length) return null;
  const counts = ruleCounts(rules.incidents);
  const byCode = new Map(rules.rules.map((r) => [r.code, r] as const));
  const kindOf = (code: string) => byCode.get(code)?.rule_kind;
  const live = rules.incidents
    .filter((i) => i.status !== 'reversed' && byCode.has(i.rule_code))
    .sort((x, y) => x.incident_date.localeCompare(y.incident_date));
  const charged = (kind: 'penalty' | 'reward') => live.filter((i) => i.status === 'charged' && kindOf(i.rule_code) === kind);
  const total = (kind: 'penalty' | 'reward') => charged(kind).reduce((t, i) => t + num(i.applied_amount), 0);
  const notYet = data.cycle.month_cycle < '2026-12';

  // Page 1: what was recorded this month, beside the leaves.
  let strip = '';
  // Nothing recorded under the rules: the deductions beside it are already listed with their reasons.
  if (!notYet && live.length) {
    const penalties = total('penalty');
    const rewards = total('reward');
    const figure = (name: string, value: string, color: string, bg: string) =>
      '<div style="flex:1;border-radius:10px;background:' + bg + ';padding:4px 8px"><div style="font-size:8px;color:' + color + ';font-weight:700">' + esc(name) + '</div>' +
      '<div style="font-size:13px;font-weight:900;color:' + color + ';white-space:nowrap">' + esc(value) + '</div></div>';
    const day = (d: string) => ar(Number(d.slice(8, 10))) + '/' + ar(Number(d.slice(5, 7)));
    const shown = live.slice(0, 6);
    const lines = shown.map((i) => {
      const reward = kindOf(i.rule_code) === 'reward';
      const color = reward ? C.teal : C.red;
      const amount = i.status === 'warning' ? '<span style="color:' + C.amber + ';font-weight:700">تنبيه</span>'
        : i.status === 'capped' ? '<span style="color:' + C.muted + '">فوق الحد</span>'
        : '<b style="color:' + color + '">' + (reward ? '+' : '−') + esc(money(i.applied_amount)) + '</b>' + (i.doubled ? '<span style="font-size:7.5px;color:' + C.red + '"> ضعف</span>' : '');
      return '<div style="display:flex;gap:6px;align-items:baseline;padding:2px 0;border-bottom:1px dashed ' + C.line + ';font-size:9px">' +
        '<span style="flex:0 0 30px;color:' + C.muted + '">' + esc(day(i.incident_date)) + '</span>' +
        '<span style="flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:' + color + '">' + esc(byCode.get(i.rule_code)?.title || i.rule_code) + '</span>' +
        '<span style="white-space:nowrap">' + amount + '</span></div>';
    }).join('');
    strip = box(h2('الجزاءات والمكافآت', live.length ? ar(live.length) + ' بند' : '') +
      '<div style="display:flex;gap:6px;margin-bottom:5px">' +
        figure('الجزاءات', penalties ? '−' + money(penalties) : money(0), C.red, C.redSoft) +
        figure('المكافآت', rewards ? '+' + money(rewards) : money(0), C.teal, C.tealSoft) +
      '</div>' +
      lines + (live.length > shown.length ? '<div style="font-size:8px;color:' + C.muted + ';margin-top:3px">و' + ar(live.length - shown.length) + ' بند كمان في صفحة القواعد على التطبيق</div>' : ''));
  }

  // Page 2: the rules, as short chips; the ones applied this month in bold with their count.
  const chips = (kind: 'penalty' | 'reward') => {
    const color = kind === 'reward' ? C.teal : C.red;
    const soft = kind === 'reward' ? C.tealSoft : C.redSoft;
    return mine.filter((r) => r.rule_kind === kind).map((r) => {
      const c = counts.get(r.code);
      return '<span style="display:inline-block;margin:0 0 4px 4px;padding:2px 8px;border-radius:999px;font-size:8.5px;line-height:1.6;' +
        (c ? 'background:' + color + ';color:#fff;font-weight:800' : 'background:' + soft + ';color:' + C.ink) + '">' +
        esc(r.title) + ' <b style="' + (c ? '' : 'color:' + color) + '">' + (kind === 'reward' ? '+' : '−') + ar(r.amount) + '</b>' +
        (c ? ' · ' + ar(c.times) + ' مرة' : '') + '</span>';
    }).join('');
  };
  const column = (kind: 'penalty' | 'reward') =>
    '<div style="min-width:0"><div style="font-size:9.5px;font-weight:800;color:' + (kind === 'reward' ? C.teal : C.red) + ';margin-bottom:3px">' + (kind === 'reward' ? 'المكافآت' : 'الجزاءات') + '</div>' + chips(kind) + '</div>';
  const handover = group === 'doctor'
    ? '<div style="margin-top:4px;padding:5px 9px;border-radius:10px;background:' + C.soft + ';font-size:8.5px;line-height:1.7"><b style="color:' + C.tealDark + '">تسليم الشيفت:</b> ' +
      HANDOVER_CHECKLIST.map((t) => esc(t)).join(' · ') + '. أي حاجة ناقصة = خطأ تسليم شيفت.</div>'
    : '';
  const how = '<div style="margin-top:5px;font-size:7.5px;line-height:1.6;color:' + C.muted + '">' + WORK_RULES_APPLICATION.map((l) => esc(l)).join(' · ') + '</div>';
  const intro = notYet ? '<div style="margin-bottom:5px;font-size:9px;color:' + C.amber + ';font-weight:700">القواعد دي بتبدأ من دورة ديسمبر (٢٦/١١ – ٢٥/١٢)، وأول أسبوع تنبيه بس من غير خصم.</div>' : '';
  const book = box(h2('قواعد شغل ' + WORK_RULE_GROUP_LABEL[group], 'اللي اتطبق عليك ملوّن وجنبه عدد المرات') + intro +
    '<div style="display:grid;grid-template-columns:1.35fr 1fr;gap:12px">' + column('penalty') + column('reward') + '</div>' + handover + how, 'margin-bottom:8px');
  return { strip, book };
}

/** Two pages for everyone (owner decision 2026-12-04): the salary and the month; then performance, the branch and the rules. */
export function buildStatementPages(data: EmployeePayrollStatementV1, evaluation: EvaluationApproval, scorecard: Scorecard | null, page2Extra = '', workRules: WorkRulesStatement | null = null, breakdown: IncentiveBreakdown | null = null) {
  const status = data.financial.frozen ? 'نهائي ومعتمد' : data.finalization.ready ? 'جاهز للاعتماد' : 'معاينة';
  const rules = workRulesParts(data, workRules);
  return [
    salaryPage(data, status, 'صفحة ١ من ٢', rules?.strip || '', Boolean(purchaseServiceReport(data, evaluation))),
    incentivePage(data, evaluation, scorecard, page2Extra, status, 'صفحة ٢ من ٢', rules?.book || '', breakdown),
  ];
}

type StatementData = { data: EmployeePayrollStatementV1; evaluation: EvaluationApproval; scorecard: Scorecard | null; workRules?: WorkRulesStatement | null; breakdown?: IncentiveBreakdown | null };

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
  const [data, evaluation, scorecard, workRules, breakdown] = await Promise.all([
    withPayrollRetry(() => getEmployeePayrollStatementV1(staffId, monthCycle)),
    // The statement still prints without the evaluation (none approved yet, or not allowed to read it).
    getEvaluationApproval(staffId, monthCycle).catch(() => null),
    getDoctorScorecard(monthCycle),
    // And without the work rules page when they cannot be read.
    getWorkRulesStatement(staffId, monthCycle).catch(() => null),
    // And with the incentive's amount alone when its items cannot be read.
    getIncentiveBreakdown(staffId, monthCycle).catch(() => null),
  ]);
  return { data, evaluation, scorecard, workRules, breakdown };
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
  const { data, evaluation, scorecard, workRules, breakdown } = options.prefetched ?? (await fetchEmployeePayrollStatementData(staffId, monthCycle));
  if (options.requireFinalized && (data.statement_mode !== 'finalized_snapshot_v2' || data.financial.frozen !== true)) {
    throw new Error('finalized_payroll_statement_not_frozen');
  }
  const renderer = options.renderer ?? (await createStatementRenderer());
  try {
    const pdf = await renderer.render(buildStatementPages(data, evaluation, scorecard, options.page2Extra ? options.page2Extra(data) : '', workRules ?? null, breakdown ?? null));
    return {
      pdf,
      fileName: statementFileName(data.staff.name),
      statement: data,
    };
  } finally {
    if (!options.renderer) renderer.dispose();
  }
}
