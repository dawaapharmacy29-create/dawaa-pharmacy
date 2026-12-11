import { describe, expect, it } from 'vitest';
import {
  DEDUCTION_AMOUNT,
  isDeductible,
  confirmedDeductions,
  pairTransfers,
  deductionSuspects,
  errorPlace,
  errorReasons,
  transferData,
  transferDoubts,
  type TransferDay,
  transferIssues,
  transferProgress,
  transferUnitOnly,
  type DoctorError,
  type TransferPurchase,
  type TransferSale,
} from '../morning';

const purchase = (
  serial: string,
  net: number,
  at: string,
  extra: Partial<TransferPurchase> = {}
): TransferPurchase => ({
  store: 'الادارة فرع شكري',
  serial,
  invoice_at: at,
  supplier_name: 'دواء الشامي',
  supplier_invoice_no: null,
  items: 1,
  net,
  entered_by: 'نور',
  note: null,
  lines: [],
  check: null,
  ...extra,
});

const sale = (
  invoice: string,
  net: number,
  at: string,
  extra: Partial<TransferSale> = {}
): TransferSale => ({
  invoice,
  at,
  net,
  seller: 'د اميرة',
  lines: 1,
  note: null,
  items: [],
  check: null,
  ...extra,
});

describe('pairTransfers', () => {
  it('pairs by the sale number written on the purchase before anything else', () => {
    const r = pairTransfers(
      [purchase('13034', 51, '2026-11-22 10:00', { supplier_invoice_no: '83881' })],
      [sale('83880', 51, '2026-11-22 10:01'), sale('83881', 60, '2026-11-22 09:00')]
    );
    expect(r.pairs).toHaveLength(1);
    expect(r.pairs[0].sale.invoice).toBe('83881');
    expect(r.pairs[0].how).toBe('number');
    expect(r.salesOnly.map((s) => s.invoice)).toEqual(['83880']);
  });

  it('pairs the same value to the nearest sale and uses each sale once', () => {
    const r = pairTransfers(
      [purchase('1', 70, '2026-11-22 19:25'), purchase('2', 70, '2026-11-22 22:00')],
      [sale('a', 70, '2026-11-22 21:59'), sale('b', 70, '2026-11-22 19:27')]
    );
    const bySerial = Object.fromEntries(r.pairs.map((p) => [p.purchase.serial, p.sale.invoice]));
    expect(bySerial).toEqual({ '1': 'b', '2': 'a' });
    expect(r.purchasesOnly).toHaveLength(0);
  });

  it('prefers the same value with the same number of lines', () => {
    const r = pairTransfers(
      [purchase('1', 100, '2026-11-22 12:00', { items: 3 })],
      [
        sale('near', 100, '2026-11-22 12:01', { lines: 1 }),
        sale('far', 100, '2026-11-22 08:00', { lines: 3 }),
      ]
    );
    expect(r.pairs[0].sale.invoice).toBe('far');
    expect(r.pairs[0].how).toBe('value_items');
  });

  it('pairs by the item codes when the purchase report came with its items', () => {
    const line = (code: string) => ({ code, name: code, qty: 1, price: 10, total: 10 });
    const r = pairTransfers(
      [purchase('1', 95, '2026-11-22 12:00', { items: 3, lines: ['a', 'b', 'c'].map(line) })],
      [
        sale('near', 95, '2026-11-22 12:01', { lines: 3, items: ['x', 'y', 'z'].map(line) }),
        sale('far', 100, '2026-11-22 08:00', { lines: 3, items: ['a', 'b', 'd'].map(line) }),
      ]
    );
    expect(r.pairs[0].sale.invoice).toBe('far');
    expect(r.pairs[0].how).toBe('codes');
  });

  it('keeps a saved link and leaves a purchase marked «no sale» unpaired', () => {
    const r = pairTransfers(
      [
        purchase('1', 30, '2026-11-22 04:29', {
          check: { status: 'ok', problems: [], note: null, by: 'نور', at: '', sale_invoice: 's1' },
        }),
        purchase('2', 50, '2026-11-22 05:00', {
          check: {
            status: 'problem',
            problems: ['no_sale'],
            note: null,
            by: 'نور',
            at: '',
            sale_invoice: null,
          },
        }),
      ],
      [sale('s1', 40, '2026-11-22 04:31'), sale('s2', 50, '2026-11-22 05:01')]
    );
    expect(r.pairs.map((p) => [p.purchase.serial, p.sale.invoice, p.how])).toEqual([
      ['1', 's1', 'saved'],
    ]);
    expect(r.purchasesOnly.map((p) => p.serial)).toEqual(['2']);
    expect(r.salesOnly.map((s) => s.invoice)).toEqual(['s2']);
    // الاتنين اتراجعوا، والبيع اللي فاضل لسه.
    expect(transferProgress(r)).toEqual({ done: 2, total: 3 });
  });
  it('pairs one sale with the two purchases it was received as, before a lone same-value sale far away', () => {
    // بيع 84254 بـ 5,088 اتسجل شراء على 13128 (4,000) و 13130 (1,088)، وفيه بيع تاني بـ 1,088 من ٢٢ ساعة.
    const r = pairTransfers(
      [
        purchase('13128', 4000, '2026-11-24 22:43'),
        purchase('13130', 1088, '2026-11-24 22:57'),
        purchase('13112', 450, '2026-11-24 19:26'),
      ],
      [
        sale('84133', 1088, '2026-11-24 00:18', { lines: 2 }),
        sale('84254', 5088, '2026-11-24 22:55', { lines: 2 }),
      ]
    );
    expect(
      r.pairs.map((p) => [p.sale.invoice, p.how, p.purchase.serial, ...p.rest.map((x) => x.serial)])
    ).toEqual([['84254', 'split', '13128', '13130']]);
    expect(r.purchasesOnly.map((p) => p.serial)).toEqual(['13112']);
    expect(r.salesOnly.map((s) => s.invoice)).toEqual(['84133']);
  });

  it('does not split across purchases more than three hours from the sale', () => {
    const r = pairTransfers(
      [purchase('a', 4000, '2026-11-24 10:00'), purchase('b', 1088, '2026-11-24 22:57')],
      [sale('s', 5088, '2026-11-24 22:55')]
    );
    expect(r.pairs).toHaveLength(0);
  });

  it('keeps a saved split together and counts it done only when every purchase is saved', () => {
    const ok = (sale_invoice: string) => ({
      status: 'ok' as const,
      problems: [],
      note: null,
      by: 'نور',
      at: '',
      sale_invoice,
    });
    const both = pairTransfers(
      [
        purchase('1', 4000, '2026-11-24 22:43', { check: ok('s') }),
        purchase('2', 1088, '2026-11-24 22:57', { check: ok('s') }),
      ],
      [sale('s', 5088, '2026-11-24 22:55', { check: { ...ok('s'), purchase_serial: '1' } })]
    );
    expect(both.pairs.map((p) => [p.how, p.purchase.serial, p.rest.map((x) => x.serial)])).toEqual([
      ['saved', '1', ['2']],
    ]);
    expect(transferProgress(both)).toEqual({ done: 1, total: 1 });
  });
});

