import { supabase } from '@/lib/supabase';
import type { EmployeePayrollFinancialCompositionV2 } from './payrollFinancialCompositionService';

// The payroll sheet of «بصمات د وائل» costs one heavy engine call per employee (seconds each). The last result
// of every employee is kept in the database (migration 20261201120000), so the sheet opens on those numbers at
// once and only the employees whose attendance, ledger or transactions changed since are computed again.

export interface CachedPayrollRow {
  staff_id: string;
  payload: EmployeePayrollFinancialCompositionV2;
  computed_at: string;
  /** Something the salary reads changed after it was computed, or it is too old to trust. */
  stale: boolean;
}

function asComposition(data: unknown): EmployeePayrollFinancialCompositionV2 {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('payroll_financial_composition_unavailable');
  }
  return data as EmployeePayrollFinancialCompositionV2;
}

/** The stored results of the cycle for the employees this account may see. */
export async function fetchDrWaelPayrollCache(
  monthCycle: string,
  signal?: AbortSignal
): Promise<CachedPayrollRow[]> {
  const query = supabase.rpc('get_dr_wael_payroll_preview_cache_v1', { p_month_cycle: monthCycle });
  const { data, error } = await (signal ? query.abortSignal(signal) : query);
  if (error) throw new Error(error.message);
  if (!Array.isArray(data)) throw new Error('dr_wael_payroll_cache_unavailable');
  return (data as CachedPayrollRow[]).filter((row) => row && row.staff_id && row.payload);
}

/** Computes one employee on the payroll engine and stores the result for the next visit. */
export async function refreshDrWaelPayrollRow(
  staffId: string,
  monthCycle: string,
  signal?: AbortSignal
): Promise<EmployeePayrollFinancialCompositionV2> {
  const query = supabase.rpc('dr_wael_payroll_preview_refresh_v1', {
    p_staff_id: staffId,
    p_month_cycle: monthCycle,
  });
  const { data, error } = await (signal ? query.abortSignal(signal) : query);
  if (error) throw new Error(error.message);
  return asComposition(data);
}

export interface PayrollBlockerGroup {
  label: string;
  staffIds: string[];
}

/** The closing blockers of the sheet, most common first: what to fix to close the most salaries. */
export function payrollBlockerGroups(
  rows: Array<{ staffId: string; row: EmployeePayrollFinancialCompositionV2 | null }>,
  label: (blocker: Record<string, unknown>) => string
): PayrollBlockerGroup[] {
  const groups = new Map<string, Set<string>>();
  for (const { staffId, row } of rows) {
    if (!row || row.frozen) continue;
    for (const blocker of row.blockers || []) {
      const key = label(blocker);
      const ids = groups.get(key) ?? new Set<string>();
      ids.add(staffId);
      groups.set(key, ids);
    }
  }
  return [...groups.entries()]
    .map(([key, ids]) => ({ label: key, staffIds: [...ids] }))
    .sort((a, b) => b.staffIds.length - a.staffIds.length || a.label.localeCompare(b.label, 'ar'));
}
