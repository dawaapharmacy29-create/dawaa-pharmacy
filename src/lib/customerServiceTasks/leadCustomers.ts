import { supabase } from '@/supabaseClient';

// عملاء د علياء: العملاء المهمين اللي حالتهم بتقول «المسئولة بنفسها» (owner = lead في cs_customer_state_v1).
// هي بتكلمهم وتسجّل في سطر؛ العميل بيختفي من قايمتها ٧ أيام بعدها، ولو اشترى بعد مكالمتها بيتحسبلها «رجع».

export type LeadReach = 'answered' | 'no_answer' | 'whatsapp' | 'wrong_number';
export type LeadOutcome =
  | 'fine'
  | 'will_buy'
  | 'complaint_solved'
  | 'complaint_open'
  | 'moved_away'
  | 'other';

export type LeadCustomer = {
  branch: string;
  code: string;
  name: string | null;
  phone: string | null;
  state: 'complaint' | 'vip_slipping' | 'overdue' | 'new_customer' | 'winback';
  vip: boolean;
  reason: string;
  spend_365: number | null;
  priority: number;
  complaint: string | null;
  /** The open complaint (missing until the database update lands). */
  complaint_id?: string | null;
  complaint_at?: string | null;
  /** The team's latest call on or after the complaint day. */
  complaint_team?: {
    day: string;
    result: string | null;
    staff: string | null;
    /** The customer answered and talked (done_ok / will_buy); only then can she close the complaint from here. */
    talked?: boolean;
  } | null;
  team_last: {
    day: string;
    reach: string | null;
    result: string | null;
    staff: string | null;
  } | null;
};

export type LeadFollowup = {
  branch: string;
  code: string;
  name: string | null;
  reach: LeadReach;
  outcome: LeadOutcome | null;
  note: string | null;
  created_at: string;
  returned: boolean;
};

/** An open complaint written without a customer code, so it has no row in her list. */
export type LooseComplaint = { id: string; branch: string; body: string | null; at: string };

export type LeadCustomersData = {
  customers: LeadCustomer[];
  loose: LooseComplaint[];
  month: { called: number; answered: number; returned: number };
  recent: LeadFollowup[];
};

export const LEAD_STATE_LABEL: Record<LeadCustomer['state'], string> = {
  complaint: 'شكوى مفتوحة',
  vip_slipping: 'مهم وبيبعد',
  overdue: 'فات ميعاده',
  new_customer: 'جديد',
  winback: 'بطّل',
};

export const REACH_CHOICES: Array<{ key: LeadReach; label: string }> = [
  { key: 'answered', label: 'ردّ' },
  { key: 'no_answer', label: 'مردّش' },
  { key: 'whatsapp', label: 'بعتّله واتساب' },
  { key: 'wrong_number', label: 'الرقم غلط' },
];

/** What happened when the customer answered; the complaint ones show only when he has an open complaint. */
export const OUTCOME_CHOICES: Array<{
  key: LeadOutcome;
  label: string;
  complaintOnly?: boolean;
  needsNote?: boolean;
}> = [
  { key: 'fine', label: 'تمام' },
  { key: 'will_buy', label: 'هيشتري' },
  { key: 'complaint_solved', label: 'الشكوى اتحلت', complaintOnly: true },
  { key: 'complaint_open', label: 'الشكوى لسه', complaintOnly: true, needsNote: true },
  { key: 'moved_away', label: 'مش هيرجع' },
  { key: 'other', label: 'حاجة تانية', needsNote: true },
];

export function followupLabel(f: Pick<LeadFollowup, 'reach' | 'outcome'>): string {
  if (f.reach !== 'answered') return REACH_CHOICES.find((c) => c.key === f.reach)?.label ?? f.reach;
  return OUTCOME_CHOICES.find((c) => c.key === f.outcome)?.label ?? 'ردّ';
}

export async function loadLeadCustomers(): Promise<LeadCustomersData> {
  const { data, error } = await supabase.rpc('dawaa_cs_lead_customers_v1');
  if (error) throw new Error(error.message);
  const d = (data ?? {}) as Partial<LeadCustomersData>;
  return {
    customers: d.customers ?? [],
    loose: d.loose ?? [],
    month: d.month ?? { called: 0, answered: 0, returned: 0 },
    recent: d.recent ?? [],
  };
}

export async function addLeadFollowup(
  branch: string,
  code: string,
  reach: LeadReach,
  outcome: LeadOutcome | null,
  note: string
): Promise<void> {
  const { error } = await supabase.rpc('dawaa_cs_lead_followup_add_v1', {
    p_branch: branch,
    p_code: code,
    p_reach: reach,
    p_outcome: reach === 'answered' ? outcome : null,
    p_note: note.trim() || null,
  });
  if (error) throw new Error(error.message);
}
