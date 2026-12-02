// Work rules (قواعد الشغل): the owner's fixed rewards and penalties per role, from the December 2026 cycle.
// The database holds the catalog and records each incident; one that carries money lands on the payroll manual ledger
// as category 'work_rule' (migration 20261202190000).
import { markPayrollTruthChanged } from '@/lib/hr/payrollRequestCoordinator';
import { supabase } from '@/lib/supabase';

export type WorkRuleGroup = 'all' | 'doctor' | 'delivery' | 'assistant' | 'cs';
export type WorkRuleKind = 'penalty' | 'reward';

export type WorkRule = {
  code: string;
  role_group: WorkRuleGroup;
  rule_kind: WorkRuleKind;
  title: string;
  amount: number;
  details: string | null;
  max_per_cycle: number | null;
  max_per_week: number | null;
  sort_order: number;
};

export type WorkRuleIncident = {
  id: string;
  staff_id: string;
  staff_name: string;
  branch: string;
  rule_code: string;
  title: string;
  rule_kind: WorkRuleKind;
  role_group: WorkRuleGroup;
  month_cycle: string;
  incident_date: string;
  base_amount: number;
  occurrence: number;
  doubled: boolean;
  applied_amount: number;
  status: 'charged' | 'warning' | 'capped' | 'reversed';
  note: string | null;
  reversed_reason: string | null;
  created_by_name: string | null;
  created_at: string;
};

export const WORK_RULE_GROUP_LABEL: Record<WorkRuleGroup, string> = {
  all: 'للكل',
  doctor: 'الدكاترة',
  delivery: 'الدليفري',
  assistant: 'المساعدين',
  cs: 'خدمة العملاء',
};

export const WORK_RULE_STATUS_LABEL: Record<WorkRuleIncident['status'], string> = {
  charged: 'اتحسب',
  warning: 'تنبيه بس (أسبوع التعود)',
  capped: 'مااتحسبش (وصل الحد الأقصى)',
  reversed: 'اتلغى',
};

// The owner's rules of application, shown with the catalog and on the statement.
export const WORK_RULES_APPLICATION = [
  'أي بند بيتسجل في نفس اليوم (أو اليوم اللي قبله لشيفت الليل). اللي مايتسجلش في يومه مايتخصمش بعدين.',
  'المرة التالتة لنفس الجزاء في نفس الشهر بتتحسب بالضعف.',
  'الجزاءات في الشهر حدها الأقصى 10% من الأساسي، والمكافآت حدها 500 جنيه.',
  'المكافأة محتاجة دليل: سكرين شوت للتقييم أو كلمة الدكتور المسؤول.',
  'الاعتراض في خلال 48 ساعة، والقرار لمدير الفرع.',
] as const;

const DOCTOR_ROLES = new Set(['pharmacist', 'صيدلاني', 'branch_manager', 'مدير فرع']);
const DELIVERY_ROLES = new Set(['delivery', 'توصيل', 'ممرض', 'سايس']);
const CS_ROLES = new Set(['فريق دواء ألفا', 'customer_service']);
// هبه is customer service on an assistant record (owner, 2026-12).
const CS_NAMES = new Set(['هبه محمد', 'هاجر']);

/** Which role's rules apply to an employee; null for management (no rules). */
export function workRuleGroupOf(employee: {
  name?: string | null;
  role?: string | null;
  delivery?: boolean | null;
}): Exclude<WorkRuleGroup, 'all'> | null {
  const role = String(employee.role || '').trim();
  const name = String(employee.name || '').trim();
  if (CS_ROLES.has(role) || CS_NAMES.has(name)) return 'cs';
  if (DOCTOR_ROLES.has(role)) return 'doctor';
  if (DELIVERY_ROLES.has(role) || employee.delivery) return 'delivery';
  if (role === 'assistant' || role === 'inventory_assistant' || role.startsWith('مساعد'))
    return 'assistant';
  return null;
}

