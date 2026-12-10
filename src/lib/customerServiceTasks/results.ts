import { supabase } from '@/supabaseClient';

// «نتيجتي»: what each member did this cycle and what came of it (dawaa_cs_my_results_v1). A member sees herself;
// the lead and managers see the team. The effect of a call is measured against the customers nobody reached:
// a customer who answered and bought within two weeks, next to the same rate for the ones left uncalled.

export type ImpactGroup = {
  reached: number;
  back: number;
  value: number;
  /** Calls at least a week old: only these count in the rate. */
  matured: number;
  matured_back: number;
  rate: number | null;
};
export type Baseline = { n: number; back: number; rate: number | null };
export type MemberResult = {
  staff_account_id: string;
  name: string;
  today: { tasks: number; answered: number; attempts: number; left: number };
  work: { answered: number; attempts: number; doctor_cases: number; days: number; complaints: number };
  impact: Partial<Record<'new' | 'back', ImpactGroup>>;
  purchases_checked: number;
  transfers_checked: number;
};
export type MyResults = {
  cycle_start: string;
  today: string;
  all: boolean;
  me: string;
  daily_max: number;
  baseline: Partial<Record<'new' | 'back', Baseline>>;
  members: MemberResult[];
};

export async function loadMyResults(): Promise<MyResults> {
  const { data, error } = await supabase.rpc('dawaa_cs_my_results_v1');
  if (error) throw new Error(error.message || 'حصلت مشكلة في الاتصال، جرّب تاني');
  return data as MyResults;
}

/** Fewer than this many calls (or uncalled customers) and a rate says nothing yet. */
export const MIN_FOR_RATE = 15;

export type Comparison =
  | { kind: 'wait' }
  | { kind: 'better' | 'same' | 'lower'; mine: number; usual: number };

/** Her rate next to the uncalled customers' rate, once both have enough customers behind them. */
export function compareToUsual(group?: ImpactGroup, base?: Baseline): Comparison {
  if (!group || !base || group.rate == null || base.rate == null) return { kind: 'wait' };
  if (group.matured < MIN_FOR_RATE || base.n < MIN_FOR_RATE) return { kind: 'wait' };
  const mine = group.rate;
  const usual = base.rate;
  const kind = mine >= usual * 1.2 && mine - usual >= 0.03 ? 'better' : mine <= usual * 0.8 ? 'lower' : 'same';
  return { kind, mine, usual };
}

/** The share of today's list she has touched (answered or tried). */
export function todayProgress(t: MemberResult['today']): number {
  if (!t.tasks) return 0;
  return Math.min(1, (t.answered + t.attempts) / t.tasks);
}
