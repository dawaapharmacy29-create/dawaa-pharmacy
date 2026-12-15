import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { parseInvoiceFile } from '@/lib/invoiceImporter';

const file = (rows: unknown[][]): ArrayBuffer => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Sales Bills');
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
};

describe('parseInvoiceFile: which B-Connect report it is', () => {
  it('refuses the items report instead of saving a fake invoice per item line', () => {
    const result = parseInvoiceFile(
      file([
        ['فاتورة', 'نوع', 'كود', 'عميل', 'تاريخ', 'عددأصناف', 'صافى الفاتورة', 'م', 'ك.صنف', 'صنف', 'كمية', 'وحدة', 'سعر بيع'],
        [86003, 'كاش', 14342, 'عميل', 46362.0041, 3, 130, 2, 'W', 'DISTILLED WATER', 1, 'علبة', 5],
      ]),
      'items.xlsx'
    );
    expect(result.rows).toHaveLength(0);
    expect(result.errors[0].message).toContain('ملف مبيعات الأصناف');
  });

  it('still reads the invoices report', () => {
    const result = parseInvoiceFile(
      file([
        ['فواتير المبيعات'],
        ['المخزن', 'الرقم', 'النوع', 'الكود', 'العميل', 'التاريخ', 'ع.أصناف', 'ق.الفاتورة', 'ق.بعد الخصم', 'ق.الصافى', 'المستخدم', 'النوع'],
        ['الادارة فرع شكري', 87569, 'كاش', 7, 'عميل الصيدلية', 46371.6631, 1, 53, 50, 50, 'د عمرو صلاح', 'تم حفظها'],
      ]),
      'sales.xlsx'
    );
    expect(result.errors).toHaveLength(0);
    expect(result.rows.map((r) => [r.invoiceNumber, r.amount])).toEqual([['87569', 50]]);
  });
});