describe('transferIssues', () => {
  const line = (code: string, qty: number) => ({
    code,
    name: `صنف ${code}`,
    qty,
    price: 10,
    total: qty * 10,
  });
  const pair = (
    pl: ReturnType<typeof line>[],
    sl: ReturnType<typeof line>[],
    pNet: number,
    sNet: number
  ) => ({
    purchase: purchase('1', pNet, '2026-11-25T10:00:00', { lines: pl, items: pl.length }),
    rest: [],
    sale: sale('9', sNet, '2026-11-25T10:00:00', { items: sl, lines: sl.length }),
    how: 'number' as const,
  });

  it('is clean when items and quantities match and the money differs by 50 or less', () => {
    expect(transferIssues(pair([line('a', 2)], [line('a', 2)], 120, 75))).toEqual([]);
  });

  it('flags a different quantity, a missing item and a money gap over 50', () => {
    const kinds = transferIssues(pair([line('a', 1), line('b', 1)], [line('a', 2)], 200, 100)).map(
      (x) => x.kind
    );
    expect(kinds).toEqual(['qty', 'missing', 'money']);
  });

  it('accepts a sale at the selling price and a strip sold against a fraction of a box', () => {
    const p = {
      purchase: purchase('22199', 433.64, '2026-11-30T10:00:00', {
        items: 3,
        lines: [
          { code: '73234', name: 'wellinta', qty: 1, price: 185.25, total: 185.25, sell_price: 248 },
          { code: '81677', name: 'femoston', qty: 1, price: 225.5, total: 225.5, sell_price: 275 },
          { code: '76498', name: 'blincorest', qty: 0.34, price: 67.32, total: 22.89, sell_price: 99 },
        ],
      }),
      rest: [],
      sale: sale('46738', 556, '2026-11-30T10:00:00', {
        lines: 3,
        items: [
          { code: '73234', name: 'wellinta', qty: 1, price: 248, total: 248 },
          { code: '81677', name: 'femoston', qty: 1, price: 275, total: 275 },
          { code: '76498', name: 'blincorest', qty: 1, price: 33, total: 33 },
        ],
      }),
      how: 'number' as const,
    };
    expect(transferIssues(p)).toEqual([]);
  });

  it('still flags two boxes against one even at the selling price', () => {
    const p = {
      purchase: purchase('1', 99, '2026-11-30T10:00:00', {
        items: 1,
        lines: [{ code: 'a', name: 'x', qty: 1, price: 70, total: 70, sell_price: 99 }],
      }),
      rest: [],
      sale: sale('9', 198, '2026-11-30T10:00:00', {
        lines: 1,
        items: [{ code: 'a', name: 'x', qty: 2, price: 99, total: 198 }],
      }),
      how: 'number' as const,
    };
    expect(transferIssues(p).map((x) => x.kind)).toEqual(['qty', 'money']);
  });
});

