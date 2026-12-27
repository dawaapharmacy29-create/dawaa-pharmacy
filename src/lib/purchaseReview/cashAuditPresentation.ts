import type { AccountantTransaction } from '../accountantReport';
import type { dailyCashAudit } from './dailyCashAudit';
import { methodOf } from './reconciliation';
import { addDays } from '../shiftHandoverLedger';

type Branch = ReturnType<typeof dailyCashAudit>[number];
export type CashAuditDay = Branch['days'][number];
export type AuditStatus = 'review' | 'timing' | 'missing' | 'matched';
export const asCents = (n: number | null) => (n === null ? null : Math.round(n * 100));

export function cardEvidence(day: CashAuditDay, branch: Branch) {
  if (!branch.card || !branch.cutoff || !day.covered) return null;
  const allocations = branch.card.allocations.filter((a) => a.shift.shift_date === day.date);
  const matched = allocations.reduce((n, a) => n + a.amount, 0);
  let pending = 0,
    overdue = 0,
    unknown = 0;
  for (const row of day.trace.rows) {
    const value = asCents(row.parts[2]) ?? 0;
    if (value <= 0) continue;
    const left =
      value - allocations.filter((a) => a.shift.id === row.s.id).reduce((n, a) => n + a.amount, 0);
    if (!row.closed || row.closed > branch.cutoff) unknown += left;
    else if (addDays(row.closed, 3) <= branch.cutoff) overdue += left;
    else pending += left;
  }
  return { matched, pending, overdue, unknown, allocations };
}

