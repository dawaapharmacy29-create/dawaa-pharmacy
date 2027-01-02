import { supabase } from '@/lib/supabase';

// How the month's incentive was reached, item by item, for the employee's statement. A cycle paid by hand has its items
// saved in payroll_incentive_breakdowns_v1; a cycle approved from the evaluation page carries them in its approval.
// It only explains an amount the payroll already paid: nothing here is added to the salary.

export type IncentiveBreakdownItem = { label: string; detail?: string; got: number; max: number };
/** Doctors: what was reached against what was asked of the doctor. An item left out was not measured. */
export type Achievement = {
  followups?: number;
  followups_target?: number;
  /** Average of the evaluated conversations, out of 100. */
  conversations?: number;
  /** The doctor's average invoice as a share of the branch's at the same hours. */
  avg_invoice_pct?: number;
};
export type IncentiveBreakdown = {
  achievement?: Achievement;
  /** points: the items add to a score out of 100, paid as a share of the cap. egp: the items are the money itself. */
  unit: 'points' | 'egp';
  items: IncentiveBreakdownItem[];
  /** The incentive as it is paid; the box is not shown when the payroll paid something else. */
  total: number;
  cap: number;
  /** Share of the items paid for the days attended (egp). */
  factor?: number;
  note?: string;
  /** Delivery only: 1 is the highest level. */
  level?: 1 | 2 | 3;
  /** Delivery only: what the promotion conditions are read on. null when not measured. */
  promotion?: { days: number | null; minutes: number | null; moves: number | null };
};

const num = (value: unknown) => {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
};

const LABELS: Record<string, string> = {
  branch_target: 'مبيعات الفرع',
  conversation_quality: 'جودة المحادثات',
  invoice_review: 'مراجعة الكاميرات',
  followup_requests: 'متابعات العملاء',
  avg_invoice_target: 'متوسط فاتورتك',
};

function achievementFromScheme(items: Record<string, unknown>[]): Achievement {
  const measured = (key: string, field: string) => {
    const value = items.find((item) => item.key === key)?.[field];
    return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
  };
  return {
    followups: measured('followup_requests', 'value'),
    followups_target: measured('followup_requests', 'target'),
    conversations: measured('conversation_quality', 'value'),
    avg_invoice_pct: measured('avg_invoice_target', 'percent'),
  };
}

/** The five items of the 3000 scheme as the evaluation approval saved them. */
export function breakdownFromScheme(scheme: unknown): IncentiveBreakdown | null {
  const value = scheme as
    | { items?: unknown; total?: unknown; presence?: { factor?: unknown } }
    | null
    | undefined;
  if (!value || !Array.isArray(value.items) || !value.items.length) return null;
  const items = value.items.map((raw) => {
    const item = raw as Record<string, unknown>;
    return {
      label: LABELS[String(item.key)] || String(item.key),
      detail: String(item.missing || item.basis || ''),
      got: num(item.amount),
      max: num(item.max),
    };
  });
  return {
    unit: 'egp',
    achievement: achievementFromScheme(value.items as Record<string, unknown>[]),
    items,
    total: num(value.total),
    cap: items.reduce((sum, item) => sum + item.max, 0),
    factor: value.presence ? num(value.presence.factor) : 1,
  };
}

export function isIncentiveBreakdown(value: unknown): value is IncentiveBreakdown {
  const row = value as IncentiveBreakdown | null;
  return Boolean(
    row &&
    typeof row === 'object' &&
    (row.unit === 'points' || row.unit === 'egp') &&
    Array.isArray(row.items) &&
    Number.isFinite(Number(row.total))
  );
}

export async function getIncentiveBreakdown(
  staffId: string,
  monthCycle: string
): Promise<IncentiveBreakdown | null> {
  const { data, error } = await supabase.rpc(
    'get_payroll_incentive_breakdown_v1' as never,
    { p_staff_id: staffId, p_month_cycle: monthCycle } as never
  );
  if (error || !isIncentiveBreakdown(data)) return null;
  return data;
}
