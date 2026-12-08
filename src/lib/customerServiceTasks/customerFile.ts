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

export type CustomerFile = {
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
