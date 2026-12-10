import { describe, expect, it } from 'vitest';
import { invoicesWithItems, summarizeItems, type CustomerHistory } from '../customerFile';
import { EXPORT_COLUMNS, exportItemRows, exportRows } from '../leadWorkspace';

const h: CustomerHistory = {
  invoices: [
    { day: '2026-12-09', branch: 'فرع شكري', number: '86586', amount: 1715, seller: 'د دنيا' },
    { day: '2026-12-01', branch: 'فرع الشامي', number: '13554', amount: 300, seller: null },
  ],
  lines: [
    { day: '2026-12-09', branch: 'فرع شكري', number: '86586', name: 'توصيل منزلي', qty: 1, value: 15 },
    { day: '2026-12-09', branch: 'فرع شكري', number: '86586', name: 'Entresto 50mg 28 tabs', qty: 1, value: 1700 },
    { day: '2026-12-01', branch: 'فرع الشامي', number: '13554', name: 'entresto  50mg 28 TABS', qty: 2, value: 300 },
    // نفس رقم الفاتورة في الفرع التاني مش بتاعها
    { day: '2026-12-09', branch: 'فرع الشامي', number: '86586', name: 'Panadol', qty: 1, value: 40 },
  ],
  lead_followups: [],
};

describe('customer history', () => {
  it('puts each invoice with its own items, without delivery', () => {
    const list = invoicesWithItems(h);
    expect(list[0].items.map((i) => i.name)).toEqual(['Entresto 50mg 28 tabs']);
    expect(list[1].items.map((i) => i.qty)).toEqual([2]);
  });

  it('counts each product once per invoice, case and spaces ignored', () => {
    const items = summarizeItems(h.lines);
    expect(items[0]).toMatchObject({ times: 2, qty: 3, value: 2000, first: '2026-12-01', last: '2026-12-09' });
    expect(items.map((i) => i.name)).not.toContain('توصيل منزلي');
  });

  it('exports one clean row per customer, each fact in its own column', () => {
    const customer = {
      code: '3042',
      branches: 'فرع شكري + فرع الشامي',
      name: 'محمد مقبل ش(P450)',
      phone: '01000000000',
      tags: 'عروض، علاج شهري',
      stage: 'due',
      first_day: '2026-01-15',
      last_day: '2026-12-08',
      visits_365: 62,
      spend_365: 54603,
      spend_30: 4124,
      med_gap: 3,
      top_items: 'Depakine Chrono 500 mg ×4، TELFAST 120 MG ×2',
      lead_last: { at: '2026-12-10', reach: 'answered', outcome: null, note: 'هيعدي بكره', next_on: '2026-12-13' },
      team_last: { day: '2026-12-07', staff: 'هاجر', result: 'اتبعتت رسالة' },
    };
    const [row] = exportRows([customer], '2026-12-10');
    const col = (h: string) => row[EXPORT_COLUMNS.findIndex((c) => c.header === h)];
    expect(row).toHaveLength(EXPORT_COLUMNS.length);
    expect(col('الاسم')).toBe('محمد مقبل');
    expect(col('الفرع')).toBe('شكري + الشامي');
    expect(col('من كام يوم')).toBe(2);
    expect(col('حالته')).toBe('ميعاده جه');
    expect(col('ملاحظتك')).toBe('هيعدي بكره');
    expect(col('المتابعة الجاية')).toBe('2026-12-13');
    expect(col('مين ونتيجتها')).toBe('هاجر: اتبعتت رسالة');
    expect(col('أكتر أصناف بيشتريها')).toBe('Depakine Chrono 500 mg ×4\nTELFAST 120 MG ×2');
    expect(exportItemRows([customer])).toEqual([
      ['3042', 'محمد مقبل', 'Depakine Chrono 500 mg', 4],
      ['3042', 'محمد مقبل', 'TELFAST 120 MG', 2],
    ]);
  });
});
