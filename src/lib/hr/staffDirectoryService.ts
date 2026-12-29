import { supabase } from '@/lib/supabase';

export type HRStaffDirectoryRow = {
  account_id: string | null;
  staff_id: string | null;
  username: string | null;
  name: string | null;
  branch: string | null;
  role: string | null;
  active: boolean | null;
};

/** The staff whose payroll belongs to a cycle: everyone active, then leavers with payroll data in it (closed account). */
export function payrollCycleDirectory(rows: HRStaffDirectoryRow[], cycleStaffIds: Iterable<string>): HRStaffDirectoryRow[] {
  const known = rows.filter((row) => row && Boolean(row.username) && Boolean(row.staff_id));
  const active = known.filter((row) => row.active !== false);
  const listed = new Set(active.map((row) => row.staff_id));
  const inCycle = new Set(cycleStaffIds);
  const leavers = known.filter((row) => {
    if (row.active !== false || listed.has(row.staff_id) || !inCycle.has(String(row.staff_id))) return false;
    listed.add(row.staff_id);
    return true;
  });
  return [...active, ...leavers];
}

export async function listPayrollCycleStaffDirectory(args: {
  branch?: string | null;
  monthCycle: string;
}): Promise<{ rows: HRStaffDirectoryRow[]; leaversError: string | null }> {
  const [directory, cycle] = await Promise.all([
    supabase.rpc('get_staff_accounts_directory', { p_roles: null, p_branch: args.branch || null }),
    supabase.rpc('payroll_cycle_staff_ids_v1', { p_month_cycle: args.monthCycle }),
  ]);
  if (directory.error) throw new Error(directory.error.message);
  const ids = Array.isArray(cycle.data) ? cycle.data.map(String) : [];
  return {
    rows: payrollCycleDirectory((directory.data || []) as HRStaffDirectoryRow[], ids),
    leaversError: cycle.error ? cycle.error.message : null,
  };
}
