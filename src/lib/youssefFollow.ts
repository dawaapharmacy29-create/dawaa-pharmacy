import { type AuditMonth, dailyCashAudit } from './purchaseReview/dailyCashAudit';
import { auditQueue, auditReasons, supplierIssue } from './purchaseReview/reviewQueue';
import { describeAuditDay, ledgerDestination } from './purchaseReview/cashAuditPresentation';
import { indexReviews, reviewNames, side, type Review } from './purchaseReview/cashReviews';
import { reconcileSupplierPayments } from './purchaseReview/reconciliation';
import {
  supplierBalances,
  uploadFreshness,
  type PurchaseReviewData,
} from './purchaseReview/ledger';
import { handoverLetGo, shiftDeadline } from './shiftHandoverCoverage';
import { VAULT_BRANCH } from './shiftLedgerComparison';
import { addDays } from './shiftHandoverLedger';
import { getPharmacyCycleRange } from './pharmacy-cycle';
import { cycleProductivity, branchShiftRates } from './evaluations/doctorDecisionIntelligence';
import type { BranchPerformanceWindow } from './evaluations/doctorDecisionDataService';
import type { BranchRosterRow } from './attendance/attendanceBreakdownService';
import type { AccountantReport } from './accountantReport';
import type { PurchaseBranch } from './purchaseReview/ePlusReport';
import { number as n, date } from './youssefMorning';

export const followTabs = { cash: 'الفلوس', vendors: 'الموردين', team: 'أداء الموظفين' } as const;
export type FollowTab = keyof typeof followTabs;
export type WatchLine = {
  id: string;
  title: string;
  facts: string;
  action: string;
  link?: string;
  attention: boolean;
  older?: boolean;
};
export type WatchReport = {
  branch: PurchaseBranch;
  label: string;
  notes: string[];
  totals: [string, string][];
  rows: WatchLine[];
  link: string;
};
const money = (value: number) => n(Math.round(value * 100) / 100) + ' ج';
const cents = (value: number | null) => (value == null ? 'غير متاح' : money(value / 100));
export const watchKey = (tab: FollowTab, branch: string, line: WatchLine) =>
  ['review', 'follow-' + tab, branch, line.id].join(':');
export const week = (day: string) => ({ from: addDays(day, -7), to: addDays(day, -1) });
const period = (day: string) => date(week(day).from) + ' إلى ' + date(week(day).to);

