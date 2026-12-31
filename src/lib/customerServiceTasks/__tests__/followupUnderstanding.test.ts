import { describe, expect, it } from 'vitest';
import { buildIndex } from '../productSearch';
import {
  cleanNote,
  followupBrief,
  followupDue,
  understandFollowup,
} from '../followupUnderstanding';

const day = '2026-11-24'; // الاتنين
const catalog = buildIndex([
  { code: '1', name: 'AUGMENTIN 1GM 14 TAB', price: 210, sold: 200 },
  { code: '2', name: 'CONCOR 5 30TAB', price: 72, sold: 90 },
  { code: '3', name: 'PANADOL EXTRA 24 TAB', price: 58, sold: 300 },
]);

describe('reading a follow-up message', () => {
  it('reads a family member who is ill as a health check on them', () => {
    const u = understandFollowup('بنتها تعبانه نتطمن عليها 10240 د دنيا', day);
    expect(u.kind).toBe('health');
    expect(u.patient).toBe('بنتها');
    expect(u.female).toBe(true);
    expect(u.action).toContain('على بنتها');
    expect(u.note).toBe('بنتها تعبانه نتطمن عليها');
  });

  it('reads a price question with the item and the day to call', () => {
    const u = understandFollowup('كانت طلبت تسعير اوجمنتين نكلمها بعد يومين', day, catalog);
    expect(u.kind).toBe('price');
    expect(u.items).toEqual(['AUGMENTIN 1GM']);
    expect(u.dueDate).toBe('2026-11-26');
    expect(u.dueLabel).toBe('بعد يومين');
  });

  it('reads chronic treatment running out, shortages and complaints', () => {
    expect(understandFollowup('علاج الضغط الشهري هيخلص الاسبوع ده Concor 5', day).kind).toBe(
      'refill'
    );
    expect(understandFollowup('Concor 5', day).items).toEqual(['Concor 5']);
    expect(understandFollowup('الصنف كان ناقص نبلغه لما يتوفر', day).kind).toBe('shortage');
    expect(understandFollowup('العميل زعلان عشان الطلب اتاخر ضروري', day)).toMatchObject({
      kind: 'complaint',
      urgent: true,
    });
    expect(understandFollowup('صباح الخير', day).kind).toBe('general');
  });

  it('does not take a word inside another one', () => {
    expect(understandFollowup('هيعدي بردو بكرة', day).kind).toBe('general');
  });

  it('reads the day the doctor asked for', () => {
    expect(followupDue('نكلمه بكره', day)?.date).toBe('2026-11-25');
    expect(followupDue('نتابع بعد 3 ايام', day)?.date).toBe('2026-11-27');
    expect(followupDue('يوم الخميس', day)?.date).toBe('2026-11-26');
    expect(followupDue('ميعاد 2/12', day)?.date).toBe('2026-12-02');
    expect(followupDue('نتابع', day)).toBeNull();
  });

  it('takes out the number, the code and the signature, and writes the line for the sheet', () => {
    expect(cleanNote('العميل ده 01012345678 محتاج متابعة د/ علا')).toBe('العميل ده محتاج متابعة');
    const u = understandFollowup('كانت طلبت تسعير اوجمنتين نكلمها بعد يومين', day, catalog);
    expect(followupBrief(u, 'د دنيا').split('\n')).toEqual([
      expect.stringMatching(/^سأل على سعر وماشتراش: /),
      'الأصناف: AUGMENTIN 1GM',
      'الميعاد: بعد يومين',
      'كلام د دنيا: كانت طلبت تسعير اوجمنتين نكلمها بعد يومين',
    ]);
  });
});

