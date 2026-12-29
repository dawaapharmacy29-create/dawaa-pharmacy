import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { planAssistant } from '../../src/lib/youssefIntent';
import {
  brandPercent,
  isCosmetic,
  pickOutcome,
  type PickData,
} from '../../src/lib/youssefOfferItems';
vi.mock('@/supabaseClient', () => ({ supabase: {} }));

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-29T10:00:00Z'));
});
afterAll(() => {
  vi.useRealTimers();
});
const one = (s: string, last?: any, code?: string) => {
  const steps = planAssistant(s, [], null, code, last);
  expect(steps, s).toHaveLength(1);
  return steps[0] as any;
};
describe('picking items by description', () => {
  it.each([
    'هاتلي تفاصيل الاصناف اللي هتنتهي الصلاحيه ف شهر 2 و اعملي عليها عروض و تصميمات',
    'الأصناف اللي صلاحيتها هتنتهي في شهر ٢ اعملي عليها عروض',
    'اعمل عروض على اللي هينتهي في فبراير',
    'شوفلي ايه اللي صلاحيته شهر اتنين وصمم عليهم ستوريز',
    'عايز تصميمات للحاجات اللي اكسبيرها شهر 2',
    'هات الاصناف اللي هتنتهي شهر 2 واعملي عليهم خصم',
    'صلاحيات شهر 2 اعمل عليها عرض 3 أيام',
    'اعمل عرض على الحاجات اللي تاريخها شهر 2',
    'هات اللي هيخلص تاريخه شهر 2 واعمل عليه عرض',
    'الاصناف اللي هتكسبر شهر 2 اعملي عليها تصميمات',
    'نزلي عروض على اللي هينتهي شهر 2',
  ])('February offers: %s', (s) => {
    const step = one(s);
    expect(step.kind, s).toBe('pick');
    expect(step.choice.pick).toMatchObject({
      mode: 'expiry',
      from: '2027-02-01',
      to: '2027-02-28',
      design: true,
    });
  });
  it.each([
    ['هاتلي الاصناف اللي هتنتهي في شهر 2 و 3', '2027-02-01', '2027-03-31'],
    ['الاصناف اللي صلاحيتها هتخلص لحد شهر 4', '2026-12-01', '2027-04-30'],
    ['الاصناف اللي هتنتهي قبل شهر 4', '2026-12-01', '2027-03-31'],
    ['ايه اللي هينتهي الشهر الجاي', '2027-01-01', '2027-01-31'],
    ['الاصناف اللي صلاحيتها هتنتهي خلال 3 شهور', '2026-12-01', '2027-03-31'],
    ['الاصناف اللي صلاحيتها من شهر 11 لحد شهر 1', '2027-11-01', '2028-01-31'],
    ['صلاحيات شهر 12', '2026-12-01', '2026-12-31'],
  ])('%s', (s, from, to) => {
    const step = one(s);
    expect(step.kind, s).toBe('pick');
    expect(step.choice.pick).toMatchObject({ from, to, design: false });
  });
  it('uses three months when no month is said', () => {
    for (const s of [
      'ايه الحاجات اللي قربت تنتهي واعملي عليها عروض',
      'شوف اللي صلاحيته قربت وصمملي عليه عروض',
    ])
      expect(one(s), s).toMatchObject({
        kind: 'pick',
        choice: { pick: { design: true, to: '2027-03-31' } },
      });
    expect(one('عاوز اعمل عروض ع الكوزمو اللي بيمشي')).toMatchObject({
      kind: 'pick',
      choice: { pick: { mode: 'top', design: true } },
    });
  });
  it.each([
    'اعملي عروض على اهم 50 صنف عندي في الكوزمو',
    'اعمل تصميمات لاكتر 50 صنف كوزمو مبيعا',
    'عروض على أهم ٥٠ صنف كوزمو',
    'هاتلي أكتر 50 منتج بيتباع في الكوزمو واعملي عليهم عروض',
    'صمم ستوري لأهم 50 منتج عناية',
  ])('top 50: %s', (s) => {
    const step = one(s);
    expect(step.kind, s).toBe('pick');
    expect(step.choice).toMatchObject({
      limit: 50,
      durationDays: 3,
      cosmetics: true,
      pick: { mode: 'top', design: true, from: '2026-09-30', to: '2026-12-29' },
    });
  });
  it('reads branch, discount, count and period', () => {
    expect(one('اعمل عروض خصم 40% على اهم 20 صنف كوزمو في شكري اخر 30 يوم').choice).toMatchObject({
      limit: 20,
      discount: 40,
      branch: 'فرع شكري',
      pick: { from: '2026-11-30' },
    });
    expect(one('اكتر الاصناف مبيعا').choice).toMatchObject({ limit: 20, pick: { design: false } });
    expect(one('اعمل عروض على اهم 10 اصناف بسعر 100 جنيه').kind).toBe('clarify');
  });
  it('continues the last list only', () => {
    const list = one('هاتلي الاصناف اللي هتنتهي في شهر 2').choice;
    for (const s of [
      'اعمل عليهم عروض',
      'اعملي عليها عروض وتصميمات',
      'اعمل التصميمات',
      'جهز العروض',
    ])
      expect(one(s, list), s).toMatchObject({
        kind: 'pick',
        choice: { pick: { design: true, from: '2027-02-01' } },
      });
    const offers = one('اعمل عليهم عروض', list).choice;
    expect(one('خليهم خصم 40%', offers).choice).toMatchObject({
      discount: 40,
      pick: { design: true },
    });
    expect(one('شكري بس', offers).choice.branch).toBe('فرع شكري');
    for (const s of ['حتى لو علبة واحدة', 'ضيف اللي ليهم علبة واحدة', 'وحتى لو علبه واحده'])
      expect(one(s, offers), s).toMatchObject({
        kind: 'pick',
        choice: { minimum: 1, pick: { design: true } },
      });
    expect(one('خليهم 10 بس', offers).choice.limit).toBe(10);
    expect(one('اعمل عليهم عروض').kind).not.toBe('pick');
  });
  it('leaves other requests alone', () => {
    for (const s of [
      'اعمل ستوري عرض 3 أيام لغسول نورماديرم فيشي',
      'مبيعات شكري الشهر ده',
      'اكتر دكتور مبيعات',
      'اخصم من هاجر 100 جنيه بسبب التأخير',
      'رواكد الكوزمو 60 يوم',
      'اقل الاصناف مبيعا',
      'الأصناف اللي قربت تنتهي',
      'اعمل ستوري كود 14277 بسعر 500',
      'اكبر الموردين الشهر ده',
      'اهم العملاء',
      'مرتجعات شهر 12',
    ])
      expect(
        planAssistant(s).some((x) => x.kind === 'pick'),
        s
      ).toBe(false);
    const both = planAssistant('مبيعات امبارح وهات الاصناف اللي هتنتهي في شهر 2');
    expect(both.map((x) => x.kind)).toEqual(['report', 'pick']);
  });
});
describe('building the offers', () => {
  it('separates cosmetics from medicines', () => {
    for (const n of [
      'Cerave Moisturising Lotion 473 ml',
      'OGX SHAMPOO ARGAN 385 ML',
      'BIOLIQ DERMO acne prone skin serum 15 ml',
      'bobana whitening milk mask menthol 250 ml',
      'nivea shower gel 250 ml',
    ])
      expect(isCosmetic(n, '1', false), n).toBe(true);
    for (const n of [
      'Jardiance 10mg 30 tabs',
      'VASCON DROPS',
      'FUCIDIN CREAM 30 GM',
      'MOLFIX JUMBO PANTES 7',
      'HERO BABY MILK 2',
      'brucare cream 15 gm aug',
      'LANTUS SOLOSTAR',
      'GOLD  plus vag cleanser 250 ML',
      'S 10',
    ])
      expect(isCosmetic(n, '1', false), n).toBe(false);
    expect(brandPercent('la roche posay x')).toBe(25);
    expect(brandPercent('nivea x')).toBe(30);
  });
  const row = (code: string, name: string, branch: string, qty = 4) => ({
    code,
    name,
    branch,
    qty,
    value: 100,
    expiry: '2027-02-01',
  });
  const stock = (code: string, name: string, a: any = {}, b: any = {}) => ({
    code,
    name,
    shokry: a.qty ?? 0,
    shami: b.qty ?? 0,
    cost: 50,
    stock_shokry: { low: a.price ?? null, high: a.price ?? null, expiry: a.expiry ?? '2027-02-01' },
    stock_shami: { low: b.price ?? null, high: b.price ?? null, expiry: b.expiry ?? '2027-02-01' },
  });
  const data: PickData = {
    day: '2026-12-29',
    total: 6,
    rows: [
      row('1001', 'nivea cream', 'فرع شكري'),
      row('1002', 'cerave lotion', 'فرع شكري'),
      row('1002', 'cerave lotion', 'فرع الشامي'),
      row('1003', 'ogx shampoo', 'فرع الشامي', 1),
      row('1004', 'Jardiance 10mg 30 tabs', 'فرع شكري'),
      row('1005', 'bobana body lotion 1+1 offer', 'فرع شكري'),
    ],
  };
  const context: any = {
    today: '2026-12-29',
    catalog: { 1001: { percent: 30 } },
    saved: {},
    hasPhoto: (c: string) => c === '1001',
    stock: {
      day: '2026-12-29',
      rows: [
        stock('1001', 'nivea cream', { qty: 4, price: 100 }),
        stock('1002', 'cerave lotion', { qty: 4, price: 100 }, { qty: 9, price: 120 }),
        stock('1003', 'ogx shampoo', {}, { qty: 1, price: 80 }),
        stock('1005', 'bobana body lotion 1+1 offer', { qty: 4, price: 90 }),
      ],
    },
  };
  const q = () => one('هات الاصناف اللي هتنتهي في شهر 2 واعمل عليها عروض').choice;
  it('designs what is complete and asks once about the rest', () => {
    const r = pickOutcome(q(), data, context);
    expect(r.products).toEqual([
      expect.objectContaining({ code: '1001', percent: 30, near: true, branch: 'فرع شكري' }),
    ]);
    expect(r.text).toMatch(/سعرهم مختلف بين الفرعين/);
    expect(r.text).toMatch(/أقل من علبتين/);
    expect(r.text).toMatch(/عرض أصلًا/);
    expect(r.text).toMatch(/ماعملتش عليهم عروض/);
    expect(r.table!.rows).toHaveLength(4);
  });
  it('resolves the price question by branch and one-box rule', () => {
    const shami = pickOutcome(
      { ...q(), branch: 'فرع الشامي', minimum: 1 },
      { ...data, rows: data.rows.filter((r) => r.branch === 'فرع الشامي') },
      context
    );
    expect(shami.products!.map((x) => [x.code, x.price])).toEqual([
      ['1002', 120],
      ['1003', 80],
    ]);
  });
  it('does not design from an old stock file', () => {
    const r = pickOutcome(
      q(),
      { ...data, day: '2026-12-28' },
      { ...context, stock: { ...context.stock, day: '2026-12-28' } }
    );
    expect(r.products).toBeUndefined();
    expect(r.text).toMatch(/ارفع ملف النهارده/);
  });
});
