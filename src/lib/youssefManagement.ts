import { normalizeBranchName } from './branch';
import type { ReviewInput, SalesDay } from './youssefFullReview';
import type { MorningData, MorningChoice } from './youssefWorkspaceStore';
import { number as n, short, tooOld } from './youssefMorning';

export const measures = {
  net: 'صافي المبيعات',
  invoices: 'عدد الفواتير',
  average: 'متوسط الفاتورة',
  coding: 'نسبة الفواتير بكود عميل',
} as const;
export type Metric = keyof typeof measures;
type Week = Record<Metric, number> & { end: string };
export type Reference = Week & { branch: string; metric: Metric; until: string };
export type RecordEntry = Pick<
  MorningChoice,
  'id' | 'title' | 'key' | 'details' | 'created_at' | 'stock_day'
> & {
  lines: Omit<MorningChoice['lines'][number], 'current_qty'>[];
  benchmark: Reference | null;
  result: Week | { end: string; stock: Record<string, number> } | null;
  checked_at: string | null;
  lesson: string | null;
};
type Totals = Pick<Week, 'net' | 'invoices'>;
export type ManagementPlan = {
  day: string;
  branch: string;
  now: Totals;
  before: Totals;
  headline: string;
  evidence: string;
  signals: string[];
  metric: Metric;
  proposal: string;
};
const money = (v: number) => n(Math.round(v)) + ' ج';
const impact = (v: number) =>
  Math.abs(v) < 0.005 ? 'من غير تغيير' : (v > 0 ? 'زيادة ' : 'نقص ') + money(Math.abs(v));
const next = (d: string, days: number) =>
  new Date(Date.parse(d) + days * 86400000).toISOString().slice(0, 10);

// Volume at the previous average plus basket at the new count exactly reconciles the change.
export function explainChange(now: Totals, before: Totals) {
  const previous = before.net / before.invoices;
  const volume = (now.invoices - before.invoices) * previous;
  const basket = now.net - before.net - volume;
  return { volume, basket, average: now.net / now.invoices, previous };
}

export function planForBranch(
  input: ReviewInput,
  branch: string,
  now: Totals,
  before: Totals,
  days: SalesDay[],
  coded: { total: number; withCode: number } | undefined,
): ManagementPlan {
  const { volume, basket, average, previous } = explainChange(now, before);
  const delta = now.net - before.net;
  const signals: string[] = [];
  const same = (r: { branch: string }) => normalizeBranchName(r.branch) === branch;
  const pace = input.targets?.find(same)?.pace;
  if (
    pace?.elapsed_days >= 5 &&
    Number.isFinite(pace.required_daily) &&
    pace.projected_percent < 95
  ) {
    signals.push(
      'التوقع ' +
        n(Math.round(pace.projected_percent)) +
        '٪ من التارجت. المطلوب يوميًا ' +
        money(pace.required_daily) +
        ' مقابل ' +
        money(now.net / 7) +
        ' متوسط الأسبوع.',
    );
  }
  const weakCodes = coded?.total > 0 && coded.withCode >= 0 && coded.withCode < coded.total * 0.6;
  if (weakCodes)
    signals.push(
      'امبارح ' +
        n(coded.total - coded.withCode) +
        ' فاتورة من ' +
        n(coded.total) +
        ' من غير كود عميل. ده بيصعّب متابعة الرجوع.',
    );
  const ledger = input.ledger;
  const week = ledger?.week.find(same);
  if (ledger?.behind.some(same))
    signals.push('ملفات المشتريات متأخرة. حدّثها قبل المقارنة بالبيع.');
  else if (week && Number.isFinite(week.net) && week.net > now.net) {
    const late = ledger.balances.filter(same).reduce((sum, x) => sum + x.overdue, 0);
    signals.push(
      'المشتريات أعلى من البيع بـ ' +
        money(week.net - now.net) +
        ' في نفس الأسبوع.' +
        (late > 0 ? ' وفيه ' + money(late) + ' متأخر للموردين في الفرع.' : '') +
        ' راجع الفواتير والمدفوعات قبل أي طلبية. الفرق لوحده ما يحدّدش السيولة.',
    );
  }
  const worst = days
    .slice(0, 7)
    .map((r, i) => ({ date: r.date, loss: days[i + 7].net - r.net }))
    .sort((a, b) => b.loss - a.loss)[0];
  if (delta < 0 && worst.loss > 0)
    signals.unshift(
      'أكبر فرق يوم ' +
        worst.date +
        '، أقل بـ ' +
        money(worst.loss) +
        ' من نفس اليوم الأسبوع اللي قبله. راجع الفواتير الكبيرة والمرتجعات في اليومين.',
    );
  if (delta < 0 && worst.loss > 0) {
    const index = days.findIndex((r) => r.date === worst.date);
    const current = days[index],
      prior = days[index + 7];
    if (Number.isFinite(current.top) && Number.isFinite(prior.top)) {
      const large = prior.top - current.top;
      const rest = worst.loss - large;
      signals.splice(
        1,
        0,
        'أكبر ٥ فواتير في كل يوم · ' +
          money(current.top) +
          ' بدل ' +
          money(prior.top) +
          ' · ' +
          impact(-large) +
          '، وباقي الفواتير ' +
          impact(-rest) +
          '.',
      );
    }
  }
  const metric: Metric =
    delta < 0 ? (basket < volume ? 'average' : 'invoices') : weakCodes ? 'coding' : 'net';
  const proposal =
    metric === 'average'
      ? 'قارن الأصناف والكميات في الفواتير الكبيرة والخصومات بين الأسبوعين، وراجع توافر الأصناف المتكررة قبل تغيير السعر.'
      : metric === 'invoices'
        ? 'حدّد الشيفتات اللي قلّ فيها عدد الفواتير وقارنها بنفس الأيام، ثم راجع الطلبات اللي ما اكتملتش.'
        : metric === 'coding'
          ? 'راجع عيّنة من الفواتير الناقصها كود وسبب عدم ربط العميل قبل متابعة رجوعه.'
          : pace?.elapsed_days >= 5 && pace.projected_percent < 95
            ? 'راجع الفارق عن المطلوب يوميًا وحدّد أضعف أيام الأسبوع.'
            : 'تابع ثبات البيع وراجع أكبر الفروقات بين الأيام قبل تغيير الخطة.';
  return {
    day: input.day,
    branch,
    now,
    before,
    metric,
    proposal,
    signals,
    headline:
      short(branch) +
      ' · ' +
      impact(delta) +
      (delta < 0 ? ' · أكبر أثر من ' + measures[metric] : ''),
    evidence: [
      'الأسبوع المنتهي في ' + next(input.day, -1) + ' مقابل الأسبوع اللي قبله',
      'صافي البيع ' + money(now.net) + ' بدل ' + money(before.net),
      'عدد الفواتير ' +
        n(now.invoices) +
        ' بدل ' +
        n(before.invoices) +
        ' · أثر العدد ' +
        impact(volume),
      'متوسط الفاتورة ' +
        money(average) +
        ' بدل ' +
        money(previous) +
        ' · أثر المتوسط ' +
        impact(basket),
    ].join('\n'),
  };
}

