import { clean, cairoToday } from './youssefConversation';
import { hideStaff, keepLocal, needsThinking } from './youssefClaude';
import type { Outcome, Table } from './youssefLookup';
import type { StaffDirectoryIdentity } from './readModels/staffDirectoryReadModel';
import {
  LEAD_STATE_LABEL,
  followupLabel,
  loadLeadCustomers,
} from './customerServiceTasks/leadCustomers';
import { STAGE_LABEL, loadDue, searchCustomers } from './customerServiceTasks/leadWorkspace';
import { importantFirst, isSoft, loadRouting, needsDecision } from './customerServiceTasks/routing';
import { FOLLOWUP_KINDS } from './customerServiceTasks/followupUnderstanding';
import { loadDashboard, pct } from './customerServiceTasks/dashboard';
import { loadQuality } from './customerServiceTasks/quality';
import { loadIncubation } from './customerServiceTasks/incubation';
import { VOICE_LABELS, loadCustomerFile } from './customerServiceTasks/customerFile';

// يوسف عند مسئولة خدمة العملاء. كل قراءة هنا من نفس دوال صفحتها، والقاعدة بتفحص صلاحيتها في كل مرة.
// مفيش هنا أي تقرير من تقارير المدير، ومفيش أي مبلغ بيتعرض.
export type CsReply = Outcome & { href?: string; linkLabel?: string };
/** الأسماء دي هي نفسها الأزرار اللي Claude بيقترحها (cs.ts)، فلازم تفضل متطابقة. */
export const csLists = {
  my_day: 'شغلي النهارده',
  complaints: 'الشكاوى المفتوحة',
  due: 'متابعات ميعادها جه',
  my_customers: 'عملائي المهمين',
  groups: 'رسايل الجروبات المهمة',
  stuck_requests: 'الطلبات الواقفة',
  team: 'شغل الفريق',
  quality: 'عينة الجودة',
  incubation: 'نتيجة الحضانة',
} as const;
export type CsList = keyof typeof csLists;
export type CsPlan =
  | { kind: 'list'; list: CsList }
  | { kind: 'customer'; query: string }
  | { kind: 'locked' }
  | { kind: 'help' }
  | { kind: 'think' };

const drafting =
  /(?:^| )(?:اكتب|اكتبي|اكتبلي|صيغ|صيغلي|رساله|ارد|رد علي|اقول|اقوله|اقولها|اكلم|اكلمه|اكلمها|اسكريبت)(?: |$)/;
const outside =
  /مبيع|ارباح|(?:^| )(?:ال)?ربح|مكسب|مشتري?ات|مورد|مخزون|رواكد|جرد|تكلف|مصاريف|مصروف|مرتب|راتب|رواتب|حافز|حوافز|مكاف|خصم|خصومات|بصم|حضور|غياب|مين (?:اللي )?اتاخر|تاخير(?:ات)? (?:الفريق|البنات|الدكاتره|الموظف)|اوفر ?تايم|سلف|ايراد|خزن[هة]|تارجت|حسابات|(?:محادثات|اسئله|كلام|رسايل) (?:المدير|الاداره|صاحب)|(?:المدير|الاداره) (?:سال|كلمك|قالك)/;
const title = /^(?:و?[لب]?|ول|ال|لل)(?:استاذه?|مدام|حاجه?|الحاجه?|انسه|الانسه)$/;

const lists: [CsList, RegExp][] = [
  ['complaints', /شكو[يى]|شكاو[يى]|مشتكي|زعلان/],
  ['due', /ميعادها|ميعادهم|ميعاده|مواعيد المتابع|متابعات النهارده|المتابعات المستحقه/],
  ['stuck_requests', /(?:طلب|طلبات).*(?:واقف|متاخر|معلق)|الطلبات الواقفه/],
  ['groups', /جروب|توجيه/],
  ['quality', /عينه|الجوده/],
  ['incubation', /حضان/],
  ['team', /فريق|الشيت|شيتات|هما عملو|البنات|مين (?:خلص|شغال|اشتغل|ماعمل|مانزل)/],
  ['my_customers', /(?:عملاي|عملائي|عملايي|عملاء?ي)|العملاء المهمين|اكلم مين|vip/],
  ['my_day', /شغلي|يومي|(?:عندي|عليا|ورايا) ايه|النهارده عندي|ابدا (?:بايه|منين)|مطلوب مني/],
];

