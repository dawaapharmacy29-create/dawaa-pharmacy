import { supabase } from '@/lib/supabase';

// تقرير مشاكل المشتريات والتحويلات اليومي: السيستم بيفحص كل فاتورة دخلت من ٩ الصبح امبارح لـ ٩ الصبح
// (dawaa_purchase_problems_day_v1)، والصفحة بتعرض المشاكل بس، ومعاها نص التقرير جاهز للنسخ.

export type ProblemArea = 'transfer' | 'purchase';

export type ProblemItem = {
  area: ProblemArea;
  kind: string;
  branch: string | null;
  store: string | null;
  serial: string;
  at: string | null;
  net: number;
  entered_by: string | null;
  sale_invoice: string | null;
  sale_seller: string | null;
  sale_net: number | null;
  detail: string;
};

export type OlderProblem = {
  area: ProblemArea;
  serial: string;
  branch: string | null;
  at: string | null;
  net: number | null;
  problems: string[];
  note: string | null;
  by: string | null;
};

export type ProblemsSummary = {
  purchases: number;
  purchases_with_details: number;
  purchases_with_problems: number;
  purchases_approved: number;
  transfers: number;
  transfers_matched: number;
  transfers_approved: number;
  /** Of the approved, the ones the system approved by itself. */
  transfers_auto_approved: number;
  transfers_no_details: number;
  transfers_with_problems: number;
  sales_without_purchase: number;
  duplicate_sales: number;
  problem_money: number;
  older_open: number;
};

export type ProblemsDay = {
  day: string;
  from: string;
  to: string;
  summary: ProblemsSummary;
  items: ProblemItem[];
  older: OlderProblem[];
};

/** Each kind of problem: its label, how serious it is, and what to do about it. */
export const PROBLEM_KINDS: Record<string, { label: string; tone: 'danger' | 'warning'; todo: string }> = {
  no_sale: {
    label: 'تحويل وصل ومفيش بيع قصاده',
    tone: 'danger',
    todo: 'الفرع التاني يسجل البيع لكود الفرع، أو الشراء اتسجل غلط',
  },
  no_purchase: {
    label: 'بيع تحويل ومفيش شراء قصاده',
    tone: 'danger',
    todo: 'الفرع اللي استلم يسجل الشراء، أو البيع اتعمل لكود الفرع بالغلط',
  },
  sale_zero: {
    label: 'بيع التحويل متسجل بصفر',
    tone: 'danger',
    todo: 'فاتورة البيع لازم تتعدل بقيمة الأصناف',
  },
  dup_purchase: {
    label: 'شراء تحويل متكرر محتمل',
    tone: 'danger',
    todo: 'امسح الشراء الزيادة أو صحح ربطه بالبيع الصح',
  },
  dup_sale: {
    label: 'بيع تحويل متكرر محتمل',
    tone: 'warning',
    todo: 'اتأكد إن الفاتورتين مش نفس التحويل اتسجل مرتين',
  },
  qty: { label: 'كمية مختلفة بين البيع والشراء', tone: 'danger', todo: 'صحح الكمية في الفاتورة الغلط' },
  money: { label: 'قيمة البيع مختلفة عن الشراء', tone: 'warning', todo: 'راجع الأسعار في الفاتورتين' },
  partial: {
    label: 'أصناف البيع مش هي أصناف الشراء',
    tone: 'warning',
    todo: 'افتح التحويلات واربطهم بإيدك أو سجل المشكلة',
  },
  buy_over_sell: {
    label: 'سعر الشراء أعلى من سعر البيع',
    tone: 'danger',
    todo: 'سعر الشراء اتكتب غلط أو سعر البيع محتاج يتحدث',
  },
  price_up: {
    label: 'سعر زاد أكتر من ١٠٪ عن آخر شراء',
    tone: 'warning',
    todo: 'اتأكد من السعر مع المورد',
  },
  lines_total: {
    label: 'إجمالي الفاتورة مش بيساوي أصنافها',
    tone: 'warning',
    todo: 'صنف ناقص أو سعر غلط في الفاتورة',
  },
  dup_supplier_no: {
    label: 'رقم فاتورة المورد متكرر',
    tone: 'danger',
    todo: 'ممكن تكون الفاتورة اتسجلت مرتين',
  },
  non_positive: { label: 'فاتورة بصفر أو بالسالب', tone: 'warning', todo: 'راجع الفاتورة' },
  saved_problem: { label: 'الفريق سجلها مشكلة', tone: 'warning', todo: 'تابع إنها اتصلحت' },
};

export const problemKindLabel = (kind: string) => PROBLEM_KINDS[kind]?.label ?? kind;

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

export function normalizeProblemsDay(raw: Partial<ProblemsDay> | null): ProblemsDay {
  const s = (raw?.summary ?? {}) as Partial<Record<keyof ProblemsSummary, unknown>>;
  const summary = Object.fromEntries(
    (
      [
        'purchases',
        'purchases_with_details',
        'purchases_with_problems',
        'purchases_approved',
        'transfers',
        'transfers_matched',
        'transfers_approved',
        'transfers_auto_approved',
        'transfers_no_details',
        'transfers_with_problems',
        'sales_without_purchase',
        'duplicate_sales',
        'problem_money',
        'older_open',
      ] as const
    ).map((k) => [k, num(s[k])])
  ) as ProblemsSummary;
  return {
    day: String(raw?.day ?? ''),
    from: String(raw?.from ?? ''),
    to: String(raw?.to ?? ''),
    summary,
    items: (raw?.items ?? []).map((x) => ({
      ...x,
      serial: String(x.serial ?? ''),
      net: num(x.net),
      sale_net: x.sale_net == null ? null : num(x.sale_net),
      detail: String(x.detail ?? ''),
    })),
    older: (raw?.older ?? []).map((x) => ({
      ...x,
      serial: String(x.serial ?? ''),
      net: x.net == null ? null : num(x.net),
      problems: x.problems ?? [],
    })),
  };
}

