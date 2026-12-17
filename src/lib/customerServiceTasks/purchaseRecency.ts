import type { DailyTask } from './api';

/** Compare Cairo calendar keys without UTC/local-time drift. */
export function purchaseDayKey(value: unknown): string | null {
  const key = String(value ?? '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(key) && Number.isFinite(Date.parse(key))
    && new Date(key).toISOString().slice(0, 10) === key ? key : null;
}

export function latestPurchaseDay(...values: unknown[]): string | null {
  return values.map(purchaseDayKey).filter((day): day is string => !!day).sort().at(-1) ?? null;
}

export function daysSincePurchase(day: string, lastPurchase: unknown): number | null {
  const key = purchaseDayKey(lastPurchase);
  const today = purchaseDayKey(day);
  if (!key || !today) return null;
  if (key > today) return null;
  return Math.round((Date.parse(today) - Date.parse(key)) / 86_400_000);
}

/** Never suppress doctor requests, onboarding, explicit callbacks or completed work. */
export function isOutdatedInactivityTask(task: DailyTask, day: string): boolean {
  if (task.result || task.reach || task.outcome || task.priority === '1'
    || task.attempt_no > 1 || /^متابعة\s*:/.test(task.reason ?? '')) return false;
  const inactivity = task.source === 'lost' || task.source === 'regular_due'
    || (task.source === 'declining' && /آخر شرا|ميعاده عدّى|مااشتراش/.test(task.reason ?? ''));
  const days = daysSincePurchase(day, task.last_purchase_date);
  if (!inactivity || days === null) return false;
  if (days <= 1) return true;
  // Mirror existing policy: lapsed customers must have at least 60 days without a purchase.
  if (task.source === 'lost') return days < 60;
  const gap = Number(task.reason?.match(/(?:بيرجع كل|بيشتري كل)\s*(\d+)\s*يوم/)?.[1] ?? 0);
  return gap > 0 && days < gap + (task.source === 'declining' ? 5 : 0);
}

/** Only overwrite dates when a newer exact-code match exists; never invent its invoice amount. */
export function withLatestTaskPurchase(task: DailyTask, liveDay: unknown): DailyTask {
  const latest = latestPurchaseDay(task.last_purchase_date, liveDay);
  if (!latest || latest === purchaseDayKey(task.last_purchase_date)) return task;
  return { ...task, last_purchase_date: latest, last_purchase_amount: null };
}

export function accurateInactivityReason(task: DailyTask, day: string): string | null {
  const reason = task.reason;
  if (!reason || !['lost', 'regular_due', 'declining'].includes(task.source)
    || task.result || task.priority === '1' || /^متابعة\s*:/.test(reason)) return reason;
  const days = daysSincePurchase(day, task.last_purchase_date);
  return days === null ? reason : reason.replace(/(آخر شرا من|مااشتراش من)\s*\d+\s*يوم/g, '$1 ' + days + ' يوم');
}