/** كود أو رقم أو اسم: يتفتح من التطبيق على طول، ومابيتبعتش لـ Claude. */
export function customerQuery(text: string) {
  const s = clean(text);
  const digits = s.match(/(?:\+?\d[ -]?){8,15}/)?.[0].replace(/\D/g, '');
  if (digits) return digits;
  const code =
    s.match(/^(\d{2,7})$/) ||
    s.match(/(?:كود|عميل|عميله|العميل|العميله|ملف)\s+(?:رقم |كود )?(\d{1,7})(?: |$)/);
  if (code) return code[1];
  const name = s.match(
    /^(?:دوري علي|دور علي|هات(?:لي|يلي)? ملف|افتح(?:لي)? ملف|ملف|بيانات|هات(?:لي)? بيانات|ابحث عن)\s+(?:ال?عميله?\s+)?(?:ال?استاذه?\s+|مدام\s+|الحاجه?\s+)?([\p{L} ]{3,40})$/u
  );
  if (name) return name[1].trim();
  const whole = s.match(/^(?:ال?استاذه?|مدام|الحاجه?)\s+([\p{L}]{2,}(?: [\p{L}]{2,}){0,2})$/u);
  return whole ? whole[1] : '';
}

export function planCs(text: string): CsPlan {
  const s = clean(text);
  const exact = (Object.keys(csLists) as CsList[]).find((k) => clean(csLists[k]) === s);
  if (exact) return { kind: 'list', list: exact };
  if (
    /^(?:اهلا|هاي|ازيك|صباح الخير|مساء الخير|السلام عليكم|سلام|يا يوسف|يوسف|مساعده|بتعمل ايه|تقدر تعمل ايه)(?: يا يوسف)?$/.test(
      s
    )
  )
    return { kind: 'help' };
  const draft = drafting.test(s);
  if (!draft && outside.test(s)) return { kind: 'locked' };
  const query = draft ? '' : customerQuery(text);
  if (query) return { kind: 'customer', query };
  if (draft || needsThinking(text)) return { kind: 'think' };
  const list = lists.find(([, re]) => re.test(s));
  return list ? { kind: 'list', list: list[0] } : { kind: 'think' };
}

/** «الطلب اتأخر» كلام عادي مع العميل، مش حضور موظف. */
export const csLocal = (text: string) =>
  keepLocal(
    clean(text)
      .split(' ')
      .filter((w) => !/تاخير|تاخر/.test(w))
      .join(' ')
  );

/** اللي بيخرج لـ Claude: من غير اسم زميل ولا اسم عميل ولا كود ولا رقم. null = مايتبعتش. */
export function safeForClaude(
  text: string,
  staff: StaffDirectoryIdentity[],
  known: Iterable<string>
) {
  if (text.length > 500 || csLocal(text) || customerQuery(text)) return null;
  let out = text;
  // اسم العميل اللي ظاهر في قايمة فوق.
  const shown = new Set([...known].map((n) => clean(n)).filter((n) => n.length > 2));
  for (const name of shown) if ((' ' + clean(out) + ' ').includes(' ' + name + ' ')) return null;
  // «مدام سعاد»، «استاذ أحمد فهيم».
  out = out
    .split(/(?<=\s)|(?=\s)/)
    .reduce<{ words: string[]; skip: number }>(
      (a, w) => {
        if (!w.trim()) a.words.push(w);
        else if (a.skip > 0 && /^[\p{L}]+$/u.test(w)) a.skip--;
        else {
          a.skip = title.test(clean(w)) ? 1 : 0;
          a.words.push(a.skip ? 'العميل' : w);
        }
        return a;
      },
      { words: [], skip: 0 }
    )
    .words.join('')
    .replace(/[ \t]+/g, ' ');
  return hideStaff(out, staff);
}

