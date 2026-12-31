import { describe, expect, it, vi } from 'vitest';
vi.mock('@/supabaseClient', () => ({ supabase: {} }));
import { asksForItems } from '../../src/lib/youssefItems';
import {
  defaultDue,
  findingKey,
  items,
  moveQty,
  reviewProposals,
  stockProposals,
  taskDetails,
} from '../../src/lib/youssefMorning';
import type { MorningData, MorningRow } from '../../src/lib/youssefWorkspaceStore';
import type { Finding } from '../../src/lib/youssefFullReview';

const S = 'فرع شكري';
const H = 'فرع الشامي';
const row = (over: Partial<MorningRow>): MorningRow => ({
  branch: S,
  code: '11',
  name: 'صنف أ',
  days: 9,
  qty: 30,
  last_sale: '2026-03-20',
  other_qty: 53,
  other_sold: 33,
  ...over,
});
const data = (rows: MorningRow[], hidden: MorningData['hidden'] = []): MorningData => ({
  stock_day: '2026-03-30',
  sales_to: {},
  rows,
  hidden,
  checks: [],
});
const finding = (over: Partial<Finding>): Finding =>
  ({
    section: 'sales',
    score: 5,
    title: 'مبيعات شكري أقل ٢٠٪',
    detail: 'تفاصيل',
    branch: S,
    todo: 'راجع السبب',
    ...over,
  }) as Finding;

describe('morning approvals', () => {
  it('moves only what the other branch can spare for its own month', () => {
    expect(moveQty(row({}))).toBe(20);
    expect(moveQty(row({ other_qty: 500 }))).toBe(30);
    expect(moveQty(row({ other_qty: 33.9 }))).toBe(0);
    expect(moveQty(row({ other_qty: 1, other_sold: 45 }))).toBe(0);
  });
  it('splits transfers from purchases and gives the cause', () => {
    const [move, buy, ...rest] = stockProposals(
      data([row({}), row({ code: '12', other_qty: 0, other_sold: 0 })])
    );
    expect(rest).toEqual([]);
    expect(move.title).toBe('حوّل صنف واحد من الشامي لشكري');
    expect(move.lines[0]).toMatchObject({ code: S + '|11', qty: 20 });
    expect(move.lines[0].why).toContain('الشامي عنده ٥٣ وبيبيع ٣٣ في الشهر');
    expect(buy.title).toBe('راجع شراء صنف واحد لشكري');
    expect(stockProposals(data([row({ branch: H })]))[0].title).toBe(
      'حوّل صنف واحد من شكري للشامي'
    );
    expect(buy.lines[0].qty).toBeNull();
    expect(buy.lines[0].why).toContain('خلصان في الفرعين');
    expect(buy.details).toContain('ماتطلبش قبل موافقة الإدارة');
  });
  it('hides decided items by branch, and keeps long lists sendable', () => {
    expect(
      stockProposals(data([row({}), row({ branch: H })], [{ key: 'x', codes: [S + '|11'] }])).map(
        (p) => p.branch
      )
    ).toEqual([H]);
    const many = Array.from({ length: 40 }, (_, i) =>
      row({ code: String(10000 + i), name: 'ن'.repeat(60) })
    );
    const [p] = stockProposals(data(many));
    expect(p.lines).toHaveLength(20);
    expect(p.title).toContain('٢٠ صنف');
    expect(p.why).toContain('والباقي');
    const text = taskDetails(p, p.lines);
    expect(text.length).toBeLessThan(3000);
    expect(text).toContain('كود 10019');
  });
  it('keeps a review finding hidden while only its numbers change', () => {
    const f = finding({});
    expect(findingKey(f)).toBe(findingKey(finding({ title: 'مبيعات شكري أقل ٣١٫٥٪' })));
    expect(reviewProposals([f, finding({ section: 'office' })], [])).toHaveLength(1);
    expect(reviewProposals([f], [{ key: findingKey(f), codes: [] }])).toEqual([]);
  });
  it('counts and dates in plain Arabic', () => {
    expect([1, 2, 3, 11].map(items)).toEqual(['صنف واحد', 'صنفين', '٣ أصناف', '١١ صنف']);
    expect(defaultDue('2026-12-31', 9)).toEqual({ due_on: '2026-12-31', due_time: '17:00' });
    expect(defaultDue('2026-12-31', 16)).toEqual({ due_on: '2027-01-01', due_time: '14:00' });
  });
  it.each(['اعتماد الصبح', 'هاتلي اعتماد الصبح', 'اعتمد ايه النهارده', 'ايه اللي مستني اعتمادي'])(
    'opens the list: %s',
    (t) => expect(asksForItems(t)).toBe(true)
  );
  it.each(['ميزانية معتمدة', 'اعتماد الخصم على نورا', 'مبيعات الصبح'])('leaves alone: %s', (t) =>
    expect(asksForItems(t)).toBe(false)
  );
});
