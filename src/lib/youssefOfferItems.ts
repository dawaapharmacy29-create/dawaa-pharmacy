import { branches, cairoToday, mentionedBranch, when, type Branch } from './youssefConversation';
import { parsePromotion } from './youssefAmounts';
import type { Choice } from './youssefIntent';
import { branchStock, type Candidate, type Outcome } from './youssefLookup';
import type { InvItemSearch } from './inventory/stock';
import { purchaseGroup, type PurchaseCategoryOverrides } from './inventory/purchasePlan';

/** اختيار أصناف بالوصف مش بالاسم: «أهم 50 صنف» أو «اللي صلاحيته هتنتهي في شهر 2». */
export type ItemPick = {
  mode: 'top' | 'expiry';
  from: string;
  to: string;
  /** الفترة بالكلام، بتتعرض في الرد. */
  label: string;
  byQty?: boolean;
  design: boolean;
};
export const MAX_DESIGNS = 50;

const monthNames = [
  'يناير',
  'فبراير',
  'مارس',
  'ابريل',
  'مايو',
  'يونيو',
  'يوليو',
  'اغسطس',
  'سبتمبر',
  'اكتوبر',
  'نوفمبر',
  'ديسمبر',
];
const spokenNumbers = [
  'واحد',
  'اتنين|اثنين',
  'تلاته|ثلاثه',
  'اربعه',
  'خمسه',
  'سته',
  'سبعه',
  'تمانيه|ثمانيه',
  'تسعه',
  'عشره',
  'حداشر',
  'اتناشر|اطناشر',
];
const numberWord = '(?:\\d{1,2}|' + spokenNumbers.join('|') + ')';
const monthWord = '(?:(?:شهر )?(?:' + monthNames.join('|') + ')|شهر ' + numberWord + ')';
const toNumber = (w: string) =>
  /^\d/.test(w) ? Number(w) : spokenNumbers.findIndex((x) => x.split('|').includes(w)) + 1;
const toMonth = (w: string) =>
  monthNames.indexOf(w.replace(/^شهر /, '')) + 1 || toNumber(w.replace(/^شهر /, ''));
const iso = (y: number, m: number, d: number) =>
  new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);
const addDays = (s: string, n: number) =>
  new Date(Date.parse(s) + n * 86400000).toISOString().slice(0, 10);
const show = (month: string) => Number(month.slice(5, 7)) + '/' + month.slice(0, 4);

/** فترة الصلاحية بالكلام. الشهر من غير سنة = أول مرة جاية للشهر ده. */
export function expiryRange(
  s: string,
  today: string
): Pick<ItemPick, 'from' | 'to' | 'label'> | null | 'invalid' {
  const year = Number(today.slice(0, 4)),
    current = Number(today.slice(5, 7));
  const said = s.match(/(?:^| )(20\d\d)(?= |$)/)?.[1];
  const resolve = (month: number, after = 0) => {
    let y = said ? Number(said) : month < current ? year + 1 : year;
    if (after && y * 12 + month < after) y++;
    return y * 12 + month;
  };
  const range = (a: number, b: number) => {
    const at = (n: number, day: number) =>
      iso(Math.floor((n - 1) / 12), ((n - 1) % 12) + day, day ? 0 : 1);
    const from = at(a, 0),
      to = at(b, 1);
    if (to < from || to < today.slice(0, 7) + '-01') return 'invalid' as const;
    return {
      from,
      to,
      label: a === b ? 'شهر ' + show(from) : 'من شهر ' + show(from) + ' لحد شهر ' + show(to),
    };
  };
  const now = year * 12 + current;
  const bad = (n: number) => !(n >= 1 && n <= 12);
  const two = s.match(
    new RegExp(
      '(' +
        monthWord +
        ') (?:و ?|لحد |الي |ل ?|حتي |لغايه )(' +
        monthWord +
        '|' +
        numberWord +
        ')(?= |$)'
    )
  );
  if (two) {
    const [a, b] = [toMonth(two[1]), toMonth(two[2])];
    if (bad(a) || bad(b)) return 'invalid';
    const start = resolve(a);
    return range(start, resolve(b, start));
  }
  const until = s.match(
    new RegExp('(قبل|لحد|لغايه|حتي) (?:اخر |نهايه |اول )?(' + monthWord + ')(?= |$)')
  );
  if (until) {
    const m = toMonth(until[2]);
    if (bad(m)) return 'invalid';
    return range(now, resolve(m) - (until[1] === 'قبل' ? 1 : 0));
  }
  const one = s.match(new RegExp('(?:^| )(?:في |ف |ب|ل)?(' + monthWord + ')(?= |$)'));
  if (one) {
    const m = toMonth(one[1]);
    return bad(m) ? 'invalid' : range(resolve(m), resolve(m));
  }
  if (/الشهر (?:الجاي|اللي جاي|القادم)/.test(s)) return range(now + 1, now + 1);
  if (/الشهر (?:ده|دا|الحالي)/.test(s)) return range(now, now);
  const span = /شهرين/.test(s) ? 2 : Number(s.match(/(\d{1,2}) (?:شهور|اشهر|شهر)/)?.[1]);
  if (span) return span > 36 ? 'invalid' : range(now, now + span);
  const days = Number(s.match(/(\d{1,3}) (?:يوم|ايام)/)?.[1]);
  if (days) return { from: today, to: addDays(today, days), label: 'خلال ' + days + ' يوم' };
  return null;
}

