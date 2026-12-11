import { supabase } from '@/supabaseClient';
import type { FollowupKind } from './followupUnderstanding';

// توجيه متابعات الجروب (صاحب الصيدلية 2026-12-05): مسئولة خدمة العملاء كل صبح بتشوف متابعات جروب الدكاترة وتقرر كل
// واحدة تروح لمين (هاجر / هبه / هي نفسها) أو مش محتاجة، وتكتب توجيهها. أغلب الرسايل من غير كود عميل، فمابتبقاش مهمة
// لوحدها: بتختار العميل من فواتير الدكتور اللي قبل الرسالة أو تكتب كوده. وكمان طلبات العملاء: اتنفذ إيه ولسه إيه وليه.

export type RoutingMember = { id: string; name: string; branch: string | null; lead: boolean };

export type RoutingInvoice = {
  code: string;
  name: string | null;
  phone: string | null;
  at: string | null;
  net: number | null;
  invoice: string | null;
};

export type RoutingFollowup = {
  fingerprint: string;
  branch: string;
  sent_at: string;
  day: string;
  doctor: string | null;
  kind: FollowupKind | null;
  brief: string | null;
  body: string;
  urgent: boolean;
  due_date: string | null;
  items: string[] | null;
  patient: string | null;
  customer_code: string | null;
  customer_phone: string | null;
  customer_name: string | null;
  task_id: string | null;
  task_date: string | null;
  assigned_id: string | null;
  assigned_name: string | null;
  completed_at: string | null;
  reach: string | null;
  outcome: string | null;
  result_note: string | null;
  lead_action: 'team' | 'self' | 'skip' | null;
  lead_staff_account_id: string | null;
  lead_note: string | null;
  lead_by_name: string | null;
  lead_at: string | null;
  /** The same doctor's invoices in the hour before the message (only when the message has no customer). */
  invoices: RoutingInvoice[] | null;
};

export type RequestsBranch = {
  branch: string;
  total: number;
  bought: number;
  answered: number;
  closed: number;
  waiting: number;
  stuck: number;
};

export type StuckRequest = {
  fingerprint: string;
  branch: string;
  day: string;
  doctor: string | null;
  customer_code: string | null;
  customer_name: string | null;
  details: string | null;
  status: string;
  status_note: string | null;
  task: { date: string; assigned: string | null; done: boolean } | null;
};

export type RoutingData = {
  today: string;
  from: string;
  me: string;
  members: RoutingMember[];
  followups: RoutingFollowup[];
  requests: RequestsBranch[];
  stuck: StuckRequest[];
};

const ERRORS: Array<[RegExp, string]> = [
  [
    /function .* does not exist|Could not find the function/i,
    'الصفحة لسه مستنية تحديث قاعدة البيانات',
  ],
];
function fail(message: string): Error {
  const known = ERRORS.find(([re]) => re.test(message));
  return new Error(known ? known[1] : message || 'حصلت مشكلة في الاتصال، جرّب تاني');
}
const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/**
 * WhatsApp sender names often carry a number before or after the name («579د علا سامي»، «د. اميره البدراوي 1»)
 * when the sender is not linked to a staff account yet; show the name only.
 */
export function cleanDoctorName(name: string | null): string | null {
  if (!name) return name;
  const clean = name
    .replace(/^[\d\s.]+/, '')
    .replace(/[\s.]*\d+\s*$/, '')
    .trim();
  return clean || name;
}

export async function loadRouting(days = 3): Promise<RoutingData> {
  const { data, error } = await supabase.rpc('dawaa_cs_lead_inbox_v1', { p_days: days });
  if (error) throw fail(error.message);
  const d = data as RoutingData;
  return {
    ...d,
    members: d.members ?? [],
    followups: (d.followups ?? []).map((f) => ({
      ...f,
      doctor: cleanDoctorName(f.doctor),
      items: Array.isArray(f.items) ? f.items : null,
      invoices: Array.isArray(f.invoices)
        ? f.invoices.map((i) => ({ ...i, net: i.net == null ? null : num(i.net) }))
        : null,
    })),
    requests: (d.requests ?? []).map((r) => ({
      ...r,
      total: num(r.total),
      bought: num(r.bought),
      answered: num(r.answered),
      closed: num(r.closed),
      waiting: num(r.waiting),
      stuck: num(r.stuck),
    })),
    stuck: (d.stuck ?? []).map((s) => ({ ...s, doctor: cleanDoctorName(s.doctor) })),
  };
}

export async function routeFollowup(
  fingerprint: string,
  action: 'team' | 'self' | 'skip',
  staff: string | null,
  customerCode: string | null,
  note: string
): Promise<{ task_id: string | null; staff: string | null }> {
  const { data, error } = await supabase.rpc('dawaa_cs_lead_route_v1', {
    p_fingerprint: fingerprint,
    p_action: action,
    p_staff: staff,
    p_customer_code: customerCode,
    p_note: note,
  });
  if (error) throw fail(error.message);
  const r = (data ?? {}) as { task_id?: string | null; staff?: string | null };
  return { task_id: r.task_id ?? null, staff: r.staff ?? null };
}

export type FollowupState = 'needs_customer' | 'in_sheet' | 'done' | 'skipped';

