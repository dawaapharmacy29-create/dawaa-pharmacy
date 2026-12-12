import { DR_WAEL_FINGERPRINTS_PATH } from '@/lib/core/permissionSystem';
import { loadOwnerTasks } from '@/lib/gmOwnerTasks';
import { supabase } from '@/lib/supabase';
import { runReportRequest } from '@/lib/reportRequestGate';
import { onDutyLabel, type OnDutyDoctor } from '@/lib/shiftHandoverCoverage';

// «مراجعتي اليومية» for the general manager (migration 20261031160000, sources 20261104120000). Every item
// turns green on its own once its data is clean; «راجعت» is for what the data can't see. Purchases, shifts,
// customer orders come from DawaaWael; riders from the delivery app. Stories are marked by each branch manager
// in «قائمة اليوم» (migration 20261104210000). v3 (20261105160000): the sales file must be uploaded today,
// «تحويلات التحصيل» is no longer sent (the key stays for old marks), customers carry per-branch coded counts.

export type GmReviewKey =
  | 'sales_upload'
  | 'attendance'
  | 'managers'
  | 'customer_service_tasks'
  | 'held_invoices'
  | 'owner_samples'
  | 'decisions'
  | 'warehouse_stock_upload'
  | 'cleaning'
  | 'inventory'
  | 'purchases_handover'
  | 'purchases_upload'
  | 'purchases_invoices'
  | 'shifts'
  | 'delivery'
  | 'collection_transfers'
  | 'customers'
  | 'stories';

export interface GmReviewItem {
  key: GmReviewKey;
  kind: 'auto' | 'external';
  ok: boolean;
  done: boolean;
  detail: unknown;
  data_day?: string | null;
  state: 'done' | 'issue' | null;
  note: string | null;
  marked_by: string | null;
  marked_at: string | null;
  /** Extra short line under the card's own. */
  extra?: string;
  /** For information only: shown folded, not counted as a task. */
  info?: boolean;
}

export interface GmDailyReview {
  day: string;
  yesterday: string;
  items: GmReviewItem[];
  done: number;
  total: number;
  history: Array<{ day: string; marked: number }>;
  /** Every «راجعت» / «فيه مشكلة» of the day, including the items the app builds itself (migration 20261212250000). */
  marks?: Array<{ key: GmReviewKey; state: 'done' | 'issue'; note: string | null; marked_by: string | null; marked_at: string | null }>;
}

const DAWAA_WAEL = 'https://dawaawael.base44.app';
const DELIVERY_APP = 'https://dawaa-pharmacy-delivery.vercel.app';

/** Where each item is worked: a page in this app (`link`) and/or the app its data comes from (`app`). */
export const GM_REVIEW_LABELS: Record<
  GmReviewKey,
  { title: string; question: string; link?: string; app?: { name: string; url: string } }
