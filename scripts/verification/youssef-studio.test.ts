import { describe, it, expect, vi } from 'vitest';
import { validateBatch, offer, heights, type Settings } from '../../src/lib/youssefDesign';
import { compareStock, parseStock, inspect } from '../../src/lib/youssefFiles';
import { branches, cairoToday } from '../../src/lib/youssefConversation';
import type { InvItemSearch } from '../../src/lib/inventory/stock';
import { getVerifiedProductImage, fetchVerifiedProductImage, verifiedProductImages } from '../../src/lib/youssefProductImages';
const p = {
  code: '0051',
  day: cairoToday(),
  name: 'sample 50 ml',
  branch: branches[1],
  qty: 2,
  price: 99.99,
  expiry: null,
};
const data = {
  day: p.day,
  rows: [{ code: p.code, name: p.name, shami: 2, shokry: 1, price: 799, stock_shami: {low: p.price, high: p.price, expiry: null} }],
} as InvItemSearch;
const s: Settings = {
  format: 'story',
  discount: 30,
  show: true,
  theme: 'auto',
  headline: 'اختيارات دواء',
};
describe('local export preflight', () => {
  it('only auto-selects exact SKU photos that were visually approved', () => {
    expect(verifiedProductImages).toHaveLength(108);
    expect(new Set(verifiedProductImages.map((item) => item.code)).size).toBe(108);
    expect(getVerifiedProductImage('71276')).toMatchObject({
      code: '71276',
      name: 'Cerave Moisturising Lotion 473 ml',
      source: 'صيدلية مصرية – عاشور',
    });
    expect(getVerifiedProductImage('71256')).toBeUndefined();
    expect(getVerifiedProductImage('71276 ')).toBeUndefined();
    expect(verifiedProductImages.every((item) => item.imageUrl.startsWith('https://'))).toBe(true);
  });
  it('loads a verified image without credentials and rejects unknown codes before fetching', async () => {
    const fetcher = vi.fn(async () => new Response(new Blob(['image'], { type: 'image/png' })));
    const file = await fetchVerifiedProductImage('71276', fetcher as unknown as typeof fetch);
    expect(file.name).toBe('71276.png');
    expect(file.type).toBe('image/png');
    expect(fetcher).toHaveBeenCalledWith(
      getVerifiedProductImage('71276')?.imageUrl,
      expect.objectContaining({ mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' })
    );
    await expect(fetchVerifiedProductImage('71256', fetcher as unknown as typeof fetch)).rejects.toThrow();
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it('requires current exact identity and sufficient quantity in the chosen branch', () => {
    expect(validateBatch([p], data, 2, true)).toBe(true);
    for (const edit of [
      { branch: branches[0] },
      { code: '51' },
      { name: 'sample 100 ml' },
      { price: 9 },
      { expiry: '2020-01-01' },
      { day: '2000-01-01' },
      { qty: 3 },
    ]) {
      expect(validateBatch([{ ...p, ...edit }], data, 2, true)).toBe(false);
    }
    expect(validateBatch([p], data, 3, true)).toBe(false);
    expect(validateBatch([p], { ...data, rows: [] }, 2, false)).toBe(false);
    expect(validateBatch(Array(11).fill(p), data, 2, false)).toBe(false);
  });
  it('requires a single positive price in the chosen branch and rechecks its expiry', () => {
    for (const evidence of [undefined, {low: 95, high: p.price, expiry: null},
      {low: 0, high: p.price, expiry: null}, {low: p.price, high: p.price, expiry: p.day}]) {
      const updated = {day: p.day, rows: [{...data.rows[0], stock_shami: evidence}]};
      expect(validateBatch([p], updated, 2, true)).toBe(false);
    }
  });
  it('supports three sizes, hide-price and cents', () => {
    expect(heights).toEqual({ story: 1920, post: 1350, square: 1080 });
    expect(offer(p, s).price).toBe('69.99 ج.م');
    expect(offer(p, { ...s, show: false }).caption).not.toMatch(/99|مجاني|ج\.م/);
    expect(() => offer({ ...p, price: null }, s)).toThrow();
    expect(() => offer(p, { ...s, discount: 100 })).toThrow();
  });
  it('matches unique codes without coercion and leaves missing data unknown', () => {
    const t = {
      headers: ['الكود', 'الكمية'],
      rows: [
        ['0051', '0'],
        ['51', '7'],
      ],
    };
    const list = parseStock(t)!;
    expect(compareStock(list, data, branches[1]).table?.rows).toEqual([
      ['0051', 0, 2, -2],
      ['51', 7, 'غير مؤكد', 'غير محسوب'],
    ]);
    expect(() => compareStock(list, { ...data, day: null }, branches[1])).toThrow();
    for (const row of [
      ['0051', '5'],
      ['', '1'],
      ['2', ''],
      ['3', '=SUM(1)'],
    ])
      expect(parseStock({ ...t, rows: [...t.rows, row] })).toBeNull();
  });
  it('opens a local CSV with leading zeros and Arabic headings', async () => {
    const file = new File(['الكود,الكمية\n0051,3\n0001,0'], 'sample.csv');
    expect(parseStock((await inspect(file)).table!)?.get('0051')).toBe(3);
  });
  it('rejects oversized data and formulas', async () => {
    await expect(inspect(new File(['a'.repeat(510000)], 'x.csv'))).rejects.toThrow();
    const x = await import('xlsx');
    const book = x.utils.book_new(),
      sheet = x.utils.aoa_to_sheet([
        ['code', 'qty'],
        ['0051', 9],
      ]);
    sheet.B2.f = '1+8';
    x.utils.book_append_sheet(book, sheet, 'data');
    await expect(
      inspect(new File([x.write(book, { type: 'array', bookType: 'xlsx' })], 'x.xlsx'))
    ).rejects.toThrow();
  });
});
