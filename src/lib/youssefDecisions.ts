import type { Branch } from './youssefConversation';
import type { WorkItem } from './youssefWorkspaceStore';

// Only observations from an eligible, complete projection reach this layer.
// A manager-approved baseline is a comparison aid, never a transactional record.
const indicators = {
  sales7: ['صافي بيع ٧ أيام', 8],
  gap7: ['صافي الشراء ناقص البيع في ٧ أيام', 8],
  overdue: ['المتأخر للموردين', 1],
  expired: ['قيمة المنتهي على الرف', 1],
  near60: ['قيمة المعرّض للانتهاء خلال ٦٠ يوم', 1],
  uncoded: ['نسبة الفواتير من غير كود عميل', 2],
} as const;
export type Metric = keyof typeof indicators;
export type DecisionWatch = { metric: Metric; baseline: number; day: string };
export type Observation = {
  metric: Metric;
  branch: Branch;
  value: number;
  // A valid observation without an alert still measures an earlier decision.
  alert?: { score: number; action: string; evidence: string };
};
export type Proposal = {
  watch: DecisionWatch;
  branch: Branch;
  title: string;
  details: string;
  due: string;
  score: number;
};
export type ResultState = 'better' | 'worse' | 'same' | 'waiting' | 'missing';
export type DecisionResult = {
  id: string;
  title: string;
  branch: Branch;
  state: ResultState;
  message: string;
  detail: string;
};
export type DecisionBoard = {
  proposals: Proposal[];
  results: DecisionResult[];
  unavailable: boolean;
  limited: boolean;
};
const round = (n: number) => Math.round(n * 100) / 100;
const amount = (n: number) => n.toLocaleString('ar-EG', { maximumFractionDigits: 2 });
const fmt = (m: Metric, n: number) => amount(n) + (m === 'uncoded' ? '٪' : ' ج');
const shift = (day: string, delta: number) =>
  new Date(Date.parse(day) + delta * 86400000).toISOString().slice(0, 10);
export function dueFor(w: DecisionWatch) {
  return shift(w.day, indicators[w.metric][1]);
}
const span = (metric: Metric, day: string) =>
  indicators[metric][1] === 8
    ? shift(day, -7) + ' لحد ' + shift(day, -1)
    : metric === 'uncoded'
      ? shift(day, -1)
      : day;
export function baselineText(w: DecisionWatch) {
  return (
    indicators[w.metric][0] + ' · ' + fmt(w.metric, w.baseline) + ' · ' + span(w.metric, w.day)
  );
}
export const labelFor = (state: ResultState) =>
  ({
    better: 'اتحسّن',
    worse: 'اتراجع',
    same: 'ثابت',
    waiting: 'لسه بدري',
    missing: 'مستني بيانات',
  })[state];
const resultPriority: Record<ResultState, number> = {
  worse: 0,
  missing: 1,
  same: 2,
  better: 3,
  waiting: 4,
};

