import { cairoToday, clean, mentionedBranch } from './youssefConversation';
import type { ItemKind } from './youssefWorkspaceStore';

export type ItemRequest = {
  kind: ItemKind;
  title: string;
  owner_name: string;
  branch: string | null;
  due_on: string | null;
  due_time: string | null;
};
export const itemNames: Record<ItemKind, string> = {
  task: 'مهمة',
  decision: 'قرار',
  reminder: 'تذكير',
};

const add = (iso: string, days: number) =>
  new Date(Date.parse(iso + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10);
const weekdays: [RegExp, number][] = [
  [/(?:^| )(?:يوم |قبل )?(?:ال)?احد(?= |$)/, 0],
  [/(?:يوم|قبل) (?:الاتنين|الاثنين)(?= |$)|(?:الاتنين|الاثنين) الجاي/, 1],
  [/(?:^| )(?:التلات|الثلاثاء|التلاتاء)(?= |$)/, 2],
  [/(?:^| )(?:الاربع|الاربعاء)(?= |$)/, 3],
  [/(?:^| )الخميس(?= |$)/, 4],
  [/(?:^| )الجمعه(?= |$)/, 5],
  [/(?:^| )السبت(?= |$)/, 6],
];

/** يوم التنفيذ. من غير تاريخ واضح بيرجع null، والمالك بيختاره في المعاينة. */
export function dueDate(text: string, today = cairoToday()): string | null {
  const s = clean(text);
  const dated = s.match(/(?:^| )(\d{1,2})[/.-](\d{1,2})(?:[/.-](20\d\d))?(?= |$)/);
  if (dated) {
    const at = (year: number) =>
      `${year}-${dated[2].padStart(2, '0')}-${dated[1].padStart(2, '0')}`;
    let iso = at(Number(dated[3] || today.slice(0, 4)));
    if (!dated[3] && iso < today) iso = at(Number(today.slice(0, 4)) + 1);
    const ms = Date.parse(iso + 'T00:00:00Z');
    return Number.isFinite(ms) && add(iso, 0) === iso && iso >= today ? iso : null;
  }
  if (/بعد بكر[ها]/.test(s)) return add(today, 2);
  if (/(?:^| )بكر[هاي]/.test(s)) return add(today, 1);
  const after = s.match(/(?:كمان|بعد|خلال) (\d{1,3}) (?:يوم|ايام)/);
  if (after) return add(today, Number(after[1]));
  if (/(?:كمان|بعد) يومين/.test(s)) return add(today, 2);
  if (/(?:كمان|بعد) اسبوعين/.test(s)) return add(today, 14);
  if (/(?:كمان|بعد) اسبوع|الاسبوع الجاي/.test(s)) return add(today, 7);
  const day = weekdays.find(([pattern]) => pattern.test(s));
  if (day) {
    const gap = (day[1] - new Date(today + 'T00:00:00Z').getUTCDay() + 7) % 7;
    return add(today, gap || 7);
  }
  return /النهارد[هاة]|اليوم(?: |$)/.test(s) ? today : null;
}

const oclock =
  /(?:^| )(قبل|علي|لحد)?(?: ?)(الساعه )?(\d{1,2})(?::(\d\d))?(?: (ونص|وربع|الا ربع|وتلت|الا تلت))?(?: (م|ص|مساء|صباحا|العصر|المغرب|بالليل|الصبح|الضهر))?(?= (?:النهارد|اليوم|بكر|بعد بكر|يوم )|$)/;
/** ساعة التسليم بنظام ٢٤. من غير ص/م: من ١ لـ ٨ مساءً، و٩ لـ ١١ صباحًا، والمالك بيراجعها في المعاينة. */
export function dueTime(text: string): string | null {
  const s = clean(text).replace(/ونصف/g, 'ونص').replace(/[.]$/, '');
  const m = s.match(oclock);
  if (!m || !(m[1] === 'قبل' || m[2] || (m[1] && m[6]))) return null;
  let h = Number(m[3]);
  let min = Number(m[4] || 0);
  if (h > 23 || min > 59 || (m[6] && (h < 1 || h > 12))) return null;
  if (m[6] ? !/^(?:ص|صباحا|الصبح)$/.test(m[6]) : h < 9) h = h === 12 || h === 0 ? h : h + 12;
  else if (m[6] && h === 12) h = 0;
  if (/بالليل/.test(m[6] || '') && h === 12) return '23:59';
  const extra = { ونص: 30, وربع: 15, وتلت: 20, 'الا ربع': -15, 'الا تلت': -20 }[m[5] || ''] || 0;
  const total = h * 60 + min + extra;
  if (total < 0 || total > 1439) return null;
  h = Math.floor(total / 60);
  min = total % 60;
  return String(h).padStart(2, '0') + ':' + String(min).padStart(2, '0');
}
export function clockText(time: string) {
  const [h, m] = time.split(':').map(Number);
  return (h % 12 || 12) + (m ? ':' + String(m).padStart(2, '0') : '') + (h < 12 ? ' ص' : ' م');
}
/** «النهارده قبل 5 م» أو التاريخ لوحده. */
export const dueText = (d: { due_on: string | null; due_time?: string | null }) =>
  d.due_on ? d.due_on + (d.due_time ? ' قبل ' + clockText(d.due_time) : '') : '';

const lead = /^(?:\s*(?:يا\s+)?يوسف[\s،,]+|\s*لو سمحت\s+)+/;
const verb =
  '(?:سجل(?:ي|لي)?|اكتب(?:لي)?|احفظ|ضيف(?:لي)?|[أا]ضف|اعمل(?:لي)?|عايز [أا]سجل|عاوز [أا]سجل)';
const decision = new RegExp(
  `^(?:${verb}\\s+(?:ال)?قرار(?=[\\s:])|قرار\\s*:|قرار\\s+(?=[إاأ]ن))\\s*:?\\s*(?:[إاأ]ن(?:نا)?\\s+)?([\\s\\S]+)$`
);
const task = new RegExp(
  `^(?:${verb}\\s+مهم[ةه](?=[\\s:])|مهم[ةه](?:\\s+جديد[ةه])?\\s*:)\\s*:?\\s*([\\s\\S]+)$`
);
const reminder = /^(?:فكرني|فكّرني|ذكرني|ذكّرني)\s+([\s\S]+)$/;
const send =
  /^(?:ابعت(?:ي)?|[أا]رسل)\s+مهم[ةه]\s+(?:لل|لـ?\s*)((?:د[./]?\s+|دكتور[ةه]?\s+)?\S+)\s+([\s\S]+)$/;
// «خلي هاجر تراجع…» مهمة. «خلي اللون يبقى…» تعديل تصميم.
const ask =
  /^(?:خلّ?ي|قول(?:ي)?\s+لـ?)\s*((?:د[./]?\s+|دكتور[ةه]?\s+)?(?!ال)\S+)\s+((?!(?:يبق|تبق|يكون|تكون|يبان|تبان|يظهر|تظهر))[يت][\u0621-\u064A]{2,}\s+[\s\S]+)$/;
const assign = /^(?:كلف|كلّف)\s+((?:د[./]?\s+|دكتور[ةه]?\s+)?\S+)\s+([\s\S]+)$/;

export function parseItem(input: string, today = cairoToday()): ItemRequest | null {
  const text = input.trim().replace(lead, '').trim();
  let kind: ItemKind = 'task';
  let title = '';
  let owner = '';
  let found = text.match(decision);
  if (found) [kind, title] = ['decision', found[1]];
  else if ((found = text.match(reminder))) [kind, title] = ['reminder', found[1]];
  else if ((found = text.match(task))) title = found[1];
  else if ((found = text.match(send)) || (found = text.match(assign)) || (found = text.match(ask)))
    [, owner, title] = found;
  title = title.replace(/\s+/g, ' ').trim();
  // «بكرة» جوه العنوان بتبقى غلط تاني يوم، والتاريخ متسجل لوحده.
  if (kind === 'reminder') title = title.replace(/^(?:(?:بعد )?بكر[ةها]|النهارد[ةها])\s+/, '');
  if (kind !== 'decision' && dueDate(text, today))
    title = title.replace(/\s+(?:(?:بعد )?بكر[ةها]|النهارد[ةها])[.!]?$/, '');
  if (title.length < 2) return null;
  const due_time = kind === 'task' ? dueTime(text) : null;
  return {
    kind,
    title: title.slice(0, 300),
    owner_name: owner,
    branch: mentionedBranch(clean(text)) ?? null,
    due_on: dueDate(text, today) ?? (due_time ? today : null),
    due_time,
  };
}

// «مهام الموظفين على تليجرام»، «اربط هاجر بتليجرام»، «شغل الإرسال للموظفين»: كلها في تبويب المهام نفسه.
const staffTelegram =
  /^(?:(?:يا يوسف|يوسف|هات|هاتلي|وريني|اعرض|افتح|فين) )*(?:(?:ال)?مهام(?: (?:الموظفين|الفريق))? (?:علي |في )?(?:ال)?تي?لي?جرام|(?:اربط|ربط) (?:\S+ ){1,3}(?:علي |في )?(?:ب|بال|ال)?تي?لي?جرام|(?:شغل|اقفل|افتح|وقف) (?:ال)?ارسال (?:للموظفين|للفريق))$/;

export const asksForItems = (input: string) =>
  staffTelegram.test(clean(input)) ||
  /^(?:(?:يا يوسف|يوسف|هات|هاتلي|وريني|افتح|فين) )*(?:اعتماد(?:ات)? (?:الصبح|النهارده|اليوم)|(?:اعتمد|هعتمد) ايه(?: النهارده)?|(?:ايه|اللي) (?:اللي )?(?:مستني|محتاج) اعتمادي)$/.test(
    clean(input)
  ) ||
  /^(?:(?:يا يوسف|هات|هاتلي|وريني|اعرض|افتح|ايه|فين) )*(?:مهامي|قراراتي|تذكيراتي|قايمه مهامي|(?:المهام|القرارات|التذكيرات) اللي (?:سجلتها|عندي|عليا))(?: (?:ايه|المفتوحه|النهارده))*$/.test(
    clean(input)
  );