> = {
  sales_upload: {
    title: 'ملفات الصبح',
    question: 'ملف المبيعات والأرصدة بتوع النهارده اترفعوا؟',
    link: '/customer-service-tasks?tab=files',
  },
  attendance: {
    title: 'البصمات والحضور',
    question: 'مين غاب أو اتأخر أو ما بصمش امبارح؟',
    link: DR_WAEL_FINGERPRINTS_PATH,
  },
  managers: {
    title: 'مديرين الفروع',
    question: 'كل مدير قفل لفة الفرع امبارح؟',
    link: '#agenda-compliance',
  },
  customer_service_tasks: {
    title: 'متابعة مهام خدمة العملاء',
    question: 'راجع المهام المسندة والنتائج المسجلة امبارح',
    link: '/customer-service-tasks?tab=team',
  },
  held_invoices: {
    title: 'الفواتير المعلقة',
    question: 'فيه فواتير معلقة محتاجة قرارك؟',
    link: '/held-invoices',
  },
  owner_samples: {
    title: 'فواتير ومحادثات تقيّمها',
    question: 'العينات بتاعتك انت، غير عينات د علياء',
    link: '/weekly-reviews',
  },
  decisions: {
    title: 'قرارات مستنياك',
    question: 'إجازات وخصومات ونقاط محتاجة موافقتك',
    link: '/time-off',
  },
  warehouse_stock_upload: {
    title: 'رفع أرصدة المخازن',
    question: 'ملف أرصدة المخازن بتاع النهارده اترفع؟',
    link: '/inventory-stock',
  },
  cleaning: {
    title: 'النظافة',
    question: 'النظافة اتقيمت امبارح في الفرعين؟',
    link: '/branch-checklist-review',
  },
  inventory: {
    title: 'الجرد الأسبوعي',
    question: 'جرد الأسبوع متخطط وماشي في ميعاده؟',
    link: '/inventory-counts',
  },
  // Built in the app from the customer service team's review of yesterday's purchase invoices.
  purchases_invoices: {
    title: 'فواتير مشتريات امبارح',
    question: 'فريق خدمة العملاء راجع كل فواتير مشتريات امبارح؟ وفيه مشاكل؟',
    link: '/customer-service-tasks?tab=purchases',
  },
  purchases_handover: {
    title: 'مراجعة المشتريات',
    question: 'مين من الموردين مستحق له فلوس، وملفات ePlus محدّثة؟',
    link: '/purchase-review',
  },
  // Built in the app from «مراجعة المشتريات» (not a server item, so it has no «راجعت»): green once the four
  // stores' ePlus purchase reports reach yesterday.
  purchases_upload: {
    title: 'ملفات المشتريات',
    question: 'ملفات مشتريات ePlus للمخازن الأربعة اترفعت لحد امبارح؟',
    link: '/purchase-review',
  },
  shifts: {
    title: 'تسليم الشيفتات',
    question: 'كل فرع قفل الـ 3 شيفتات في ميعادها؟',
    link: '/shift-handovers',
    app: { name: 'دواء وائل', url: `${DAWAA_WAEL}/shift-delivery` },
  },
  delivery: {
    title: 'المناديب',
    question: 'مشاوير امبارح اتعتمدت ومفيش أوردر متعلق؟',
    app: { name: 'تطبيق الدليفري', url: `${DELIVERY_APP}/admin/trips` },
  },
  collection_transfers: {
    title: 'تحويلات التحصيل',
    question: 'فودافون وإنستا والفيزا ونقدي المحاسب في تسليمات امبارح',
    link: '/shift-handovers',
    app: { name: 'دواء وائل', url: `${DAWAA_WAEL}/shift-delivery` },
  },
  customers: {
    title: 'العملاء',
    question: 'طلبات الدورة المفتوحة وعملاء الـ 500 ج',
    link: '/customer-requests',
    app: { name: 'دواء وائل', url: `${DAWAA_WAEL}/customer-orders` },
  },
  stories: {
    title: 'الاستوريز',
    question: 'الفرعين نزّلوا استوريز النهارده؟',
    link: '#agenda-compliance',
  },
};

const BRANCH = { shokry: 'شكري', elshamy: 'الشامي' } as Record<string, string>;
const money = (value: unknown) =>
  Number(value || 0).toLocaleString('ar-EG', { maximumFractionDigits: 0 }) + ' ج';
const syncWarning = (value: unknown, app: string) => {
  const synced = value ? new Date(String(value)) : null;
  if (synced && Date.now() - synced.getTime() <= 3600e3) return [];
  return [
    `⚠️ المزامنة مع ${app} متوقفة${synced ? ` من ${synced.toLocaleString('ar-EG', { day: 'numeric', month: 'numeric', hour: 'numeric', minute: '2-digit' })}` : ''}`,
  ];
};
const INVENTORY = {
  not_planned: 'ما اتخططش',
  late: 'متأخر',
  planned: 'متخطط',
  counting: 'شغال',
  submitted: 'مستني الاعتماد',
  closed: 'اتقفل',
} as Record<string, string>;
const shortDay = (value?: string | null) =>
  value
    ? new Date(`${value.slice(0, 10)}T12:00:00`).toLocaleDateString('ar-EG', {
        day: 'numeric',
        month: 'numeric',
      })
    : '—';

type Row = Record<string, unknown>;
const SHIFT_DAY = (value: string) =>
  new Date(`${value}T12:00:00`).toLocaleDateString('ar-EG', {
    weekday: 'short',
    day: 'numeric',
    month: 'numeric',
  });
