import { describe, expect, it, vi } from 'vitest';
import { planAssistant } from '../../src/lib/youssefIntent';
import {
  addDays,
  buildFullReview,
  reviewText,
  type ReviewInput,
} from '../../src/lib/youssefFullReview';

const mocks = vi.hoisted(() => ({
  sales: vi.fn(),
  daily: vi.fn(),
  items: vi.fn(),
  uploads: vi.fn(),
}));
vi.mock('@/supabaseClient', () => ({ supabase: {} }));
vi.mock('../../src/lib/salesAnalyticsSummaryService', () => ({
  loadSalesAnalyticsSummary: mocks.sales,
}));
vi.mock('../../src/lib/gmDailyReview', () => ({
  loadGmDailyReview: mocks.daily,
  withOperationalReviewTasks: async (r: unknown) => r,
}));
vi.mock('../../src/lib/youssefWorkspaceStore', () => ({
  listItems: mocks.items,
  reviewSalesDays: mocks.uploads,
}));
vi.mock('../../src/lib/doctorCompetitionDesignPack', () => ({
  loadTargetPaces: async () => new Map(),
}));

const day = '2026-12-29';
const [shokry, shamy] = ['فرع شكري', 'فرع الشامي'];
/** أرقام حقيقية شكلها زي ديسمبر: ١٤ يوم لكل فرع. */
const sales = (branch: string, recent: number, before: number, last = recent) =>
  Array.from({ length: 14 }, (_, i) => ({
    date: addDays(day, -1 - i),
    branch,
    net: i === 0 ? last : i < 7 ? recent : before,
    invoices: 100,
  }));
const both = [
  { branch: shokry, complete: true },
  { branch: shamy, complete: true },
];
const item = (key: string, detail: unknown) => ({ key, detail }) as never;
const base = (over: Partial<ReviewInput> = {}): ReviewInput => ({
  day,
  hour: 12,
  branch: null,
  sales: [...sales(shokry, 1000, 1000), ...sales(shamy, 1000, 1000)],
  uploads: both,
  targets: [],
  customers: { stopped: 1, threatened: 2 },
  items: [
    item('attendance', [
      { branch: 'shokry', pending: 0, missing: 0, late: 0 },
      { branch: 'elshamy', pending: 0, missing: 0, late: 0 },
    ]),
    item('shifts', { branches: [{ branch: 'shokry', missing: [] }] }),
    item('delivery', {
      branches: [
        { branch: shokry, delivered: 50, stuck: 0, pending_errands: 0 },
        { branch: shamy, delivered: 9, stuck: 0 },
      ],
      synced_at: '2026-12-29T07:20:00Z',
    }),
    item('stories', [
      { branch: 'shokry', slots_done: 0, slots_total: 1, state: null },
      { branch: 'elshamy', slots_done: 1, slots_total: 1, state: 'done' },
    ]),
    item('decisions', { leaves: 0, points: 0 }),
    item('held_invoices', { pending: 0, follow: 0 }),
    item('customers', {
      branches: ['shokry', 'elshamy'].map((branch) => ({
        branch,
        invoices_yesterday: 100,
        coded_invoices_yesterday: 80,
        buyers_yesterday: 70,
        new_yesterday: 3,
      })),
    }),
  ],
  purchaseDay: {
    day,
    branches: [shokry, shamy].map((branch) => ({
      branch,
      invoices: 4,
      net: 900,
      problem: 0,
      pending: 0,
      problems: [],
      last_upload: day,
    })),
  } as never,
  ledger: {
    balances: [{ name: 'م', branch: shokry, overdue: 0, dueSoon: 5, balance: 50 }],
    behind: [],
    week: [{ branch: shokry, net: 100 }],
  },
  stock: { day, expired: 0, expiredRows: 0, soonRisk: 0, soonRows: 0, dead: 10, top: [] },
  tasks: [],
  ...over,
});
const state = (r: ReturnType<typeof buildFullReview>, s: string) =>
  r.sections.find((x) => x.section === s)?.state;

