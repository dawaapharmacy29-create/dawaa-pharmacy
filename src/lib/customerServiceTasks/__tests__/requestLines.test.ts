import { describe, expect, it } from 'vitest';
import {
  TEAM_ANNOUNCEMENT,
  cleanItemName,
  extractInvoiceNo,
  parseItems,
} from '@/lib/customerServiceTasks/groups';
import { isRequestChatNote } from '@/lib/customerServiceTasks/requestTextQuality';
import {
  bestMatch,
  buildIndex,
  requestProductCompatibility,
} from '@/lib/customerServiceTasks/productSearch';

const names = (details: string) => parseItems(details).map((i) => i.name);

describe('request lines that are not items', () => {
  it('drops addresses, call notes, nursing, supplier answers and mentions', () => {
    expect(names('acm novophane\nشكري القواتلي امتداد شارع كريستال عصفور')).toEqual([
      'acm novophane',
    ]);
    expect(names('Systane hydration UD 30 vial\nالطرشوبي قال مش متوفر دلوقتي')).toEqual([
      'Systane hydration UD 30 vial',
    ]);
    expect(names('هتحتاج تمريض بعد الساعة 9')).toEqual([]);
    expect(names('زاميول جل\nاحمد اجازة نتعامل بيوسف')).toEqual(['زاميول جل']);
    expect(names('بيتافوس 1 علبة\n@all')).toEqual(['بيتافوس']);
  });

  it('filters group follow-up phrases that were accidentally attached to a request', () => {
    expect(names('بتسأل عليه · د رمضان')).toEqual([]);
    expect(names('سألنا عليه أحمد إسماعيل؟')).toEqual([]);
    expect(names('و طلبتهاله · وده مش عندنا ولا في الشامي؟')).toEqual([]);
    expect(names('سينا لاكس')).toEqual(['سينا لاكس']);
  });

  it('keeps the item when the doctor signed it first', () => {
    expect(names('د تسنيم بيبرونه بابلز ناتشورال لون بينك')[0]).toBe(
      'بيبرونه بابلز ناتشورال لون بينك'
    );
    expect(names('بلنديل 5')).toEqual(['بلنديل 5']);
  });

  it('keeps the item when a note is written next to it in brackets', () => {
    expect(
      names(
        'د. شيماء Systane hydration UD 30 vial ( مش موجود صيدليات ) · الطرشوبي قال مش متوفر دلوقتي'
      )
    ).toEqual(['Systane hydration UD 30 vial']);
    // قوس من غير ملاحظة بيفضل جزء من الاسم.
    expect(names('بيرفينادون الشريط ب 550 (3)')[0]).toContain('(3)');
  });

  it('cleans the names of items saved before the fix', () => {
    expect(cleanItemName('د تسنيم بيبرونه بابلز ناتشورال لون بينك')).toBe(
      'بيبرونه بابلز ناتشورال لون بينك'
    );
    expect(cleanItemName('Disynone اقراص')).toBe('Disynone اقراص');
  });

  it('tells a message to the team from a request', () => {
    expect(TEAM_ANNOUNCEMENT.test('ريجين مستورد يا دكاترة العلبة فيها ب ممكن نرشحه @all')).toBe(
      true
    );
    expect(TEAM_ANNOUNCEMENT.test('محمد كمال 01274852066 ريجين 1 علبة')).toBe(false);
  });
});

describe('WhatsApp follow-up notes in procurement requests', () => {
  it('recognizes full follow-up sentences as notes rather than product names', () => {
    expect(isRequestChatNote('طلبنا نتابع معاها إن بلغته ب')).toBe(true);
    expect(isRequestChatNote('لما بيجي يبلغوه الإدارة بلغتنا إنه ب مخصوص عشان خاطر حضرتك طبعا')).toBe(true);
    expect(isRequestChatNote('هو احتمال يكررها تاني')).toBe(true);
    expect(isRequestChatNote('سوميناليتا')).toBe(false);
  });
});