const WALLETS = [
  ['vodafone', 'فودافون'],
  ['insta', 'إنستا'],
  ['visa', 'فيزا'],
  ['other', 'أخرى'],
] as const;
const rows = (detail: unknown) => (Array.isArray(detail) ? (detail as Row[]) : []);

/** One short line per branch (or for the whole item) describing what the data says. */
export function gmReviewSummary(
  item: Pick<GmReviewItem, 'key' | 'detail'> & { data_day?: string | null }
): string[] {
  const d = item.detail as Row;
  switch (item.key) {
    case 'sales_upload':
      return rows(item.detail).map(
        (r) => `${BRANCH[String(r.branch)]}: آخر يوم ${shortDay(r.last_day as string)}`
      );
    case 'attendance':
      return rows(item.detail).map(
        (r) =>
          `${BRANCH[String(r.branch)]}: ${r.pending} مستني مراجعة · ${r.missing} بصمة ناقصة · ${r.late} متأخر`
      );
    case 'managers':
      return rows(item.detail).map(
        (r) =>
          `${BRANCH[String(r.branch)]}: ${r.checks_done}/${r.checks_total}${Number(r.issues) ? ` · ${r.issues} مشكلة` : ''}`
      );
    case 'cleaning':
      return rows(item.detail).map(
        (r) =>
          `${BRANCH[String(r.branch)]}: ${Number(r.ratings) ? 'اتقيمت' : `ما اتقيمتش (آخر تقييم ${shortDay(r.last_day as string)})`}`
      );
    case 'inventory':
      return rows(item.detail).map(
        (r) => `${BRANCH[String(r.branch)]}: ${INVENTORY[String(r.status)] ?? r.status}`
      );
    case 'purchases_handover':
      if (d?.review) {
        const r = d.review as { overdue: number; dueSoon: number; owed: number };
        return [
          `متأخر ${money(r.overdue)} · مستحق الأسبوع ده ${money(r.dueSoon)} · علينا ${money(r.owed)}`,
        ];
      }
      return [
        ...rows(d?.branches).map(
          (r) =>
            `${BRANCH[String(r.branch)]}: ${Number(r.pending) ? `${r.pending} فاتورة مستنية مراجعة (${money(r.value)}) من ${shortDay(r.oldest as string)}` : 'مفيش فواتير مستنية'} · امبارح ${r.yesterday} فاتورة`
        ),
        ...syncWarning(d?.synced_at, 'دواء وائل'),
      ];
    case 'delivery':
      return [
        ...rows(d?.branches).map((r) => {
          const issues = [
            Number(r.pending_errands)
              ? `${r.pending_errands} مشوار مستني اعتماد من ${shortDay(r.oldest_pending as string)}`
              : '',
            Number(r.stuck) ? `${r.stuck} أوردر لسه «متسجل» من قبل النهارده` : '',
          ].filter(Boolean);
          return `${String(r.branch).replace('فرع ', '')}: امبارح ${r.delivered} أوردر اتسلم · ${r.errands} مشوار${Number(r.failed) ? ` · ${r.failed} فشل` : ''}${issues.length ? ` · ${issues.join(' · ')}` : ''}`;
        }),
        ...syncWarning(d?.synced_at, 'تطبيق الدليفري'),
      ];
    case 'collection_transfers':
      return [
        ...rows(d?.branches).map((r) => {
          const name = BRANCH[String(r.branch)];
          if (!Number(r.shifts)) return `${name}: مفيش تسليمات امبارح`;
          const wallets = WALLETS.filter(([key]) => Number(r[key])).map(
            ([key, label]) => `${label} ${money(r[key])}`
          );
          const transfers = WALLETS.reduce((sum, [key]) => sum + Number(r[key] || 0), 0);
          return `${name}: تحويلات ${money(transfers)}${wallets.length ? ` (${wallets.join('، ')})` : ''} · نقدي للمحاسب ${money(r.cash)}${Number(r.variance) ? ` · ⚠️ ${r.variance} شيفت فيه فرق نقدية` : ''}`;
        }),
        ...syncWarning(d?.synced_at, 'دواء وائل'),
      ];
    case 'shifts': {
      const lines = rows(d?.branches).map((r) => {
        const label = (m: Row) => {
          const who = onDutyLabel(m.doctors as OnDutyDoctor[] | undefined);
          return `${SHIFT_DAY(m.day as string)} ${m.shift}${who ? ` (${who})` : ''}`;
        };
        // "امبارح" counts yesterday only; a shift still open from another day is said apart.
        const missing = rows(r.missing);
        const ofYesterday = missing
          .filter((m) => !item.data_day || m.day === item.data_day)
          .map(label);
        const other = missing.filter((m) => item.data_day && m.day !== item.data_day).map(label);
        return `${BRANCH[String(r.branch)]}: امبارح ${r.yesterday_done}/3${ofYesterday.length ? ` · ما اتقفلش: ${ofYesterday.join('، ')}` : ''}${other.length ? ` · ناقص من يوم تاني: ${other.join('، ')}` : ''}`;
      });
      const synced = d?.synced_at ? new Date(String(d.synced_at)) : null;
      if (!synced || Date.now() - synced.getTime() > 3600e3) {
        lines.push(
          `⚠️ المزامنة مع دواء وائل متوقفة${synced ? ` من ${synced.toLocaleString('ar-EG', { day: 'numeric', month: 'numeric', hour: 'numeric', minute: '2-digit' })}` : ''}`
        );
      }
      return lines;
    }
    case 'stories':
      return rows(item.detail).map((r) => {
        const by = r.marked_by ? ` · ${r.marked_by}` : '';
        if (r.state === 'done') return `${BRANCH[String(r.branch)]}: نزلت ✓${by}`;
        if (r.state === 'issue')
          return `${BRANCH[String(r.branch)]}: فيه مشكلة — ${r.note ?? ''}${by}`;
        return `${BRANCH[String(r.branch)]}: لسه ما اتعلّمتش`;
      });
    case 'customers':
      return [
        `${d?.open_requests ?? 0} طلب مفتوح أكتر من يوم · ${d?.big_customers_yesterday ?? 0} عميل اشترى بـ 500 ج امبارح`,
      ];
    default:
      return [];
  }
}

