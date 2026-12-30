import { supabase } from '@/lib/supabase';
import { reviewPayrollStagedSnapshot, stagePayrollFinalSnapshot } from '@/lib/hr/payrollCurrentFinalizationService';
import { finalizePayrollSnapshotV2 } from '@/lib/hr/payrollContractService';

/** The latest saved payroll version of one employee in the cycle, with its last review. */
export type PayrollReviewRow = {
  snapshot_id: string;
  staff_id: string;
  staff_name: string;
  branch: string | null;
  net: number | null;
  ready: boolean;
  saved_at: string;
  saved_by_me: boolean;
  decision: 'approved' | 'rejected' | null;
  reviewer_name: string | null;
  reviewed_at: string | null;
  finalized: boolean;
};

export type PayrollReviewState = 'finalized' | 'approved' | 'rejected' | 'own' | 'blocked' | 'waiting';

export function payrollReviewState(row: PayrollReviewRow): PayrollReviewState {
  if (row.finalized) return 'finalized';
  if (row.decision === 'approved') return 'approved';
  if (row.decision === 'rejected') return 'rejected';
  if (row.saved_by_me) return 'own';
  return row.ready ? 'waiting' : 'blocked';
}

/** The salary as it is paid: whole pounds, as in the accountant's sheet. */
export const payrollReviewNet = (row: PayrollReviewRow) => Math.trunc(Number(row.net ?? 0));

export function payrollReviewTotals(rows: PayrollReviewRow[]) {
  const paid = rows.map(payrollReviewNet).filter((net) => net > 0);
  return {
    people: rows.length,
    payable: paid.reduce((sum, net) => sum + net, 0),
    paidPeople: paid.length,
    approved: rows.filter((row) => ['approved', 'finalized'].includes(payrollReviewState(row))).length,
    waiting: rows.filter((row) => payrollReviewState(row) === 'waiting'),
    /** Every salary is approved, so the cycle may close: the rows still to be closed. Empty while anyone waits. */
    closable: rows.every((row) => ['approved', 'finalized'].includes(payrollReviewState(row)))
      ? rows.filter((row) => payrollReviewState(row) === 'approved')
      : [],
  };
}

export async function listPayrollCycleReview(monthCycle: string): Promise<PayrollReviewRow[]> {
  const { data, error } = await supabase.rpc('payroll_cycle_review_list_v1', { p_month_cycle: monthCycle });
  if (error) throw new Error(error.message);
  return Array.isArray(data) ? (data as PayrollReviewRow[]) : [];
}

const REVIEW_ERRORS: Array<[string, string]> = [
  ['cannot_approve_changed_snapshot', 'بياناته اتغيرت بعد تجهيز النسخة، محتاج نسخة جديدة'],
  ['snapshot_creator_cannot_review_own_snapshot', 'اللي جهّز النسخة ماينفعش يعتمدها'],
  ['snapshot_changed_or_blocked', 'بياناته اتغيرت بعد الاعتماد، محتاج نسخة جديدة واعتماد جديد'],
  ['stale_approved_overtime', 'عنده أوفر تايم معتمد ومحتاج مراجعة'],
  ['latest_snapshot_review_must_be_approved', 'لسه ماتعتمدش'],
  ['already_finalized', 'مقفول قبل كده'],
  ['blocked_snapshot', 'لسه عليه مانع إقفال'],
  ['not_authorized', 'الحساب ده مالوش صلاحية اعتماد المرتبات'],
];

export function payrollReviewErrorText(error: unknown) {
  const message = error instanceof Error ? error.message : String(error ?? '');
  return REVIEW_ERRORS.find(([code]) => message.includes(code))?.[1] || message || 'تعذر الاعتماد';
}

/** Approves one by one through the normal review step, so one refusal never stops or hides behind the others. */
export async function approvePayrollReviewRows(
  rows: PayrollReviewRow[],
  onProgress?: (done: number) => void
): Promise<Record<string, string>> {
  const failed: Record<string, string> = {};
  let done = 0;
  for (const row of rows) {
    if (payrollReviewState(row) === 'waiting') {
      try {
        await reviewPayrollStagedSnapshot({ snapshotId: row.snapshot_id, decision: 'approved' });
      } catch (error) {
        failed[row.snapshot_id] = payrollReviewErrorText(error);
      }
    }
    onProgress?.(++done);
  }
  return failed;
}

/** One by one, collecting refusals by key, so one refusal never stops or hides behind the others. */
async function each<T>(items: T[], key: (item: T) => string, run: (item: T) => Promise<unknown>, onProgress?: (done: number) => void) {
  const failed: Record<string, string> = {};
  let done = 0;
  for (const item of items) {
    try {
      await run(item);
    } catch (error) {
      failed[key(item)] = payrollReviewErrorText(error);
    }
    onProgress?.(++done);
  }
  return failed;
}

/** Saves a version of each salary for review; an unchanged salary reuses its version and keeps its approval. */
export const stagePayrollCycle = (staff: Array<{ staff_id: string }>, monthCycle: string, onProgress?: (done: number) => void) =>
  each(staff, (person) => person.staff_id, (person) => stagePayrollFinalSnapshot({ staffId: person.staff_id, monthCycle }), onProgress);

/** Closes the approved versions for good. The database checks each one again and refuses any that changed. */
export const closePayrollCycle = (rows: PayrollReviewRow[], onProgress?: (done: number) => void) =>
  each(rows, (row) => row.snapshot_id, (row) => finalizePayrollSnapshotV2(row.snapshot_id), onProgress);

export const decidePayrollReviewRow = (row: PayrollReviewRow, decision: 'approved' | 'rejected', note = '') =>
  reviewPayrollStagedSnapshot({ snapshotId: row.snapshot_id, decision, note });