/** The rules an employee of that group answers to: everyone's rules first, then the role's own. */
export function rulesForGroup(
  rules: ReadonlyArray<WorkRule>,
  group: WorkRuleGroup | null
): WorkRule[] {
  if (!group) return [];
  return rules.filter((rule) => rule.role_group === 'all' || rule.role_group === group);
}

/** Today in Cairo, YYYY-MM-DD. */
export function cairoToday(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

const ERRORS: Record<string, string> = {
  work_rule_must_be_recorded_same_day: 'البند لازم يتسجل في نفس اليوم أو اليوم اللي قبله بس.',
  work_rule_reward_needs_evidence_note:
    'المكافأة محتاجة ملاحظة فيها الدليل (مين قال أو فين السكرين شوت).',
  work_rule_cycle_limit_reached: 'البند ده اتسجل خلاص للموظف ده الشهر ده (مسموح مرة واحدة).',
  work_rule_week_limit_reached: 'البند ده اتسجل خلاص للموظف ده الأسبوع ده (مسموح مرة في الأسبوع).',
  finalized_payroll_cycle_is_immutable: 'مرتب الشهر ده اتقفل خلاص.',
  not_authorized_for_work_rules: 'حسابك مش معاه صلاحية المرتبات.',
  not_authorized_for_payroll_staff: 'حسابك مش معاه صلاحية على الموظف ده.',
  work_rule_reversal_reason_required: 'اكتب سبب الإلغاء.',
  work_rule_incident_already_reversed: 'البند ده اتلغى قبل كده.',
  work_rule_not_in_effect_yet: 'القواعد بتبدأ من 26/11/2026.',
};

function friendly(error: { message?: string } | null): Error {
  const message = String(error?.message || 'حصل خطأ');
  const key = Object.keys(ERRORS).find((code) => message.includes(code));
  return new Error(key ? ERRORS[key] : message);
}

export async function listWorkRules(): Promise<WorkRule[]> {
  const { data, error } = await supabase.rpc('list_work_rules_v1');
  if (error) throw friendly(error);
  return ((data || []) as WorkRule[]).map((rule) => ({ ...rule, amount: Number(rule.amount) }));
}

export async function listWorkRuleIncidents(
  monthCycle: string,
  staffId?: string | null
): Promise<WorkRuleIncident[]> {
  const { data, error } = await supabase.rpc('list_work_rule_incidents_v1', {
    p_month_cycle: monthCycle,
    p_staff_id: staffId || null,
  });
  if (error) throw friendly(error);
  return ((data || []) as WorkRuleIncident[]).map((row) => ({
    ...row,
    base_amount: Number(row.base_amount),
    applied_amount: Number(row.applied_amount),
  }));
}

export async function recordWorkRuleIncident(input: {
  staffId: string;
  ruleCode: string;
  date: string;
  note?: string;
}) {
  const { data, error } = await supabase.rpc('record_work_rule_incident_v1', {
    p_staff_id: input.staffId,
    p_rule_code: input.ruleCode,
    p_incident_date: input.date,
    p_note: input.note || null,
  });
  markPayrollTruthChanged();
  if (error) throw friendly(error);
  return data as WorkRuleIncident;
}

export async function reverseWorkRuleIncident(incidentId: string, reason: string) {
  const { data, error } = await supabase.rpc('reverse_work_rule_incident_v1', {
    p_incident_id: incidentId,
    p_reason: reason,
  });
  markPayrollTruthChanged();
  if (error) throw friendly(error);
  return data as WorkRuleIncident;
}

/** How many times each rule was applied to one employee in a cycle (reversed ones left out). */
export function ruleCounts(
  incidents: ReadonlyArray<Pick<WorkRuleIncident, 'rule_code' | 'status' | 'applied_amount'>>
) {
  const counts = new Map<string, { times: number; amount: number }>();
  for (const incident of incidents) {
    if (incident.status === 'reversed') continue;
    const row = counts.get(incident.rule_code) || { times: 0, amount: 0 };
    row.times += 1;
    row.amount += Number(incident.applied_amount) || 0;
    counts.set(incident.rule_code, row);
  }
  return counts;
}
