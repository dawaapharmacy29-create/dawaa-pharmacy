import { supabase } from '@/lib/supabase';
import { SHIFT_TYPES, shiftDeadline } from '@/lib/shiftHandoverCoverage';
import { cairoWallTimeDate } from '@/lib/time/cairoDateBoundary';

// «تسليم الشيفت» of one branch (migration 20261231100000): the target and the day's numbers above, the handover
// below. The database decides the branch from the signed-in account; the page only shows what it returns.

export type ShiftType = (typeof SHIFT_TYPES)[number];
export const FOLLOWUPS_TARGET = 1300;
export const EXPENSE_CATEGORIES = ['سلف', 'مشتريات', 'أخرى'] as const;
export const CHECKLIST = [
  ['devices', 'أجهزة الضغط والسكر والاستنشاق موجودة'],
  ['scanner', 'الاسكانر والشاحن موجودين'],
  ['shelves', 'الريون منظم'],
  ['cash_recorded', 'النقدية متنفذة على بي كونكت'],
] as const;
export type ChecklistKey = (typeof CHECKLIST)[number][0];

export interface BranchHandover {
  id: string;
  source: string;
  shift_type: ShiftType;
  shift_date: string;
  submitted_by: string | null;
  submitted_by_staff_id: string | null;
  recorded_at: string | null;
  total_sales: number;
  total_expenses: number;
  cash_sales: number | null;
  cash_handover: number | null;
  notes: string | null;
  checklist: Partial<Record<ChecklistKey, boolean>> | null;
  received_by: string | null;
  received_at: string | null;
  receive_note: string | null;
}

export interface BranchShiftPageData {
  branch: string;
  today: string;
  cycle_start: string;
  cycle_end: string;
  sales_target: number | null;
  sales: {
    total: number;
    invoices: number;
    last_day: string | null;
    updated_at: string | null;
    days: { day: string; total: number; invoices: number }[];
  };
  previous_average: number | null;
  followups: { count: number; last_day: string | null };
  losses: { stock_shortage: number; expired_value: number; entered_at: string } | null;
  people: { id: string; name: string }[];
  handovers: BranchHandover[];
}

const DAY = 864e5;
const dayMs = (day: string) => Date.parse(`${day}T12:00:00Z`);
export const shiftDay = (day: string, delta: number) =>
  new Date(dayMs(day) + delta * DAY).toISOString().slice(0, 10);

/** The hour a shift can be handed over from; submit_branch_shift_v1 refuses earlier. */
const OPEN_HOUR: Record<ShiftType, number> = { ليلي: 5, صباحي: 13, مسائي: 20 };
export function shiftOpensAt(day: string, shift: ShiftType): Date {
  const [y, m, d] = day.split('-').map(Number);
  return cairoWallTimeDate(y, m, d, OPEN_HOUR[shift]);
}

/** Where the branch stands against its target. The days left are counted after the last day with invoices. */
export function targetProgress(data: BranchShiftPageData) {
  const target = Number(data.sales_target) || 0;
  const done = Number(data.sales.total) || 0;
  const from = data.sales.last_day ?? shiftDay(data.cycle_start, -1);
  const daysLeft = Math.max(0, Math.round((dayMs(data.cycle_end) - dayMs(from)) / DAY));
  const totalDays = Math.round((dayMs(data.cycle_end) - dayMs(data.cycle_start)) / DAY) + 1;
  const remaining = Math.max(0, target - done);
  return {
    target,
    done,
    percent: target ? (done / target) * 100 : null,
    remaining,
    daysLeft,
    perDay: daysLeft ? remaining / daysLeft : remaining,
    /** The share of the target due by the last day with invoices, day by day. */
    due: ((totalDays - daysLeft) / totalDays) * 100,
    average: data.sales.invoices ? done / data.sales.invoices : null,
  };
}

export interface Slot {
  day: string;
  shift: ShiftType;
  handover: BranchHandover | null;
  status: 'received' | 'submitted' | 'late' | 'open' | 'upcoming';
}

const isMisdatedEvening = (h: BranchHandover) => {
  if (h.source === 'app' || h.shift_type !== 'مسائي' || !h.recorded_at) return false;
  const at = Date.parse(h.recorded_at);
  // Base44 saved an evening closed after midnight on the new day; it belongs to the day before.
  return at < shiftOpensAt(h.shift_date, 'مسائي').getTime();
};