export async function loadProblemsDay(day: string | null): Promise<ProblemsDay> {
  const { data, error } = await supabase.rpc('dawaa_purchase_problems_day_v1', { p_day: day });
  if (error) {
    if (/does not exist|Could not find the function/i.test(error.message ?? ''))
      throw new Error('الصفحة لسه مستنية تحديث قاعدة البيانات');
    if (/not_authorized/i.test(error.message ?? ''))
      throw new Error('التقرير ده للمدير العام والإدارة بس');
    throw new Error('تعذّر تحميل تقرير المشاكل');
  }
  return normalizeProblemsDay(data as Partial<ProblemsDay>);
}

/** The problems grouped by kind, the most serious kinds first. */
export function groupProblems(items: ProblemItem[]): Array<{ kind: string; items: ProblemItem[] }> {
  const order = Object.keys(PROBLEM_KINDS);
  const groups = new Map<string, ProblemItem[]>();
  for (const x of items) groups.set(x.kind, [...(groups.get(x.kind) ?? []), x]);
  const rank = (k: string) => {
    const tone = PROBLEM_KINDS[k]?.tone === 'danger' ? 0 : 1;
    const i = order.indexOf(k);
    return tone * 100 + (i < 0 ? 99 : i);
  };
  return [...groups.entries()]
    .sort(([a], [b]) => rank(a) - rank(b))
    .map(([kind, list]) => ({ kind, items: list }));
}

/** Who entered the invoices with problems, most problems first. */
export function problemsByPerson(items: ProblemItem[]): Array<{ name: string; count: number }> {
  const m = new Map<string, number>();
  for (const x of items) {
    const name = (x.entered_by ?? x.sale_seller ?? '').trim() || 'مش معروف';
    m.set(name, (m.get(name) ?? 0) + 1);
  }
  return [...m.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'ar'));
}

/** Transfers the system matched: approved by itself, or matched and not yet approved. */
export const autoMatched = (s: ProblemsSummary) => s.transfers_auto_approved + s.transfers_matched;

const fmt = (v: number) => v.toLocaleString('ar-EG', { maximumFractionDigits: 0 });
const pct = (part: number, all: number) => (all ? Math.round((part / all) * 100) : 0);

/** The report as plain text, to read anywhere or paste into an AI tool. */
export function problemsReportText(d: ProblemsDay): string {
  const s = d.summary;
  const lines: string[] = [];
  lines.push(`تقرير مشاكل المشتريات والتحويلات — ${d.day}`);
  lines.push(`الفترة: من ${d.from.slice(0, 16).replace('T', ' ')} لـ ${d.to.slice(0, 16).replace('T', ' ')}`);
  lines.push('');
  const auto = autoMatched(s);
  lines.push(
    `التحويلات: ${fmt(s.transfers)} · مطابقة تلقائي ${fmt(auto)} (${pct(auto, s.transfers)}٪)` +
      ` · معتمدة من الفريق ${fmt(s.transfers_approved - s.transfers_auto_approved)}` +
      ` · فيها مشاكل ${fmt(s.transfers_with_problems)}` +
      (s.transfers_no_details ? ` · من غير تفاصيل أصناف ${fmt(s.transfers_no_details)}` : '')
  );
  if (s.sales_without_purchase || s.duplicate_sales)
    lines.push(
      `بيع تحويل من غير شراء: ${fmt(s.sales_without_purchase)} · بيع متكرر محتمل: ${fmt(s.duplicate_sales)}`
    );
  lines.push(
    `المشتريات العادية: ${fmt(s.purchases)} · فيها مشاكل ${fmt(s.purchases_with_problems)}` +
      ` · معتمدة من الفريق ${fmt(s.purchases_approved)}`
  );
  lines.push(`قيمة الفواتير اللي فيها مشاكل: ${fmt(s.problem_money)} ج`);
  if (s.older_open) lines.push(`مشاكل مفتوحة من أيام قبل كده: ${fmt(s.older_open)}`);
  if (!d.items.length) {
    lines.push('');
    lines.push('مفيش مشاكل جديدة في الفترة دي.');
  }
  for (const g of groupProblems(d.items)) {
    lines.push('');
    lines.push(`■ ${problemKindLabel(g.kind)} (${fmt(g.items.length)}) — ${PROBLEM_KINDS[g.kind]?.todo ?? ''}`);
    for (const x of g.items)
      lines.push(
        `- ${x.branch ?? ''} · ${x.area === 'transfer' ? 'تحويل' : 'شراء'} ${x.serial} · ${fmt(x.net)} ج` +
          `${x.entered_by ? ` · ${x.entered_by}` : ''}: ${x.detail}`
      );
  }
  const people = problemsByPerson(d.items);
  if (people.length) {
    lines.push('');
    lines.push('المشاكل حسب اللي سجل الفاتورة: ' + people.map((p) => `${p.name} ${fmt(p.count)}`).join('، '));
  }
  if (d.older.length) {
    lines.push('');
    lines.push('■ مشاكل مفتوحة من قبل كده');
    for (const o of d.older)
      lines.push(
        `- ${o.branch ?? ''} · ${o.area === 'transfer' ? 'تحويل' : 'شراء'} ${o.serial}` +
          `${o.at ? ` · ${o.at.slice(0, 10)}` : ''}${o.note ? `: ${o.note}` : ''}`
      );
  }
  return lines.join('\n');
}