describe('one purchase on several sales', () => {
  const line = (code: string, name: string) => ({ code, name, qty: 1, price: 20, total: 20 });
  // الشامي مسلسل 13148 (KERELLA + OCTOZAC) = بيع شكري 84335 (OCTOZAC 5:26 م) + 84386 (KERELLA 10 م).
  const p = purchase('13148', 45.52, '2026-11-25 22:06', {
    items: 2,
    lines: [line('29319', 'KERELLA LOTION'), line('8857', 'OCTOZAC CAP')],
  });
  const s1 = sale('84335', 21.6, '2026-11-25 17:26', { items: [line('8857', 'OCTOZAC CAP')] });
  const s2 = sale('84386', 31, '2026-11-25 22:00', { items: [line('29319', 'KERELLA LOTION')] });

  it('pairs the purchase with the sales that together have its items', () => {
    const r = pairTransfers([p], [s1, s2]);
    expect(r.pairs).toHaveLength(1);
    expect(r.pairs[0].how).toBe('multi_sale');
    expect(r.pairs[0].sale.parts?.map((s) => s.invoice)).toEqual(['84335', '84386']);
    expect(r.pairs[0].sale.net).toBeCloseTo(52.6);
    expect(r.salesOnly).toEqual([]);
    expect(r.purchasesOnly).toEqual([]);
    expect(transferIssues(r.pairs[0])).toEqual([]);
  });

  it('keeps the pair once it was saved against both sales', () => {
    const saved = {
      ...p,
      check: {
        status: 'ok' as const,
        problems: [],
        note: null,
        by: 'نور',
        at: '2026-11-26',
        sale_invoice: '84335',
        extra_sales: ['84386'],
      },
    };
    const r = pairTransfers([saved], [s1, s2]);
    expect(r.pairs[0].how).toBe('saved');
    expect(r.pairs[0].sale.parts).toHaveLength(2);
    expect(transferProgress(r).done).toBe(1);
  });

  it('does not join sales whose items are not the purchase', () => {
    const other = sale('84390', 31, '2026-11-25 21:00', { items: [line('1111', 'PANADOL')] });
    const r = pairTransfers([p], [s1, other]);
    expect(r.pairs).toEqual([]);
  });
});

