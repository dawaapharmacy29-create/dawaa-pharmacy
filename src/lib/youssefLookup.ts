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
};
export type Outcome = {
  text: string;
  table?: Table;
  products?: Candidate[];
  code?: string;
  source?: string;
  choice?: Choice;
};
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
    headers: ['الكود', 'الصنف', 'الفرع', 'الرصيد', 'سعر الملف'],
    rows: [],
    metric: 3,
  };
  for (const item of selected) {
    for (const branch of branches.filter((b) => !choice.branch || choice.branch === b)) {
      const qty = branch === branches[0] ? item.shokry : item.shami;
      const price = Number.isFinite(item.price) && item.price > 0 ? item.price : null;
      table.rows.push([
        item.code,
        item.name || 'غير متاح',
        branch,
        Number.isFinite(qty) ? qty : 'غير متاح',
        price ?? 'غير متاح',
      ]);
      if (
        !item.name ||
        !Number.isFinite(qty) ||
        qty < choice.minimum ||
        (item.nearest_expiry && item.nearest_expiry <= cairoToday())
      )
        continue;
      products.push({
        code: item.code,
        name: item.name,
        branch,
        qty,
        price,
        day,
        expiry: item.nearest_expiry,
      });
    }
  }
  const lines = [
    'الرصيد يشمل الرئيسي ومخزن الدكتور في كل فرع، من غير مخزن الإكسبير. شكري مع د. وائل والشامي مع د. معاذ.',
  ];
  if (rows.length > 20 && !exact) lines.push('عرضت أول ٢٠ نتيجة. حدّد الكود للتأكيد.');
  if (day !== cairoToday())
    lines.push('ملف الرصيد مش بتاع النهارده. حدّث الملف قبل تجهيز التصميم.');
  if (design)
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
  const data = await searchInventoryItems(
    choice.term === 'capixy' ? ['capixy', 'كابكسي', 'كابيكسي'] : [choice.term]
  );
  if (!data.day) throw new Error('Missing inventory date');
  return stockResult(choice, data.rows, data.day, design);
}
