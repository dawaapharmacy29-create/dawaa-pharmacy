import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { parseInvoiceFile } from '@/lib/invoiceImporter';
import {
  heldDeduction,
  heldMessage,
  heldProblem,
  rowsByBranch,
  rowsToImport,
  syncPayload,
  type HeldInvoice,
} from '../heldInvoices';

const HEAD = [
  'الرقم',
  'النوع',
  'الكود',
  'العميل',
  'التاريخ',
  'ق.الصافى',
  'المستخدم',
  'ملاحظات',
  'النوع',
];
function file(rows: unknown[][]) {
  const ws = XLSX.utils.aoa_to_sheet([['فواتير المبيعات'], HEAD, ...rows]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 's');
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
}
// ٣/١٢ و ٤/١٢ و ١١/١٢ بأرقام إكسيل.
const parsed = () =>
  parseInvoiceFile(
    file([
      [86917, 'توصيل منزلى', 3790, 'ايه', 46367.735, 251, 'د دنيا الخولي', 'هتحول بكرة', 'معلقة'],
      [86918, 'كاش', 20086, 'احمد', 46367.737, 468, 'د دنيا الخولي', '', 'تم حفظها'],
      [85621, 'توصيل منزلى', 1221, 'يونس', 46359.81, 198.8, 'د عمر', '', 'معلقة'],
      [85805, 'توصيل منزلى', 4502, 'هاجر', 46360.88, 52, 'د عمر', '', 'تم حفظها'],
      [85700, 'كاش', 10, 'منى', 46360.1, 70, 'د عمر', '', 'تم حفظها'],
    ]),
    'x.xlsx',
    'فرع شكري'
  ).rows;

const held = (x: Partial<HeldInvoice>): HeldInvoice => ({
  id: '1',
  branch: 'فرع شكري',
  number: '1',
  day: '2026-12-01',
  at: '',
  code: null,
  customer: 'منى',
  net: 52,
  seller: 'د عمر',
  staff_id: null,
  staff_name: null,
  driver: null,
  note: null,
  note_kind: null,
  note_due: null,
  closed_at: null,
  note_days: 0,
  hours: 30,
  seen_at: '',
  grace_until: null,
  state: 'open',
  marks: [],
  pending: 0,
  deducted: 0,
  ...x,
});

describe('held invoices', () => {
  it('takes 50 a day and never more than 100 on one invoice', () => {
    expect(heldDeduction({ pending: 1, deducted: 0 })).toBe(50);
    expect(heldDeduction({ pending: 4, deducted: 0 })).toBe(100);
    expect(heldDeduction({ pending: 2, deducted: 50 })).toBe(50);
    expect(heldDeduction({ pending: 1, deducted: 100 })).toBe(0);
    expect(heldDeduction({ pending: 1, deducted: 200 })).toBe(0);
  });

  it('reads the held ones out of the sales file', () => {
    const p = syncPayload(parsed(), '2026-12-11');
    expect([p.p_from, p.p_to]).toEqual(['2026-12-03', '2026-12-11']);
    expect(p.p_held.map((h) => [h.n, h.seller, h.note, h.note_kind, h.note_due])).toEqual([
      ['86917', 'د دنيا الخولي', 'هتحول بكرة', 'clear', '2026-12-12'],
      ['85621', 'د عمر', '', null, null],
    ]);
    expect(p.p_held[0].at).toMatch(/^2026-12-11T17:38/);
    expect(p.p_saved.map((s) => s[0])).toEqual(['86918', '85805', '85700']);
  });

  it('saves only the new days of a ten-day file, plus what was held', () => {
    const keep = rowsToImport(parsed(), '2026-12-10', [{ number: '85805', day: '2026-12-04' }]);
    expect(keep.map((r) => r.invoiceNumber)).toEqual(['86917', '86918', '85621', '85805']);
    // اترفع بعد انقطاع: ولا يوم يضيع.
    expect(rowsToImport(parsed(), '2026-12-04', [])).toHaveLength(5);
    expect(rowsToImport(parsed(), null, [])).toHaveLength(5);
  });

  it('asks only about invoices older than a day without a live note', () => {
    const T = '2026-12-11';
    expect(heldProblem(held({ hours: 20 }), T)).toBeNull();
    expect(heldProblem(held({}), T)).toBe('من غير ملحوظة');
    expect(heldProblem(held({ note: 'هتحول', note_kind: 'weak' }), T)).toBe(
      'الملحوظة ناقصة: إمتى؟'
    );
    expect(
      heldProblem(held({ note: 'هتحول بكرة', note_kind: 'clear', note_due: T, hours: 200 }), T)
    ).toBeNull();
    expect(
      heldProblem(held({ note: 'هتحول بكرة', note_kind: 'clear', note_due: '2026-12-10' }), T)
    ).toBe('ميعاد الملحوظة فات (10/12)');
    expect(heldMessage([held({ hours: 20 })], 'فرع شكري', T)).toBe('');
    expect(heldMessage([held({})], 'فرع شكري', T)).toContain(
      '• 1 · منى · 52 ج · د عمر · بقالها يوم · من غير ملحوظة'
    );
  });
});

describe('rowsByBranch', () => {
  const known = ['فرع شكري', 'فرع الشامي'] as const;
  it('splits a file for all stores into one group per branch, in branch order', () => {
    const rows = [
      { branch: 'فرع الشامي', n: 1 },
      { branch: 'فرع شكري', n: 2 },
      { branch: 'فرع الشامي', n: 3 },
    ];
    expect(rowsByBranch(rows, 'فرع شكري', known)).toEqual([
      { branch: 'فرع شكري', rows: [{ branch: 'فرع شكري', n: 2 }] },
      {
        branch: 'فرع الشامي',
        rows: [
          { branch: 'فرع الشامي', n: 1 },
          { branch: 'فرع الشامي', n: 3 },
        ],
      },
    ]);
  });
  it('puts a row with no known branch with the branch picked on the page', () => {
    const rows = [
      { branch: '', n: 1 },
      { branch: 'فرع الشامي', n: 2 },
    ];
    expect(rowsByBranch(rows, 'فرع الشامي', known)).toEqual([
      {
        branch: 'فرع الشامي',
        rows: [
          { branch: '', n: 1 },
          { branch: 'فرع الشامي', n: 2 },
        ],
      },
    ]);
  });
});
