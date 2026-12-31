type StatementDay = {
  status: string | null;
  resolution_status: string | null;
  first_in: string | null;
  last_out: string | null;
  payroll_eligible_hours?: number | null;
};

const CAIRO_HOUR = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: 'Africa/Cairo' });

/**
 * A night shift that ends after midnight leaves its exit punch on the next day too. On an approved day off with no
 * paid hours that punch belongs to the night before, where it is already paid, so the day is a rest day.
 */
function isLastNightExit(day: StatementDay) {
  if (day.status !== 'approved' || day.resolution_status !== 'worked_on_off') return false;
  if (day.first_in || !day.last_out || Number(day.payroll_eligible_hours ?? 0) > 0) return false;
  return Number(CAIRO_HOUR.format(new Date(day.last_out))) < 10;
}

/** Null means the payroll engine did not provide a count, not that no leave was paid. */
export function paidAnnualLeaveCount(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

/** A day off by permission, without pay. */
export const isUnpaidLeave = (kind: string | null | undefined) =>
  kind === 'approved_absence' || kind === 'unpaid_leave';

/** One name for each kind of leave, however its request was titled. */
export function statementLeaveName(kind: string | null | undefined) {
  if (kind === 'annual_leave') return 'إجازة سنوية';
  if (isUnpaidLeave(kind)) return 'راحة';
  if (kind === 'sick_leave') return 'إجازة مرضي';
  return 'إجازة';
}

/** Preserve complete attendance; show an approved leave instead of an isolated device punch. */
export function statementDayLook(day: StatementDay) {
  const resolution = String(day.resolution_status || '');
  const hasIn = Boolean(day.first_in);
  const hasOut = Boolean(day.last_out);

  if (day.status === 'approved' && resolution === 'approved_time_off' && !(hasIn && hasOut)) {
    return { tone: 'blue', tag: '' };
  }
  if (isLastNightExit(day)) return { tone: 'grey', tag: '' };
  if (hasIn || hasOut) {
    if (hasIn !== hasOut) return { tone: 'amber', tag: 'بصمة واحدة' };
    return { tone: 'teal', tag: resolution === 'worked_on_off' ? 'شغل يوم راحة' : 'حضور' };
  }
  // No day is called an absence on the statement: an unpaid day is a rest (owner decision 2026-12-29).
  if (/absence/.test(resolution)) return { tone: 'grey', tag: '' };
  if (/time_off|annual_leave|unpaid_leave|sick/.test(resolution)) return { tone: 'blue', tag: '' };
  return { tone: 'grey', tag: '' };
}
