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
  salesUploadState: mocks.uploads,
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
    day: '2026-12-28',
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

describe('linked decisions and their results', () => {
  const fixture = () => {
    const b = base();
    return {
      ...b,
      sales: [...sales(shokry, 500, 1000), ...sales(shamy, 900, 900)],
      targets: [
        {
          branch: shokry,
          pace: {
            elapsed_days: 8,
            projected_percent: 68,
            achieved_percent: 25,
            remaining_days: 19,
            through: '2026-12-28',
            required_daily: 3910,
          } as never,
        },
      ],
      ledger: {
        ...b.ledger,
        balances: [
          { ...b.ledger.balances[0], overdue: 800 },
          { ...b.ledger.balances[0], branch: shamy, overdue: 9999 },
        ],
        week: [{ branch: shokry, net: 4000 }],
      },
    };
  };
  const saved = (metric: string, baseline: number, branch: string | null = shokry, age = 8) =>
    ({
      id: metric,
      branch,
      kind: 'decision',
      title: 'تجربة',
      status: 'open',
      due_on: addDays(
        day,
        (metric === 'sales7' || metric === 'gap7' ? 8 : metric === 'uncoded' ? 2 : 1) - age
      ),
      decision_watch: { day: addDays(day, -age), metric, baseline },
    }) as never;
  const board = (x: Partial<ReviewInput> = {}) => buildFullReview({ ...fixture(), ...x }).decisions;
  it('links only corroborated indicators for the same branch', () => {
    const p = board().proposals.find((x) => x.watch.metric === 'sales7')!;
    expect(p.branch).toBe(shokry);
    expect(p.watch.baseline).toBe(3500);
    expect(p.details).toContain('٣٬٩١٠ ج في اليوم للتارجت');
    expect(p.details).toContain('الشراء');
    expect(p.details).toContain('٨٠٠');
    expect(p.details).not.toContain('٩٬٩٩٩');
    expect(p.due).toBe('2027-01-06');
    expect(board({ branch: shamy }).proposals.every((x) => x.branch === shamy)).toBe(true);
    expect(board({ uploads: null }).proposals.map((p) => p.watch.metric)).toEqual([
      'overdue',
      'overdue',
    ]);
  });
  it('distinguishes lower basket values from fewer sales', () => {
    const p = board({
      sales: sales(shokry, 500, 1000).map((r, i) => ({ ...r, invoices: i < 7 ? 50 : 100 })),
    }).proposals.find((x) => x.watch.metric === 'sales7')!;
    expect(p.title).toContain('الطلبات');
    expect(p.details).toContain('عدد الفواتير');
  });
  it('does not mistake an elapsed date for resolution, nor mix branch baselines', () => {
    const tasks = [
      saved('sales7', 3000),
      saved('gap7', 400),
      saved('overdue', 800),
      saved('expired', 90, null, 0),
    ];
    const b = board({ tasks });
    expect(b.results.map((r) => r.state)).toEqual(['worse', 'same', 'better', 'waiting']);
    expect(b.results[0].id).toBe('gap7');
    expect(b.proposals.some((p) => p.branch === shokry)).toBe(false);
    expect(board({ tasks, branch: shamy }).results).toEqual([]);
    expect(board({ tasks: [saved('sales7', 3000, shokry, 7)] }).results[0].state).toBe('waiting');
    expect(
      board({ tasks, ledger: null }).results.filter((r) => r.state === 'missing')
    ).toHaveLength(2);
    expect(
      board({ tasks, uploads: null }).results.filter((r) => r.state === 'missing')
    ).toHaveLength(2);
    expect(
      board({ tasks, sales: fixture().sales.slice(1) }).results.filter((r) => r.state === 'missing')
    ).toHaveLength(2);
    expect(board({ tasks: null }).unavailable).toBe(true);
  });
  it('still follows an issue when the alert disappears, but stops on closure', () => {
    const tasks = [saved('sales7', 1000)];
    const b = board({ tasks, sales: sales(shokry, 800, 800) });
    expect(b.results[0].state).toBe('better');
    expect(b.results[0].message).toContain('٥٬٦٠٠');
    for (const status of ['done', 'cancelled'])
      expect(board({ tasks: [{ ...(tasks[0] as object), status } as never] }).results).toEqual([]);
  });
  it('prevents stale or aggregated inventory from resolving branch decisions', () => {
    const stock = { ...base().stock, totalsVerified: true, expired: 5, soonRisk: 70 };
    const tasks = [saved('expired', 300), saved('near60', 50, null)];
    expect(board({ tasks, stock }).results.map((r) => r.state)).toEqual(['worse', 'missing']);
    expect(
      board({
        tasks,
        stock,
        extraStock: [{ scope: shokry, stock: { ...stock, expired: 0 } }],
      }).results.map((r) => r.state)
    ).toEqual(['worse', 'better']);
    expect(
      board({ tasks, stock: { ...stock, day: '2026-12-28' } }).results.every(
        (r) => r.state === 'missing'
      )
    ).toBe(true);
    expect(board({ tasks, stock: base().stock }).results.every((r) => r.state === 'missing')).toBe(
      true
    );
  });
  it('compares missing customer codes in percentage points only with counted invoices', () => {
    const inputs = (coded: unknown) => ({
      items: [
        item('customers', {
          branches: [{ branch: shokry, invoices_yesterday: 50, coded_invoices_yesterday: coded }],
        }),
      ],
      tasks: [saved('uncoded', 60)],
    });
    expect(board(inputs(35)).results[0].message).toContain('٣٠ نقطة مئوية');
    for (const v of [undefined, null, 'bad', 55, -2])
      expect(board(inputs(v)).results[0].state).toBe('missing');
  });
  it('only loads the due sources, and does not convert an inaccessible reading to zero', async () => {
    const { loadFullReview } = await import('../../src/lib/youssefFullReviewLoad');
    vi.clearAllMocks();
    const access = { sales: false, customers: false, purchases: false, stock: false };
    const r = await loadFullReview(null, access, new AbortController().signal, 20, [
      saved('sales7', 99, shokry, 500),
    ]);
    expect(r.decisions.results[0].state).toBe('missing');
    expect(mocks.daily).not.toHaveBeenCalled();
    expect(mocks.uploads).not.toHaveBeenCalled();
    expect(mocks.items).not.toHaveBeenCalled();
    expect(mocks.sales).not.toHaveBeenCalled();
  });
});
