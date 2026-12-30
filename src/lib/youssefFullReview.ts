import {
  decisionBoard,
  decisionsText,
  type DecisionBoard,
  type Observation,
} from './youssefDecisions';
import { normalizeBranchName } from './branch';
import type { GmReviewItem } from './gmDailyReview';
import type { PackTargetPace } from './doctorCompetitionDesignPack';
import type { GmPurchaseDay } from './purchaseReview/api';
import type { WorkItem } from './youssefWorkspaceStore';
import { branches, type Branch } from './youssefConversation';

// «راجعلي الشغل»: بيقرا كل الأقسام مرة واحدة ويرتب اللي محتاج تدخل. حساب بقواعد ثابتة، من غير ذكاء خارجي ومن غير أي تسجيل.
export type ReviewSection =
  | 'sales'
  | 'target'
  | 'customers'
  | 'purchases'
  | 'suppliers'
  | 'stock'
  | 'staff'
  | 'delivery'
  | 'stories'
  | 'office';
export const sectionNames: Record<ReviewSection, string> = {
  sales: 'المبيعات',
  target: 'التارجت',
  customers: 'العملاء',
  purchases: 'المشتريات',
  suppliers: 'حساب الموردين',
  stock: 'المخزون والصلاحية',
  staff: 'الموظفين والشيفتات',
  delivery: 'الدليفري',
  stories: 'الاستوريز',
  office: 'قراراتك ومهامك',
};
export type Finding = {
  section: ReviewSection;
  /** الأعلى الأول. الدرجات ثابتة في الكود عشان الترتيب يتفسّر ويتراجع. */
  score: number;
  title: string;
  detail: string;
  branch: Branch;
  /** سؤال ليوسف بيفتح التفاصيل. */
  ask?: string;
  href?: string;
  /** صياغة المهمة لو المالك ضغط «اعملها مهمة». */
  todo: string;
};
export type SectionLine = {
  section: ReviewSection;
  state: 'ok' | 'watch' | 'missing';
  text: string;
};
export type FullReview = {
  day: string;
  branch: Branch;
  findings: Finding[];
  sections: SectionLine[];
  decisions: DecisionBoard;
};

export type SalesDay = { date: string; branch: string; net: number; invoices: number };
/** null = القراءة فشلت أو مش متاحة. عمرها ما بتتحسب صفر. */
export type ReviewInput = {
  day: string;
  /** الساعة في القاهرة، عشان مانقولش «الاستوري مانزلتش» الصبح بدري. */
  hour: number;
  branch: Branch;
  items: GmReviewItem[] | null;
  sales: SalesDay[] | null;
  uploads: { branch: string; complete: boolean }[] | null;
  targets: { branch: string; pace: PackTargetPace }[] | null;
  customers: { stopped: number | null; threatened: number | null } | null;
  purchaseDay: GmPurchaseDay | null;
  ledger: {
    balances: { name: string; branch: string; overdue: number; dueSoon: number; balance: number }[];
    behind: { store: string; branch: string; last: string | null }[];
    week: { branch: string; net: number }[];
  } | null;
  stock: {
    day: string;
    expired: number;
    expiredRows: number;
    soonRisk: number;
    soonRows: number;
    dead: number;
    top: string[];
    totalsVerified?: boolean;
  } | null;
  extraStock?: { scope: Branch; stock: ReviewInput['stock'] }[];
  tasks: WorkItem[] | null;
};

const n = (v: number, digits = 0) =>
  Number.isFinite(v) ? v.toLocaleString('ar-EG', { maximumFractionDigits: digits }) : 'غير متاح';
const egp = (v: number) => n(v) + ' ج';
const short = (b: string) => b.replace(/^فرع\s*/, '');
export const addDays = (iso: string, days: number) =>
  new Date(Date.parse(iso) + days * 86400000).toISOString().slice(0, 10);
type Row = Record<string, unknown>;
const rowsOf = (v: unknown) => (Array.isArray(v) ? (v as Row[]) : []);
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const sum = <T>(list: T[], f: (x: T) => number) => list.reduce((t, x) => t + f(x), 0);

/** ليه البيع نزل: عدد الفواتير ولا متوسطها. */
function because(
  now: { net: number; invoices: number },
  before: { net: number; invoices: number }
) {
  if (!now.invoices || !before.invoices) return '';
  const count = now.invoices / before.invoices - 1;
  const average = now.net / now.invoices / (before.net / before.invoices) - 1;
  if (count >= 0 && average >= 0) return '';
  return average < count
    ? 'السبب الأكبر متوسط الفاتورة: ' +
        egp(now.net / now.invoices) +
        ' بدل ' +
        egp(before.net / before.invoices)
    : 'السبب الأكبر عدد الفواتير: ' + n(now.invoices, 1) + ' بدل ' + n(before.invoices, 1);
}