describe('what the doctor really means', () => {
  const cat = buildIndex([
    { code: '1', name: 'GINIPIN 10 MG 20 TAB', price: 50, sold: 20 },
    { code: '2', name: 'PENTASA 500MG 50 TAB', price: 300, sold: 20 },
    { code: '3', name: 'DOZOVA ASHWAGANDA 30 CAP', price: 400, sold: 20 },
    { code: '4', name: 'LIMITLESS ALLZYME 30 CAP', price: 400, sold: 20 },
  ]);
  it('reads an alternative she accepted, an important customer and the points system', () => {
    const u = understandFollowup(
      'عميله مهتمه بالكوزمو صاحبه مريم بتاع البيوتي سنتر اللي جنبنا كانت عايزه ليمتليس ومان وكلمتها على دوزوفا مكانه واقتنعت بيه شرحتلها نظام البوينتس عايزين نبقى نتابع معاها',
      day,
      cat
    );
    expect(u.kind).toBe('alternative');
    // «جنبنا» و«البوينتس» مش أصناف.
    expect(u.items).toEqual(['LIMITLESS ALLZYME', 'DOZOVA ASHWAGANDA']);
    expect(u.action).toContain('DOZOVA ASHWAGANDA اللي أخدته بدل LIMITLESS ALLZYME');
    expect(u.action).toContain('عميلة مهمة');
    expect(u.action).toContain('البوينتس');
  });
  it('reads a problem in a lab result as her health, not a complaint about us', () => {
    const u = understandFollowup('نسبة الهيموجلوبين عندها فيها مشكلة نطمن عليها بعد اسبوع', day);
    expect(u.kind).toBe('health');
    expect(u.action).toContain('نتيجة التحليل');
    expect(understandFollowup('العميله عندها مشكلة في الطلب اتاخر', day).kind).toBe('complaint');
  });
});

describe('an alternative without other words', () => {
  it('reads «مكانه» and «بدله» alone', () => {
    expect(understandFollowup('اخدت دوزوفا مكانه نتابع معاها', day).kind).toBe('alternative');
    expect(understandFollowup('خد بدله نشوف رأيه', day).kind).toBe('alternative');
  });
});

describe('interests and feelings', () => {
  it('reads what the customer cares about', () => {
    const u = understandFollowup('عميله مهتمه بالبشره نعرض عليها الجديد', day);
    expect(u.kind).toBe('interest');
    expect(u.action).toContain('العناية بالبشرة والتجميل');
  });
  it('adds the interest and the feeling to another kind', () => {
    const u = understandFollowup('عميله مهتمه بالكوزمو اخدت دوزوفا مكانه وكانت مبسوطة', day);
    expect(u.kind).toBe('alternative');
    expect(u.action).toContain('العناية بالبشرة');
    expect(u.action).toContain('مبسوطة');
  });
});

describe('words with spaces between them', () => {
  it('reads «فقر دم» as health and «صاحبة صالون» as important', () => {
    expect(understandFollowup('عندها فقر دم ومشكلة نطمن عليها', day).kind).toBe('health');
    expect(understandFollowup('صاحبة صالون جنبنا نتابع معاها', day).action).toContain('عميلة مهمة');
  });
});

describe('words that used to be misread', () => {
  const names = [
    'CAMINA SHOWER GEL',
    'CAPRY TOP CREAM',
    'NOFLU 20 TAB',
    'GOLD HYDRO GEL',
    'LOSAR50 MG',
  ];
  const list = buildIndex(names.map((name, i) => ({ code: `${i}`, name, price: 10, sold: 50 })));
  it('reads «فولو اب» as a follow-up, not the father', () => {
    const u = understandFollowup('عاوزين نفلو اب معاه عاوز واحده كمان', day, list);
    expect(u.patient).toBeNull();
    expect(u.items).toEqual([]);
    expect(understandFollowup('والدها تعبان نعمل فولو اب', day).patient).toBe('والدها');
  });
  it('takes no product from everyday words, and no apology from the digestive system', () => {
    expect(understandFollowup('روشتة جلدية نشوف اخبار حرقان الزور', day, list).items).toEqual([]);
    expect(understandFollowup('مشكله ف الجهاز الهضمي نطمن عليه', day).kind).toBe('health');
    expect(understandFollowup('عايزين نوفر هيرو دايجست', day).extras.join()).not.toContain('الشعر');
  });
});