describe('exact quantities across invoices', () => {
  const cat = (qty: number) => ({
    code: '5050',
    name: 'CATAFLAM 50MG',
    qty,
    price: 30,
    total: 30 * qty,
  });
  const other = (qty: number) => ({
    code: '7070',
    name: 'PANADOL',
    qty,
    price: 10,
    total: 10 * qty,
  });

  it('pairs one purchase of two boxes with two sales of one box an hour apart', () => {
    // شكري طلب علبتين كتافلام، الشامي باع علبة وبعد ساعة علبة، وشكري اشترى الاتنين مرة واحدة.
    const p = purchase('500', 60, '2026-11-25 15:00', { lines: [cat(2)] });
    const s1 = sale('9001', 30, '2026-11-25 13:00', { items: [cat(1)] });
    const s2 = sale('9002', 30, '2026-11-25 14:00', { items: [cat(1)] });
    const r = pairTransfers([p], [s1, s2]);
    expect(r.pairs).toHaveLength(1);
    expect(r.pairs[0].how).toBe('multi_sale');
    expect(transferIssues(r.pairs[0])).toEqual([]);
    expect(r.salesOnly).toEqual([]);
    // المطابق بيتحسب خلصان من غير ما حد يعتمده.
    expect(transferProgress(r).done).toBe(transferProgress(r).total);
  });

  it('pairs one sale of two boxes with two purchases of one box', () => {
    const p1 = purchase('501', 30, '2026-11-25 15:00', { lines: [cat(1)] });
    const p2 = purchase('502', 30, '2026-11-25 16:00', { lines: [cat(1)] });
    const s = sale('9003', 60, '2026-11-25 14:00', { items: [cat(2)] });
    const r = pairTransfers([p1, p2], [s]);
    expect(r.pairs).toHaveLength(1);
    expect(r.pairs[0].how).toBe('split');
    expect(r.purchasesOnly).toEqual([]);
    // صاحب الصيدلية (١٠/١٢): بيع واحد متدخل شراء على مرتين غلط في التسجيل، حتى لو المجموع مظبوط.
    expect(transferIssues(r.pairs[0]).map((x) => x.kind)).toEqual(['split']);
  });

  it('prefers the sale with the exact quantity over a nearer one with part of it', () => {
    const p = purchase('503', 60, '2026-11-25 15:00', { lines: [cat(2), other(1)] });
    const near = sale('9004', 30, '2026-11-25 14:50', { items: [cat(1)] });
    const exact = sale('9005', 70, '2026-11-25 13:00', { items: [cat(2), other(1)] });
    const r = pairTransfers([p], [near, exact]);
    expect(r.pairs[0].sale.invoice).toBe('9005');
    expect(r.salesOnly.map((x) => x.invoice)).toEqual(['9004']);
  });

  it('still shows a real quantity difference', () => {
    const p = purchase('504', 60, '2026-11-25 15:00', { lines: [cat(2)] });
    const s = sale('9006', 30, '2026-11-25 14:00', { items: [cat(1)] });
    const r = pairTransfers([p], [s]);
    expect(r.pairs).toHaveLength(1);
    expect(transferIssues(r.pairs[0]).map((x) => x.kind)).toContain('qty');
    expect(transferProgress(r).done).toBe(0);
  });
});

describe('isDeductible', () => {
  it('deducts only for quantity or sale price, at a fixed 50', () => {
    expect(isDeductible(['qty'])).toBe(true);
    expect(isDeductible(['serial', 'sale_price'])).toBe(true);
    expect(isDeductible(['serial'])).toBe(false);
    expect(isDeductible(['price', 'value', 'other'])).toBe(false);
    expect(isDeductible([])).toBe(false);
    expect(DEDUCTION_AMOUNT).toBe(50);
  });
});

describe('transfers from 9-10 December', () => {
  const l = (code: string, qty: number) => ({ code, name: code, qty, price: 0, total: 0 });

  it('puts a sale entered as two purchases on one card, flagged as split', () => {
    // بيع شكري 86589 (شامبو + ISIS + CONGESTAL)، والشامي دخّله على 13653 (الشامبو) و13652 (الباقي).
    const shampoo = purchase('13653', 223.56, '2026-12-09T19:54:00', { lines: [l('80236', 1)] });
    const rest = purchase('13652', 45, '2026-12-09T19:42:00', {
      items: 2,
      lines: [l('37636', 1), l('28721', 0.5)],
    });
    const s = sale('86589', 369, '2026-12-09T19:57:00', {
      lines: 3,
      items: [l('37636', 1), l('28721', 1), l('80236', 1)],
    });
    const r = pairTransfers([shampoo, rest], [s]);
    expect(r.pairs).toHaveLength(1);
    expect(r.pairs[0].how).toBe('split_codes');
    expect(r.purchasesOnly).toEqual([]);
    expect(transferIssues(r.pairs[0]).map((x) => x.kind)).toContain('split');
  });

  it('treats 20 strips sold against 1 box bought at the same money as a unit difference', () => {
    // melacryst: بيع 5 + 15 بـ 100 ج، وشراء علبة بـ 100 ج.
    const p = {
      purchase: purchase('13645', 100, '2026-12-09T17:31:00', { lines: [l('72027', 1)] }),
      rest: [],
      sale: sale('86559', 100, '2026-12-09T17:25:00', {
        lines: 2,
        items: [l('72027', 5), l('72027', 15)],
      }),
      how: 'codes' as const,
    };
    expect(transferIssues(p)).toEqual([]);
    expect(transferUnitOnly(p)).toBe(true);
  });
});