/** Only describes evidence. Never assigns unreferenced ledger spending to a payment channel. */
export function describeAuditDay(day: CashAuditDay, branch: Branch) {
  const card = cardEvidence(day, branch);
  const issues: {
    title: string;
    detail: string;
    amount: number | null;
    action: string;
    sources?: AccountantTransaction[];
  }[] = [];
  const missing =
    !day.covered ||
    day.missing.length > 0 ||
    day.invoiceTotal === null ||
    day.trace.rows.some((r) => r.s.cash_handover == null);
  if (!day.covered) {
    issues.push({
      title: 'الخزنة لم تغطِّ هذا اليوم',
      detail: 'آخر حركة متاحة أقدم من اليوم أو تغطية المصدر غير معروفة.',
      amount: null,
      action: 'انتظر تحديث دفتر الخزنة؛ لا تعتبر الوارد صفرًا.',
    });
  }
  if (day.missing.length) {
    issues.push({
      title: day.handover === null ? 'لا يوجد تسليم شيفت ظاهر' : 'تسليم شيفت ناقص',
      detail: day.missing.join('، '),
      amount: day.handover === null && day.covered ? day.incoming : null,
      action: 'راجع الإقفالات واستكمل البيانات قبل الحكم على الفرق.',
    });
  }
  if (day.invoiceTotal === null)
    issues.push({
      title: 'المبيعات الفعلية غير متاحة',
      detail: 'لا توجد قيمة مؤكدة من الفواتير لهذا اليوم.',
      amount: null,
      action: 'راجع استيراد الفواتير.',
    });
  if (day.invoiceTotal !== null && day.shiftSales !== null && day.invoiceTotal !== day.shiftSales)
    issues.push({
      title: 'الفواتير تختلف عن مبيعات الشيفتات',
      detail:
        day.invoiceTotal > day.shiftSales
          ? 'الفواتير أعلى من المسجل في الشيفتات.'
          : 'الشيفتات أعلى من الفواتير الفعلية.',
      amount: Math.abs(day.invoiceTotal - day.shiftSales),
      action: 'راجع إقفالات الشيفتات والفواتير والمرتجعات.',
    });
  if (
    day.shiftSales !== null &&
    day.handover !== null &&
    day.shiftSales - day.drawer !== day.handover
  )
    issues.push({
      title: 'تقسيم التسليم لا يساوي صافي الشيفت',
      detail: 'المبيعات بعد خصم مصروف الدرج تختلف عن التسليم.',
      amount: Math.abs(day.shiftSales - day.drawer - day.handover),
      action: 'راجع مبلغ الكاش المسلّم ومصروف الدرج وتقسيم الدفع.',
    });
  if (day.trace.rows.some((r) => r.s.cash_handover == null))
    issues.push({
      title: 'الكاش المسلّم تقديري',
      detail: 'بعض الإقفالات لا تسجل مبلغ التسليم الفعلي.',
      amount: null,
      action: 'أدخل أو راجع مستند التسليم الفعلي.',
    });
  if (day.repeated.length || day.equalCash.length)
    issues.push({
      title: 'تسجيلات تحتاج تحقق من التكرار',
      detail: 'وجود إقفالات متكررة بالاسم أو قيود كاش بنفس القيمة لا يثبت التكرار.',
      amount: null,
      action: 'راجع مراجع الحركات وتاريخ الإقفال.',
    });
  const channelIssues =
    day.covered && day.handover !== null
      ? day.trace.channels.flatMap((x, i) => {
          const gap = i === 4 ? asCents(x.submitted) : asCents(x.gap);
          if (!gap) return [];
          const action =
            i === 2
              ? 'راجع كشف تسوية البنك وتاريخ الإقفال.'
              : i === 0
                ? 'راجع حركة المحفظة، دفعات الموردين والسلف بمراجعها.'
                : i === 1
                  ? 'راجع حساب التحويل وتاريخ الإيداع.'
                  : i === 3 && gap < 0
                    ? 'راجع مصدر الوارد: توريد أيام سابقة أو حركة خارج البيع أو تصنيف آخر.'
                    : i === 3
                      ? 'راجع إيصال التسليم والتوريد والمصروفات المسجلة.'
                      : 'حدد وسيلة التحصيل في المصدر.';
          return [
            {
              i,
              title:
                i === 4
                  ? 'تحصيل «أخرى» بلا بند مقابل'
                  : x.name + ' — ' + (gap > 0 ? 'التسليم أعلى' : 'الوارد أعلى'),
              detail:
                i === 4
                  ? 'لا يوجد بند خزنة مستقل لهذه الوسيلة.'
                  : 'فرق التسجيل في نفس يوم التشغيل.',
              amount: Math.abs(gap),
              action,
              sources: [...x.entries]
                .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))
                .slice(0, 3),
            },
          ];
        })
      : [];
  const onlyVisa =
    !missing &&
    issues.length === 0 &&
    channelIssues.length === 1 &&
    channelIssues[0].i === 2 &&
    (day.trace.channels[2].gap ?? 0) > 0 &&
    !!card &&
    card.overdue === 0 &&
    card.unknown === 0 &&
    card.matched + card.pending >= channelIssues[0].amount;
  issues.push(...channelIssues);
  if (card?.overdue)
    issues.push({
      title: 'فيزا قديمة بلا مقابل في التقدير',
      detail: 'المبلغ المتبقي بعد توزيع احتمالي للتوريدات حسب تاريخ الإقفال، وليس كشف بنك.',
      amount: card.overdue,
      action: 'راجع كشف تسوية البنك والعمولة والمرتجعات.',
    });
  if (card?.unknown)
    issues.push({
      title: 'فيزا بتاريخ إقفال غير مؤكد',
      detail: 'تاريخ الإقفال غير متاح أو خارج تغطية الخزنة.',
      amount: card.unknown,
      action: 'راجع الإقفال ومصدر التحصيل.',
    });
  if (day.trace.rows.some((r) => r.parts[2] !== 0) && !card && day.covered)
    issues.push({
      title: 'لا يوجد تقدير آمن لتسوية الفيزا',
      detail: 'بيانات التسوية أو المرتجعات لا تسمح بتوزيع تقديري.',
      amount: null,
      action: 'راجع كشف البنك.',
    });
  if (card?.pending && !onlyVisa && channelIssues.every((x) => x.i !== 2))
    issues.push({
      title: 'فيزا داخل مهلة التسوية',
      detail: 'وجود وارد في نفس اليوم لا يثبت تسوية هذه الإقفالات.',
      amount: card.pending,
      action: 'طابق مرجع البنك بعد انتهاء المهلة.',
    });
  const status: AuditStatus = missing
    ? 'missing'
    : onlyVisa
      ? 'timing'
      : issues.length
        ? 'review'
        : 'matched';
  const ranked = [...issues].sort((a, b) => (b.amount ?? 0) - (a.amount ?? 0));
  const priority = Math.max(0, Math.abs(day.gap ?? 0), ...issues.map((x) => x.amount ?? 0));
  return {
    day,
    status,
    issues: ranked,
    priority,
    card,
    main: onlyVisa ? 'فرق فيزا — قد يكون توقيت تسوية' : (ranked[0]?.title ?? 'لا فرق حسابي ظاهر'),
  };
}