describe('the full review', () => {
  it('stays quiet on a clean day and covers every section once', () => {
    const r = buildFullReview(base());
    expect(r.findings).toEqual([]);
    expect(r.sections.map((s) => s.section)).toEqual([
      'sales',
      'target',
      'customers',
      'purchases',
      'suppliers',
      'stock',
      'staff',
      'delivery',
      'stories',
      'office',
    ]);
    expect(r.sections.filter((s) => s.state !== 'ok').map((s) => s.section)).toEqual(['target']);
  });
  it('never calls an unread section healthy', () => {
    const r = buildFullReview({
      ...base(),
      items: null,
      sales: null,
      uploads: null,
      targets: null,
      customers: null,
      purchaseDay: null,
      ledger: null,
      stock: null,
      tasks: null,
    });
    expect(r.findings).toEqual([]);
    expect(r.sections).toHaveLength(10);
    expect(r.sections.every((s) => s.state === 'missing')).toBe(true);
    expect(reviewText(r)).not.toContain('مفيش حاجة محتاجة تدخلك');
  });
  it('says so when only half of a section could be read', () => {
    const b = base();
    const r = buildFullReview({
      ...b,
      uploads: null,
      ledger: null,
      items: b.items.filter((i) => !['shifts', 'decisions'].includes(i.key)),
    });
    expect(r.findings).toEqual([]);
    expect(r.sections.filter((s) => s.state === 'missing').map((s) => s.section)).toEqual([
      'sales',
      'target',
      'purchases',
      'suppliers',
      'staff',
      'office',
    ]);
  });
  it('joins one problem of both branches', () => {
    const r = buildFullReview(
      base({
        items: [
          item('delivery', {
            branches: [
              { branch: shokry, stuck: 2 },
              { branch: shamy, stuck: 11 },
            ],
          }),
        ],
      })
    );
    expect(r.findings).toMatchObject([
      {
        branch: null,
        title: '١٣ أوردر دليفري متعلق من قبل النهارده',
        ask: 'الدليفري الفرعين امبارح',
      },
    ]);
    expect(r.findings[0].detail).toContain('شكري ٢ · الشامي ١١');
  });
  it('orders the urgent first', () => {
    const b = base();
    const r = buildFullReview({
      ...b,
      sales: [...sales(shokry, 700, 1000), ...sales(shamy, 1000, 1000)],
      stock: { ...b.stock, expired: 500, expiredRows: 2 },
      items: b.items.map((i) =>
        i.key === 'delivery'
          ? item('delivery', {
              branches: [{ branch: shamy, delivered: 94, stuck: 11, pending_errands: 138 }],
            })
          : i
      ),
    });
    expect(r.findings.map((f) => f.section)).toEqual(['stock', 'sales', 'delivery', 'delivery']);
    expect(r.findings[1]).toMatchObject({
      branch: shokry,
      title: 'مبيعات شكري نزلت ٣٠٪ في آخر ٧ أيام',
    });
    expect(r.findings[1].detail).toContain('متوسط الفاتورة');
  });
  it('matches the purchase closing day only once the 09:00 window has closed',()=>{
    const review=base();
    review.purchaseDay.branches[0].problem=1;
    expect(buildFullReview(review).findings.some(f=>f.section==='purchases')).toBe(true);
    expect(buildFullReview({...review,hour:8}).findings.some(f=>f.section==='purchases')).toBe(false);
  });
  it('separates one weak day from a falling week', () => {
    const r = buildFullReview(
      base({ sales: [...sales(shokry, 1000, 1000, 500), ...sales(shamy, 1000, 1000)] })
    );
    expect(r.findings).toHaveLength(1);
    expect(r.findings[0].title).toContain('كان ضعيف في شكري (أقل ٥٠٪');
  });
  it('blames the missing file, not the branch', () => {
    const r = buildFullReview(
      base({
        sales: [
          ...sales(shokry, 1000, 1000, 100),
          { date: addDays(day, -15), branch: shokry, net: 1000, invoices: 100 },
          ...sales(shamy, 1000, 1000),
        ],
        uploads: [{ branch: shokry, complete: false }, both[1]],
      })
    );
    expect(r.findings.map((f) => f.title)).toEqual(['فواتير امبارح ناقصة في شكري']);
  });
  it('does not compare weeks with missing days', () => {
    const r = buildFullReview(base({ sales: sales(shokry, 100, 1000).slice(0, 10) }));
    expect(r.findings).toEqual([]);
    expect(state(r, 'sales')).toBe('missing');
  });
  it('waits before judging the target and the stories', () => {
    const pace = {
      elapsed_days: 3,
      projected_percent: 40,
      required_daily: 9,
      remaining_days: 27,
      achieved_percent: 4,
    } as never;
    expect(buildFullReview(base({ targets: [{ branch: shokry, pace }] })).findings).toEqual([]);
    const late = { ...(pace as object), elapsed_days: 9 } as never;
    expect(
      buildFullReview(base({ targets: [{ branch: shokry, pace: late }], hour: 19 })).findings.map(
        (f) => f.section
      )
    ).toEqual(['target', 'stories']);
  });
  it('mentions buying above sales only when both files are complete', () => {
    const b = base();
    const ledger = { ...b.ledger, week: [{ branch: shokry, net: 9000 }] };
    expect(buildFullReview({ ...b, ledger }).findings.map((f) => f.score)).toEqual([64]);
    const behind = [{ store: 'x', branch: shokry, last: '2026-12-20' }];
    expect(
      buildFullReview({ ...b, ledger: { ...ledger, behind } }).findings.map((f) => f.title)
    ).toEqual(['ملفات المشتريات مش محدّثة']);
  });
  it('keeps to the asked branch', () => {
    const b = base({ branch: shokry as never });
    const r = buildFullReview({
      ...b,
      items: [
        item('delivery', {
          branches: [
            { branch: shamy, stuck: 5 },
            { branch: shokry, stuck: 2 },
          ],
        }),
      ],
    });
    expect(r.findings.map((f) => f.branch)).toEqual([shokry]);
    expect(reviewText(r)).not.toContain('الشامي');
  });
});

