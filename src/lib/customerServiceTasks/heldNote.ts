// فهم ملحوظة الفاتورة المعلقة (صاحب الصيدلية 2026-12-11): واضحة = هيحصل إيه + إمتى. ناقصة = واحدة منهم بس.

export type HeldNote = { kind: 'clear' | 'weak'; due: string | null; missing: 'when' | 'what' | 'both' | null };

const clean = (s: string) =>
  s
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/\p{Mn}|ـ/gu, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[^\p{L}\d/\-\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Whole words, with the usual one-letter prefixes (و ف ل ب ال). */
const word = (alternatives: string) => new RegExp(`(?:^|\\s)(?:و|ف)?(?:لل|ال|ل|ب)?(?:${alternatives})(?=\\s|$)`, 'u');

// فعل جاي («هيحول»، «هنكلمه»)، أو اسم الخطوة نفسها.
const FUTURE = /(?:^|\s)(?:و|ف)?(?:ه|ح)[يتنا]\p{L}{2,}/u;
const STEP = word(
  'تحويل|يحول|تحول|نحول|يدفع|تدفع|يحاسب|تحاسب|نحاسب|يبعت|تبعت|نبعت|يتبعت|يستلم\\p{L}*|تستلم\\p{L}*|استلام|ياخد\\p{L}*|تاخد\\p{L}*|يعدي|تعدي|يكلم\\p{L}*|نكلم\\p{L}*|نتصل|يتصل|تحصيل|نحصل|مرتجع|ترجع|يرجع|تتلغي|الغاء|تسليم|توصيل'
);

// «السبت» أو «يوم سبت»؛ «حد» و«أربع» لوحدهم مش أيام.
const weekday = (a: string) => new RegExp(`(?:^|\\s)(?:[وف]?(?:لل|ال)|يوم\\s+(?:ال)?)(?:${a})(?=\\s|$)`, 'u');
const DAYS: Array<[RegExp, number]> = [
  [weekday('احد|حد'), 0],
  [weekday('اتنين|اثنين'), 1],
  [weekday('تلات|ثلاثاء|تلاتاء|ثلاثا|تلاتا'), 2],
  [weekday('اربع|اربعاء|اربعا'), 3],
  [weekday('خميس'), 4],
  [weekday('جمعه'), 5],
  [weekday('سبت'), 6],
];

function plus(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** The day the note promises, counted from the day it was first read. */
function dueDay(t: string, today: string): string | null {
  const [y, m] = today.split('-').map(Number);
  // تاريخ مكتوب: ١٥/١٢ أو ١٥-١٢. أقدم من شهرين يبقى قصده السنة الجاية.
  const date = t.match(/(?:^|\s)(\d{1,2})[/-](\d{1,2})(?=$|[\s/-])/);
  if (date) {
    const dd = Number(date[1]);
    const mm = Number(date[2]);
    if (mm >= 1 && mm <= 12 && dd >= 1 && dd <= new Date(Date.UTC(y, mm, 0)).getUTCDate()) {
      const make = (year: number) => `${year}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
      const d = make(y);
      return d < plus(today, -60) ? make(y + 1) : d;
    }
  }
  if (/بعد\s+(?:بكر[اه]|غد)/u.test(t)) return plus(today, 2);
  if (word('بكر[اه]|بكره|غدا').test(t)) return plus(today, 1);
  const after = t.match(/(?:بعد|كمان|خلال)\s+(\d{1,2}|يومين|اسبوعين|اسبوع|شهر|يوم)(?:\s+(ايام|يوم|اسابيع))?(?=\s|$)/u);
  if (after) {
    const named: Record<string, number> = { يوم: 1, يومين: 2, اسبوع: 7, اسبوعين: 14, شهر: 30 };
    if (named[after[1]]) return plus(today, named[after[1]]);
    if (after[2]) return plus(today, Math.min(Number(after[1]) * (after[2] === 'اسابيع' ? 7 : 1), 30));
  }
  if (/(?:اول|واحد)\s+(?:ال)?شهر/u.test(t)) return new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
  if (/اخر\s+(?:ال)?شهر/u.test(t)) return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  if (/(?:ال)?اسبوع\s+(?:ال)?(?:جاي|قادم)/u.test(t)) return plus(today, 7);
  const now = new Date(`${today}T00:00:00Z`).getUTCDay();
  if (/اخر\s+(?:ال)?اسبوع/u.test(t)) return plus(today, (4 - now + 7) % 7);
  for (const [re, d] of DAYS) if (re.test(t)) return plus(today, (d - now + 7) % 7);
  if (word('نهارده|انهارده|النهارده|نهارضه|ليله|بليل|ليل|كمان شويه|شويه|مغرب|عشا|عصر|ضهر|ظهر|اليوم').test(t)) return today;
  if (word('صبح').test(t)) return plus(today, 1);
  return null;
}

export function readHeldNote(note: string | null | undefined, today: string): HeldNote | null {
  const t = clean(note ?? '');
  // أرقام بس (تليفون) أو علامات: مش ملحوظة.
  if (!/\p{L}{2}/u.test(t)) return null;
  const due = dueDay(t, today);
  const step = FUTURE.test(t) || STEP.test(t);
  if (due && step) return { kind: 'clear', due, missing: null };
  return { kind: 'weak', due: null, missing: step ? 'when' : due ? 'what' : 'both' };
}
