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
export const PROBLEM_KINDS: Record<
  string,
  { label: string; tone: 'danger' | 'warning'; todo: string }
> = {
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
  qty: {
    label: 'كمية مختلفة بين البيع والشراء',
    tone: 'danger',
    todo: 'صحح الكمية في الفاتورة الغلط',
  },
  money: {
    label: 'قيمة البيع مختلفة عن الشراء',
    tone: 'warning',
    todo: 'راجع الأسعار في الفاتورتين',
  },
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
  lines.push(
    `الفترة: من ${d.from.slice(0, 16).replace('T', ' ')} لـ ${d.to.slice(0, 16).replace('T', ' ')}`
  );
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
  const cases = problemCases(d);
  for (const section of ['fix', 'check', 'follow'] as const) {
    const list = cases.filter((c) => c.section === section);
    if (!list.length) continue;
    lines.push('');
    lines.push(`══ ${PROBLEM_SECTIONS[section].title} (${fmt(list.length)}) ══`);
    for (const kind of uniq(list.map((c) => c.kind))) {
      const ofKind = list.filter((c) => c.kind === kind);
      lines.push(
        `■ ${problemKindLabel(kind)} (${fmt(ofKind.length)}) — ${PROBLEM_KINDS[kind]?.todo ?? ''}`
      );
      for (const c of ofKind)
        lines.push(
          `- ${c.branch ?? ''} · ${c.area === 'transfer' ? 'تحويل' : 'شراء'} ${c.serials.join(' و')} · ${fmt(c.net)} ج` +
            `${c.people.length ? ` · ${c.people.join('، ')}` : ''}: ${c.detail}`
        );
    }
  }
  const people = problemsByPerson(d.items);
  if (people.length) {
    lines.push('');
    lines.push(
      'المشاكل حسب اللي سجل الفاتورة: ' + people.map((p) => `${p.name} ${fmt(p.count)}`).join('، ')
    );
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

// ── التقسيم الذكي للصفحة: لازم يتصلح / محتاج مراجعة / متابعة ──────────────────────────────

export type ProblemSection = 'fix' | 'check' | 'follow';

export const PROBLEM_SECTIONS: Record<ProblemSection, { title: string; hint: string }> = {
  fix: { title: 'لازم يتصلح', hint: 'غلط أكيد في التسجيل، والفاتورة مش هتتعمد غير لما يتصلح' },
  check: { title: 'محتاج مراجعة', hint: 'ممكن يكون صح، بس حد يبص ويتأكد' },
  follow: { title: 'متابعة', hint: 'الفريق سجلها مشكلة، اتأكد إنها اتقفلت' },
};

/** One thing to do: usually one invoice, or the copies of a transfer entered more than once. */
export type ProblemCase = {
  key: string;
  section: ProblemSection;
  kind: string;
  area: ProblemArea;
  branch: string | null;
  serials: string[];
  net: number;
  at: string | null;
  people: string[];
  seller: string | null;
  detail: string;
  /** The day whose 9-to-9 period holds the invoice, to open it in the review pages. */
  day: string;
};

export const problemSection = (kind: string): ProblemSection =>
  kind === 'saved_problem' ? 'follow' : PROBLEM_KINDS[kind]?.tone === 'danger' ? 'fix' : 'check';

/** The review period ends at 9 in the morning: an invoice at or after 9 belongs to the next day. */
export function reviewDayOf(at: string | null, fallback: string): string {
  const m = at?.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2})/);
  if (!m) return fallback;
  if (Number(m[4]) < 9) return `${m[1]}-${m[2]}-${m[3]}`;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + 1));
  return d.toISOString().slice(0, 10);
}

const uniq = (xs: Array<string | null | undefined>) => [
  ...new Set(xs.map((x) => (x ?? '').trim()).filter(Boolean)),
];

/**
 * The problems as things to do, the most serious first. The copies of one transfer entered twice
 * (same sale) become a single case, since deleting one copy fixes both.
 */
export function problemCases(d: ProblemsDay): ProblemCase[] {
  const out: ProblemCase[] = [];
  const dup = new Map<string, ProblemItem[]>();
  for (const x of d.items) {
    if (x.kind === 'dup_purchase' && x.sale_invoice) {
      const k = `${x.branch}|${x.sale_invoice}`;
      dup.set(k, [...(dup.get(k) ?? []), x]);
      continue;
    }
    out.push({
      key: `${x.area}-${x.store ?? ''}-${x.serial}-${x.kind}`,
      section: problemSection(x.kind),
      kind: x.kind,
      area: x.area,
      branch: x.branch,
      serials: [x.serial],
      net: x.net,
      at: x.at,
      people: uniq([x.entered_by]),
      seller: x.area === 'transfer' ? x.sale_seller : null,
      detail: x.detail,
      day: reviewDayOf(x.at, d.day),
    });
  }
  for (const list of dup.values()) {
    const xs = [...list].sort((a, b) => a.serial.localeCompare(b.serial));
    const first = xs[0];
    out.push({
      key: `dup-${first.branch}-${first.sale_invoice}`,
      section: 'fix',
      kind: 'dup_purchase',
      area: 'transfer',
      branch: first.branch,
      serials: xs.map((x) => x.serial),
      net: first.net,
      at: first.at,
      people: uniq(xs.map((x) => x.entered_by)),
      seller: first.sale_seller,
      detail:
        xs.length > 1
          ? `فاتورة البيع ${first.sale_invoice} اتسجل قصادها ${xs.length === 2 ? 'شراءين' : `${xs.length} شراء`}: ${xs.map((x) => x.serial).join(' و')} — امسح واحد منهم`
          : first.detail,
      day: reviewDayOf(first.at, d.day),
    });
  }
  const rank = (c: ProblemCase) => {
    const order = Object.keys(PROBLEM_KINDS).indexOf(c.kind);
    return (
      (['fix', 'check', 'follow'] as const).indexOf(c.section) * 1000 + (order < 0 ? 99 : order)
    );
  };
  return out.sort((a, b) => rank(a) - rank(b) || b.net - a.net);
}

/** Problems per branch, to filter the page. */
export function casesByBranch(
  cases: ProblemCase[],
  older: OlderProblem[]
): Array<{ branch: string; count: number }> {
  const m = new Map<string, number>();
  for (const b of [...cases.map((c) => c.branch), ...older.map((o) => o.branch)]) {
    if (b) m.set(b, (m.get(b) ?? 0) + 1);
  }
  return [...m.entries()]
    .map(([branch, count]) => ({ branch, count }))
    .sort((a, b) => a.branch.localeCompare(b.branch, 'ar'));
}

/** Where to open an invoice to fix or approve it. */
export function reviewLink(
  area: ProblemArea,
  branch: string | null,
  day: string,
  serial: string
): string {
  const q = new URLSearchParams({ tab: area === 'transfer' ? 'transfers' : 'purchases' });
  if (day) q.set('reviewDay', day);
  if (branch === 'فرع شكري' || branch === 'فرع الشامي') q.set('reviewBranch', branch);
  if (serial) q.set('reviewSearch', serial);
  return `/customer-service-tasks?${q}`;
}