export function moneyReport(
  months: AuditMonth[],
  reviews: Review[] | null,
  branch: PurchaseBranch,
  today: string,
  stale: boolean,
  now = new Date(),
): WatchReport {
  const { from, to } = week(today);
  const code = Object.keys(VAULT_BRANCH).find((k) => VAULT_BRANCH[k] === branch);
  if (!code || !months.length || months.some((m) => !m.report.vaults.some((v) => v.code === code)))
    throw Error('missing vault');
  const [audit] = dailyCashAudit(months, [code]);
  const recent = audit.days.filter((d) => d.date >= from && d.date <= to);
  const flow = ledgerDestination(recent);
  const notes: string[] = [];
  if (stale) notes.push('مزامنة الخزنة متأخرة. راجع التحديث قبل أي استنتاج.');
  if (flow.covered < 7)
    notes.push('الخزنة مغطية ' + n(flow.covered) + ' من ٧ أيام. الإجماليات تخص الأيام المغطاة بس.');
  if (!reviews) notes.push('سجل تسوية الفروق مش متاح. وقفت ترتيب الفروق عشان ما أفتحش بند اتحل.');
  const value = (v: number) => (flow.covered ? cents(v) : 'غير متاح');
  const report: WatchReport = {
    branch,
    label: period(today),
    notes,
    link: '/consolidated-reports',
    rows: [],
    totals: [
      ['توريد المبيعات', value(flow.sales)],
      ['صافي حركة الخزنة', value(flow.net)],
      ['صادر شركات ومخازن', value(flow.suppliers)],
      ['سلف مسجلة', value(flow.advances)],
      ['وارد آخر', value(flow.otherIn)],
      ['صادر آخر', value(flow.otherOut)],
    ],
  };
  if (!reviews) return report;
  const source = audit.days.map((d) => ({
    vault: code,
    row: describeAuditDay(d, stale ? { ...audit, card: null } : audit),
  }));
  const model = indexReviews(
    source,
    reviews.filter((r) => r.vault === code),
  );
  // Never turn an excused/unfinished closing into a shortage or a performance finding.
  const pending = (d: (typeof recent)[number]) =>
    d.missing.some((s) => handoverLetGo(d.date, s) || shiftDeadline(d.date, s) > now);
  const skipped = recent.filter(pending).length;
  if (skipped)
    notes.push(
      'استبعدت ' +
        n(skipped) +
        ' يوم من مقارنة التسليم بسبب شيفتات مستثناة أو لسه ميعاد قفلها ماجاش.',
    );
  const rows = model.rows.filter(
    (r) => r.day.date >= addDays(today, -21) && r.day.date <= to && !pending(r.day),
  );
  const queue = auditQueue(rows, today);
  const reasons = new Map(
    queue.buckets.flatMap((b) => b.items.map((r) => [r.day.date, b.reason] as const)),
  );
  const waiting = new Set(queue.waiting.map((x) => x.day.date));
  const byPriority = rows.sort(
    (a, b) =>
      (b.review.remaining[0]?.left ?? 0) - (a.review.remaining[0]?.left ?? 0) ||
      b.day.date.localeCompare(a.day.date),
  );
  for (const r of byPriority) {
    const d = r.day,
      why = reasons.get(d.date);
    const delay = waiting.has(d.date);
    const matched = r.review.resolved || r.status === 'matched';
    const title = matched
      ? r.review.resolved
        ? 'اتفسّرت الفروق بالسجل'
        : 'مطابق حسابيًا'
      : delay
        ? 'فرق توقيت محتمل'
        : why
          ? auditReasons[why][0]
          : r.main;
    const facts = [
      d.covered ? 'وارد البيع ' + cents(d.incoming) : 'خارج تغطية الخزنة',
      'فواتير ' + cents(d.invoiceTotal) + ' · مبيعات شيفتات ' + cents(d.shiftSales),
      'تسليم ' + cents(d.handover) + ' · مصروف درج ' + cents(d.handover === null ? null : d.drawer),
    ];
    if (d.missing.length) facts.push('إقفال غير ظاهر · ' + d.missing.join('، '));
    if (r.review.stale) facts.push('القيد أو مصدر الفرق اتغيّر أو خارج الفترة. راجع الربط.');
    if (
      !matched &&
      d.covered &&
      !d.missing.length &&
      !r.review.stale &&
      !d.repeated.length &&
      !d.trace.rows.some((x) => x.s.cash_handover == null)
    ) {
      for (const x of r.review.remaining)
        facts.push(
          reviewNames[x.subject.kind] + ' · ' + side(x.subject) + ' · المتبقي ' + cents(x.left),
        );
    }
    report.rows.push({
      id: 'day:' + d.date,
      title: date(d.date) + ' · ' + title,
      attention: !!why && !matched,
      older: d.date < from || matched,
      facts: facts.join('\n'),
      action: matched
        ? ''
        : delay
          ? 'راجع تاريخ الإيداع. الفيزا ممكن تستغرق يومين أو تلاتة بعد الإقفال.'
          : why
            ? auditReasons[why][1]
            : 'راجع تفاصيل اليوم.',
    });
  }
  return report;
}