describe('asking for it', () => {
  it.each([
    'راجعلي الشغل',
    'راجع كل حاجة',
    'التقرير الشامل',
    'ايه أخبار الشغل',
    'اعملي تقرير شامل',
    'راجعلي الشغل كله النهارده',
    'يا يوسف راجع كل الأقسام',
  ])('%s', (text) =>
    expect(planAssistant(text)).toMatchObject([{ kind: 'fullReview', branch: null }])
  );
  it('takes a branch, and leaves single reports alone', () => {
    expect(planAssistant('راجعلي الشغل في الشامي')).toMatchObject([
      { kind: 'fullReview', branch: shamy },
    ]);
    for (const text of ['راجعلي مشتريات امبارح', 'مراجعتي اليومية', 'كلف د دنيا تراجع الشغل'])
      expect(planAssistant(text)[0].kind).not.toBe('fullReview');
  });
  it('every details button leads to a real report', () => {
    const topics: Record<string, string> = {
      'مبيعات شكري امبارح': 'sales',
      'مبيعات الشامي آخر 7 أيام': 'sales',
      'عملاء شكري امبارح': 'buyers',
      'راجعلي مشاكل مشتريات شكري امبارح': 'buyIssues',
      'أكبر الموردين الشامي آخر 7 أيام': 'vendors',
      'علينا كام للموردين؟': 'payables',
      الاكسبير: 'expiry',
      'الاكسبير الشامي': 'expiry',
      'حضور شكري امبارح': 'attendance',
      'حضور الفرعين امبارح': 'attendance',
      'الدليفري الفرعين امبارح': 'delivery',
      'الدليفري الشامي امبارح': 'delivery',
      'استوريز النهارده': 'stories',
    };
    for (const [text, topic] of Object.entries(topics))
      expect(planAssistant(text)[0], text).toMatchObject({ kind: 'report', q: { topic } });
    expect(planAssistant('تارجت شكري')[0]).toMatchObject({ kind: 'section', key: 'target' });
    expect(planAssistant('الفواتير المعلقة')[0]).toMatchObject({ kind: 'section', key: 'held' });
    expect(planAssistant('مهامي')[0].kind).toBe('items');
  });
});

describe('loading it', () => {
  const access = { sales: true, customers: false, purchases: false, stock: false };
  it('reports what answered when others fail, hang or are not allowed', async () => {
    const { loadFullReview } = await import('../../src/lib/youssefFullReviewLoad');
    mocks.sales.mockRejectedValue(Error('down'));
    mocks.daily.mockReturnValue(new Promise(() => {}));
    mocks.uploads.mockResolvedValue(both);
    mocks.items.mockResolvedValue([
      { title: 'مهمة', due_on: '2020-01-01', owner_name: '', branch: null },
    ]);
    const r = await loadFullReview(null, access, new AbortController().signal, 30);
    expect(r.findings.map((f) => f.section)).toEqual(['office']);
    expect(r.sections.filter((s) => s.state === 'missing').length).toBe(9);
  });
  it('stops when the owner cancels', async () => {
    const { loadFullReview } = await import('../../src/lib/youssefFullReviewLoad');
    const stop = new AbortController();
    stop.abort();
    await expect(loadFullReview(null, access, stop.signal, 5)).rejects.toThrow();
  });
});