/** The shifts of the last `days` days, newest first; days before the app handover began are left to the owner. */
export function shiftSlots(data: BranchShiftPageData, now = new Date(), days = 3): Slot[] {
  const taken = new Map(
    data.handovers.map((h) => [
      `${isMisdatedEvening(h) ? shiftDay(h.shift_date, -1) : h.shift_date}|${h.shift_type}`,
      h,
    ])
  );
  const slots: Slot[] = [];
  for (let i = 0; i < days; i += 1) {
    const day = shiftDay(data.today, -i);
    for (const shift of [...SHIFT_TYPES].reverse()) {
      const handover = taken.get(`${day}|${shift}`) ?? null;
      const status: Slot['status'] = handover
        ? handover.received_at || handover.source !== 'app'
          ? 'received'
          : 'submitted'
        : now >= shiftDeadline(day, shift)
          ? 'late'
          : now >= shiftOpensAt(day, shift)
            ? 'open'
            : 'upcoming';
      slots.push({ day, shift, handover, status });
    }
  }
  return slots;
}

/** The shift the form starts on: the latest one, if it is not handed over. An older missed shift is a choice, never the default. */
export function defaultSlot(slots: Slot[]): Slot | null {
  const latest = slots.find((s) => s.status !== 'upcoming');
  return latest && !latest.handover ? latest : null;
}

/** Reads "1,250.5", "١٢٥٠" or "" (= 0); null when it is not an amount. */
export function readAmount(text: string): number | null {
  const western = text
    .trim()
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(/[,،٬\s]/g, '')
    .replace('٫', '.');
  if (!western) return 0;
  return /^\d+(\.\d{1,2})?$/.test(western) ? Number(western) : null;
}

const ERRORS: Record<string, string> = {
  not_authorized: 'الصفحة دي بتفتح من حساب الفرع بس',
  invalid_shift: 'اختار الشيفت',
  invalid_amount: 'راجع المبالغ، فيه رقم مش مظبوط',
  invalid_person: 'اختار اسمك من القايمة',
  too_early: 'الشيفت ده لسه ماخلصش',
  too_old: 'فات وقت التعديل، كلّم الإدارة',
  invalid_expense: 'كل مصروف لازم يكون له مبلغ وسبب',
  expenses_over_cash: 'المصروفات أكبر من الكاش',
  invalid_checklist: 'راجع بنود التسليم',
  already_submitted: 'الشيفت ده متسلّم قبل كده',
  already_received: 'الشيفت ده اتستلم خلاص',
  same_person: 'اللي يستلم لازم يكون غير اللي سلّم',
  not_found: 'التسليم ده مش موجود، حدّث الصفحة',
  reason_required: 'اكتب السبب',
};
export function branchShiftError(error: unknown): string {
  const message = String((error as { message?: string })?.message ?? error ?? '');
  const code = Object.keys(ERRORS).find((key) => message.includes(key));
  return code ? ERRORS[code] : 'ماتسجلش. اتأكد من النت وجرّب تاني';
}

export async function loadBranchShiftPage(branch: string | null): Promise<BranchShiftPageData> {
  const { data, error } = await supabase.rpc('get_branch_shift_page_v1', { p_branch: branch });
  if (error) throw error;
  return data as BranchShiftPageData;
}

export interface ShiftSubmission {
  shift_type: ShiftType;
  shift_date: string;
  staff_id: string;
  cash: number;
  visa: number;
  insta: number;
  vodafone: number;
  other: number;
  expenses: { category: string; description: string; amount: number }[];
  checklist: Record<ChecklistKey, boolean>;
  notes: string;
}
export async function submitBranchShift(branch: string, shift: ShiftSubmission) {
  const { error } = await supabase.rpc('submit_branch_shift_v1', { p_branch: branch, p_shift: shift });
  if (error) throw error;
}
export async function receiveBranchShift(id: string, staffId: string, note: string) {
  const { error } = await supabase.rpc('receive_branch_shift_v1', {
    p_handover_id: id,
    p_staff_id: staffId,
    p_note: note,
  });
  if (error) throw error;
}
export async function cancelBranchShift(id: string, reason: string) {
  const { error } = await supabase.rpc('cancel_branch_shift_v1', { p_handover_id: id, p_reason: reason });
  if (error) throw error;
}