export function supplierReport(
  data: PurchaseReviewData | null,
  reports: AccountantReport[] | null,
  branch: PurchaseBranch,
  today: string,
  stale: boolean,
): WatchReport {
  const notes: string[] = [],
    rows: WatchLine[] = [];
  const totals: [string, string][] = [];
  const { from, to } = week(today);
  const link = '/purchase-review';
  const report = {
    branch,
    label: 'الحساب حتى ' + date(today) + ' · صرف الخزنة من ' + period(today),
    notes,
    rows,
    totals,
    link,
  };
  if (!data || data.today !== today || !data.lines.some((l) => l.branch === branch))
    throw Error('missing ledger');
  const late = uploadFreshness(data.uploads, today).filter(
    (x) => x.branch === branch && (!x.upload?.last_day || x.upload.last_day < to),
  );
  for (const l of late)
    notes.push(
      'آخر حركة في ملف ' +
        l.store +
        ' · ' +
        (l.upload?.last_day ? date(l.upload.last_day) : 'غير متاحة') +
        '. راجع اكتمال الرفع.',
    );
  const all = supplierBalances(data);
  const balances = all.filter((b) => b.branch === branch);
  const otherBranch = new Map(all.filter((b) => b.branch !== branch).map((b) => [b.code, b]));
  const sum = (metric: 'overdue' | 'dueSoon') =>
    balances.length ? money(balances.reduce((s, b) => s + b[metric], 0)) : 'غير متاح';
  totals.push(['متأخر حسب الدفتر', sum('overdue')], ['مستحق قريبًا', sum('dueSoon')]);
  const payments = new Map<string, number>();
  const supplierLink = (code: string) => link + '?supplier=' + encodeURIComponent(code);
  if (stale) notes.push('مزامنة الخزنة متأخرة. طابق آخر الإيصالات قبل قرار السداد.');
  if (
    !reports?.length ||
    reports.some((m) => !m.vaults.some((v) => VAULT_BRANCH[v.code] === branch))
  )
    notes.push('تعذّرت مطابقة الخزنة. المتاح حساب المشتريات بس.');
  else {
    const vault = reports[0].vaults.find((v) => VAULT_BRANCH[v.code] === branch);
    if (
      !vault?.last_date ||
      !vault.opening_date ||
      vault.opening_date > from ||
      vault.last_date < to
    )
      notes.push(
        'تغطية الخزنة جزئية · آخر حركة ' +
          (vault?.last_date ? date(vault.last_date) : 'غير متاحة') +
          '.',
      );
    const tx = reports.flatMap((m) => m.transactions);
    const movements = reconcileSupplierPayments(data, balances, tx, [branch], {
      from: addDays(today, -21),
      to,
    });
    let linked = 0,
      unlinked = 0;
    for (const row of movements.rows) {
      if (row.status === 'ignored') continue;
      const old = row.tx.date < from;
      if (!old && row.status === 'linked') {
        linked += Math.round(row.tx.amount * 100);
        payments.set(
          row.supplier,
          (payments.get(row.supplier) ?? 0) + Math.round(row.tx.amount * 100),
        );
      }
      if (!old && row.status === 'pending') unlinked += Math.round(row.tx.amount * 100);
      const issue = supplierIssue(row);
      rows.push({
        id: 'tx:' + row.tx.id,
        attention: !!issue,
        older: old,
        title:
          date(row.tx.date) +
          ' · ' +
          (row.name || row.tx.category_name || 'صرف بدون بند') +
          ' · ' +
          money(row.tx.amount),
        facts:
          (row.status === 'linked'
            ? 'مربوط بحساب ' + row.supplier
            : row.status === 'pending'
              ? 'مستني ربط'
              : row.status === 'before'
                ? 'قبل بداية المتابعة'
                : 'اختلاف المصدرين') +
          ' · مرجع ' +
          row.tx.id,
        action: issue || 'طابق الإيصال لو محتاج تراجع تفاصيل التخصيص.',
        link: row.supplier ? supplierLink(row.supplier) : link,
      });
    }
    if (movements.missing.length)
      notes.push(
        n(movements.missing.length) +
          ' حركة ظهرت في المشتريات من غير قيد خزنة مطابق خلال ٢١ يوم. راجع المزامنة.',
      );
    if (vault?.last_date >= from && vault?.opening_date && vault.opening_date <= to)
      totals.push(['صرف مربوط بمورد', cents(linked)], ['صرف مستني ربط', cents(unlinked)]);
  }
  for (const b of balances.sort((a, b) => b.overdue - a.overdue || b.dueSoon - a.dueSoon)) {
    const partial = b.bills.some((x) => x.partial && x.remaining > 0);
    const paid = payments.get(b.code);
    const other = otherBranch.get(b.code);
    const opposite =
      other &&
      b.balance * other.balance < 0 &&
      Math.abs(b.balance) > 0.5 &&
      Math.abs(other.balance) > 0.5;
    rows.push({
      id: 'vendor:' + b.code,
      title: b.name + ' · ' + (b.balance >= 0 ? 'علينا ' : 'لينا ') + money(Math.abs(b.balance)),
      attention: !!opposite || b.overdue > 0 || b.dueSoon > 0 || b.balance < -0.5,
      link: supplierLink(b.code),
      facts: [
        'كود ' + b.code + ' · متأخر ' + money(b.overdue) + ' · قريب ' + money(b.dueSoon),
        b.nextDue ? 'بداية أقرب استحقاق ' + date(b.nextDue) : '',
        paid != null ? 'صرف مربوط بالخزنة خلال الفترة ' + cents(paid) : '',
        opposite
          ? other.branch +
            ' · ' +
            (other.balance < 0 ? 'لينا ' : 'علينا ') +
            money(Math.abs(other.balance)) +
            ' لنفس الكود.'
          : '',
        partial ? 'فيه دورة مش كاملة. راجع رصيد أول المدة.' : '',
      ]
        .filter(Boolean)
        .join('\n'),
      action: opposite
        ? 'راجع الفرع المسجّل في إيصال الدفع قبل أي تسوية. كل حساب مستقل.'
        : b.balance < 0
          ? 'راجع الدفعات المقدّمة والتسويات.'
          : 'طابق كشف المورد وآخر دفعة مع المبالغ المربوطة قبل أي سداد.',
    });
  }
  return report;
}