/**
 * Where a group follow-up stands: done (the call was made), skipped by the lead, in someone's sheet, or stranded
 * (no customer on the message, so no task: the lead has to pick the customer).
 */
export function followupState(f: RoutingFollowup): FollowupState {
  if (f.completed_at) return 'done';
  if (f.lead_action === 'skip') return 'skipped';
  if (f.task_id) return 'in_sheet';
  return 'needs_customer';
}

/** The follow-ups the lead still has to decide on: the stranded ones (no task) she has not skipped. */
export function needsDecision(rows: RoutingFollowup[]): RoutingFollowup[] {
  return rows.filter((f) => followupState(f) === 'needs_customer');
}

export type CustomerHit = {
  code: string;
  name: string | null;
  phone: string | null;
  branch: string | null;
  last_visit: string | null;
};

/** Customers by name (every word, Arabic letter variants ignored), code or phone; the branch's own first. */
export async function searchCustomers(branch: string, q: string): Promise<CustomerHit[]> {
  if (q.trim().length < 3) return [];
  const { data, error } = await supabase.rpc('dawaa_cs_lead_customer_search_v1', {
    p_branch: branch,
    p_q: q.trim(),
  });
  if (error) throw fail(error.message);
  return (data ?? []) as CustomerHit[];
}

const TITLE =
  /(?:^|\s)(?:استاذه|استاذة|أستاذة|أستاذه|استاذ|أستاذ|مدام|الحاجه|الحاجة|الحاج|حاجه|حاجة)\s+/;
const STOP = new Set([
  'عميل',
  'عميله',
  'عميلة',
  'جديد',
  'جديده',
  'جديدة',
  'عنده',
  'عندها',
  'اخد',
  'اخدت',
  'واخد',
  'واخده',
  'كان',
  'كانت',
  'محتاج',
  'محتاجه',
  'طلب',
  'طلبت',
]);

/**
 * The customer's name the doctor wrote after a title («استاذ احمد فهيم عميل جديد…» → «احمد فهيم»), to search with.
 * Two words at most, stopping at the first word that is not a name.
 */
export function guessName(body: string): string | null {
  const m = TITLE.exec(body);
  if (!m) return null;
  const words: string[] = [];
  for (const w of body.slice(m.index + m[0].length).split(/[\s،,.:]+/)) {
    if (!w || STOP.has(w) || !/^[\u0621-\u064A]+$/.test(w)) break;
    words.push(w);
    if (words.length === 2) break;
  }
  return words.length ? words.join(' ') : null;
}

/** «نطمّن» / general / congrats: nice to make, but never worth her picking the customer by hand. */
export const SOFT_KINDS = new Set<FollowupKind | null>([
  'health',
  'general',
  'congrats',
  'service',
  'trial',
  null,
]);

/** The groups item of her day: the follow-ups that matter, the soft ones, and who sends without a code. */
export function routingSummary(rows: RoutingFollowup[]): {
  needsCustomer: number;
  soft: number;
  noCode: Array<{ doctor: string; n: number }>;
} {
  const open = needsDecision(rows);
  const by = new Map<string, number>();
  for (const f of open) {
    const d = (f.doctor ?? '').trim() || '—';
    by.set(d, (by.get(d) ?? 0) + 1);
  }
  const soft = open.filter(isSoft).length;
  return {
    needsCustomer: open.length - soft,
    soft,
    noCode: [...by].map(([doctor, n]) => ({ doctor, n })).sort((a, b) => b.n - a.n),
  };
}

// صاحب الصيدلية 2026-12-10 «بذكاء مش كمية»: المسئولة قررت في ١٣ من ٥٧٠ رسالة في أسبوعين. فبتشوف المهم بس
// بالترتيب (ضروري، شكوى، صنف ناقص، علاج…)، ١٠ في المرة.
const KIND_RANK: Partial<Record<FollowupKind, number>> = {
  complaint: 0,
  apology: 0.5,
  shortage: 1,
  treatment: 2,
  refill: 3,
  win_back: 4,
  alternative: 5,
  register: 6,
  interest: 7,
  price: 8,
};
export const ROUTING_PAGE = 10;

/** Most important first: urgent, then by kind, then oldest (it has waited longest). */
export function importantFirst<T extends Pick<RoutingFollowup, 'urgent' | 'kind' | 'sent_at'>>(rows: T[]): T[] {
  const rank = (f: T) => (f.urgent ? 0 : 10) + (KIND_RANK[f.kind as FollowupKind] ?? 9);
  return [...rows].sort((a, b) => rank(a) - rank(b) || a.sent_at.localeCompare(b.sent_at));
}

/** A «نطمّن» / general message: closed in bulk, never one by one. */
export const isSoft = (f: Pick<RoutingFollowup, 'kind'>) => SOFT_KINDS.has(f.kind);

/** «مش محتاجة» for many messages at once (only the ones with no task and no decision yet). */
export async function skipMany(fingerprints: string[], note: string): Promise<number> {
  const { data, error } = await supabase.rpc('dawaa_cs_lead_route_skip_many_v1', {
    p_fingerprints: fingerprints,
    p_note: note,
  });
  if (error) throw fail(error.message);
  return Number((data as { skipped?: number } | null)?.skipped ?? 0);
}