const items = '(?:ال)?(?:صنف|اصناف|منتج|منتجات|حاجه|حاجات|ادويه|مستحضرات|كوزمو|كوزماتيك)';
const best = '(?:ال)?(?:اهم|اكتر|اكثر|اعلي|احسن|افضل|اقوي|اشهر|توب|top)';
const topItems = new RegExp(
  '(?:^| )(?:ل|ب|ال)?' +
    best +
    ' (?:\\d+ )?' +
    items +
    '(?= |$)|' +
    '(?:^| )(?:ل|لل)?' +
    items +
    ' (?:.{0,20} )?(?:اللي )?(?:ال)?(?:(?:اهم|اكتر|اكثر|اعلي) (?:مبيع|بيع|طلب|حرك|حاجه بتتباع)|(?:بتتباع|بيتباع|بتبيع) (?:اكتر|كويس|كتير)|(?:بتمشي|بيمشي|ماشي|ماشيه)(?= |$))'
);
const expiring =
  /صلاحي|اكسبير|كسبر|تاريخ(?:ه|ها|هم|هم) .*(?:شهر|قرب|خلص|ينته)|(?:خلص|قرب|قربت) تاريخ|expir|(?:^| )(?:ه|ب|اللي )?(?:هت|هي|بت|بي|ت|ي)?(?:نتهي|نتهو)(?= |$)|قرب(?:ت|و|وا)? (?:ت|ي)نته/;
export const offerWords =
  /ستوري|ستوريات|ستوريز|تصميم|بوست|منشور|اعلان|صمم|عروض|(?:^| )(?:ال)?عرض(?: |$)|خصم|خصومات/;
const plural =
  /عليهم|عليها|للاصناف د|الاصناف د[ياه]|ليهم|منهم|خليهم|هاتهم|عايزهم|اعملهم|اعمللهم|جهزهم|صممهم|دول(?: |$)/;
const bareDesign =
  /^(?:طب |تمام |ايوه |يلا |خلاص )*(?:اعمل|اعملي|اعمللي|جهز|جهزلي|صمم|صمملي|كمل) (?:ال)?(?:عروض|تصميمات|تصميم|ستوريز|ستوريات|ستوري)(?: بقي| يلا)?$/;
const onlyBranch =
  /^(?:طب |تمام |خليها |خليهم |بس )*(?:فرع )?(?:شكري|الشامي|شامي|الفرعين)(?: بس| فقط)?$/;

export type PickResult = { choice: Choice } | { message: string } | null;