export function gmReviewErrorMessage(error: unknown) {
  const message = String((error as { message?: string })?.message ?? error ?? '');
  if (message.includes('not_authorized')) return 'الصفحة دي للمدير العام بس';
  if (message.includes('note_required')) return 'اكتب المشكلة في سطر';
  if (message.includes('Could not find the function') || message.includes('PGRST202'))
    return 'المراجعة اليومية لسه مش متفعلة على قاعدة البيانات';
  return 'حصلت مشكلة، جرّب تاني';
}

export async function loadGmDailyReview() {
  const { data, error } = await runReportRequest(() => supabase.rpc('get_gm_daily_review_v1'));
  if (error) throw error;
  return data as GmDailyReview;
}

/** What the owner must see first (2026-12-11 «اشوف المهم فعلا»); the rest keeps the server's order after these. */
const IMPORTANT: GmReviewKey[] = [
  'attendance',
  'held_invoices',
  'owner_samples',
  'decisions',
  'purchases_invoices',
  'customer_service_tasks',
  'sales_upload',
  'shifts',
  'delivery',
  'inventory',
];
/** Plain figures, shown folded and not counted (none since the checklist of 2026-12-12). */
const INFO_ONLY = new Set<GmReviewKey>([]);
/**
 * Not on the owner's checklist (2026-12-12): the branch managers' list left the app (stories, managers); the
 * customer service team works in its Excel sheet, so «مهام خدمة العملاء» read «مفيش مهام مسندة» every day;
 * cleaning and customers were folded figures nobody ticked. Their pages stay.
 */
const RETIRED = new Set<GmReviewKey>(['stories', 'managers', 'customer_service_tasks', 'cleaning', 'customers']);