describe('units and a purchase left alone (owner, 10 December)', () => {
  const sl = (code: string, qty: number, value: number) => ({ code, name: code, qty, price: value, total: 0 });
  const pl = (code: string, qty: number, sell: number) => ({
    code, name: code, qty, price: sell, total: qty * sell, sell_price: sell,
  });

  it('reads a strip sold against half a box bought as the same quantity (ZYRTEC)', () => {
    const p = {
      purchase: purchase('22582', 31.5, '2026-12-08T01:35:00', { lines: [pl('18795', 0.5, 100)] }),
      rest: [],
      sale: sale('47965', 50, '2026-12-08T01:44:00', { items: [sl('18795', 1, 50)] }),
      how: 'codes' as const,
    };
    expect(transferIssues(p)).toEqual([]);
  });

  it('reads 20 strips sold against 1 box bought as the same quantity (melacryst)', () => {
    const p = {
      purchase: purchase('13645', 100, '2026-12-09T17:31:00', { lines: [pl('72027', 1, 100)] }),
      rest: [],
      sale: sale('86559', 100, '2026-12-09T17:25:00', { items: [sl('72027', 5, 25), sl('72027', 15, 75)] }),
      how: 'codes' as const,
    };
    expect(transferIssues(p)).toEqual([]);
  });

  it('still flags one box sold against two bought', () => {
    const p = {
      purchase: purchase('1', 200, '2026-12-09T10:00:00', { lines: [pl('a', 2, 100)] }),
      rest: [],
      sale: sale('9', 100, '2026-12-09T10:00:00', { items: [sl('a', 1, 100)] }),
      how: 'codes' as const,
    };
    expect(transferIssues(p).map((x) => x.kind)).toContain('qty');
  });

  it('joins the purchase left alone to the sale she saved with its other purchase', () => {
    const shampoo = purchase('13653', 223.56, '2026-12-09T19:54:00', {
      lines: [pl('80236', 1, 324)],
      check: { status: 'problem', problems: ['other'], note: null, by: 'هبه', at: '', sale_invoice: '86589', extra_sales: [] },
    });
    const left = purchase('13652', 45, '2026-12-09T19:42:00', {
      items: 2,
      lines: [pl('37636', 1, 20), pl('28721', 0.5, 50)],
      check: { status: 'problem', problems: ['other'], note: null, by: 'هبه', at: '', sale_invoice: null, extra_sales: [] },
    });
    const s = sale('86589', 369, '2026-12-09T19:57:00', {
      lines: 3,
      items: [sl('37636', 1, 20), sl('28721', 1, 25), sl('80236', 1, 324)],
    });
    const r = pairTransfers([shampoo, left], [s]);
    expect(r.pairs).toHaveLength(1);
    expect(r.pairs[0].rest.map((x) => x.serial)).toEqual(['13652']);
    expect(r.purchasesOnly).toEqual([]);
    expect(transferIssues(r.pairs[0]).map((x) => x.kind)).toEqual(['split']);
  });
});