describe('matching a hand-typed item to the catalog', () => {
  const index = buildIndex([
    { code: '101', name: 'PLENDIL 5MG 30 TAB', price: 90, sold: 40 },
    { code: '102', name: 'PLENDIL 10MG 30 TAB', price: 120, sold: 10 },
    { code: '200', name: 'DISYNONE 250MG 20 TAB', price: 60, sold: 5 },
    { code: '300', name: 'PANADOL EXTRA 24 TAB', price: 50, sold: 300 },
  ]);
  it('finds the item with its strength', () => {
    expect(bestMatch(index, 'بلنديل 5')?.code).toBe('101');
    expect(bestMatch(index, 'Disynone اقراص')?.code).toBe('200');
  });
  it('matches nothing for a name that is not an item', () => {
    expect(bestMatch(index, 'نجوي ابراهيم')).toBeNull();
    expect(bestMatch(index, '55')).toBeNull();
  });
});

describe('matching keeps the strength', () => {
  const index = buildIndex([
    { code: '101', name: 'PLENDIL 5MG 30 TAB', price: 90, sold: 40 },
    { code: '102', name: 'PLENDIL 10MG 30 TAB', price: 120, sold: 10 },
  ]);
  it('does not guess a different strength', () => {
    expect(bestMatch(index, 'بلنديل 10')?.code).toBe('102');
    expect(bestMatch(index, 'بلنديل 20')).toBeNull();
  });
});

describe('matching the requested form and version', () => {
  it('rejects a conflicting form, formulation, dose unit, or package', () => {
    expect(requestProductCompatibility('كيتوبريك 75مج أقراص', 'KETOPREK 75mg 20 CAP')).toBe(
      'conflict'
    );
    expect(
      requestProductCompatibility('isohydrin gel cleanser', 'ISOHYDRIN FOAM CLEANSER 200 ML')
    ).toBe('conflict');
    expect(requestProductCompatibility('بيبرونة بابلز ٢٨٠ مل', 'BUBBLES 150 ML')).toBe('conflict');
    expect(requestProductCompatibility('Bubbles 280 mL', 'BUBBLES NATURAL 280ML')).toBe(
      'compatible'
    );
    expect(
      requestProductCompatibility('Trimcopent 55 mcg nasal spray', 'TRIMCOPENT 55mg nasal spray')
    ).toBe('conflict');
    expect(requestProductCompatibility('كونفنتين 300 إكس آر', 'CONVENTIN 300 MG 30 CAP')).toBe(
      'incomplete'
    );
    expect(requestProductCompatibility('كونفنتين 300 إكس آر', 'CONVENTIN 300 MG SR 30 CAP')).toBe(
      'conflict'
    );
    expect(requestProductCompatibility('بيبيلاك 1 عبوة التوفير', 'BEBELAC 1 400 GM')).toBe(
      'incomplete'
    );
  });

  it('does not guess an imported version, an unspecified combo strength, or a brand with several forms', () => {
    const catalog = buildIndex([
      { code: '1', name: 'NAVIDOXINE 10 TAB', price: 10, sold: 50 },
      { code: '2', name: 'ICANDRA PLUS 50/1000 MG', price: 20, sold: 100 },
      { code: '3', name: 'ACM NOVOPHANE ANTI HAIR LOSS LOTION', price: 20, sold: 10 },
      { code: '4', name: 'ACM NOVOPHANE 60 CAP', price: 30, sold: 1000 },
      { code: '5', name: 'PLENDIL 10 MG 5 TAB', price: 30, sold: 1000 },
    ]);
    expect(bestMatch(catalog, 'navidoxine مستورد')).toBeNull();
    expect(bestMatch(catalog, 'ICANDRA PLUS')).toBeNull();
    expect(bestMatch(catalog, 'ICANDRA PLUS 50/1000')).toMatchObject({ code: '2' });
    expect(bestMatch(catalog, 'ACM NOVOPHANE')).toBeNull();
    expect(bestMatch(catalog, 'ACM NOVOPHANE لوشن')).toMatchObject({ code: '3' });
    expect(bestMatch(catalog, 'بلنديل 5')).toBeNull();
  });
});

describe('the invoice number in a follow-up', () => {
  it('reads it however the doctor wrote it', () => {
    expect(extractInvoiceNo('عميله نتابع معاها فاتورة 84380')).toBe('84380');
    expect(extractInvoiceNo('#84380 نطمن عليها')).toBe('84380');
    expect(extractInvoiceNo('ف ٨٤٣٨٠ نطمن')).toBe('84380');
    expect(extractInvoiceNo('كود 19772 نطمن عليها')).toBeNull();
  });
});
