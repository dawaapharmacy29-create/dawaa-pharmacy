import { supabase } from '@/supabaseClient';

// ملف العميل الواحد (8/12، المرحلة ١ من «دايرة العميل»): كل حاجة عن العميل في نداء واحد،
// وصوت العميل (شكاوي وشكر واحتياجات) بيتحفظ بنصّه للأبد. البيانات من dawaa_cs_customer_file_v1.

export type VoiceKind = 'complaint' | 'thanks' | 'need' | 'note';
export type CustomerState = 'complaint' | 'vip_slipping' | 'new_customer' | 'overdue' | 'winback';

export type CustomerVoice = {
  id: string;
  kind: VoiceKind;
  body: string | null;
  source: 'call' | 'group' | 'conversation' | 'manual';
  staff_name: string | null;
  status: 'open' | 'closed';
  close_note: string | null;
  closed_by_name: string | null;
  created_at: string;
};

export type CustomerPurchaseAnalysis = {
  as_of: string;
  spend_365: number;
  spend_30: number;
  spend_prev_30: number;
  spend_60: number;
  spend_90: number;
  visits_365: number;
  invoices_365: number;
  visits_30: number;
  visits_prev_30: number;
  average_invoice: number | null;
  change_30_pct: number | null;
  expected_next: string | null;
  branch_breakdown: Array<{
    branch: string;
    last_day: string | null;
    visits_365: number;
    invoices_365: number;
    spend_365: number;
    spend_30: number | null;
  }>;
};

export type CustomerFollowupComparison = {
  contact_day: string;
  cutoff: string | null;
  observed_days: number | null;
  prior_30: number;
  last_30: number;
  same_day: number;
  matched_before: number | null;
  after_net: number | null;
  after_purchase_days: number | null;
  after_invoices: number | null;
  change_pct: number | null;
  target_60_day: string;
  reach: string | null;
  outcome: string | null;
  staff_name: string | null;
};

export type CustomerFile = {
  followup_comparison?: CustomerFollowupComparison | null;
  branches?: string[];
  identity_review?: boolean;
  points_branch?: string;
  purchase_analysis?: CustomerPurchaseAnalysis;
  profile: {
    name: string | null;
    phone: string | null;
    first_day: string | null;
    last_day: string | null;
    visits_365: number | null;
    spend_365: number | null;
    spend_30: number | null;
    med_gap: number | null;
    expected_next: string | null;
    stage: string | null;
    tier: string | null;
    last_contact_day: string | null;
  } | null;
  state: {
    state: CustomerState;
    owner: 'lead' | 'team';
    vip: boolean;
    step: number | null;
    reason: string;
  } | null;
  items: Array<{ name: string; n: number; last: string }>;
  doctors: Array<{ name: string; n: number; last: string }>;
  contacts: Array<{
    queue_date: string;
    source: string;
    reach: string | null;
    result: string;
    result_label: string | null;
    note: string | null;
    staff: string | null;
  }>;
  contacts_total: number;
  groups: Array<{
    request_day: string;
    doctor: string | null;
    kind: string | null;
    body: string | null;
  }>;
  voice: CustomerVoice[];
  /** مكالمات د علياء بنفسها للعميل (cs_lead_followups_v1). */
  lead_followups?: Array<{
    reach: string;
    outcome: string | null;
    note: string | null;
    staff_name: string | null;
    created_at: string;
    next_on?: string | null;
    branch?: string;
  }>;
  points: { balance: number; last_credit: string | null } | null;
};

export const STATE_LABELS: Record<CustomerState, string> = {
  complaint: 'شكوى مفتوحة',
  vip_slipping: 'عميل مهم بيبعد',
  new_customer: 'عميل جديد',
  overdue: 'اتأخر عن معاده',
  winback: 'كان بييجي وبطّل',
};

export const VOICE_LABELS: Record<VoiceKind, string> = {
  complaint: 'شكوى',
  thanks: 'شكر',
  need: 'محتاج حاجة',
  note: 'ملاحظة',
};

export const GROUP_KIND_LABELS: Record<string, string> = {
  health: 'نطمّن على الصحة',
  treatment: 'متابعة علاج',
  refill: 'تجديد علاج',
  price: 'سأل على سعر',
  alternative: 'أخد بديل',
  interest: 'مهتم بحاجة',
  shortage: 'صنف ناقص',
  complaint: 'شكوى',
  win_back: 'نرجّعه',
  congrats: 'تهنئة',
  register: 'تسجيل',
  general: 'متابعة عامة',
};