describe('problems the numbers prove (owner, 10 December, real days 27/11 to 10/12)', () => {
  const ln = (code: string, qty: number, value: number, returned = 0) => ({ code, name: code, qty, price: value, total: 0, returned });
  const pl = (code: string, qty: number, sell: number, returned = 0) => ({
    code, name: code, qty, price: sell, total: qty * sell, sell_price: sell, returned,
  });
  const day = (purchases: TransferPurchase[], sales: TransferSale[]): TransferDay =>
    transferData({
      day: '2026-12-06', branch: 'فرع شكري', sale_branch: 'فرع الشامي', can_pick: false,
      from: '2026-12-05T09:00:00', to: '2026-12-06T09:00:00', purchases, sales,
    });

  it('takes a returned sale out and pairs the purchase with the sale made again (85149 returned, 85211)', () => {
    const d = day(
      [purchase('13322', 426.62, '2026-12-06T04:30:00', { lines: [pl('a', 1, 100), pl('b', 1, 200)] })],
      [
        sale('85149', 0, '2026-12-05T20:00:00', { items: [ln('a', 1, 100, 1), ln('b', 1, 200, 1)] }),
        sale('85211', 300, '2026-12-06T04:23:00', { items: [ln('a', 1, 100), ln('b', 1, 200)] }),
      ]
    );
    const r = pairTransfers(d.purchases, d.sales, d);
    expect(r.pairs.map((p) => p.sale.invoice)).toEqual(['85211']);
    expect(r.salesOnly).toEqual([]);
    expect(r.returned.sales.map((x) => x.invoice)).toEqual(['85149']);
  });

  it('keeps a purchase returned on its own invoice out of «ملهوش بيع» (22601 net 0)', () => {
    const d = day([purchase('22601', 0, '2026-12-05T17:38:00', { lines: [pl('x', 1, 52, 1)] })], []);
    const r = pairTransfers(d.purchases, d.sales, d);
    expect(r.purchasesOnly).toEqual([]);
    expect(r.returned.purchases.map((x) => x.serial)).toEqual(['22601']);
  });

  it('links a purchase entered the next day to yesterday\'s sale (22252, a day after 46721)', () => {
    const d = day(
      [purchase('22252', 2734, '2026-12-05T15:33:00', { lines: [pl('a', 2, 500), pl('b', 1, 1734)] })],
      [sale('46721', 3149, '2026-12-04T13:42:00', { items: [ln('a', 2, 1000), ln('b', 1, 2149)] })]
    );
    const r = pairTransfers(d.purchases, d.sales, d);
    expect(r.pairs.map((p) => [p.purchase.serial, p.sale.invoice])).toEqual([['22252', '46721']]);
    expect(r.salesOnly).toEqual([]);
  });

  it('links by the sale number she wrote in the note when the sale came later («فاتورة بيع 47644»)', () => {
    const d = day(
      [purchase('22478', 57.12, '2026-12-06T00:44:00', {
        lines: [pl('83275', 0.34, 168)],
        check: { status: 'problem', problems: ['other'], note: 'فاتورة بيع 47644', by: 'هاجر', at: '', sale_invoice: null, extra_sales: [] },
      })],
      [sale('47644', 56, '2026-12-06T01:40:00', { items: [ln('83275', 1, 56)] })]
    );
    const r = pairTransfers(d.purchases, d.sales, d);
    expect(r.pairs.map((p) => p.sale.invoice)).toEqual(['47644']);
  });

  it('joins a second serial that makes up a short quantity (TRITONE 0.4 + 0.2 against 3 ampoules)', () => {
    const d = day(
      [
        purchase('22333', 200, '2026-12-05T09:40:00', { lines: [pl('69758', 0.4, 60), pl('k', 1, 176)] }),
        purchase('22334', 12, '2026-12-05T09:58:00', { lines: [pl('69758', 0.2, 60)] }),
      ],
      [sale('47147', 212, '2026-12-05T09:30:00', { items: [ln('69758', 3, 36), ln('k', 1, 176)] })]
    );
    const r = pairTransfers(d.purchases, d.sales, d);
    expect(r.pairs).toHaveLength(1);
    expect(r.pairs[0].rest.map((x) => x.serial)).toEqual(['22334']);
    expect(transferIssues(r.pairs[0]).map((x) => x.kind)).toEqual(['split']);
  });

  it('does not offer a quantity deduction when another sale of the item explains it (PRIVATE ×2 against 47965 and 47966)', () => {
    const d = day(
      [purchase('22577', 184, '2026-12-06T01:40:00', { lines: [pl('58042', 2, 92), pl('z', 1, 50)] })],
      [
        sale('47965', 142, '2026-12-06T01:44:00', { items: [ln('58042', 1, 92), ln('z', 1, 50)] }),
        sale('47966', 92, '2026-12-06T01:45:00', { items: [ln('q', 1, 92)] }),
        sale('47967', 92, '2026-12-06T08:45:00', { items: [ln('58042', 1, 92), ln('w', 1, 1)] }),
      ]
    );
    const r = pairTransfers(d.purchases, d.sales, d);
    const p = r.pairs.find((x) => x.sale.invoice === '47965')!;
    expect(transferIssues(p).map((x) => x.kind)).toContain('qty');
    expect(transferDoubts(p, r).join(' ')).toContain('47967');
    expect(confirmedDeductions(p, r)).toEqual([]);
  });

  it('offers the deduction when the numbers prove it (TELFAST: 1 box sold, half bought)', () => {
    const d = day(
      [purchase('22092', 58, '2026-12-05T12:00:00', { lines: [pl('23335', 0.5, 116)] })],
      [sale('46351', 116, '2026-12-05T11:50:00', { items: [ln('23335', 1, 116)] })]
    );
    const r = pairTransfers(d.purchases, d.sales, d);
    expect(confirmedDeductions(r.pairs[0], r)).toEqual(['qty']);
  });

  it('shows only the sales of the day\'s period as «ملهوش شراء»', () => {
    const d = day([], [
      sale('1', 50, '2026-12-04T12:00:00', { items: [ln('a', 1, 50)] }),
      sale('2', 50, '2026-12-05T12:00:00', { items: [ln('b', 1, 50)] }),
    ]);
    const r = pairTransfers(d.purchases, d.sales, d);
    expect(r.salesOnly.map((x) => x.invoice)).toEqual(['2']);
  });
});