/** Disjoint treasury movement categories; these are actual ledger recordings, not shift allocations. */
export function ledgerDestination(days: CashAuditDay[]) {
  const counts = { sales: 0, otherIn: 0, suppliers: 0, advances: 0, otherOut: 0 };
  // Keep the gross ledger projection intact. Only actual unpaired outflows
  // belong in the manager's spending breakdown.
  const spending = { suppliers: 0, advances: 0, otherOut: 0 };
  const covered = days.filter((d) => d.covered);
  for (const d of covered) {
    const supplierIds = new Set(d.suppliers.map((t) => t.id));
    const advanceIds = new Set(d.trace.advances.map((t) => t.id));
    for (const t of d.ledger) {
      const value = asCents(t.amount) ?? 0;
      if (t.direction === 'in') counts[methodOf(t) >= 0 ? 'sales' : 'otherIn'] += value;
      else {
        const group = supplierIds.has(t.id)
          ? 'suppliers'
          : advanceIds.has(t.id)
            ? 'advances'
            : 'otherOut';
        counts[group] += value;
        if (!t.is_offset_pair) spending[group] += value;
      }
    }
  }
  return {
    ...counts,
    spending: [
      { name: 'الموردين', amount: spending.suppliers },
      { name: 'السلف', amount: spending.advances },
      { name: 'مصاريف وصادر آخر', amount: spending.otherOut },
    ].sort((a, b) => b.amount - a.amount),
    covered: covered.length,
    net: counts.sales + counts.otherIn - counts.suppliers - counts.advances - counts.otherOut,
  };
}

/** All headline amounts use the same treasury-covered days. Keep missing records out of the verdict. */
export function branchBrief(branch: Branch, month: string, rows: ReviewRow[] = []) {
  const months = branch.monthly.filter((m) => month === 'all' || m.month === month);
  const days = branch.days.filter(
    (d) => d.covered && (month === 'all' || d.date.startsWith(month))
  );
  const flow = ledgerDestination(days);
  const sum = (read: (m: Branch['monthly'][number]) => number | null) =>
    months.reduce((total, m) => total + (read(m) ?? 0), 0);
  const invoiceDays = sum((m) => m.invoiceDays);
  const paired = sum((m) => m.paired);
  const handover = paired ? sum((m) => m.handover) : null;
  const hasEstimate = days.some((d) => d.trace.rows.some((r) => r.s.cash_handover == null));
  const missingDays = days.length - paired;
  const missingShifts = sum((m) => m.missing);
  const cards = rows.flatMap((r) =>
    r.day.branch === branch.branch && r.card && (month === 'all' || r.day.date.startsWith(month))
      ? [r.card]
      : []
  );
  const visa = !cards.length
    ? null
    : cards.reduce(
        (acc, c) => ({
          matched: acc.matched + c.matched,
          pending: acc.pending + c.pending,
          overdue: acc.overdue + c.overdue,
          unknown: acc.unknown + c.unknown,
        }),
        { matched: 0, pending: 0, overdue: 0, unknown: 0 }
      );
  return {
    branch: branch.branch,
    vaultCode: branch.vaultCode,
    through: days.at(-1)?.date,
    visa,
    invoice: invoiceDays ? sum((m) => m.invoice) : null,
    invoicePartial: invoiceDays > 0 && invoiceDays < days.length,
    received: days.length ? flow.sales : null,
    paid: days.length ? flow.suppliers + flow.advances + flow.otherOut : null,
    handover,
    missingDays,
    missingShifts,
    hasEstimate,
    // With an entirely absent day a monthly receipt-minus-handover headline is misleading.
    gap: handover === null || missingDays ? null : handover - flow.sales,
    without: sum((m) => m.unmatchedDayReceipts),
    flow,
  };
}