/** One list without repeats: the stock file joins the morning files, information is folded, important first. */
export function arrangeReview(review: GmDailyReview): GmDailyReview {
  const stock = review.items.find((entry) => entry.key === 'warehouse_stock_upload');
  const sales = review.items.some((entry) => entry.key === 'sales_upload');
  const rank = (key: GmReviewKey) => {
    const at = IMPORTANT.indexOf(key);
    return at < 0 ? IMPORTANT.length : at;
  };
  const marked = (entry: GmReviewItem): GmReviewItem => {
    const mark = entry.state ? null : review.marks?.find((m) => m.key === entry.key);
    return mark
      ? { ...entry, state: mark.state, note: mark.note, marked_by: mark.marked_by, marked_at: mark.marked_at, done: true }
      : entry;
  };
  const items = review.items
    .filter((entry) => !(sales && entry === stock) && !RETIRED.has(entry.key))
    .map(marked)
    .map((entry): GmReviewItem => {
      if (INFO_ONLY.has(entry.key)) return { ...entry, info: true };
      if (entry.key !== 'sales_upload' || !stock) return entry;
      return {
        ...entry,
        // The owner's own «راجعت» still closes it whatever the files say.
        done: entry.state ? entry.done : entry.done && stock.done,
        extra: stock.done ? 'أرصدة المخازن اترفعت' : '⚠️ أرصدة المخازن لسه ما اترفعتش النهارده',
      };
    })
    .sort((a, b) => rank(a.key) - rank(b.key));
  const tasks = items.filter((entry) => !entry.info);
  return {
    ...review,
    items,
    total: tasks.length,
    done: tasks.filter((entry) => entry.done).length,
  };
}

/** Replace the old daily cards without carrying over their unrelated completion marks. */
export async function withOperationalReviewTasks(review: GmDailyReview): Promise<GmDailyReview> {
  const [stock, owner] = await Promise.allSettled([
    // The stock lookup returns the latest finished snapshot day even with no product codes.
    supabase.rpc('dawaa_inventory_stock_for_codes_v1', { p_codes: [] }).then(({ data, error }) => {
      if (error) throw error;
      return (data as { day?: string | null } | null)?.day ?? null;
    }),
    loadOwnerTasks(review.day),
  ]);

  const stockDay = stock.status === 'fulfilled' ? stock.value : null;

  const item = (
    key: GmReviewKey,
    done: boolean,
    detail: unknown,
    data_day: string | null
  ): GmReviewItem => ({
    key, kind: 'auto', ok: done, done, detail, data_day,
    state: null, note: null, marked_by: null, marked_at: null,
  });

  const warehouse = item('warehouse_stock_upload', stockDay === review.day, {
    stockDay, unavailable: stock.status === 'rejected',
  }, stockDay);

  const items = review.items
    .filter((entry) => entry.key !== 'purchases_upload')
    .map((entry) => {
      if (entry.key === 'purchases_handover') return warehouse;
      return entry;
    });
  if (!items.includes(warehouse)) items.push(warehouse);
  if (owner.status === 'fulfilled') {
    for (const task of owner.value) items.push(item(task.key, task.done, task.detail, review.day));
  }
  return arrangeReview({ ...review, items });
}

export async function markGmReviewItem(
  key: GmReviewKey,
  state: 'done' | 'issue' | 'clear',
  note?: string
) {
  const { error } = await supabase.rpc('mark_gm_daily_review_item_v1', {
    p_item_key: key,
    p_state: state,
    p_note: note ?? null,
  });
  if (error) throw error;
}

/** One invoice still «انتظار المراجعة» in دواء وائل (migration 20261105160000). */
export interface GmPendingPurchase {
  branch: string;
  invoice_date: string;
  total_value: number;
  system_invoice_number: string | null;
  supplier_invoice_number: string | null;
  supplier: string;
  entered_by: string | null;
  transaction_type: string | null;
  days_waiting: number;
}

export async function loadGmPendingPurchases(limit = 60): Promise<GmPendingPurchase[]> {
  const { data, error } = await supabase.rpc('get_gm_pending_purchases_v1', { p_limit: limit });
  if (error) throw error;
  return ((data as GmPendingPurchase[]) || []).map((row) => ({
    ...row,
    total_value: Number(row.total_value) || 0,
    days_waiting: Number(row.days_waiting) || 0,
  }));
}