describe('the deduction page', () => {
  const row = (x: Partial<DoctorError>): DoctorError => ({
    id: '1', kind: 'purchase', branch: 'فرع شكري', day: '2026-12-10', label: null, net: 100, responsible: 'د عمر',
    responsible_staff_id: 's1', problems: [], note: null, reported_by: null, reported_at: '', decision: 'pending', outcome: null,
    points: null, decided_by: null, decided_at: null, decision_note: null, ...x,
  });

  it('only a proven deductible mistake waits for a decision', () => {
    expect(errorPlace(row({ problems: ['qty'], deduction_block: null }))).toBe('decide');
    expect(errorPlace(row({ problems: ['qty'], deduction_block: 'deduction_not_proven' }))).toBe('recheck');
    expect(errorPlace(row({ problems: ['serial'] }))).toBe('follow');
    expect(errorPlace(row({ problems: ['qty'], decision: 'deducted' }))).toBe('decided');
  });

  it('does not count piasters, a zero total or a bare note against anyone', () => {
    const value = (net: number) => row({ problems: ['value'], review_before: { net: 100 }, check_after: { fix: { net } } });
    expect(errorPlace(value(100.5))).toBe('note');
    expect(errorPlace(value(0))).toBe('note');
    expect(errorPlace(value(105))).toBe('follow');
    expect(errorPlace(row({ problems: ['other'] }))).toBe('note');
  });

  it('tells a missing supplier number from a wrong one', () => {
    const fix = { fix: { supplier_invoice_no: '5' } };
    expect(errorReasons(row({ problems: ['serial'], review_before: { supplier_invoice_no: null }, check_after: fix }))).toEqual(['رقم فاتورة المورد مش مكتوب']);
    expect(errorReasons(row({ problems: ['serial'], review_before: { supplier_invoice_no: '4' }, check_after: fix }))).toEqual(['رقم فاتورة المورد غلط']);
  });

  it('names both sides of a quantity gap and only the registrars of a split', () => {
    const side = (name: string, staff_id: string, x: object) => ({ at: '', net: 0, name, staff_id, items: [], ...x });
    const evidence = { purchases: [side('أ', '1', { serial: '10' }), side('أ', '1', { serial: '11' })], sales: [side('ب', '2', { invoice: '20' })] };
    expect(deductionSuspects(row({ kind: 'transfer', problems: ['split_entry'], evidence }))).toEqual([{ name: 'أ', staffId: '1', why: 'سجّل شراء 10 وسجّل شراء 11' }]);
    expect(deductionSuspects(row({ kind: 'transfer', problems: ['qty'], evidence })).map((s) => s.name)).toEqual(['أ', 'ب']);
  });
});
