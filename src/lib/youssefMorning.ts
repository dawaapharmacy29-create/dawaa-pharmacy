import type { Finding } from './youssefFullReview';
import { addDays } from './youssefFullReview';
import type { MorningData, MorningRow } from './youssefWorkspaceStore';

// بنود «اعتماد الصبح». حساب بقواعد ثابتة، ومفيش حاجة بتتبعت من هنا.
export type MorningLine = { code: string; name: string; qty: number | null; why: string };
export type Proposal = {
  key: string;
  /** لاختيار آخر موظف اتبعتله نفس النوع. */
  group: string;
  title: string;
  why: string;
  /** نص المهمة من غير الأصناف. */
  details: string;
  branch: string | null;
  lines: MorningLine[];
};
const MAX_LINES = 20;
const n = (v: number) => v.toLocaleString('ar-EG', { maximumFractionDigits: 1 });
const short = (b: string) => b.replace(/^فرع\s*/, '');
const to = (b: string) => (b === 'فرع شكري' ? 'لشكري' : 'للشامي');
const other = (b: string) => (b === 'فرع شكري' ? 'فرع الشامي' : 'فرع شكري');
const dm = (iso: string) => Number(iso.slice(8, 10)) + '/' + Number(iso.slice(5, 7));
export const items = (count: number) =>
  count === 1 ? 'صنف واحد' : count === 2 ? 'صنفين' : n(count) + (count <= 10 ? ' أصناف' : ' صنف');

/** بيكفي شهر هنا، ومن غير ما الفرع التاني يقل عن بيع شهر عنده. صفر = مفيش زيادة تتحوّل. */
export const moveQty = (r: MorningRow) =>
  Math.max(0, Math.min(Math.ceil(r.qty), Math.floor(r.other_qty - r.other_sold)));

export const findingKey = (f: Pick<Finding, 'section' | 'branch' | 'title'>) =>
  (
    'review:' +
    f.section +
    ':' +
    (f.branch || '') +
    ':' +
    f.title.replace(/[\d٠-٩.,٬٫]+/g, '#')
  ).slice(0, 400);

export function stockProposals(data: MorningData): Proposal[] {
  const hidden = new Set(data.hidden.flatMap((h) => h.codes));
  const rows = data.rows.filter((r) => !hidden.has(r.branch + '|' + r.code));
  const day = data.stock_day ? dm(data.stock_day) : '';
  const line = (r: MorningRow, qty: number | null, extra: string): MorningLine => ({
    code: r.branch + '|' + r.code,
    name: r.name || r.code,
    qty,
    why:
      'اتباع ' +
      n(r.qty) +
      ' في ' +
      n(r.days) +
      ' يوم من آخر شهر، وآخر بيع ' +
      dm(r.last_sale) +
      '. ' +
      extra,
  });
  const cut = (all: MorningLine[]) => all.slice(0, MAX_LINES);
  const more = (all: MorningLine[]) =>
    all.length > MAX_LINES ? ' ظاهر أهم ' + n(MAX_LINES) + '، والباقي يظهر بعد ما تعتمدهم.' : '';
  const out: Proposal[] = [];
  for (const branch of ['فرع شكري', 'فرع الشامي']) {
    const all = rows
      .filter((r) => r.branch === branch && moveQty(r) >= 1)
      .map((r) =>
        line(
          r,
          moveQty(r),
          short(other(branch)) +
            ' عنده ' +
            n(r.other_qty) +
            ' وبيبيع ' +
            n(r.other_sold) +
            ' في الشهر.'
        )
      );
    if (all.length)
      out.push({
        key: 'move:' + branch,
        group: 'move',
        title: 'حوّل ' + items(cut(all).length) + ' من ' + short(other(branch)) + ' ' + to(branch),
        why:
          'خلصانة في ' +
          short(branch) +
          ' وبتتباع، و' +
          short(other(branch)) +
          ' عنده أكتر من بيع شهر.' +
          more(all),
        details:
          'اتأكد من الرصيد على الرف في الفرعين قبل التحويل. الأرقام من ملف رصيد ' + day + '.',
        branch,
        lines: cut(all),
      });
  }
  for (const branch of ['فرع شكري', 'فرع الشامي']) {
    const all = rows
      .filter((r) => r.branch === branch && moveQty(r) < 1)
      .map((r) =>
        line(
          r,
          null,
          r.other_qty > 0
            ? short(other(branch)) + ' عنده ' + n(r.other_qty) + ' بس، ومحتاجهم.'
            : 'خلصان في الفرعين.'
        )
      );
    if (all.length)
      out.push({
        key: 'buy:' + branch,
        group: 'buy',
        title: 'راجع شراء ' + items(cut(all).length) + ' ' + to(branch),
        why: 'خلصانة وبتتباع، ومفيش زيادة تتحوّل من الفرع التاني.' + more(all),
        details:
          'شوف المتاح والسعر عند الموردين، ولو الصنف اتبدّل بكود تاني اكتبه. ماتطلبش قبل موافقة الإدارة على الكمية. الأرقام من ملف رصيد ' +
          day +
          '.',
        branch,
        lines: cut(all),
      });
  }
  return out;
}

/** باقي الأقسام من «راجعلي الشغل». المهام المفتوحة ليها مكانها تحت. */
export const reviewProposals = (
  findings: Finding[],
  hidden: MorningData['hidden'],
  max = 6
): Proposal[] => {
  const gone = new Set(hidden.map((h) => h.key));
  return findings
    .filter((f) => f.section !== 'office' && f.todo && !gone.has(findingKey(f)))
    .slice(0, max)
    .map((f) => ({
      key: findingKey(f),
      group: f.section,
      title: f.todo,
      why: f.title + '. ' + f.detail,
      details: '',
      branch: f.branch,
      lines: [],
    }));
};

/** الكود والكمية متفرقين بكلام، عشان مايتقروش كرقم طويل. */
export const taskDetails = (p: Pick<Proposal, 'details'>, lines: MorningLine[]) =>
  [
    p.details,
    ...lines.map(
      (l, i) =>
        '• ' +
        l.name +
        ' (كود ' +
        l.code.split('|')[1] +
        ')' +
        (l.qty ? '، الكمية ' + l.qty : '') +
        (i < lines.length - 1 ? '؛' : '')
    ),
  ]
    .filter(Boolean)
    .join('\n')
    .slice(0, 3000);

/** قبل ٣ العصر: النهارده ٥ م. بعدها: بكرة ٢ الظهر. */
export const defaultDue = (today: string, hour: number) =>
  hour < 15
    ? { due_on: today, due_time: '17:00' }
    : { due_on: addDays(today, 1), due_time: '14:00' };