type ReviewRow = ReturnType<typeof describeAuditDay> & {
  review?: {
    resolved: boolean;
    decision?: { title: string; amount: number | null; action: string };
  };
};
/** Use one comparison per headline. A receipt without a handover is never the size of a loss. */
export function reviewBrief(row: ReviewRow) {
  if (row.review?.decision) return row.review.decision;
  const { day: d } = row;
  if (!d.covered)
    return {
      title: 'الخزنة لسه مش مغطية اليوم ده',
      amount: null,
      action: 'راجع آخر تحديث للخزنة.',
    };
  if (d.gap === null)
    return {
      title: 'مفيش تسليم مسجّل',
      amount: null,
      action: 'راجع إقفالات اليوم قبل مقارنة التوريد.',
    };
  if (d.missing.length || d.trace.rows.some((r) => r.s.cash_handover == null)) {
    return {
      title: d.gap
        ? d.gap > 0
          ? 'التسليم المسجّل أعلى من التوريد'
          : 'التوريد أعلى من التسليم المسجّل'
        : d.missing.length
          ? 'تسليم الشيفتات ناقص'
          : 'الكاش المسلّم تقديري',
      amount: d.gap ? Math.abs(d.gap) : null,
      action: d.missing.length
        ? 'تسليم ناقص. راجع إقفال الشيفت ' + d.missing.join(' و') + '.'
        : 'الكاش تقديري. راجع إيصال التسليم.',
    };
  }
  const gap = d.gap;
  if (gap !== 0) {
    const driver = d.trace.channels
      .map((ch, i) => ({
        i,
        gap: asCents(i === 4 ? ch.submitted : ch.gap) ?? 0,
      }))
      .filter((ch) => Math.sign(ch.gap) === Math.sign(gap))
      .sort((a, b) => Math.abs(b.gap) - Math.abs(a.gap))[0];
    const action = [
      'طابق كشف المحفظة مع دفعات الموردين والسلف.',
      'راجع تحويلات إنستا باي وتاريخ وصولها.',
      gap > 0 && row.card?.pending && !row.card.overdue
        ? 'راجع وصول الفيزا للبنك بعد يومين أو تلاتة.'
        : 'راجع تسوية الفيزا في كشف البنك.',
      d.gap > 0 ? 'راجع إيصال توريد الكاش وتاريخه.' : 'راجع مصدر الكاش وتاريخ الإيصال.',
      'حدّد وسيلة الدفع المسجلة في «أخرى».',
    ];
    return {
      title: d.gap > 0 ? 'التسليم أعلى من التوريد' : 'التوريد أعلى من التسليم',
      amount: Math.abs(d.gap),
      driver: driver
        ? { name: d.trace.channels[driver.i].name, amount: Math.abs(driver.gap) }
        : null,
      action: driver ? action[driver.i] : 'راجع قيود التوريد.',
    };
  }
  const issue = row.issues[0];
  return {
    title: issue?.title ?? 'التسليم والتوريد متساويين',
    amount: issue?.amount ?? null,
    action: issue?.action ?? '',
  };
}

export function byHeadlineAmount(a: ReviewRow, b: ReviewRow) {
  return (
    (reviewBrief(b).amount ?? -1) - (reviewBrief(a).amount ?? -1) ||
    b.day.date.localeCompare(a.day.date)
  );
}
export function priorityDays<T extends ReviewRow>(rows: T[]) {
  return rows
    .filter((r) => !r.review?.resolved && r.status !== 'matched' && r.day.covered)
    .sort(byHeadlineAmount)
    .slice(0, 3);
}