export function buildFullReview(input: ReviewInput): FullReview {
  const findings: Finding[] = [];
  const observations: Observation[] = [];
  const weekly = new Map<string, number>();
  const sections: SectionLine[] = [];
  const scope: string[] = input.branch ? [input.branch] : [...branches];
  const inScope = (b: unknown) => scope.includes(normalizeBranchName(b));
  const only = (b: string) => branches.find((x) => x === b) ?? null;
  const flag = (f: Omit<Finding, 'branch'> & { branch?: string | null }) =>
    findings.push({ ...f, branch: f.branch ? only(normalizeBranchName(f.branch)) : input.branch });
  /** حالة القسم بتطلع من ملاحظاته، عشان السطر والملاحظة ما يختلفوش. */
  const line = (section: ReviewSection, text: string, /** اتقرا جزء بس */ missing = false) =>
    sections.push({
      section,
      text,
      state: findings.some((f) => f.section === section) ? 'watch' : missing ? 'missing' : 'ok',
    });
  const unread = (section: ReviewSection) => line(section, 'ماقدرتش أقرا البيانات دلوقتي', true);
  const item = (key: GmReviewItem['key']) => input.items?.find((i) => i.key === key) ?? null;
  const scoped = (list: unknown) => rowsOf(list).filter((r) => inScope(r.branch));
  const yesterday = addDays(input.day, -1);
  // نفس المشكلة في الفرعين بتتجمع في ملاحظة واحدة، عشان أول ٥ مايتكرروش.
  const shared = (list: Row[]) => (list.length === 1 ? String(list[0].branch) : null);
  const place = (list: Row[]) =>
    list.length === 1 ? short(normalizeBranchName(list[0].branch)) : 'الفرعين';
  const perBranch = (list: Row[], key: string) =>
    list.map((r) => short(normalizeBranchName(r.branch)) + ' ' + n(num(r[key]))).join(' · ');

  // المبيعات: آخر ٧ أيام كاملة قصاد الـ ٧ اللي قبلهم، وآخر يوم قصاد متوسط الأسبوعين.
  if (!input.sales) unread('sales');
  else {
    const said: string[] = [];
    let judged = 0;
    for (const branch of scope) {
      const uploaded = input.uploads?.find((u) => normalizeBranchName(u.branch) === branch);
      if (uploaded && !uploaded.complete)
        flag({
          section: 'sales',
          score: 78,
          branch,
          title: 'فواتير امبارح ناقصة في ' + short(branch),
          detail: 'ملف المبيعات لسه مش مرفوع كامل، فأي حكم على مبيعات امبارح هيبقى غلط.',
          ask: 'مبيعات ' + short(branch) + ' امبارح',
          todo: 'رفع ملف مبيعات يوم ' + yesterday + ' كامل لـ' + branch,
        });
      const end = uploaded?.complete === false ? addDays(yesterday, -1) : yesterday;
      const at = (day: string) =>
        input.sales.find(
          (r) =>
            r.date === day &&
            normalizeBranchName(r.branch) === branch &&
            Number.isFinite(r.net) &&
            Number.isFinite(r.invoices)
        );
      const window = (from: number) => {
        const list = Array.from({ length: 7 }, (_, i) => at(addDays(end, -from - i)));
        return list.every((r) => r && r.invoices > 0)
          ? { net: sum(list, (r) => r.net), invoices: sum(list, (r) => r.invoices) }
          : null;
      };
      const [now, before] = [window(0), window(7)];
      const complete =
        uploaded?.complete === true &&
        now &&
        Number.isFinite(now.net) &&
        now.net > 0 &&
        input.sales.filter(
          (r) =>
            normalizeBranchName(r.branch) === branch &&
            r.date <= yesterday &&
            r.date > addDays(yesterday, -7)
        ).length === 7;
      if (complete) {
        weekly.set(branch, now.net);
        const drop =
          before?.net > 0 &&
          Number.isFinite(before.net) &&
          now.net / before.net <= 0.9 &&
          input.sales.filter(
            (r) =>
              normalizeBranchName(r.branch) === branch &&
              r.date <= addDays(yesterday, -7) &&
              r.date > addDays(yesterday, -14)
          ).length === 7;
        const fewer =
          drop &&
          now.invoices / before.invoices < now.net / now.invoices / (before.net / before.invoices);
        const target = input.targets?.find((t) => normalizeBranchName(t.branch) === branch)?.pace;
        const pace =
          target?.through === yesterday &&
          target.elapsed_days >= 5 &&
          target.projected_percent < 95 &&
          target.required_daily > 0
            ? 'وفي الدورة الحالية محتاج ' + egp(target.required_daily) + ' في اليوم للتارجت.'
            : '';
        observations.push({
          metric: 'sales7',
          branch: only(branch),
          value: now.net,
          alert: drop
            ? {
                score: now.net / before.net <= 0.8 ? 86 : 76,
                action: fewer
                  ? 'راجع الطلبات اللي ماكملتش وحدد إيه اللي منع إتمام البيع.'
                  : 'قارن الأصناف الناقصة ومزيج البيع في الفواتير الأقل قيمة.',
                evidence: [
                  'صافي الأسبوع ' + egp(now.net) + ' مقابل ' + egp(before.net) + ' الأسبوع السابق.',
                  because(now, before),
                  pace,
                ]
                  .filter(Boolean)
                  .join(' '),
              }
            : undefined,
        });
      }
      if (!now || !before || before.net <= 0) {
        said.push(short(branch) + ': أيام ناقصة، مش هقارن');
        continue;
      }
      judged++;
      const change = now.net / before.net - 1;
      said.push(
        short(branch) +
          ' ' +
          egp(now.net) +
          ' (' +
          (change >= 0 ? 'أعلى' : 'أقل') +
          ' ' +
          n(Math.abs(change) * 100) +
          '٪)'
      );
      const last = at(end);
      const usual = {
        net: (now.net - last.net + before.net) / 13,
        invoices: (now.invoices - last.invoices + before.invoices) / 13,
      };
      const dip = last.net / usual.net - 1;
      if (change <= -0.1)
        flag({
          section: 'sales',
          score: change <= -0.2 ? 86 : 76,
          branch,
          title: 'مبيعات ' + short(branch) + ' نزلت ' + n(-change * 100) + '٪ في آخر ٧ أيام',
          detail: [
            egp(now.net) + ' بدل ' + egp(before.net) + ' في الـ ٧ أيام اللي قبلها',
            because(now, before),
          ]
            .filter(Boolean)
            .join('. '),
          ask: 'مبيعات ' + short(branch) + ' آخر 7 أيام',
          todo: 'مراجعة سبب نزول مبيعات ' + branch,
        });
      else if (dip <= -0.3)
        flag({
          section: 'sales',
          score: dip <= -0.4 ? 79 : 70,
          branch,
          title:
            (end === yesterday ? 'امبارح' : 'يوم ' + end) +
            ' كان ضعيف في ' +
            short(branch) +
            ' (أقل ' +
            n(-dip * 100) +
            '٪ من العادي)',
          detail: [
            egp(last.net) + ' والعادي حوالي ' + egp(usual.net),
            because(last, usual),
            'الأسبوع كله مش نازل',
          ]
            .filter(Boolean)
            .join('. '),
          ask: 'مبيعات ' + short(branch) + (end === yesterday ? ' امبارح' : ' آخر 7 أيام'),
          todo: 'مراجعة سبب ضعف مبيعات ' + branch + ' يوم ' + end,
        });
    }
    line(
      'sales',
      'آخر ٧ أيام: ' + said.join(' · ') + (input.uploads ? '' : ' · ماتأكدتش إن ملف امبارح كامل'),
      judged < scope.length || !input.uploads
    );
  }

  // التارجت: أول ٥ أيام في الدورة بدري على الحكم.
  const paces = input.targets?.filter((t) => inScope(t.branch)) ?? [];
  if (!input.targets) unread('target');
  else if (!paces.length) line('target', 'مفيش تارجت أو أيام مكتملة للدورة دي', true);
  else {
    const early = paces.some((t) => t.pace.elapsed_days < 5);
    for (const { branch, pace } of paces)
      if (pace.elapsed_days >= 5 && pace.projected_percent < 95)
        flag({
          section: 'target',
          score: pace.projected_percent < 85 ? 82 : 68,
          branch,
          title: short(branch) + ' ماشي على ' + n(pace.projected_percent) + '٪ من التارجت',
          detail:
            'محتاج ' +
            egp(pace.required_daily) +
            ' في اليوم عشان يقفله. باقي ' +
            n(pace.remaining_days) +
            ' يوم.',
          ask: 'تارجت ' + short(branch),
          todo: 'خطة لتحقيق تارجت ' + branch,
        });
    line(
      'target',
      paces.map((t) => short(t.branch) + ' محقق ' + n(t.pace.achieved_percent) + '٪').join(' · ') +
        (early ? ' · لسه بدري على التوقع' : ''),
      paces.length < scope.length
    );
  }

  // العملاء
  const coded = scoped((item('customers')?.detail as Row)?.branches).filter(
    (r) => num(r.invoices_yesterday) > 0
  );
  for (const r of coded) {
    const share = num(r.coded_invoices_yesterday) / num(r.invoices_yesterday);
    const branch = only(normalizeBranchName(r.branch));
    if (
      branch &&
      r.coded_invoices_yesterday != null &&
      Number.isInteger(Number(r.coded_invoices_yesterday)) &&
      Number.isInteger(Number(r.invoices_yesterday)) &&
      share >= 0 &&
      share <= 1 &&
      input.uploads?.some((u) => normalizeBranchName(u.branch) === branch && u.complete === true)
    )
      observations.push({
        metric: 'uncoded',
        branch,
        value: (1 - share) * 100,
        alert:
          share < 0.6
            ? {
                score: 44,
                action: 'راجع مع فريق الكاشير سبب نقص أكواد العملاء وسهّل تسجيلها.',
                evidence:
                  n(num(r.invoices_yesterday) - num(r.coded_invoices_yesterday)) +
                  ' من ' +
                  n(num(r.invoices_yesterday)) +
                  ' فاتورة امبارح من غير كود عميل.',
              }
            : undefined,
      });
    if (
      share < 0.6 &&
      r.coded_invoices_yesterday != null &&
      Number.isInteger(Number(r.coded_invoices_yesterday)) &&
      share >= 0
    )
      flag({
        section: 'customers',
        score: 44,
        branch: String(r.branch),
        title:
          n((1 - share) * 100) +
          '٪ من فواتير ' +
          short(normalizeBranchName(r.branch)) +
          ' امبارح من غير كود عميل',
        detail:
          n(num(r.invoices_yesterday) - num(r.coded_invoices_yesterday)) +
          ' فاتورة من ' +
          n(num(r.invoices_yesterday)) +
          '. العملاء دول مش هيدخلوا في المتابعة.',
        ask: 'عملاء ' + short(normalizeBranchName(r.branch)) + ' امبارح',
        todo: 'تنبيه الفريق يسجل كود العميل على الفاتورة في ' + normalizeBranchName(r.branch),
      });
  }
  const cards = input.customers;
  if (!coded.length && cards?.stopped == null) unread('customers');
  else
    line(
      'customers',
      [
        ...coded.map(
          (r) =>
            short(normalizeBranchName(r.branch)) +
            ' ' +
            n(num(r.buyers_yesterday)) +
            ' عميل امبارح، ' +
            n(num(r.new_yesterday)) +
            ' جديد'
        ),
        cards?.threatened != null ? n(cards.threatened) + ' مهدد بالتوقف في الفرعين' : '',
      ]
        .filter(Boolean)
        .join(' · '),
      coded.length < scope.length
    );

  // المشتريات
  const bought =
    input.purchaseDay?.day === yesterday
      ? input.purchaseDay.branches.filter(
          (b) => inScope(b.branch) && (b.last_upload || b.invoices > 0)
        )
      : [];
  for (const b of bought) {
    if (b.problem > 0)
      flag({
        section: 'purchases',
        score: 67,
        branch: b.branch,
        title: n(b.problem) + ' فاتورة شراء فيها مشكلة في ' + short(b.branch),
        detail:
          b.problems
            .slice(0, 3)
            .map((p) => p.supplier + ' (' + egp(p.net) + '): ' + p.problems.join('، '))
            .join('\n') || 'راجع التفاصيل.',
        ask: 'راجعلي مشاكل مشتريات ' + short(b.branch) + ' امبارح',
        todo: 'حل مشاكل فواتير شراء ' + b.branch + ' ليوم ' + yesterday,
      });
    if (b.pending > 0)
      flag({
        section: 'purchases',
        score: 46,
        branch: b.branch,
        title: n(b.pending) + ' فاتورة شراء امبارح ماتراجعتش في ' + short(b.branch),
        detail: 'من ' + n(b.invoices) + ' فاتورة صافيها ' + egp(b.net) + '.',
        ask: 'راجعلي مشاكل مشتريات ' + short(b.branch) + ' امبارح',
        todo: 'مراجعة فواتير شراء ' + b.branch + ' ليوم ' + yesterday,
      });
  }
  const behind = input.ledger?.behind.filter((s) => inScope(s.branch)) ?? [];
  if (behind.length)
    flag({
      section: 'purchases',
      score: 56,
      title: 'ملفات المشتريات مش محدّثة',
      detail: behind.map((s) => s.store + ': آخر يوم ' + (s.last || 'غير متاح')).join('\n'),
      href: '/purchase-review',
      todo: 'رفع ملفات المشتريات الناقصة',
    });
  // شراء أكتر من البيع في نفس الأيام معناه فلوس بتتحول لبضاعة. مانقولهاش لو الملفات ناقصة.
  if (input.ledger && input.sales)
    for (const branch of scope) {
      if (behind.some((s) => normalizeBranchName(s.branch) === branch)) continue;
      const sold = weekly.get(branch);
      const buys = input.ledger.week.filter((w) => normalizeBranchName(w.branch) === branch);
      if (!sold || buys.length !== 1 || !Number.isFinite(buys[0].net)) continue;
      const spent = buys[0].net;
      observations.push({
        metric: 'gap7',
        branch: only(branch),
        value: spent - sold,
        alert:
          spent > sold
            ? {
                score: 64,
                action: 'راجع أكبر طلبيات الأسبوع مع الرصيد وحركة كل صنف قبل إعادة الطلب.',
                evidence:
                  'الشراء ' +
                  egp(spent) +
                  ' والبيع ' +
                  egp(sold) +
                  ' في نفس الـ٧ أيام. الفرق بين الفواتير مش عجز نقدي.',
              }
            : undefined,
      });
      if (spent > sold)
        flag({
          section: 'purchases',
          score: 64,
          branch,
          title: short(branch) + ' اشترى أكتر ما باع في آخر ٧ أيام',
          detail:
            'شراء ' +
            egp(spent) +
            ' قصاد بيع ' +
            egp(sold) +
            '. راجع أكبر الموردين قبل أي طلبية جديدة.',
          ask: 'أكبر الموردين ' + short(branch) + ' آخر 7 أيام',
          todo: 'مراجعة زيادة مشتريات ' + branch,
        });
    }
  if (!input.purchaseDay && !input.ledger) unread('purchases');
  else {
    const week = input.ledger?.week.filter((w) => inScope(w.branch)) ?? [];
    line(
      'purchases',
      [
        bought.length
          ? 'امبارح ' +
            n(sum(bought, (b) => b.invoices)) +
            ' فاتورة بـ ' +
            egp(sum(bought, (b) => b.net))
          : 'فواتير امبارح مش متاحة',
        week.length ? 'آخر ٧ أيام ' + egp(sum(week, (w) => w.net)) : '',
      ]
        .filter(Boolean)
        .join(' · '),
      bought.length < scope.length || !input.ledger
    );
  }

  // الموردين
  if (!input.ledger) unread('suppliers');
  else {
    const accounts = input.ledger.balances.filter((b) => inScope(b.branch));
    for (const branch of scope) {
      const scopedAccounts = accounts.filter((a) => normalizeBranchName(a.branch) === branch);
      if (
        !scopedAccounts.length ||
        scopedAccounts.some((a) => !Number.isFinite(a.overdue) || a.overdue < 0) ||
        behind.some((s) => normalizeBranchName(s.branch) === branch)
      )
        continue;
      const owed = sum(scopedAccounts, (a) => a.overdue);
      observations.push({
        metric: 'overdue',
        branch: only(branch),
        value: owed,
        alert:
          owed > 0
            ? {
                score: 84,
                action: 'طابق أقدم مستحقات الموردين مع آخر دفعات ومرتجعات قبل السداد.',
                evidence:
                  egp(owed) +
                  ' متأخر في حسابات ' +
                  n(scopedAccounts.filter((a) => a.overdue > 0).length) +
                  ' مورد. راجع القيود قبل تأكيد المتبقي.',
              }
            : undefined,
      });
    }
    const late = accounts.filter((a) => a.overdue > 0).sort((a, b) => b.overdue - a.overdue);
    const overdue = sum(late, (a) => a.overdue);
    const soon = sum(accounts, (a) => a.dueSoon);
    if (overdue > 0)
      flag({
        section: 'suppliers',
        score: 84,
        title: 'متأخر علينا ' + egp(overdue) + ' للموردين',
        detail:
          late
            .slice(0, 3)
            .map((a) => a.name + ' (' + short(a.branch) + '): ' + egp(a.overdue))
            .join('\n') + '\nراجع آخر المدفوعات قبل السداد.',
        ask: 'علينا كام للموردين؟',
        todo: 'مراجعة المستحق المتأخر للموردين',
      });
    line(
      'suppliers',
      accounts.length
        ? 'علينا ' +
            egp(sum(accounts, (a) => Math.max(a.balance, 0))) +
            ' · مستحق خلال أسبوع ' +
            egp(soon)
        : 'مفيش حسابات موردين متاحة',
      !accounts.length
    );
  }

  // المخزون
  for (const { scope: branch, stock } of input.extraStock ?? []) {
    if (stock?.totalsVerified && stock.day === input.day) {
      if (stock.expired >= 0)
        observations.push({ branch, metric: 'expired', value: stock.expired });
      if (stock.soonRisk >= 0)
        observations.push({ branch, metric: 'near60', value: stock.soonRisk });
    }
  }
  const s = input.stock;
  if (!s) unread('stock');
  else {
    if (s.day === input.day && s.totalsVerified) {
      if (s.expired >= 0)
        observations.push({
          metric: 'expired',
          branch: input.branch,
          value: s.expired,
          alert:
            s.expired > 0
              ? {
                  score: 90,
                  action: 'راجع سحب المنتهي فورًا وطابق التشغيلة مع مخزن الإكسبير.',
                  evidence: 'قيمة المنتهي على الرف ' + egp(s.expired) + ' حسب ملف النهارده.',
                }
              : undefined,
        });
      if (s.soonRisk >= 0)
        observations.push({
          metric: 'near60',
          branch: input.branch,
          value: s.soonRisk,
          alert:
            s.soonRisk > 0
              ? {
                  score: 58,
                  action: 'ابدأ بأعلى تشغيلات معرضة للخسارة وراجع مواعيد مرتجع المورد.',
                  evidence:
                    egp(s.soonRisk) +
                    ' معرضة للانتهاء خلال شهرين. راجع انتقال أي تشغيلة للمنتهي قبل اعتبار التراجع تحسّن.',
                }
              : undefined,
        });
    }
    if (s.expired > 0)
      flag({
        section: 'stock',
        score: 90,
        title: 'أدوية منتهية لسه على الرف بـ ' + egp(s.expired),
        detail: (s.expiredRows ? n(s.expiredRows) + ' تشغيلة. ' : '') + 'لازم تتسحب النهارده.',
        href: '/stock-liberation',
        todo: 'سحب الأصناف المنتهية من الرف لمخزن الإكسبير',
      });
    if (s.soonRisk > 0)
      flag({
        section: 'stock',
        score: 58,
        title: egp(s.soonRisk) + ' هتنتهي خلال شهرين قبل ما تتباع',
        detail: n(s.soonRows) + ' تشغيلة. الأهم:\n' + s.top.join('\n'),
        ask: 'الاكسبير' + (input.branch ? ' ' + short(input.branch) : ''),
        todo: 'تصريف أو إرجاع الأصناف اللي بتنتهي خلال شهرين',
      });
    if (s.day && s.day < input.day)
      flag({
        section: 'stock',
        score: 48,
        title: 'ملف الأرصدة قديم',
        detail: 'آخر ملف يوم ' + s.day + '، فأرقام المخزون والنواقص مش بتاعة النهارده.',
        href: '/inventory-stock',
        todo: 'رفع ملف الأرصدة النهارده',
      });
    line('stock', 'رواكد ' + egp(s.dead) + ' · آخر ملف ' + (s.day || 'غير متاح'));
  }

  // الموظفين والشيفتات
  const attendance = item('attendance');
  const shifts = item('shifts');
  if (!attendance && !shifts) unread('staff');
  else {
    const people = scoped(attendance?.detail);
    const review = people.filter((r) => num(r.pending) + num(r.missing) > 0);
    if (review.length)
      flag({
        section: 'staff',
        score: 54,
        branch: shared(review),
        title: 'حضور امبارح محتاج مراجعة',
        detail: review
          .map(
            (r) =>
              short(normalizeBranchName(r.branch)) +
              ': ' +
              [
                num(r.missing) && n(num(r.missing)) + ' بصمة ناقصة',
                num(r.pending) && n(num(r.pending)) + ' مستني مراجعة',
              ]
                .filter(Boolean)
                .join(' · ')
          )
          .join('\n'),
        ask: 'حضور ' + place(review) + ' امبارح',
        href: '/attendance-report?tab=daily',
        todo: 'مراجعة بصمات يوم ' + yesterday,
      });
    for (const r of scoped((shifts?.detail as Row)?.branches)) {
      const open = rowsOf(r.missing);
      if (open.length)
        flag({
          section: 'staff',
          score: 62,
          branch: String(r.branch),
          title: n(open.length) + ' شيفت ماتقفلش في ' + short(normalizeBranchName(r.branch)),
          detail: open
            .slice(0, 4)
            .map((m) => String(m.day) + ' ' + String(m.shift))
            .join(' · '),
          href: '/shift-handovers',
          todo: 'تقفيل تسليم الشيفتات الناقصة في ' + normalizeBranchName(r.branch),
        });
    }
    line(
      'staff',
      people.length
        ? 'امبارح: ' +
            people
              .map((r) => short(normalizeBranchName(r.branch)) + ' ' + n(num(r.late)) + ' متأخر')
              .join(' · ')
        : 'سجل حضور امبارح مش متاح',
      people.length < scope.length || !shifts
    );
  }

  // الدليفري
  const delivery = item('delivery');
  const riders = scoped((delivery?.detail as Row)?.branches);
  if (!riders.length) unread('delivery');
  else {
    const stuck = riders.filter((r) => num(r.stuck) > 0);
    if (stuck.length)
      flag({
        section: 'delivery',
        score: 80,
        branch: shared(stuck),
        title: n(sum(stuck, (r) => num(r.stuck))) + ' أوردر دليفري متعلق من قبل النهارده',
        detail: perBranch(stuck, 'stuck') + '. لسه «متسجل» ومتقفلش. اتأكد وصل للعميل ولا لأ.',
        ask: 'الدليفري ' + place(stuck) + ' امبارح',
        todo: 'مراجعة أوردرات الدليفري المتعلقة',
      });
    const errands = riders.filter((r) => num(r.pending_errands) > 0);
    if (errands.length)
      flag({
        section: 'delivery',
        score: 52,
        branch: shared(errands),
        title: n(sum(errands, (r) => num(r.pending_errands))) + ' مشوار دليفري مستني اعتماد',
        detail: perBranch(errands, 'pending_errands') + '. الاعتماد من تطبيق الدليفري.',
        ask: 'الدليفري ' + place(errands) + ' امبارح',
        todo: 'اعتماد مشاوير الدليفري',
      });
    const synced = String((delivery.detail as Row).synced_at || '');
    const fresh = Number.isFinite(Date.parse(synced))
      ? 'مزامنة ' +
        new Date(synced).toLocaleString('ar-EG', {
          timeZone: 'Africa/Cairo',
          hour: 'numeric',
          minute: '2-digit',
          day: 'numeric',
          month: 'numeric',
        })
      : 'وقت المزامنة غير متاح';
    line(
      'delivery',
      'امبارح ' +
        riders
          .map((r) => short(normalizeBranchName(r.branch)) + ' ' + n(num(r.delivered)) + ' أوردر')
          .join(' · ') +
        ' · ' +
        fresh,
      riders.length < scope.length
    );
  }

  // الاستوريز: قبل ٦ مساءً لسه بدري على الحكم.
  const stories = scoped(item('stories')?.detail);
  if (!stories.length) unread('stories');
  else {
    for (const r of stories)
      if (r.state !== 'done' && num(r.slots_total) > num(r.slots_done) && input.hour >= 18)
        flag({
          section: 'stories',
          score: 42,
          branch: String(r.branch),
          title: 'استوريز ' + short(normalizeBranchName(r.branch)) + ' لسه مانزلتش كلها',
          detail: 'نزل ' + n(num(r.slots_done)) + ' من ' + n(num(r.slots_total)) + '.',
          ask: 'استوريز النهارده',
          todo: 'نشر استوريز النهارده في ' + normalizeBranchName(r.branch),
        });
    line(
      'stories',
      'النهارده: ' +
        stories
          .map((r) => {
            const name = short(normalizeBranchName(r.branch));
            if (r.state === 'done') return name + ' نزلت';
            return num(r.slots_total)
              ? name + ' ' + n(num(r.slots_done)) + ' من ' + n(num(r.slots_total))
              : name + ' مفيش جدول';
          })
          .join(' · ') +
        (input.hour < 18 ? ' · لسه بدري على الحكم' : ''),
      stories.length < scope.length
    );
  }

  // قراراتك ومهامك: للفرعين مع بعض حتى لو التقرير لفرع واحد.
  const decisions = item('decisions')?.detail as Row;
  const held = item('held_invoices')?.detail as Row;
  const waiting = num(decisions?.leaves) + num(decisions?.points);
  if (waiting > 0)
    flag({
      section: 'office',
      score: 60,
      branch: null,
      title: n(waiting) + ' طلب مستني قرارك',
      detail:
        'إجازات ' +
        n(num(decisions.leaves)) +
        ' · خصومات ونقاط ' +
        n(num(decisions.points)) +
        ' · للفرعين',
      href: '/time-off',
      todo: 'الرد على الطلبات المستنية قراري',
    });
  if (num(held?.follow) + num(held?.pending) > 0)
    flag({
      section: 'office',
      score: 74,
      branch: null,
      title: 'فواتير بيع معلقة محتاجة متابعة',
      detail:
        n(num(held.follow)) +
        ' من غير ملحوظة واضحة · ' +
        n(num(held.pending)) +
        ' مستنية قرار خصم · للفرعين',
      ask: 'الفواتير المعلقة',
      href: '/held-invoices',
      todo: 'متابعة الفواتير المعلقة',
    });
  const mine = (input.tasks ?? []).filter(
    (t) => !input.branch || !t.branch || t.branch === input.branch
  );
  const blocked = mine.filter((t) => t.staff_state === 'blocked');
  const lateTasks = mine.filter(
    (t) => !t.decision_watch && t.due_on && t.due_on < input.day && t.staff_state !== 'blocked'
  );
  for (const [list, score, title] of [
    [blocked, 88, ' مهمة الموظف محتاج فيها رد منك'],
    [lateTasks, 72, ' مهمة عدّى ميعادها'],
  ] as const)
    if (list.length)
      flag({
        section: 'office',
        score,
        title: n(list.length) + title,
        detail: list
          .slice(0, 3)
          .map((t) => t.title + (t.owner_name ? ' (' + t.owner_name + ')' : ''))
          .join('\n'),
        ask: 'مهامي',
        todo: '',
      });
  if (!decisions && !held && !input.tasks) unread('office');
  else {
    const parts = [
      input.tasks && n(mine.length) + ' بند مفتوح في مهامك',
      decisions && n(waiting) + ' طلب مستني قرارك',
      held && n(num(held.follow)) + ' فاتورة معلقة محتاجة متابعة',
    ].filter(Boolean);
    line(
      'office',
      parts.join(' · ') + (parts.length < 3 ? ' · جزء مش متاح' : ''),
      parts.length < 3
    );
  }

  return {
    day: input.day,
    branch: input.branch,
    decisions: decisionBoard(input.day, input.branch, observations, input.tasks),
    findings: findings.sort((a, b) => b.score - a.score),
    sections,
  };
}

