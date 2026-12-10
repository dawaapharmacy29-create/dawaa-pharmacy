import { describe, expect, it } from 'vitest';
import { cleanGroupName, parseLeadSheet, splitCodes } from '../leadWorkspace';

describe('lead customers sheet', () => {
  it('splits several codes in one cell and reads Arabic digits', () => {
    expect(splitCodes('8295/8107')).toEqual(['8295', '8107']);
    expect(splitCodes('١٢١٣')).toEqual(['1213']);
    expect(splitCodes('')).toEqual([]);
  });

  it('cleans the group title', () => {
    expect(cleanGroupName('١. عملاء سحبوا مبالغ كبيرة واختفوا — محتاجين خطة استرجاع — 8 عميل')).toBe(
      'عملاء سحبوا مبالغ كبيرة واختفوا — محتاجين خطة استرجاع'
    );
  });

  it('reads groups, plans, notes and the follow-up log from the VIP sheet layout', () => {
    const parsed = parseLeadSheet([
      {
        name: 'العملاء',
        rows: [
          ['م', 'اسم العميل', 'كود العميل', 'أعلى قيمة فاتورة', '', '', '', 'الخطة المستهدفة', 'ملاحظات خاصة'],
          ['١. عملاء سحبوا واختفوا — 2 عميل', '', '', '', '', '', '', 'مكالمة شخصية', ''],
          [1, 'ناهد محمد', '1213', 5434, '', '', '', '', 'مسافرة'],
          [2, 'ابراهيم شاكر', '8295/8107', 6865, '', '', '', '', ''],
          ['٢. منتظمون كل أسبوع — 1 عميل', '', '', '', '', '', '', 'تذكير قبل الصرف', ''],
          [3, 'عميل تالت', '13418', 100, '', '', '', '', ''],
        ],
      },
      {
        name: 'متابعة الرسائل والمكالمات',
        rows: [
          ['م', 'اسم العميل', 'كود العميل', 'التصنيف', 'رسالة اطمئنان واتساب', 'مكالمة هاتفية', 'تاريخ', 'ملاحظات'],
          [1, 'ابراهيم شاكر', '8295/8107', '', '✓', '', '', 'بعتنا واتساب 12/8'],
        ],
      },
    ]);
    expect(parsed.groups).toEqual(['عملاء سحبوا واختفوا', 'منتظمون كل أسبوع']);
    expect(parsed.rows).toHaveLength(3);
    expect(parsed.rows[0]).toMatchObject({ codes: ['1213'], group: 'عملاء سحبوا واختفوا', plan: 'مكالمة شخصية', note: 'مسافرة' });
    expect(parsed.rows[1]).toMatchObject({ codes: ['8295', '8107'], note: 'من الشيت: واتساب ✓ · بعتنا واتساب 12/8' });
    expect(parsed.rows[2]).toMatchObject({ group: 'منتظمون كل أسبوع', plan: 'تذكير قبل الصرف', note: null });
  });
});