export function teamReport(
  current: BranchRosterRow[] | null,
  previous: BranchRosterRow[] | null,
  performance: BranchPerformanceWindow | null,
  branch: PurchaseBranch,
  today: string,
): WatchReport {
  const notes: string[] = [],
    rows: WatchLine[] = [],
    totals: [string, string][] = [];
  const start = getPharmacyCycleRange(today).start;
  const last = getPharmacyCycleRange(addDays(start, -1)).start;
  const label = 'الحضور من ' + period(today) + ' · دورة المبيعات من ' + date(start);
  const link = '/attendance-report';
  const roster = (items: BranchRosterRow[] | null) => {
    const index = new Map<string, BranchRosterRow>();
    for (const r of items ?? []) {
      if (
        !r.staff_id ||
        index.has(r.staff_id) ||
        ![
          r.actual_worked_days,
          r.late_days,
          r.total_late_minutes,
          r.absence_review_days,
          r.system_review_days,
          r.needs_review_days,
        ].every((v) => Number.isFinite(v) && v >= 0)
      )
        return null;
      index.set(r.staff_id, r);
    }
    return index.size ? index : null;
  };
  const staff = roster(current),
    prior = roster(previous);
  notes.push(
    'كشف الحضور حسب الفرع المسجّل للموظف. التأخير المعتمد فقط. أيام المراجعة ممكن تتداخل.',
  );
  if (!staff) notes.push('كشف الحضور غير متاح أو ناقص. مفيش حكم على الالتزام.');
  else if (!prior) notes.push('كشف الأسبوع السابق مش متاح للمقارنة.');
  const pending = (r: BranchRosterRow) =>
    !!(r.needs_review_days || r.absence_review_days || r.system_review_days);
  if (staff) {
    const list = [...staff.values()];
    totals.push(
      ['في كشف الحضور', n(staff.size)],
      ['لهم أيام تحت المراجعة', n(list.filter(pending).length)],
      ['لهم تأخير مسجّل', n(list.filter((r) => r.late_days > 0).length)],
    );
  }
  const window =
    performance?.branch === branch && performance.cycles.some((c) => c.start === start)
      ? performance
      : null;
  const doctors = new Map(window?.doctors.map((d) => [d.staffId, d]));
  if (
    !window ||
    !doctors.size ||
    !window.dataAsOf ||
    doctors.size !== window.doctors.length ||
    doctors.has('')
  ) {
    doctors.clear();
    notes.push('تعذر التحقق من بيانات إنتاجية الدكاترة للفرع.');
  } else {
    notes.push(
      'فواتير الفرع لحد ' +
        date(window.dataAsOf) +
        ' · إنتاجية الدكاترة خلال ساعات الشغل في الفرع. الدورة الحالية لسه مفتوحة.',
    );
  }
  if (!staff && !doctors.size) throw Error('missing sources');
  const ids = new Set(staff?.keys());
  for (const d of doctors.values()) {
    if (
      d.cycles.some(
        (c) =>
          c.start === start &&
          (c.sales.invoicesAll > 0 || Object.values(c.shifts).some((s) => s.hours > 0)),
      )
    )
      ids.add(d.staffId);
  }
  const nameFor = (id: string) => staff?.get(id)?.staff_name || doctors.get(id)?.name || 'موظف';
  const names = new Map<string, number>();
  for (const id of ids) names.set(nameFor(id), (names.get(nameFor(id)) ?? 0) + 1);
  let measured = 0;
  for (const id of ids) {
    const r = staff?.get(id),
      before = prior?.get(id),
      doc = doctors.get(id);
    const facts: string[] = [];
    let action = '',
      attention = false;
    if (r) {
      facts.push(
        'أيام عمل ' +
          n(r.actual_worked_days) +
          ' · أيام تأخير ' +
          n(r.late_days) +
          ' · ' +
          n(r.total_late_minutes) +
          ' دقيقة',
      );
      if (pending(r)) {
        facts.push(
          'تحت المراجعة بالأيام · إدارة ' +
            n(r.needs_review_days) +
            ' · غياب ' +
            n(r.absence_review_days) +
            ' · نظام ' +
            n(r.system_review_days),
        );
        action = 'راجع البصمات والجدول والأذونات الأول. الأيام دي لسه مفتوحة.';
        attention = true;
      } else if (r.late_days > 0) {
        attention = true;
        action =
          before && !pending(before) && before.late_days > 0
            ? 'التأخير ظاهر في الأسبوعين. قارن مواعيد الشيفتات وأسباب التأخير مع الموظف.'
            : 'راجع ميعاد بداية الشيفت وأي إذن مسجّل.';
      }
      if (
        before &&
        !pending(before) &&
        !pending(r) &&
        r.actual_worked_days &&
        before.actual_worked_days
      ) {
        facts.push(
          'الأسبوع اللي قبله · أيام عمل ' +
            n(before.actual_worked_days) +
            ' · أيام تأخير ' +
            n(before.late_days) +
            ' · ' +
            n(before.total_late_minutes) +
            ' دقيقة',
        );
      } else facts.push('المقارنة بالأسبوع السابق غير مكتملة.');
    } else facts.push('مش ظاهر في كشف حضور الفرع للفترة دي.');
    if (doc && window) {
      const rates = branchShiftRates(window, id);
      const productivity = (cycle: string, running: boolean) => {
        const c = doc.cycles.find((c) => c.start === cycle);
        if (
          !c?.attendance?.available ||
          c.attendance.pendingReviewDays ||
          Object.values(c.shifts).some((s) => s.pendingDays)
        )
          return 'الحضور ناقص أو تحت المراجعة';
        if (!window.dataAsOf || window.dataAsOf < (running ? week(today).to : addDays(start, -1)))
          return 'الفواتير مش محدثة للفترة';
        const result = cycleProductivity(window, id, c, running, rates);
        if (!result.eligible || result.salesPerHour == null)
          return result.blockedReason || 'البيانات غير كافية';
        if (running) measured++;
        return (
          money(result.salesPerHour) +
          ' في الساعة · ' +
          n(result.placedInvoices) +
          ' فاتورة في ' +
          n(result.hours) +
          ' ساعة'
        );
      };
      facts.push(
        'الدورة الحالية · ' + productivity(start, true),
        'الدورة السابقة · ' + productivity(last, false),
      );
    }
    rows.push({
      id: 'staff:' + id,
      title:
        nameFor(id) +
        (names.get(nameFor(id)) > 1 ? ' · ' + (r?.role || 'موظف') + ' · ' + id.slice(-6) : ''),
      attention,
      facts: facts.join('\n'),
      action:
        action ||
        (doc
          ? 'راجع اختلاف توزيع الشيفتات قبل مقارنة المبيعات.'
          : 'راجع تفاصيل الحضور عند الحاجة.'),
      link: r ? link : '/staff-monthly-evaluation',
    });
  }
  if (doctors.size) totals.push(['دكاترة اكتملت بيانات قياسهم الحالي', n(measured)]);
  return { branch, label, notes, rows, totals, link };
}