const ar = (n: number) => Math.round(n).toLocaleString('ar-EG');
const short = (b: string) => b.replace('فرع ', '');
const page = (tab: string, linkLabel: string) => ({
  href: '/customer-service-tasks?tab=' + tab,
  linkLabel,
});
const cut = (s: string | null | undefined, n = 90) => {
  const t = (s || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
};
const shift = (day: string, n: number) =>
  new Date(Date.parse(day) + n * 86400000).toISOString().slice(0, 10);

/** الدورة من ٢٦ لـ ٢٥. */
export function csPeriod(text: string, today = cairoToday()) {
  const s = clean(text);
  const [y, m, d] = today.split('-').map(Number);
  const at = (k: number, day: number) =>
    new Date(Date.UTC(y, m - 1 + k, day)).toISOString().slice(0, 10);
  const k = d >= 26 ? 0 : -1;
  if (/امبارح/.test(s)) return { from: shift(today, -1), to: shift(today, -1), label: 'امبارح' };
  if (/النهارده|اليوم/.test(s)) return { from: today, to: today, label: 'النهارده' };
  if (/اسبوع|٧ ايام|7 ايام/.test(s))
    return { from: shift(today, -6), to: today, label: 'آخر ٧ أيام' };
  if (/(?:شهر|دوره).*(?:فات|الماضي|السابق)/.test(s))
    return { from: at(k - 1, 26), to: at(k, 25), label: 'الدورة اللي فاتت' };
  return { from: at(k, 26), to: today, label: 'من أول الدورة' };
}

const none = (text: string, link: ReturnType<typeof page>): CsReply => ({ text, ...link });

const readers: Record<CsList, (text: string) => Promise<CsReply>> = {
  async my_day() {
    // كل جزء لوحده: لو واحد ماتحمّلش بيتكتب كده، ومابيتقريش إنه صفر.
    const [mine, due, routing, quality] = await Promise.allSettled([
      loadLeadCustomers(),
      loadDue(),
      loadRouting(),
      loadQuality(),
    ]);
    if ([mine, due, routing, quality].every((x) => x.status === 'rejected'))
      throw new Error('unavailable');
    const failed = 'ماتحمّلش دلوقتي';
    const open = routing.status === 'fulfilled' ? needsDecision(routing.value.followups) : [];
    const rows: [string, string | number][] = [
      [
        'الشكاوى المفتوحة',
        mine.status === 'fulfilled'
          ? mine.value.customers.filter((c) => c.state === 'complaint').length +
            mine.value.loose.length
          : failed,
      ],
      ['متابعات ميعادها جه', due.status === 'fulfilled' ? due.value.length : failed],
      [
        'عملاء مهمين مستنيين',
        mine.status === 'fulfilled'
          ? mine.value.customers.filter((c) => c.state !== 'complaint').length
          : failed,
      ],
      [
        'رسايل جروبات محتاجة عميل',
        routing.status === 'fulfilled' ? open.filter((f) => !isSoft(f)).length : failed,
      ],
      [
        'طلبات واقفة أكتر من ٣ أيام',
        routing.status === 'fulfilled'
          ? routing.value.requests.reduce((a, r) => a + r.stuck, 0)
          : failed,
      ],
      [
        'عينة جودة لسه',
        quality.status === 'fulfilled'
          ? quality.value.samples.filter((x) => x.status === 'pending').length
          : failed,
      ],
    ];
    const first = rows.find(([, n]) => typeof n === 'number' && n > 0);
    return {
      text:
        (first ? 'ابدئي بـ «' + first[0] + '».' : 'مفيش حاجة مستنياكي في الأجزاء اللي اتحمّلت.') +
        '\n' +
        rows
          .map(([k, n]) => '• ' + k + ': **' + (typeof n === 'number' ? ar(n) : n) + '**')
          .join('\n'),
      source: 'شغلك النهارده من صفحة خدمة العملاء',
      ...page('lead', 'افتحي النهارده'),
    };
  },
  async complaints() {
    const d = await loadLeadCustomers();
    const rows = d.customers.filter((c) => c.state === 'complaint');
    const link = page('customers', 'افتحي العملاء');
    if (!rows.length && !d.loose.length) return none('مفيش شكاوى مفتوحة دلوقتي.', link);
    return {
      text:
        '**' +
        ar(rows.length + d.loose.length) +
        '** شكوى مفتوحة. ابدئي بالأقدم.' +
        (d.loose.length ? '\n• منهم ' + ar(d.loose.length) + ' من غير كود عميل.' : ''),
      table: {
        headers: ['العميل', 'الكود', 'الفرع', 'من يوم', 'الشكوى'],
        rows: [
          ...rows.map((c) => [
            c.name || '—',
            c.code,
            short(c.branch),
            (c.complaint_at || '').slice(0, 10) || '—',
            cut(c.complaint),
          ]),
          ...d.loose.map((c) => [
            'من غير كود',
            '—',
            short(c.branch),
            c.at.slice(0, 10),
            cut(c.body),
          ]),
        ].sort((a, b) => String(a[3]).localeCompare(String(b[3]))),
      },
      ...link,
    };
  },
  async due() {
    const rows = await loadDue();
    const link = {
      href: '/customer-service-tasks?tab=customers&view=due',
      linkLabel: 'افتحي المتابعات',
    };
    if (!rows.length) return none('مفيش متابعات ميعادها جه.', link);
    return {
      text: '**' + ar(rows.length) + '** عميل ميعاد متابعتهم جه.',
      table: {
        headers: ['العميل', 'الكود', 'الفرع', 'الميعاد', 'الملحوظة'],
        rows: [...rows]
          .sort((a, b) => a.next_on.localeCompare(b.next_on))
          .map((c) => [c.name || '—', c.code, short(c.branch), c.next_on, cut(c.note) || '—']),
      },
      ...link,
    };
  },
  async my_customers() {
    const d = await loadLeadCustomers();
    const rows = d.customers.filter((c) => c.state !== 'complaint');
    const link = page('customers', 'افتحي العملاء');
    const month =
      'الشهر ده كلمتي **' +
      ar(d.month.called) +
      '**، ردّ **' +
      ar(d.month.answered) +
      '**، ورجع اشترى **' +
      ar(d.month.returned) +
      '**.';
    if (!rows.length) return none('مفيش عملاء مستنيينك دلوقتي.\n• ' + month, link);
    return {
      text: '**' + ar(rows.length) + '** عميل مهم مستني مكالمتك، والأهم فوق.\n• ' + month,
      table: {
        headers: ['العميل', 'الكود', 'الفرع', 'الحالة', 'السبب'],
        rows: rows
          .slice(0, 60)
          .map((c) => [
            c.name || '—',
            c.code,
            short(c.branch),
            LEAD_STATE_LABEL[c.state] || '—',
            cut(noMoney(c.reason)),
          ]),
      },
      ...link,
    };
  },
  async groups() {
    const open = needsDecision((await loadRouting()).followups);
    const rows = importantFirst(open.filter((f) => !isSoft(f)));
    const link = page('route', 'افتحي الجروبات');
    const soft = open.length - rows.length;
    if (!rows.length)
      return none(
        'مفيش رسايل مهمة محتاجة عميل.' + (soft ? '\n• فيه ' + ar(soft) + ' رسالة اطمئنان بس.' : ''),
        link
      );
    return {
      text:
        '**' +
        ar(rows.length) +
        '** رسالة مهمة من آخر ٣ أيام محتاجة تختاري عميلها. ابدئي بأول ١٠.' +
        (soft ? '\n• غيرهم ' + ar(soft) + ' رسالة اطمئنان، مش مستعجلة.' : ''),
      table: {
        headers: ['النوع', 'الدكتور', 'الفرع', 'اليوم', 'الرسالة'],
        rows: rows
          .slice(0, 30)
          .map((f) => [
            (f.kind ? FOLLOWUP_KINDS[f.kind] : 'متابعة') + (f.urgent ? ' · ضروري' : ''),
            f.doctor || '—',
            short(f.branch),
            f.day,
            cut(f.brief || f.body),
          ]),
      },
      ...link,
    };
  },
  async stuck_requests() {
    const d = await loadRouting();
    const count = d.requests.reduce((a, r) => a + r.stuck, 0);
    const link = page('route', 'افتحي الجروبات');
    if (!count) return none('مفيش طلبات واقفة أكتر من ٣ أيام.', link);
    return {
      text:
        '**' +
        ar(count) +
        '** طلب واقف أكتر من ٣ أيام.\n' +
        d.requests
          .map(
            (r) =>
              '• ' +
              short(r.branch) +
              ': **' +
              ar(r.stuck) +
              '** واقف من ' +
              ar(r.total) +
              ' طلب آخر ٣٠ يوم'
          )
          .join('\n'),
      table: {
        headers: ['الطلب', 'العميل', 'الفرع', 'اليوم', 'الدكتور', 'مع مين'],
        rows: d.stuck.map((r) => [
          cut(r.details),
          r.customer_name || r.customer_code || '—',
          short(r.branch),
          r.day,
          r.doctor || '—',
          r.task?.assigned || 'محدش',
        ]),
      },
      ...link,
    };
  },
  async team(text) {
    const p = csPeriod(text);
    const d = await loadDashboard(p.from, p.to);
    const rows = d.people.filter((x) => !x.is_lead && x.active && x.tasks > 0);
    const link = page('reports', 'افتحي الفريق');
    if (!rows.length) return none('مفيش مهام مسجلة للفريق ' + p.label + '.', link);
    const sum = (k: 'tasks' | 'done' | 'reached' | 'bought_after' | 'complaints') =>
      rows.reduce((a, r) => a + r[k], 0);
    return {
      text:
        'الفريق ' +
        p.label +
        ' خلّص **' +
        ar(sum('done')) +
        '** مهمة من ' +
        ar(sum('tasks')) +
        ' (**' +
        ar(pct(sum('done'), sum('tasks')) ?? 0) +
        '٪**).\n' +
        rows
          .map(
            (r) =>
              '• ' +
              r.name +
              ': **' +
              ar(r.done) +
              '** من ' +
              ar(r.tasks) +
              (r.quality == null ? '' : '، والجودة ' + ar(r.quality))
          )
          .join('\n'),
      table: {
        headers: ['الاسم', 'المهام', 'اتعمل', 'ردّوا', 'اشتروا بعدها', 'شكاوى', 'الجودة'],
        rows: rows.map((r) => [
          r.name,
          r.tasks,
          r.done,
          r.reached,
          r.bought_after,
          r.complaints,
          r.quality ?? '—',
        ]),
        metric: 2,
      },
      source: 'لوحة الفريق ' + p.from + ' ← ' + p.to,
      ...link,
    };
  },
  async quality() {
    const d = await loadQuality();
    const left = d.samples.filter((x) => x.status === 'pending').length;
    const link = page('quality', 'افتحي العينة');
    const team = d.team.filter((t) => t.reviewed > 0);
    return {
      text:
        (d.samples.length
          ? 'عينة يوم ' + d.day + ': فاضل **' + ar(left) + '** من ' + ar(d.samples.length) + '.'
          : 'مفيش عينة لآخر يوم شغل.') +
        team
          .map(
            (t) =>
              '\n• ' +
              (t.staff_name || '—') +
              ': متوسط **' +
              (t.score == null ? '—' : ar(t.score)) +
              '** من ' +
              ar(t.reviewed) +
              ' مراجعة'
          )
          .join(''),
      ...(team.length
        ? {
            table: {
              headers: ['الاسم', 'اتراجع', 'لسه', 'المتوسط'],
              rows: team.map((t) => [t.staff_name || '—', t.reviewed, t.pending, t.score ?? '—']),
            } as Table,
          }
        : {}),
      source: 'مراجعات الجودة من ' + d.from,
      ...link,
    };
  },
  async incubation() {
    const { cohorts } = await loadIncubation();
    const link = page('results', 'افتحي النتيجة');
    if (!cohorts.length) return none('لسه مفيش مجموعة حضانة مسجلة.', link);
    const last = cohorts[0].cohort_month;
    const rows = cohorts.filter((c) => c.cohort_month === last);
    const arm = (c: (typeof rows)[number]) => (c.arm === 'control' ? 'من غير مكالمات' : 'حضانة');
    return {
      text:
        'حضانة ' +
        last.slice(0, 7) +
        ' بقالها **' +
        ar(Math.max(...rows.map((c) => c.days_in))) +
        '** يوم.\n' +
        rows
          .map(
            (c) =>
              '• ' +
              short(c.branch) +
              ' · ' +
              arm(c) +
              ': رجع **' +
              ar(c.returned) +
              '** من ' +
              ar(c.members) +
              ' (' +
              ar(pct(c.returned, c.members) ?? 0) +
              '٪)'
          )
          .join('\n') +
        '\n• المقارنة بين المجموعتين هي اللي بتقول المكالمات فرقت ولا لأ.',
      table: {
        headers: ['الفرع', 'المجموعة', 'العدد', 'رجعوا', 'رجعوا مرتين', 'ردّوا'],
        rows: rows.map((c) => [
          short(c.branch),
          arm(c),
          c.members,
          c.returned,
          c.returned_twice,
          c.reached,
        ]),
      },
      ...link,
    };
  },
};

/** أسباب القايمة أحيانًا فيها مبلغ. هنا مابنعرضش فلوس. */
export const noMoney = (s: string | null | undefined) =>
  (s || '').replace(/[\d٠-٩][\d٠-٩٬,.]*\s*(?:ج\.?م?|جنيه)(?![\p{L}])/gu, '…');

export const readCsList = (list: CsList, text: string) => readers[list](text);

export async function readCustomer(query: string): Promise<CsReply & { names: string[] }> {
  const link = page('customers', 'افتحي العملاء');
  const found = await searchCustomers(query, null);
  const names = found.flatMap((c) => (c.name ? [c.name] : []));
  if (!found.length)
    return {
      ...none('مالقيتش عميل بـ «' + query + '». جرّبي الكود أو رقم التليفون.', link),
      names,
    };
  const exact = found.filter((c) => c.code === query);
  const one = found.length === 1 ? found[0] : exact.length === 1 ? exact[0] : null;
  if (!one)
    return {
      text: 'لقيت **' + ar(found.length) + '** عميل. اكتبي الكود عشان أفتحلك ملفه.',
      table: {
        headers: ['الكود', 'العميل', 'الفرع', 'آخر زيارة', 'الحالة'],
        rows: found
          .slice(0, 20)
          .map((c) => [
            c.code,
            c.name || '—',
            short(c.branch),
            c.last_day || '—',
            STAGE_LABEL[c.stage || ''] || '—',
          ]),
      },
      ...link,
      names,
    };
  const f = await loadCustomerFile(one.branch, one.code);
  const p = f.profile;
  const open = f.voice.filter((v) => v.status === 'open');
  const lead = f.lead_followups?.[0];
  const team = f.contacts[0];
  const row = (label: string, value: string | null | undefined) =>
    value ? '\n• ' + label + ': ' + value : '';
  return {
    text:
      (p?.name || one.name || 'عميل') +
      ' · كود ' +
      one.code +
      ' · ' +
      short(one.branch) +
      row('الحالة', f.state ? noMoney(f.state.reason) : STAGE_LABEL[p?.stage || ''] || null) +
      row(
        'آخر زيارة',
        p?.last_day &&
          p.last_day + (p.visits_365 ? '، وزار ' + ar(p.visits_365) + ' مرة في السنة' : '')
      ) +
      row('الزيارة المتوقعة', p?.expected_next) +
      row('التليفون', p?.phone) +
      open
        .slice(0, 3)
        .map(
          (v) =>
            '\n• ' +
            VOICE_LABELS[v.kind] +
            ' مفتوحة من ' +
            v.created_at.slice(0, 10) +
            ': ' +
            cut(v.body, 160)
        )
        .join('') +
      row(
        'آخر مكالمة منك',
        lead &&
          lead.created_at.slice(0, 10) +
            '، ' +
            followupLabel(lead as Parameters<typeof followupLabel>[0]) +
            (lead.note ? '، ' + cut(lead.note) : '') +
            (lead.next_on ? '، والميعاد الجاي ' + lead.next_on : '')
      ) +
      row(
        'آخر متابعة من الفريق',
        team &&
          team.queue_date +
            '، ' +
            (team.result_label || team.result) +
            (team.staff ? '، ' + team.staff : '') +
            (team.note ? '، ' + cut(team.note) : '')
      ),
    ...(f.items.length
      ? {
          table: {
            headers: ['بياخد إيه', 'كام مرة', 'آخر مرة'],
            rows: f.items.slice(0, 15).map((i) => [i.name, i.n, i.last]),
          },
        }
      : {}),
    source: 'ملف العميل في صفحة خدمة العملاء',
    ...link,
    names,
  };
}

/** أسماء العملاء اللي ظهرت في الجدول، عشان لو اتكتبت في السؤال اللي بعده ماتتبعتش. */
export function shownNames(table?: Table) {
  const at = table ? table.headers.indexOf('العميل') : -1;
  return at < 0
    ? []
    : table!.rows
        .map((r) => String(r[at]))
        .filter((n) => /\p{L}{3}/u.test(n) && n !== 'من غير كود');
}

export const csHelp =
  'أهلًا يا دكتورة. أنا معاكي في شغل خدمة العملاء.\n• «شغلي النهارده» يرتبلك تبدئي بإيه.\n• «الشكاوى المفتوحة» أو «شغل الفريق امبارح» يفتحلك القايمة بالأسماء.\n• كود عميل أو اسمه لوحده يفتحلك ملفه.\n• «اكتبيلي رد على عميل متضايق من التأخير» أجهزلك الكلام.\n• «ليه الفريق خلّص أقل الأسبوع ده؟» نفكر فيها سوا.';
export const csLocked =
  'ده برّه شغل خدمة العملاء، فمش متاح هنا. أقدر أساعدك في العملاء والشكاوى والفريق والجروبات والعينة والحضانة.';