/** s = الكلام بعد التنضيف، raw = زي ما اتكتب (للنسب والأسعار). null = مش طلب من النوع ده. */
const oneBox = /علبه واحده|لو واحده|حتي لو علبه/;
export function parsePick(
  s: string,
  raw: string,
  preferred: Branch,
  last?: Choice,
  itemCode?: string
): PickResult {
  const code = /(?:^| )(?:كود|رقم) *\d|(?:^| )\d{4,}(?= |$)/.test(
    s.replace(/(?:^| )20\d\d(?= |$)/g, ' ')
  );
  if (code || /عميل|عملاء|زبون|موظف|دكتور|مرتب|راتب|مورد|مرتجع|مخزن الاكسبير|عقد/.test(s))
    return null;
  // «عرض 3 أيام» مدة العرض، مش مدة الصلاحية ولا فترة البيع.
  const body = s
    .replace(/(?:لمده|عرض (?:ال ?)?)\s*\d+ (?:يوم|ايام)/g, ' عرض ')
    .replace(/\s+/g, ' ')
    .trim();
  const today = cairoToday();
  const design = offerWords.test(s) && !/مين نشر|تم نشر|موعد نشر|خطه النشر/.test(s);
  const isTop = topItems.test(body) && !/(?:^| )(?:اقل|اسوا|راكد|رواكد)/.test(body);
  const isExpiry = expiring.test(body) && !/(?:ال)?(?:عرض|عروض) (?:ه|ب)?(?:ي|ت)نتهي/.test(body);
  let pick: ItemPick | undefined;

  if (isExpiry) {
    const range = expiryRange(body, today);
    if (range === 'invalid')
      return {
        message:
          'فترة الصلاحية دي مش واضحة أو عدّت. اكتب مثلًا «صلاحيتها هتنتهي في شهر ٢» أو «لحد شهر ٤».',
      };
    // من غير شهر: ملخص الإكسبير الموجود أصلًا أنسب، إلا لو طالب عروض.
    if (!range && !design) return null;
    const now = Number(today.slice(0, 4)) * 12 + Number(today.slice(5, 7)) + 3;
    pick = {
      mode: 'expiry',
      design,
      ...(range || {
        from: today.slice(0, 7) + '-01',
        to: iso(Math.floor((now - 1) / 12), ((now - 1) % 12) + 1, 0),
        label: 'خلال ٣ شهور',
      }),
    };
  } else if (isTop) {
    const timing = when(body.replace(new RegExp(best + ' \\d+'), ' '), today);
    const chosen = !timing.error && !timing.against ? timing.period : undefined;
    pick = {
      mode: 'top',
      design,
      from: chosen?.startDate ?? addDays(today, -90),
      to: chosen?.endDate ?? today,
      label: chosen
        ? chosen.startDate === chosen.endDate
          ? chosen.startDate
          : 'من ' + chosen.startDate + ' لحد ' + chosen.endDate
        : 'آخر ٩٠ يوم',
      byQty: /بالعدد|بالكميه|عدد العلب|بالعلب/.test(s) || undefined,
    };
  } else if (
    last?.pick &&
    ((plural.test(s) && !(itemCode && /عليها/.test(s) && !/عليهم/.test(s))) ||
      bareDesign.test(s) ||
      onlyBranch.test(s) ||
      oneBox.test(s))
  ) {
    pick = { ...last.pick, design: last.pick.design || design || bareDesign.test(s) };
    if (/بالعدد|بالكميه/.test(s)) pick.byQty = true;
  }
  if (!pick) return null;

  const followUp = !isExpiry && !isTop ? last : undefined;
  const promotion = pick.design ? parsePromotion(raw) : {};
  if (promotion.error) return { message: promotion.error };
  if (promotion.cash)
    return {
      message:
        'السعر أو الخصم بالجنيه بيتحدد لصنف واحد. للمجموعة اكتب نسبة، زي «خصم ٣٠٪»، أو سيبها على نسبة البراند.',
    };
  const picked = mentionedBranch(s);
  const wanted = Number(
    body.match(
      /(?:^| )(\d{1,3}) (?:ال)?(?:صنف|اصناف|منتج|منتجات|تصميم|تصميمات|ستوري|ستوريز|بس|حاجه|حاجات)(?= |$)/
    )?.[1] ?? body.match(new RegExp(best + ' (\\d{1,3})(?= |$)'))?.[1]
  );
  const duration = Number(s.match(/(?:لمده|عرض (?:ال ?)?)\s*(\d+) (?:يوم|ايام)/)?.[1]);
  return {
    choice: {
      branch: picked !== undefined ? picked : followUp ? followUp.branch : preferred,
      term: '',
      discount: promotion.discount ?? followUp?.discount,
      durationDays: duration || followUp?.durationDays || 3,
      minimum: oneBox.test(s) ? 1 : (followUp?.minimum ?? 2),
      hidePrice: /(?:بدون|من غير|شيل|اخفي) (?:ال)?(?:سعر|اسعار)/.test(s) || !!followUp?.hidePrice,
      post: /بوست|فيس|انست|منشور/.test(s) || !!followUp?.post,
      cosmetics: /كوزمو|كوزماتيك|تجميل|عنايه|بشره|شعر/.test(s) || !!followUp?.cosmetics,
      limit:
        wanted > 0
          ? wanted
          : (followUp?.limit ?? (pick.mode === 'top' && !pick.design ? 20 : MAX_DESIGNS)),
      pick,
    },
  };
}

