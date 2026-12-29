import { branches, cairoToday, type Branch } from './youssefConversation';
import type { Choice } from './youssefIntent';
import type { InvItem } from './inventory/stock';
export type Table = { headers: string[]; rows: (string | number)[][]; metric?: number };
export type Candidate = {
  code: string;
  name: string;
  branch: Branch;
  qty: number;
  price: number | null;
  day: string;
  expiry: string | null;
  /** نسبة البراند المعتمدة، ولو near الصلاحية بتتكتب في الكابشن. */
  percent?: number;
  near?: boolean;
};
export type Outcome = {
  text: string;
  table?: Table;
  products?: Candidate[];
  code?: string;
  source?: string;
  choice?: Choice;
};
// Never substitute the report-wide maximum price or earliest date for a branch.
export function branchStock(item: InvItem, branch: Branch) {
  const first = branch === branches[0];
  const evidence = first ? item.stock_shokry : item.stock_shami;
  const { low, high, expiry } = evidence || {};
  const priced =
    typeof low === 'number' &&
    Number.isFinite(low) &&
    low > 0 &&
    typeof high === 'number' &&
    Number.isFinite(high) &&
    high >= low;
  return {
    verified: !!branch && !!evidence,
    qty: first ? item.shokry : item.shami,
    price: priced && low === high ? low : null,
    range: priced && low !== high ? low + ' – ' + high : '',
    expiry: expiry || null,
  };
}
export function stockResult(
  choice: Choice,
  rows: InvItem[],
  day: string,
  design: boolean
): Outcome {
  if (!day || day > cairoToday() || !/^\d{4}-\d\d-\d\d$/.test(day))
    throw new Error('Snapshot unavailable');
  const exact = /^\d+$/.test(choice.term);
  const selected = rows.filter((r) => !exact || r.code === choice.term).slice(0, 20);
  const source = 'رصيد المخازن · ملف ' + day;
  if (!selected.length)
    return {
      source,
      text: 'مفيش تطابق في الملف ده. راجع الكود أو ابعت الاسم بالإنجليزي، مش هاعتبر الرصيد صفر.',
    };
  const products: Candidate[] = [];
  const table: Table = {
    headers: ['الكود', 'الصنف', 'الفرع', 'الرصيد', 'سعر الفرع', 'أقرب صلاحية'],
    rows: [],
    metric: 3,
  };
  const unavailable: string[] = [];
  let conflicting = false;
  let incomplete = false;
  for (const item of selected) {
    for (const branch of branches.filter((b) => !choice.branch || choice.branch === b)) {
      const { qty, price, range, expiry, verified } = branchStock(item, branch);
      conflicting ||= !!range;
      incomplete ||= !verified;
      table.rows.push([
        item.code,
        item.name || 'غير متاح',
        branch,
        Number.isFinite(qty) ? qty : 'غير متاح',
        price ?? (range || 'غير متاح'),
        expiry || 'غير متاح',
      ]);
      let issue = '';
      if (!item.name) issue = 'اسم الصنف ناقص في ملف الرصيد.';
      else if (!verified || !Number.isFinite(qty)) issue = 'بيانات رصيد الفرع مش مؤكّدة.';
      else if (expiry && expiry <= cairoToday())
        issue = 'أقرب صلاحية ' + expiry + '، راجع التشغيلة الأول.';
      else if (qty < choice.minimum)
        issue = 'الرصيد ' + qty + '، والحد الأدنى للتصميم ' + choice.minimum + '.';
      if (issue) {
        if (design && selected.length === 1) unavailable.push(branch + ' · ' + issue);
        continue;
      }
      products.push({
        code: item.code,
        name: item.name,
        branch,
        qty,
        price,
        day,
        expiry,
      });
    }
  }
  const lines = [
    'الرصيد يشمل الرئيسي ومخزن الدكتور في كل فرع، من غير مخزن الإكسبير. شكري مع د. وائل والشامي مع د. معاذ.',
  ];
  if (conflicting)
    lines.push('فيه أكتر من سعر لنفس الصنف داخل الفرع. عرضت النطاق ومش هستخدم سعر تلقائي للتصميم.');
  if (incomplete && !unavailable.length)
    lines.push('تفاصيل السعر والصلاحية لكل فرع غير متاحة. حدّث بيانات البحث قبل التصميم.');
  if (rows.length > 20 && !exact) lines.push('عرضت أول ٢٠ نتيجة. حدّد الكود للتأكيد.');
  if (day !== cairoToday())
    lines.push('ملف الرصيد مش بتاع النهارده. حدّث الملف قبل تجهيز التصميم.');
  if (design && selected.length === 1 && day === cairoToday()) {
    const item = selected[0];
    // Show the resolved SKU even when the requested branch cannot supply a design.
    lines[0] = [item.name, 'كود ' + item.code, ...products.map((p) => p.branch)]
      .filter(Boolean)
      .join(' · ');
    lines.push(...unavailable);
  } else if (design && day === cairoToday())
    lines.push(
      products.length
        ? 'راجع الصنف والفرع والصلاحية قبل تجهيز أي صورة.'
        : 'مفيش صنف مطابق بشرط الرصيد والصلاحية في النتائج دي.'
    );
  return {
    source,
    text: lines.join('\n'),
    table,
    code: selected.length === 1 ? selected[0].code : undefined,
    products: design && day === cairoToday() ? products : undefined,
    choice,
  };
}

export async function lookupStock(choice: Choice, design: boolean): Promise<Outcome> {
  if (
    !/^[\p{L}\p{N}][\p{L}\p{N} .-]{1,79}$/u.test(choice.term) ||
    choice.term.replace(/[^\p{L}\p{N}]/gu, '').length < 2
  )
    return { text: 'ابعت كود الصنف أو الاسم والحجم عشان أراجع رصيده الأول.' };
  const { searchInventoryItems } = await import('./inventory/stock');
  // ملف الرصيد أسماؤه إنجليزي. لو الاسم عربي، كتالوج القالب بيوصلنا للكود.
  const known =
    design && !/^\d+$/.test(choice.term)
      ? await import('./youssefOfferTemplate')
          .then((m) => m.codesForArabic(choice.term))
          .catch(() => [])
      : [];
  const codes = known.slice(0, 20);
  const data = await searchInventoryItems(
    codes.length
      ? codes
      : choice.term === 'capixy'
        ? ['capixy', 'كابكسي', 'كابيكسي']
        : [choice.term]
  );
  if (codes.length) data.rows = data.rows.filter((r) => codes.includes(r.code));
  if (!data.day) throw new Error('Missing inventory date');
  return stockResult(choice, data.rows, data.day, design);
}