export function stockSignal(plan: ManagementPlan, data: MorningData | null) {
  if (
    !data?.stock_day ||
    tooOld(data.stock_day, plan.day) ||
    ['فرع شكري', 'فرع الشامي'].some((b) => !data.sales_to[b] || data.sales_to[b] < data.stock_day)
  )
    return '';
  const rows = data.rows.filter((r) => r.branch === plan.branch);
  if (!rows.length) return '';
  const first = rows[0];
  return (
    'في قائمة ' +
    short(plan.branch) +
    ' بتاريخ ' +
    data.stock_day +
    ' فيه ' +
    n(rows.length) +
    ' حالة نقص لسه للمراجعة، منها ' +
    first.name +
    ' (كود ' +
    first.code +
    ') اتباع في ' +
    n(first.days) +
    ' أيام من آخر ٣٠ يوم. راجع تاريخ النفاد قبل ربطه بتغيّر البيع.'
  );
}
export function planText(p: ManagementPlan) {
  return [p.headline, p.evidence, ...p.signals, 'اقتراحي · ' + p.proposal].join('\n');
}
export function metricValue(metric: Metric, value: number) {
  return (
    n(Math.round(value * 100) / 100) +
    (metric === 'coding' ? '٪' : metric === 'invoices' ? ' فاتورة' : ' ج')
  );
}
export function comparison(d: RecordEntry, today: string) {
  const b = d.benchmark;
  if (!b) return d.stock_day ? 'متابعة الرصيد' : 'متابعة بملاحظتك';
  if (
    !d.result ||
    !('invoices' in d.result) ||
    d.result.end !== b.until ||
    !Number.isFinite(d.result[b.metric])
  ) {
    if (today <= b.until) return 'مستني نهاية أسبوع القياس يوم ' + b.until;
    if (today > next(b.until, 21)) return 'انتهت مهلة القياس من غير بيانات مكتملة';
    return d.checked_at ? 'البيانات لسه ناقصة · هراجع الرفع تاني' : 'مستني أول قياس مكتمل';
  }
  const change = Math.round((d.result[b.metric] - b[b.metric]) * 100) / 100;
  return (
    measures[b.metric] +
    ' · ' +
    (change === 0
      ? 'ثابت'
      : (change > 0 ? 'زاد ' : 'قل ') +
        (b.metric === 'coding'
          ? n(Math.abs(change)) + ' نقطة مئوية'
          : metricValue(b.metric, Math.abs(change)))) +
    ' · ' +
    metricValue(b.metric, d.result[b.metric]) +
    ' بدل ' +
    metricValue(b.metric, b[b.metric])
  );
}