const cosmeticBrand =
  /\b(?:vichy|dercos|la ?roche|effaclar|anthelios|cicaplast|lipikar|cera ?ve|eucerin|bioderma|sebium|isis ?pharma|uriage|acm|bionnex|anivagene|infinity|argento|starville|bobai|seropipe|beesline|alejon|tola|clary|azha|kolagra|glamy|capixy|telofill|see[- ]?lit|vacation|soralone|nano ?treat|melatime|melatex|twist ?(?:&|and) ?go|dermactive|tetra ?glow|youlicious|flourish|normelan|elvish|bioliq|bobana|nivea|l ?'?oreal|elvive|garnier|ogx|dove|eva|jura|hayah|neutrogena|sebamed|ducray|avene|svr|noreva)\b/i;
const cosmeticWord =
  /shampoo|conditioner|\bserum\b|sun ?screen|sun ?block|\bspf\b|cleanser|cleansing|facial|face wash|moistur|micellar|\bhair\b|body (?:lotion|mist|splash|cream|wash)|roll[- ]?on|whitening|\bscrub\b|eye contour|make[- ]?up|\btoner\b|shower gel|شامبو|بلسم|سيروم|واقي شمس|مرطب|غسول/i;
const notCosmetic =
  /\b(?:tabs?|tablets?|caps?|capsules?|capsul|amps?|ampoules?|vials?|inj|syrup|syp|syr|susp|supp|sachets?|sac|drops?|milk|biscuits?|\d+ ?mg|diapers?|pants|pads?|pampers|molfix|tissues?|razor|blades?|vag(?:inal)?)\b/i;
/** العروض للكوزمو بس. التصنيف المحفوظ من المالك أقوى من الاسم. */
export function isCosmetic(
  name: string,
  code: string,
  inCatalog: boolean,
  saved: PurchaseCategoryOverrides = {}
) {
  if (Object.hasOwn(saved, code))
    return (
      saved[code] === 'الإكسسوارات والعناية' && !/diaper|pads?\b|molfix|tissue|gillet/i.test(name)
    );
  if (inCatalog) return true;
  if (/bobana|milk mask/i.test(name)) return true;
  // أمبولات فيشي وأنيفاجين للشعر عناية مش دواء.
  const care = cosmeticBrand.test(name) || cosmeticWord.test(name);
  if (
    notCosmetic.test(care ? name.replace(/\bamp(?:s|oules?)?\b/gi, '') : name) ||
    ['الأدوية', 'المستلزمات', 'التغذية والمكملات', 'غير قابل للشراء'].includes(purchaseGroup(name))
  )
    return false;
  return care;
}
/** نسب عرض الـ3 أيام المعتمدة: 10 براندات 25٪ والباقي 30٪. */
export const brandPercent = (name: string) =>
  /\b(?:vichy|dercos|la ?roche|effaclar|anthelios|cicaplast|lipikar|cera ?ve|eucerin|bioderma|sebium|isis|acm|bionnex|uriage|anivagene)\b/i.test(
    name
  )
    ? 25
    : 30;

export type PickRow = {
  code: string;
  name: string;
  branch?: string;
  qty: number;
  value: number | null;
  expiry?: string;
};
export type PickData = {
  day: string;
  total: number;
  since?: string;
  until?: string;
  rows: PickRow[];
};
export type PickContext = {
  stock: InvItemSearch | null;
  /** أكواد كتالوج القالب ونسبها المعتمدة. */
  catalog: Record<string, { percent: number }>;
  hasPhoto: (code: string) => boolean;
  saved: PurchaseCategoryOverrides;
  today: string;
};
const ar = (n: number) => n.toLocaleString('ar-EG', { maximumFractionDigits: 1 });
const qtyText = (n: number) => Math.round(n * 100) / 100;
const cosmeticRow = (r: PickRow, c: Pick<PickContext, 'catalog' | 'saved'>) =>
  isCosmetic(r.name || '', r.code, Object.hasOwn(c.catalog, r.code), c.saved);

/** الأكواد اللي هنراجع رصيدها وسعرها قبل التصميم، بترتيب القايمة ومن غير تكرار. */
export function pickCodes(q: Choice, data: PickData, c: Pick<PickContext, 'catalog' | 'saved'>) {
  return [
    ...new Set(
      data.rows.filter((r) => /^\d{2,12}$/.test(r.code) && cosmeticRow(r, c)).map((r) => r.code)
    ),
  ].slice(0, 200);
}

export function pickOutcome(q: Choice, data: PickData, c: PickContext): Outcome {
  const pick = q.pick!;
  const place = q.branch || 'الفرعين';
  const expiry = pick.mode === 'expiry';
  const source =
    (expiry ? 'صلاحيات المخازن · ملف ' : 'مبيعات الأصناف ' + pick.label + ' · رصيد ملف ') +
    data.day;
  // العروض للكوزمو بس. القايمة من غير عروض بتعرض كل حاجة إلا لو طلب كوزمو.
  const rows = data.rows.filter(
    (r) => !(q.cosmetics || (pick.design && !expiry)) || cosmeticRow(r, c)
  );
  if (!rows.length)
    return {
      source,
      choice: q,
      text: expiry
        ? 'مفيش أصناف في ملف الرصيد صلاحيتها ' +
          pick.label +
          ' · ' +
          place +
          (q.cosmetics ? ' من الكوزمو.' : '.')
        : 'مفيش مبيعات أصناف مطابقة في الفترة دي.',
    };
  const count = new Set(rows.map((r) => r.code)).size;
  const list = expiry ? rows : rows.slice(0, Math.min(q.limit, 200));
  const lines = [
    expiry
      ? 'لقيت ' + ar(count) + ' صنف صلاحيتهم ' + pick.label + ' · ' + place + '.'
      : (pick.design
          ? 'رتبت الكوزمو '
          : 'أهم ' + ar(list.length) + ' صنف ' + (q.cosmetics ? 'كوزمو ' : '')) +
        (pick.byQty ? 'بعدد العلب' : 'بقيمة البيع') +
        ' · ' +
        pick.label +
        ' · ' +
        place +
        '.',
  ];
  if (!expiry && data.since && pick.from < data.since)
    lines.push('بيانات البيع بالصنف بتبدأ من ' + data.since + '.');

  if (!pick.design) {
    if (expiry) {
      const care = new Set(rows.filter((r) => cosmeticRow(r, c)).map((r) => r.code)).size;
      lines.push(
        'قيمتهم بسعر البيع حوالي ' +
          ar(Math.round(rows.reduce((n, r) => n + (r.value || 0), 0))) +
          ' جنيه.'
      );
      if (care)
        lines.push('منهم ' + ar(care) + ' كوزمو ينفع يتعمل عليهم عرض. قول «اعمل عليهم عروض».');
    } else lines.push('لو عايز عروض عليهم قول «اعمل عليهم عروض».');
    return {
      source,
      choice: q,
      text: lines.join('\n'),
      table: expiry
        ? {
            headers: ['الكود', 'الصنف', 'الفرع', 'الصلاحية', 'الكمية', 'النوع'],
            rows: rows.map((r) => [
              r.code,
              r.name || 'غير متاح',
              r.branch || '',
              (r.expiry || '').slice(0, 7),
              qtyText(r.qty),
              cosmeticRow(r, c) ? 'كوزمو' : 'دواء أو غيره',
            ]),
          }
        : {
            headers: ['الترتيب', 'الكود', 'الصنف', 'العلب', 'المبيعات'],
            rows: list.map((r, i) => [
              i + 1,
              r.code,
              r.name || 'غير متاح',
              qtyText(r.qty),
              Math.round(r.value || 0),
            ]),
            metric: 4,
          },
    };
  }

  // العروض: صنف واحد = تصميم واحد، ومن الفرع اللي رصيده أكبر.
  const codes = pickCodes(q, data, c);
  const other = new Set(rows.filter((r) => !cosmeticRow(r, c)).map((r) => r.code)).size;
  const limit = Math.min(q.limit, MAX_DESIGNS);
  const products: Candidate[] = [];
  const held: Record<string, [string, string][]> = {};
  const hold = (why: string, code: string, name: string) =>
    void (held[why] ??= []).push([code, name]);
  const under = new Map<string, string>();
  let left = 0;
  for (const code of codes) {
    const hits = (c.stock?.rows ?? []).filter((r) => r.code === code);
    const row = data.rows.find((r) => r.code === code)!;
    const item = hits.length === 1 ? hits[0] : undefined;
    // في عروض الصلاحية الفرع لازم يكون عنده الكمية القريبة نفسها.
    const near = expiry ? data.rows.filter((r) => r.code === code).map((r) => r.branch) : branches;
    const sides = item?.name
      ? branches
          .filter((b) => (!q.branch || b === q.branch) && near.includes(b))
          .map((b) => ({ b: b as Branch, ...branchStock(item, b as Branch) }))
          .filter((x) => x.verified && x.qty > 0)
      : [];
    if (products.length >= limit) {
      left++;
      continue;
    }
    if (!item || !sides.length) {
      // أهم الأصناف اللي رصيدها خلص مش سؤال، بس لازم تتقال.
      hold('رصيدهم خلص', code, row.name);
      continue;
    }
    const fresh = sides.filter((x) => !x.expiry || x.expiry > c.today);
    if (!fresh.length) {
      hold('فيه منهم علب منتهية على الرف، شيلها الأول', code, item.name!);
      continue;
    }
    const enough = fresh.filter((x) => x.qty >= q.minimum).sort((a, b) => b.qty - a.qty);
    if (!enough.length) {
      hold('رصيدهم أقل من علبتين (قول «حتى لو علبة واحدة» وأضيفهم)', code, item.name!);
      continue;
    }
    const priced = enough.filter((x) => x.price);
    if (!priced.length) {
      hold('ليهم أكتر من سعر في نفس الفرع', code, item.name!);
      continue;
    }
    if (new Set(fresh.map((x) => x.price)).size > 1) {
      hold('سعرهم مختلف بين الفرعين (قول «شكري بس» أو «الشامي بس»)', code, item.name!);
      continue;
    }
    const known = Object.hasOwn(c.catalog, code);
    if (!known && /1 ?\+ ?1|\boffer\b|عرض/i.test(item.name!)) {
      hold('عليهم عرض أصلًا في اسم الصنف', code, item.name!);
      continue;
    }
    const best = priced[0];
    const percent = known ? c.catalog[code].percent : brandPercent(item.name!);
    const after = Math.round(best.price! * (100 - (q.discount || percent))) / 100;
    if (item.cost && after < item.cost) under.set(code, item.name!);
    products.push({
      code,
      name: item.name!,
      branch: best.b,
      qty: best.qty,
      price: best.price,
      day: data.day,
      expiry: best.expiry,
      percent,
      near: expiry || undefined,
    });
  }
  const noPhoto = products.filter((p) => !c.hasPhoto(p.code));
  // الجاهز بصورته الأول، واللي محتاج صورة بعده.
  products.sort((a, b) => Number(!c.hasPhoto(a.code)) - Number(!c.hasPhoto(b.code)));
  const current = data.day === c.today && c.stock?.day === data.day;
  if (expiry && other)
    lines.push(ar(other) + ' منهم أدوية أو نوعهم مش واضح من الاسم، فماعملتش عليهم عروض.');
  lines.push(
    products.length
      ? ar(products.length) +
          ' كوزمو ينفع عليهم عرض: ' +
          ar(products.length - noPhoto.length) +
          ' جاهزين بالصورة' +
          (noPhoto.length ? '، و' + ar(noPhoto.length) + ' محتاجين صورة منك' : '') +
          '.'
      : 'مفيش كوزمو جاهز للعرض بالشروط دي.'
  );
  if (products.length)
    lines.push(
      'الخصم: ' +
        (q.discount
          ? ar(q.discount) + '٪ على الكل.'
          : '٢٥٪ أو ٣٠٪ حسب البراند. لو عايز نسبة تانية قول «خليهم خصم ٤٠٪».')
    );
  const questions = Object.entries(held);
  if (questions.length)
    lines.push(
      'محتاج رأيك أو مراجعتك:',
      ...questions.map(([why, x]) => '• ' + ar(x.length) + ' ' + why)
    );
  if (under.size)
    lines.push(
      'خد بالك: ' +
        ar(under.size) +
        ' من ' +
        ar(products.length) +
        ' سعرهم بعد الخصم أقل من التكلفة المسجلة في الملف. متعلّم عليهم في التفاصيل.'
    );
  if (q.limit > MAX_DESIGNS) lines.push('أقصى عدد في المرة ' + ar(MAX_DESIGNS) + ' تصميم.');
  if (left) lines.push('وفاضل ' + ar(left) + ' صنف بعدهم في القايمة.');
  if (!current && products.length)
    lines.push(
      'ملف الرصيد بتاع ' + data.day + '. ارفع ملف النهارده وقول «اعمل التصميمات» وأجهزهم على طول.'
    );
  return {
    source,
    choice: q,
    text: lines.join('\n'),
    table:
      products.length || questions.length
        ? {
            headers: ['الكود', 'الصنف', 'الفرع', 'الرصيد', 'الصلاحية', 'قبل', 'بعد', 'الوضع'],
            rows: [
              ...products.map((p) => [
                p.code,
                p.name,
                p.branch || '',
                qtyText(p.qty),
                p.expiry?.slice(0, 7) || 'غير متاح',
                p.price!,
                Math.round(p.price! * (100 - (q.discount || p.percent!))) / 100,
                (c.hasPhoto(p.code) ? 'جاهز' : 'محتاج صورة') +
                  (under.has(p.code) ? ' · أقل من التكلفة' : ''),
              ]),
              ...questions.flatMap(([why, x]) =>
                x.map(([code, name]) => [code, name, '', '', '', '', '', why.replace(/ \(.*/, '')])
              ),
            ],
          }
        : undefined,
    products: current && products.length ? products : undefined,
  };
}

export async function loadPick(q: Choice): Promise<Outcome> {
  const pick = q.pick!;
  const [
    { supabase },
    { searchInventoryItems, loadPurchaseCategories },
    { offerCatalog },
    { getVerifiedProductImage },
  ] = await Promise.all([
    import('@/lib/supabase'),
    import('./inventory/stock'),
    import('./youssefOfferTemplate'),
    import('./youssefProductImages'),
  ]);
  const [found, catalog, saved] = await Promise.all([
    supabase.rpc('dawaa_youssef_offer_items_v1', {
      p_kind: pick.mode,
      p_from: pick.from,
      p_to: pick.to,
      p_branch: q.branch,
      p_by_qty: !!pick.byQty,
    }),
    offerCatalog().catch(() => ({})),
    loadPurchaseCategories().catch(() => ({})),
  ]);
  if (found.error) throw found.error;
  const data = found.data as PickData | null;
  const today = cairoToday();
  if (!data?.day || data.day > today || !Array.isArray(data.rows))
    throw Error('Stock evidence unavailable');
  const codes = pick.design ? pickCodes(q, data, { catalog, saved }) : [];
  const stock = codes.length ? await searchInventoryItems(codes) : null;
  return pickOutcome(q, data, {
    stock,
    catalog,
    saved,
    today,
    hasPhoto: (code) => Object.hasOwn(catalog, code) || !!getVerifiedProductImage(code),
  });
}
