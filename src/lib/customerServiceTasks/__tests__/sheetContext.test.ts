import { describe, expect, it } from 'vitest';
import type { DailyTask } from '../api';
import { TASKS_SHEET, boughtItems, buildTaskWorkbook, readTaskWorkbook, watchOut } from '../sheet';

describe('sheet context columns', () => {
  it('lists up to three items and shortens long names', () => {
    expect(boughtItems({ items: ['A', 'B', 'C', 'D'] })).toBe('A\nB\nC');
    expect(boughtItems({ items: ['X'.repeat(40)] })).toBe(`${'X'.repeat(27)}…`);
    expect(boughtItems(undefined)).toBe('');
  });

  it('says only what matters before the call', () => {
    expect(watchOut({ vip: true, complaint: 'الطلب اتأخر', cashback: 326, doctor: 'د عمر' })).toBe(
      '⭐ عميل مهم\n⚠ شكوى مفتوحة: الطلب اتأخر\n💰 رصيد كاش باك 326 ج\nبيتعامل مع د عمر'
    );
    expect(watchOut({ cashback: 9 })).toBe('');
    expect(watchOut(undefined)).toBe('');
  });

  it('puts the context in the sheet and the upload still reads the answers', async () => {
    const today = '2026-12-08';
    const task = {
      id: '11111111-1111-1111-1111-111111111111',
      queue_date: today,
      branch: 'فرع شكري',
      source: 'regular_due',
      priority: '2',
      customer_code: '5439',
      customer_name: 'احمد',
      customer_phone: '01000000000',
      reason: null,
      attempt_no: 1,
      assigned_staff_id: 's',
      assigned_name: 'x',
      result: null,
      result_label: null,
      result_note: null,
      next_followup_date: null,
      last_contact: null,
      last_followup_date: '2026-12-01',
      last_followup_by: 'هاجر',
    } as DailyTask;
    const blob = await buildTaskWorkbook(
      [task],
      today,
      'هاجر',
      [],
      {
        [task.id]: {
          items: ['TAREG 160MG'],
          cashback: 185,
          calls: 3,
          answered: 1,
          doctor: 'د عمر',
        },
      },
      'الأسبوع ده كلمتي 10 عميل · 2 منهم رجعوا اشتروا'
    );
    const ExcelJS = await import('exceljs');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await blob.arrayBuffer());
    const ws = wb.getWorksheet(TASKS_SHEET)!;
    const header = ws.getRow(5).values as unknown[];
    const at = (name: string) => header.indexOf(name);
    expect(String(ws.getCell(2, 2).value)).toContain('2 منهم رجعوا اشتروا');
    expect(ws.getCell(7, at('بيشتري إيه')).value).toBe('TAREG 160MG');
    expect(ws.getCell(7, at('خد بالك')).value).toBe('💰 رصيد كاش باك 185 ج\nبيتعامل مع د عمر');
    expect(String(ws.getCell(7, at('آخر متابعة')).value)).toContain('كلمناه 3 مرة · رد 1');
    ws.getCell(7, at('رد؟')).value = 'مردش';
    const r = await readTaskWorkbook((await wb.xlsx.writeBuffer()) as ArrayBuffer, today);
    expect(r.problems).toEqual([]);
    expect(r.updates.map((u) => [u.id, u.reach])).toEqual([[task.id, 'no_answer']]);
  });
});

describe('customer names saved as numbers', () => {
  it('shows the code instead of a number', async () => {
    const { cleanCustomerName } = await import('../tasks');
    expect(cleanCustomerName('6.66666666666666e+24', '8812')).toBe('عميل كود 8812');
    expect(cleanCustomerName('ا محمد سمير', '12')).toBe('ا محمد سمير');
  });
});

describe('customers who do not answer', () => {
  it('suggests WhatsApp after two calls with no answer', () => {
    expect(watchOut({ calls: 2 })).toBe('📵 مابيردش: ابعتيله واتساب');
    expect(watchOut({ calls: 2, answered: 1 })).toBe('');
    expect(watchOut({ calls: 1 })).toBe('');
  });
});