export function tracked(rows: WorkItem[] | null, scope: Branch) {
  return (rows ?? []).filter(
    (t) =>
      t.kind === 'decision' &&
      t.decision_watch &&
      (t.status === 'open' || t.status === 'doing') &&
      (!scope || t.branch === scope)
  );
}
export function decisionBoard(
  day: string,
  scope: Branch,
  observations: Observation[],
  tasks: WorkItem[] | null
): DecisionBoard {
  const open = tracked(tasks, scope);
  const points = observations.filter(
    (p) => (!scope || p.branch === scope) && Number.isFinite(p.value)
  );
  const results = open
    .map((item): DecisionResult => {
      const { id, title, decision_watch: w, due_on: due } = item;
      const branch = item.branch as Branch;
      const result = (state: ResultState, message: string, detail: string): DecisionResult => ({
        id,
        title,
        branch,
        state,
        message,
        detail,
      });
      if (
        !Object.hasOwn(indicators, w.metric) ||
        !Number.isFinite(w.baseline) ||
        w.baseline <= 0 ||
        !/^20\d\d-\d\d-\d\d$/.test(w.day) ||
        !Number.isFinite(Date.parse(w.day)) ||
        due !== dueFor(w)
      )
        return result('missing', 'راجع بيانات القرار.', 'تعذّر تأكيد رقم البداية أو التاريخ.');
      const base = baselineText(w);
      if (day < due) return result('waiting', 'أول قياس يوم ' + due, base);
      const hits = points.filter((o) => o.branch === branch && o.metric === w.metric);
      if (hits.length !== 1)
        return result('missing', 'محتاج قراءة مكتملة لنفس الفرع والمؤشر.', base);
      const after = round(hits[0].value);
      const delta = round(after - w.baseline);
      const state =
        delta === 0 ? 'same' : (w.metric === 'sales7' ? delta > 0 : delta < 0) ? 'better' : 'worse';
      const change =
        delta === 0
          ? 'بدون تغيير'
          : (delta > 0 ? 'زاد ' : 'قل ') +
            amount(Math.abs(delta)) +
            (w.metric === 'uncoded' ? ' نقطة مئوية' : ' ج');
      const next =
        state === 'worse'
          ? 'راجع التنفيذ والأسباب التانية قبل ما تكرر القرار.'
          : state === 'better'
            ? w.metric === 'near60'
              ? 'اتأكد إن القيمة ماقلّتش بسبب انتهاء الصلاحية.'
              : w.metric === 'gap7'
                ? 'راجع حركة البيع وتوفر الأصناف قبل ما تحكم على فرق الشراء.'
                : 'اتأكد إن التحسّن مستمر قبل ما تقفل المتابعة.'
            : 'راجع هل الخطوة اتنفذت فعلًا.';
      return result(
        state,
        indicators[w.metric][0] +
          ' · من ' +
          fmt(w.metric, w.baseline) +
          ' إلى ' +
          fmt(w.metric, after) +
          ' · ' +
          change,
        'قبل القرار من ' +
          span(w.metric, w.day) +
          '\nآخر قراءة من ' +
          span(w.metric, day) +
          '\n' +
          next
      );
    })
    .sort((a, b) => resultPriority[a.state] - resultPriority[b.state]);
  const proposals: Proposal[] = [];
  for (const p of points) {
    const baseline = round(p.value);
    if (
      !p.alert ||
      baseline <= 0 ||
      open.some((t) => t.branch === p.branch && t.decision_watch.metric === p.metric)
    )
      continue;
    const watch = { day, baseline, metric: p.metric };
    const related = points.filter(
      (o) =>
        o.branch === p.branch &&
        o.alert &&
        o.metric !== p.metric &&
        (p.metric === 'expired' || p.metric === 'near60'
          ? ['expired', 'near60'].includes(o.metric)
          : p.metric === 'uncoded'
            ? o.metric === 'sales7'
            : ['sales7', 'gap7', 'overdue'].includes(o.metric))
    );
    const evidence = related
      .map((o) => indicators[o.metric][0] + ' ' + fmt(o.metric, round(o.value)))
      .slice(0, 2);
    const linked = (metric: Metric) => related.some((o) => o.metric === metric);
    const crossCheck =
      p.metric === 'sales7' && linked('gap7')
        ? 'طابق الأصناف المطلوبة اللي مااتباعتش مع أكبر طلبيات الأسبوع.'
        : p.metric === 'gap7' && linked('overdue')
          ? 'حدّد هل موردو الطلبيات الكبيرة هم نفس أصحاب المستحقات المتأخرة.'
          : p.metric === 'overdue' && linked('gap7')
            ? 'افصل فواتير الأسبوع عن الديون الأقدم عند المطابقة.'
            : p.metric === 'uncoded' && linked('sales7')
              ? 'تأكد من تسجيل الكود قبل الحكم على عدد العملاء اللي رجعوا.'
              : p.metric === 'expired' && linked('near60')
                ? 'بعد عزل المنتهي راجع التشغيلات الأقرب في ميعاد المرتجع.'
                : '';
    const details = [
      p.alert.evidence,
      evidence.length
        ? 'ظهر مع ده كمان · ' +
          evidence.join('، ') +
          '. ' +
          (crossCheck || 'راجع الأرقام مع بعض قبل تحديد السبب.')
        : '',
    ]
      .filter(Boolean)
      .join('\n');
    proposals.push({
      watch,
      branch: p.branch,
      details,
      title: p.alert.action,
      due: dueFor(watch),
      score: p.alert.score,
    });
  }
  return {
    proposals: proposals.sort((a, b) => b.score - a.score),
    results,
    unavailable: tasks === null,
    limited: (tasks?.length ?? 0) >= 200,
  };
}

export function decisionsText(board: DecisionBoard, resultsOnly = false) {
  return [
    board.unavailable
      ? 'تعذّر تحميل قراراتك المفتوحة.'
      : board.results.length
        ? 'متابعة القرارات المفتوحة'
        : resultsOnly
          ? 'مفيش قرار مفتوح مربوط بقياس في النطاق ده.'
          : '',
    board.limited ? 'المراجعة لأول ٢٠٠ بند مفتوح.' : '',
    ...board.results.map((r) =>
      [
        labelFor(r.state) + ' · ' + (r.branch || 'الفرعين') + ' · ' + r.title,
        r.message,
        r.detail,
      ].join('\n')
    ),
    board.results.length ? 'التغيير في الرقم لوحده ما يثبتش إن القرار هو السبب.' : '',
    ...(resultsOnly
      ? []
      : board.proposals.map((p) =>
          [
            'اقتراح · ' + (p.branch || 'الفرعين') + ' · ' + p.title,
            p.details,
            baselineText(p.watch),
            'أول قياس ' + p.due,
          ].join('\n')
        )),
  ]
    .filter(Boolean)
    .join('\n');
}
