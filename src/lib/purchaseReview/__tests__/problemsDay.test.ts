import { describe, expect, it } from 'vitest';
import {
  groupProblems,
  normalizeProblemsDay,
  problemsByPerson,
  problemsReportText,
  type ProblemItem,
} from '../problemsDay';

const item = (kind: string, serial: string, extra: Partial<ProblemItem> = {}): ProblemItem => ({
  area: 'transfer',
  kind,
  branch: 'فرع الشامي',
  store: 'الادارة فرع الشامي',
  serial,
  at: '2026-11-30 21:02:54',
  net: 100,
  entered_by: 'د علا سامي',
  sale_invoice: null,
  sale_seller: null,
  sale_net: null,
  detail: 'تفاصيل',
  ...extra,
});

describe('daily purchase problems', () => {
  it('reads numbers that come back as text and fills what is missing', () => {
    const d = normalizeProblemsDay({
      day: '2026-12-01',
      summary: { transfers: '18', transfers_matched: '14' } as never,
      items: [{ ...item('money', '13299'), net: '1848.75' as never }],
    });
    expect(d.summary.transfers).toBe(18);
    expect(d.summary.purchases).toBe(0);
    expect(d.items[0].net).toBe(1848.75);
    expect(d.older).toEqual([]);
  });

  it('puts the serious kinds first', () => {
    const kinds = groupProblems([
      item('price_up', '1', { area: 'purchase' }),
      item('money', '2'),
      item('sale_zero', '3'),
      item('no_sale', '4'),
      item('dup_purchase', '5'),
    ]).map((g) => g.kind);
    expect(kinds).toEqual(['no_sale', 'sale_zero', 'dup_purchase', 'money', 'price_up']);
  });

  it('labels a transfer purchase entered twice', () => {
    const text = problemsReportText(
      normalizeProblemsDay({
        day: '2026-12-01',
        from: '2026-11-30T09:00:00',
        to: '2026-12-01T09:00:00',
        summary: {} as never,
        items: [item('dup_purchase', '13310', { detail: 'نفس فاتورة البيع 85129 متربطة كمان بشراء 13312' })],
      })
    );
    expect(text).toContain('■ شراء تحويل متكرر محتمل (١)');
    expect(text).toContain('13312');
  });

  it('counts problems by who entered the invoice, the seller when nobody did', () => {
    expect(
      problemsByPerson([
        item('money', '1'),
        item('qty', '2'),
        item('no_purchase', '3', { entered_by: null, sale_seller: 'محمد عبد الرحمن' }),
      ])
    ).toEqual([
      { name: 'د علا سامي', count: 2 },
      { name: 'محمد عبد الرحمن', count: 1 },
    ]);
  });

  it('writes a plain report with the totals, each kind and what to do', () => {
    const text = problemsReportText(
      normalizeProblemsDay({
        day: '2026-12-01',
        from: '2026-11-30T09:00:00',
        to: '2026-12-01T09:00:00',
        summary: { transfers: 18, transfers_matched: 14, transfers_with_problems: 3, purchases: 81 } as never,
        items: [item('sale_zero', '13322', { detail: 'فاتورة البيع 85149 متسجلة بصفر' })],
      })
    );
    expect(text).toContain('مطابقة تلقائي ١٤ (78٪)');
    expect(text).toContain('■ بيع التحويل متسجل بصفر (١)');
    expect(text).toContain('تحويل 13322');
    expect(text).toContain('فاتورة البيع 85149 متسجلة بصفر');
  });

  it('says so when there is nothing wrong', () => {
    expect(problemsReportText(normalizeProblemsDay({ day: '2026-12-01' }))).toContain('مفيش مشاكل جديدة');
  });
});
