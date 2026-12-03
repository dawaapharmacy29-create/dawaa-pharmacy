import { describe, expect, it } from 'vitest';
import {
  casesByBranch,
  groupProblems,
  problemCases,
  reviewDayOf,
  reviewLink,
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
        items: [
          item('dup_purchase', '13310', {
            detail: 'نفس فاتورة البيع 85129 متربطة كمان بشراء 13312',
          }),
        ],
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
        summary: {
          transfers: 18,
          transfers_matched: 14,
          transfers_with_problems: 3,
          purchases: 81,
        } as never,
        items: [item('sale_zero', '13322', { detail: 'فاتورة البيع 85149 متسجلة بصفر' })],
      })
    );
    expect(text).toContain('مطابقة تلقائي ١٤ (78٪)');
    expect(text).toContain('■ بيع التحويل متسجل بصفر (١)');
    expect(text).toContain('تحويل 13322');
    expect(text).toContain('فاتورة البيع 85149 متسجلة بصفر');
  });

  it('splits problems into fix, check and follow, and joins a transfer entered twice', () => {
    const d = normalizeProblemsDay({
      day: '2026-12-03',
      items: [
        item('price_up', '22312', { area: 'purchase', branch: 'فرع شكري', net: 4567 }),
        item('dup_purchase', '13390', {
          sale_invoice: '85421',
          entered_by: 'ادهم',
          at: '2026-12-02 19:44:00',
        }),
        item('dup_purchase', '13389', {
          sale_invoice: '85421',
          entered_by: 'ادهم',
          at: '2026-12-02 19:42:00',
        }),
        item('saved_problem', '22291'),
        item('no_sale', '22327', { at: '2026-12-03 01:07:00' }),
      ],
    });
    const cases = problemCases(d);
    expect(cases.map((c) => [c.section, c.kind, c.serials.join('+')])).toEqual([
      ['fix', 'no_sale', '22327'],
      ['fix', 'dup_purchase', '13389+13390'],
      ['check', 'price_up', '22312'],
      ['follow', 'saved_problem', '22291'],
    ]);
    expect(cases[1].people).toEqual(['ادهم']);
    expect(cases[1].day).toBe('2026-12-03');
    expect(cases[0].day).toBe('2026-12-03');
    expect(casesByBranch(cases, [])).toEqual([
      { branch: 'فرع الشامي', count: 3 },
      { branch: 'فرع شكري', count: 1 },
    ]);
    const text = problemsReportText(d);
    expect(text).toContain('══ لازم يتصلح (٢) ══');
    expect(text).toContain('تحويل 13389 و13390');
  });

  it('opens an invoice in the right review tab, on the day of its period', () => {
    expect(reviewDayOf('2026-11-30 23:59:00', 'x')).toBe('2026-12-01');
    expect(reviewDayOf('2026-12-01 08:59:00', 'x')).toBe('2026-12-01');
    expect(reviewDayOf(null, '2026-12-03')).toBe('2026-12-03');
    expect(reviewLink('purchase', 'فرع شكري', '2026-12-03', '22312')).toBe(
      '/customer-service-tasks?tab=purchases&reviewDay=2026-12-03&reviewBranch=%D9%81%D8%B1%D8%B9+%D8%B4%D9%83%D8%B1%D9%8A&reviewSearch=22312'
    );
  });

  it('says so when there is nothing wrong', () => {
    expect(problemsReportText(normalizeProblemsDay({ day: '2026-12-01' }))).toContain(
      'مفيش مشاكل جديدة'
    );
  });
});
