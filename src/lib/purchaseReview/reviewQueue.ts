import type { ReviewModel } from './cashReviews';
import type { Disbursement } from './reconciliation';
import type { ComparisonDay } from '../shiftLedgerComparison';
import type { AccountantVault } from '../accountantReport';
import type { CollectionTransfer } from '../collectionSettlement';

type Row = ReviewModel['rows'][number];
export const auditReasons = {
  stale: ['ربط سابق محتاج تأكيد', 'راجع المرجع والفترة قبل اعتماد الربط من جديد.'],
  coverage: ['تغطية الخزنة ناقصة', 'راجع آخر مزامنة قبل مقارنة المبالغ.'],
  closing: ['إقفالات ناقصة', 'راجع الشيفت غير الظاهر قبل حساب الفرق.'],
  repeated: ['احتمال تكرار', 'طابق أرقام الإيصالات والإقفالات قبل اعتبارها مكررة.'],
  estimate: ['تسليم الكاش تقديري', 'طابق المبلغ الفعلي مع إيصال التسليم.'],
  sales: ['فواتير غير متاحة', 'راجع استيراد فواتير البيع وصلاحية الاطلاع عليها.'],
  invoices: ['الفواتير ومبيعات الشيفتات', 'طابق إقفالات الشيفتات بالفواتير والمرتجعات.'],
  drawer: ['صافي الشيفت والتسليم', 'راجع مصروف الدرج وتقسيم المبلغ المسلّم.'],
  cash: ['توريد الكاش', 'طابق الإيصال مع تاريخ التوريد. ممكن التوريد يخص أكثر من يوم.'],
  wallet: ['فودافون كاش', 'طابق حركة المحفظة بمرجع التحويل وأي صرف موثّق.'],
  insta: ['إنستا باي', 'راجع مرجع التحويل وحساب الاستلام وتاريخه.'],
  card: ['تسوية الفيزا', 'طابق تاريخ الإقفال بكشف البنك والعمولة والمرتجعات.'],
  other: ['تحصيل بلا بند مقابل', 'حدّد وسيلة الدفع في المصدر.'],
  check: ['مراجعة مستندات', 'افتح تفاصيل اليوم لمراجعة المصدر.'],
} as const;
type Reason = keyof typeof auditReasons;

// One day per branch, once. Keep all underlying issues in its detail.
// Journal decisions and amounts come directly from indexReviews (in cents).
export function auditQueue(rows: Row[], today: string) {
  const groups = new Map<Reason, Row[]>();
  const waiting: Row[] = [];
  for (const row of rows) {
    const { review, day, status } = row;
    if (review.resolved || status === 'matched') continue;
    const repeated = day.repeated.length || day.equalCash.length;
    if (!review.stale && !repeated && (
      status === 'timing' ||
      (day.date === today && !day.covered && !review.remaining.length) ||
      (status === 'review' && row.issues.length === 1 && row.issues[0].waiting)
    )) {
      waiting.push(row);
      continue;
    }
    let reason: Reason;
    if (review.stale) reason = 'stale';
    else if (!day.covered) reason = 'coverage';
    else if (day.missing.length) reason = 'closing';
    else if (repeated) reason = 'repeated';
    else if (day.trace.rows.some(r => r.s.cash_handover == null)) reason = 'estimate';
    else if (day.invoiceTotal === null) reason = 'sales';
    else reason = review.remaining[0]?.subject.kind ?? (row.card?.overdue || row.card?.unknown ? 'card' : 'check');
    const bucket = groups.get(reason) ?? [];
    bucket.push(row);
    groups.set(reason, bucket);
  }
  const buckets = [...groups].map(([reason, items]) => ({
    reason, items: items.sort((a, b) =>
      (b.review.remaining[0]?.left ?? 0) - (a.review.remaining[0]?.left ?? 0) ||
      b.day.date.localeCompare(a.day.date)),
  }));
  return { buckets, waiting, count: buckets.reduce((sum, b) => sum + b.items.length, 0) };
}

export function supplierIssue(row: Disbursement) {
  if (row.status === 'ignored') return null;
  if (row.status === 'conflict')
    return (row.conflictReason || 'اختلاف بيانات الحركة.') + ' طابق المرجع في المصدرين.';
  if (row.status === 'pending') return 'بند الخزنة لسه مش مربوط بمورد. راجع البند وحساب المورد.';
  if (row.status === 'before') return 'الدفعة سابقة لبداية المتابعة. راجع رصيد أول المدة.';
  if (row.possibleManual) return 'احتمال تكرار مع دفعة يدوية. طابق الإيصالين قبل أي سداد.';
  if (row.outside > 0) return 'جزء من الدفعة خارج الدورات المعروضة. راجع أول المدة أو الدفعات المقدمة.';
  return null;
}

export function transferIssue(t: CollectionTransfer, late: boolean) {
  if (t.confirmed_at) return null;
  if (!t.date || t.days == null || !Number.isFinite(Number(t.days)) || t.days < 0)
    return 'تاريخ التحويل غير مؤكد. راجع التاريخ والإيصال في دواء بيلز.';
  if (late) return 'عدّى أكثر من يوم من غير تأكيد المحاسب. طابق إيصال التحويل مع المستلم.';
  return null;
}

export function shiftIssue(day: ComparisonDay, vault: Pick<AccountantVault, 'opening_date' | 'last_date'> | undefined,
  expected: readonly string[], today: string) {
  const covered = !!vault?.opening_date && !!vault.last_date &&
    day.date >= vault.opening_date && day.date <= vault.last_date;
  const absent = expected.filter(name => !day.shifts.some(s => s.shift_type === name));
  const repeated = expected.filter(name => day.shifts.filter(s => s.shift_type === name).length > 1);
  const estimate = day.shifts.some(s => s.cash_handover == null);
  const reasons: string[] = [];
  if (repeated.length) reasons.push('إقفال بنفس الاسم أكثر من مرة · ' + repeated.join('، '));
  if (day.date !== today || covered) {
    if (!covered) reasons.push('اليوم خارج تغطية الخزنة. راجع تاريخ آخر مزامنة.');
    if (absent.length) reasons.push('إقفال غير ظاهر · ' + absent.join('، '));
    if (estimate) reasons.push('الكاش تقديري. راجع إيصال التسليم الفعلي.');
  }
  const comparable = covered && day.shifts.length > 0 && !absent.length && !repeated.length && !estimate;
  return { covered, comparable, reasons, needsReview: !!reasons.length || (comparable && day.mismatch) };
}
