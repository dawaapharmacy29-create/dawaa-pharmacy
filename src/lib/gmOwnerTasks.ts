import { heldProblem, loadHeldInvoices } from '@/lib/customerServiceTasks/heldInvoices';
import { cycleStartOf, isOwnerSample, listReviewSamples } from '@/lib/evaluationLab/reviewSamples';
import { getCurrentCycle } from '@/lib/pharmacy-cycle';
import { listStaffTimeOffRequests } from '@/lib/timeOffService';
import { countPendingEmployeeTransactionsForCycle } from '@/services/employeeTransactionService';

// What waits for the owner himself in «مراجعتي اليومية» (2026-12-11): held sales invoices, his own share of the
// invoices and conversations to evaluate, and the requests that need his approval.

export interface OwnerTask {
  key: 'held_invoices' | 'owner_samples' | 'decisions';
  done: boolean;
  detail: Record<string, number | string | null>;
}

async function held(today: string): Promise<OwnerTask> {
  const { rows } = await loadHeldInvoices();
  const pending = rows.filter((h) => h.pending > 0).length;
  const follow = rows.filter((h) => heldProblem(h, today)).length;
  return { key: 'held_invoices', done: !pending && !follow, detail: { pending, follow } };
}

async function samples(today: string): Promise<OwnerTask> {
  const mine = (await listReviewSamples(cycleStartOf(today))).filter(isOwnerSample);
  const invoices = mine.filter((s) => s.kind === 'invoice' && s.status === 'pending');
  const conversations = mine.filter((s) => s.kind === 'conversation' && s.status === 'to_review').length;
  const deadline = invoices.map((s) => s.deadline).sort()[0] ?? null;
  return {
    key: 'owner_samples',
    done: !invoices.length && !conversations,
    detail: { invoices: invoices.length, conversations, deadline },
  };
}

async function decisions(): Promise<OwnerTask> {
  const cycle = getCurrentCycle();
  const day = (d: Date) => d.toISOString().slice(0, 10);
  const [leaves, points] = await Promise.all([
    listStaffTimeOffRequests({ status: 'pending', limit: 200 }).then((list) => list.length),
    countPendingEmployeeTransactionsForCycle(day(cycle.start), day(cycle.end)),
  ]);
  return { key: 'decisions', done: !leaves && !points, detail: { leaves, points } };
}

/** The ones that loaded; a part the account may not read (or that failed) is left out, never shown as finished. */
export async function loadOwnerTasks(today: string): Promise<OwnerTask[]> {
  const parts = await Promise.allSettled([held(today), samples(today), decisions()]);
  return parts.flatMap((p) => (p.status === 'fulfilled' ? [p.value] : []));
}