export const TOP = 5;
const marks = { ok: '✅', watch: '⚠️', missing: '❔' } as const;
export const sectionMark = (s: SectionLine) => marks[s.state];
export function reviewIntro(r: FullReview) {
  const missing = r.sections.filter((s) => s.state === 'missing').length;
  return [
    'مراجعة الشغل · ' + (r.branch || 'الفرعين') + ' · ' + r.day,
    r.findings.length
      ? r.findings.length > TOP
        ? 'لقيت ' + n(r.findings.length) + ' ملاحظة. ابدأ بأول ' + n(TOP) + '.'
        : 'دي كل الملاحظات اللي لقيتها.'
      : missing
        ? 'مفيش ملاحظات في الأقسام اللي قدرت أقراها.'
        : 'مفيش حاجة محتاجة تدخلك في اللي راجعته.',
    missing
      ? missing === 1
        ? 'قسم واحد بياناته ناقصة، ومش محسوب إنه سليم.'
        : n(missing) + ' أقسام بياناتها ناقصة، ومش محسوبة إنها سليمة.'
      : '',
  ]
    .filter(Boolean)
    .join('\n');
}
/** نص التقرير كامل: للحفظ والنسخ والـ PDF. */
export function reviewText(r: FullReview) {
  return [
    reviewIntro(r),
    decisionsText(r.decisions),
    ...r.findings.map((f, i) => '\n' + n(i + 1) + '. ' + f.title + '\n' + f.detail),
    '\nحالة الأقسام',
    ...r.sections.map((s) => sectionMark(s) + ' ' + sectionNames[s.section] + ': ' + s.text),
  ].join('\n');
}