export async function loadCustomerFile(branch: string, code: string): Promise<CustomerFile> {
  const { data, error } = await supabase.rpc('dawaa_cs_customer_file_v1', {
    p_branch: branch,
    p_code: code,
  });
  if (error) throw new Error(error.message);
  return data as CustomerFile;
}

export async function addCustomerVoice(
  branch: string,
  code: string,
  kind: VoiceKind,
  body: string
): Promise<void> {
  const { error } = await supabase.rpc('dawaa_cs_voice_add_v1', {
    p_branch: branch,
    p_code: code,
    p_kind: kind,
    p_body: body,
  });
  if (error) throw new Error(error.message);
}

export async function closeCustomerVoice(id: string, note: string): Promise<void> {
  const { error } = await supabase.rpc('dawaa_cs_voice_close_v1', { p_id: id, p_note: note });
  if (error) throw new Error(error.message);
}

/** «من ٣ أيام» / «النهارده» — for a yyyy-mm-dd day relative to today (Cairo). */
export function daysAgo(day: string | null, today: string): string {
  if (!day) return '—';
  const d = Math.round((Date.parse(today) - Date.parse(day.slice(0, 10))) / 86_400_000);
  if (d <= 0) return 'النهارده';
  if (d === 1) return 'امبارح';
  return `من ${d} يوم`;
}

// ── فواتيره وأصنافه (صاحب الصيدلية 2026-12-10): آخر سنة في الفرعين، من dawaa_cs_customer_history_v1. ──

export type HistoryInvoice = { day: string; branch: string; number: string; amount: number; seller: string | null };
export type HistoryLine = { day: string; branch: string; number: string; name: string; qty: number; value: number };
export type HistoryLeadFollowup = {
  at: string;
  branch: string;
  reach: string;
  outcome: string | null;
  note: string | null;
  next_on: string | null;
  staff: string | null;
};
export type CustomerHistory = {
  invoices: HistoryInvoice[];
  lines: HistoryLine[];
  lead_followups: HistoryLeadFollowup[];
};

export async function loadCustomerHistory(branch: string, code: string): Promise<CustomerHistory> {
  const { data, error } = await supabase.rpc('dawaa_cs_customer_history_scoped_v2', { p_branch: branch, p_code: code });
  if (error) throw new Error(error.message);
  const d = (data ?? {}) as Partial<CustomerHistory>;
  return { invoices: d.invoices ?? [], lines: d.lines ?? [], lead_followups: d.lead_followups ?? [] };
}

/** التوصيل والخدمات مش أصناف. */
export const isServiceLine = (name: string) => /(توصيل|خدمة|delivery)/i.test(name);

/** Each invoice with its item lines (matched by branch, number and day), newest first. */
export function invoicesWithItems(h: CustomerHistory): Array<HistoryInvoice & { items: HistoryLine[] }> {
  const byKey = new Map<string, HistoryLine[]>();
  for (const l of h.lines) {
    const k = `${l.branch}|${l.number}|${l.day}`;
    byKey.set(k, [...(byKey.get(k) ?? []), l]);
  }
  return h.invoices.map((inv) => ({
    ...inv,
    items: (byKey.get(`${inv.branch}|${inv.number}|${inv.day}`) ?? []).filter((l) => !isServiceLine(l.name)),
  }));
}

export type ItemSummary = { name: string; times: number; qty: number; value: number; first: string; last: string };

/** One row per product (case and spaces ignored): how many invoices, how many pieces, how much, first and last day. */
export function summarizeItems(lines: HistoryLine[]): ItemSummary[] {
  const map = new Map<string, ItemSummary & { invoices: Set<string> }>();
  for (const l of lines) {
    if (!l.name || isServiceLine(l.name)) continue;
    const k = l.name.trim().replace(/\s+/g, ' ').toUpperCase();
    const row = map.get(k) ?? { name: l.name.trim(), times: 0, qty: 0, value: 0, first: l.day, last: l.day, invoices: new Set() };
    row.invoices.add(`${l.branch}|${l.number}|${l.day}`);
    row.qty += Number(l.qty) || 0;
    row.value += Number(l.value) || 0;
    if (l.day < row.first) row.first = l.day;
    if (l.day > row.last) row.last = l.day;
    map.set(k, row);
  }
  return [...map.values()]
    .map(({ invoices, ...r }) => ({ ...r, times: invoices.size }))
    .sort((a, b) => b.times - a.times || b.last.localeCompare(a.last));
}
