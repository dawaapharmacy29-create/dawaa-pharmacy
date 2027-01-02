import { supabase } from '@/lib/supabase';
import { SHIFT_TYPES, handoverLetGo, personKey } from '@/lib/shiftHandoverCoverage';
import { cairoDayOf, cairoWallTimeDate } from '@/lib/time/cairoDateBoundary';

// «تسليم الشيفت» of one branch (migrations 20261231100000, 20270102113700): the target and the day's numbers above, the handover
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
  visa_sales?: number | null;
  insta_sales?: number | null;
  vodafone_sales?: number | null;
  other_sales?: number | null;
  cash_handover: number | null;
  notes: string | null;
  checklist: Partial<Record<ChecklistKey, boolean>> | null;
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
  followups: {
    count: number;
    last_day: string | null;
    updated_at: string | null;
    days: { day: string; count: number }[];
  };
  /** What the branch recorded on customer code 5 «عجز رصيد» this cycle. */
  shortage: {
    total: number;
    invoices: number;
    previous: number;
    rows: {
      day: string;
      invoice_number: string | null;
      seller_name: string | null;
      amount: number;
    }[];
  };
  /** This branch's own people first; `here` is false for the other branch's, who are found by searching. */
  people: { id: string; name: string; here: boolean; has_pin: boolean }[];
  /** The usual closing hour of each shift, counted from the start of its day. */
  closes: Record<ShiftType, number>;
  /** When each shift counts as missing, in the same hours: the end of its closing window (9.5 = 9:30). */
  late: Record<ShiftType, number>;
  /** Shifts an hour past their close with no handover, and who was punched in then. */
  missing: { day: string; shift: ShiftType; people: string[] }[];
  handovers: BranchHandover[];
}

const DAY = 864e5;
const dayMs = (day: string) => Date.parse(`${day}T12:00:00Z`);
export const shiftDay = (day: string, delta: number) =>
  new Date(dayMs(day) + delta * DAY).toISOString().slice(0, 10);

/** The hour a shift can be handed over from; submit_branch_shift_v2 refuses earlier. */
const OPEN_HOUR: Record<ShiftType, number> = { ليلي: 5, صباحي: 13, مسائي: 20 };
export function shiftOpensAt(day: string, shift: ShiftType): Date {
  const [y, m, d] = day.split('-').map(Number);
  return cairoWallTimeDate(y, m, d, OPEN_HOUR[shift]);
}

/** The next shift to open for handover, shown while none is waiting. */
export function nextOpening(
  today: string,
  now = new Date()
): { shift: ShiftType; at: Date } | null {
  for (let i = 0; i < 3; i += 1)
    for (const shift of SHIFT_TYPES) {
      const at = shiftOpensAt(shiftDay(today, i), shift);
      if (at > now) return { shift, at };
    }
  return null;
}

/**
 * The days of the cycle that count: closed, and uploaded after they ended. The day still running, or one uploaded
 * halfway, waits until the next upload (owner, 2027-01-02). Null while no day is closed yet.
 */
function closedThrough(
  { cycle_start, cycle_end }: BranchShiftPageData,
  lastDay: string | null,
  updatedAt: string | null
): string | null {
  const uploaded = updatedAt ? cairoDayOf(updatedAt) : null;
  if (!uploaded || !lastDay) return null;
  const day = [shiftDay(uploaded, -1), lastDay, cycle_end].sort()[0];
  return day >= cycle_start ? day : null;
}

/** What the closed days add up to, and where the cycle ends if it goes on at their pace. */
function pace(
  data: BranchShiftPageData,
  target: number,
  through: string | null,
  days: { day: string; value: number }[]
) {
  const totalDays = Math.round((dayMs(data.cycle_end) - dayMs(data.cycle_start)) / DAY) + 1;
  const closedDays = through ? Math.round((dayMs(through) - dayMs(data.cycle_start)) / DAY) + 1 : 0;
  const done = days.reduce((sum, d) => sum + (through && d.day <= through ? d.value : 0), 0);
  const expected = closedDays ? (done / closedDays) * totalDays : null;
  return {
    target,
    /** The last day counted. */
    through,
    closedDays,
    daysLeft: totalDays - closedDays,
    done,
    percent: target ? (done / target) * 100 : null,
    /** The share of the target due by the last closed day. */
    due: (closedDays / totalDays) * 100,
    expected,
    expectedPercent: expected !== null && target ? (expected / target) * 100 : null,
    /** Days with figures that are not closed yet. */
    open: days.filter((d) => !through || d.day > through),
  };
}
export type Pace = ReturnType<typeof pace>;

/** Where the branch stands against its sales target, counting closed days only. */
export function targetProgress(data: BranchShiftPageData) {
  const { sales } = data;
  const through = closedThrough(data, sales.last_day, sales.updated_at);
  const p = pace(
    data,
    Number(data.sales_target) || 0,
    through,
    sales.days.map((d) => ({ day: d.day, value: Number(d.total) }))
  );
  const invoices = sales.days.reduce(
    (sum, d) => sum + (through && d.day <= through ? Number(d.invoices) : 0),
    0
  );
  const remaining = Math.max(0, p.target - p.done);
  return {
    ...p,
    remaining,
    perDay: p.daysLeft ? remaining / p.daysLeft : remaining,
    average: invoices ? p.done / invoices : null,
  };
}

/** The same for follow-ups, whose files come on their own days. */
export function followupsProgress(data: BranchShiftPageData) {
  const f = data.followups;
  return pace(
    data,
    FOLLOWUPS_TARGET,
    closedThrough(data, f.last_day, f.updated_at),
    f.days.map((d) => ({ day: d.day, value: Number(d.count) }))
  );
}

export interface Slot {
  day: string;
  shift: ShiftType;
  handover: BranchHandover | null;
  /** Who was punched in when a missing shift should have been handed over. */
  onDuty: string[];
  status: 'done' | 'late' | 'open' | 'upcoming';
}

const isMisdatedEvening = (h: BranchHandover) => {
  if (h.source === 'app' || h.shift_type !== 'مسائي' || !h.recorded_at) return false;
  const at = Date.parse(h.recorded_at);
  // Base44 saved an evening closed after midnight on the new day; it belongs to the day before.
  return at < shiftOpensAt(h.shift_date, 'مسائي').getTime();
};

/** An hour counted from the start of the shift's day; an evening ends past 24. */
function hourOfDay(day: string, hour: number): Date {
  const [y, m, d] = day.split('-').map(Number);
  const whole = Math.floor(hour);
  const at = cairoWallTimeDate(y, m, d + Math.floor(whole / 24), whole % 24);
  return new Date(at.getTime() + (hour - whole) * 36e5);
}

const shiftClosesAt = (day: string, shift: ShiftType, closes: BranchShiftPageData['closes']) =>
  hourOfDay(day, closes[shift]).getTime();

/** The end of the branch's closing window: from here a shift with no handover is missing, and the page chimes. */
export const shiftLateAt = (
  day: string,
  shift: ShiftType,
  late: BranchShiftPageData['late']
): Date => hourOfDay(day, late[shift]);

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
      if (!handover && handoverLetGo(day, shift)) continue;
      const status: Slot['status'] = handover
        ? 'done'
        : now >= shiftLateAt(day, shift, data.late)
          ? 'late'
          : now >= shiftOpensAt(day, shift)
            ? 'open'
            : 'upcoming';
      const onDuty = data.missing.find((m) => m.day === day && m.shift === shift)?.people ?? [];
      slots.push({ day, shift, handover, onDuty, status });
    }
  }
  return slots;
}

const AUTO_WITHIN_HOURS = 6;
/**
 * The shift being handed over now: the one not handed over whose close is nearest, within six hours. So a morning
 * handed over at 20:15 is still the morning, though the evening has opened. Anything older was forgotten, and is
 * only ever picked by hand.
 */
export function defaultSlot(
  slots: Slot[],
  closes: BranchShiftPageData['closes'],
  now = new Date()
): Slot | null {
  const near = slots
    .filter((s) => s.status === 'open' || s.status === 'late')
    .map((slot) => ({
      slot,
      away: Math.abs(now.getTime() - shiftClosesAt(slot.day, slot.shift, closes)),
    }))
    .filter((x) => x.away <= AUTO_WITHIN_HOURS * 36e5)
    .sort((a, b) => a.away - b.away);
  return near[0]?.slot ?? null;
}

/** The shifts grouped by day, newest day first, each day in working order: night, morning, evening. */
export function slotsByDay(slots: Slot[]) {
  const days = [...new Set(slots.map((s) => s.day))];
  return days.map((day) => {
    const list = slots.filter((s) => s.day === day).reverse();
    return {
      day,
      slots: list,
      total: list.reduce((sum, s) => sum + Number(s.handover?.total_sales ?? 0), 0),
    };
  });
}

export const REMIND_EVERY_MINUTES = 15;
const REMIND_FOR_HOURS = 3;
/**
 * The missing shift to chime for now: only the one being handed over, for three hours from the moment it went missing. The
 * key changes every quarter of an hour, so each reminder sounds once.
 */
export function dueReminder(
  slots: Slot[],
  { closes, late }: Pick<BranchShiftPageData, 'closes' | 'late'>,
  now = new Date()
) {
  const slot = defaultSlot(slots, closes, now);
  if (slot?.status !== 'late') return null;
  const minutes = (now.getTime() - shiftLateAt(slot.day, slot.shift, late).getTime()) / 6e4;
  if (minutes < 0 || minutes >= REMIND_FOR_HOURS * 60) return null;
  return { slot, key: `${slot.day}|${slot.shift}|${Math.floor(minutes / REMIND_EVERY_MINUTES)}` };
}

/** This branch's people; typing also finds the other branch's. */
export function searchPeople(people: BranchShiftPageData['people'], text: string) {
  const key = personKey(text);
  return key ? people.filter((p) => personKey(p.name).includes(key)) : people.filter((p) => p.here);
}

/** How a shift's total is made up, in the order the branches count it. */
export const PAYMENTS = [
  ['insta', 'إنستا باي'],
  ['vodafone', 'فودافون كاش'],
  ['visa', 'فيزا'],
  ['cash', 'كاش'],
  ['other', 'تحويلات تانية'],
] as const;
export type PaymentKey = (typeof PAYMENTS)[number][0];

/** What the details still leave of the total written first: 0 = they match, negative = they are over it. */
export function paymentGap(total: number, parts: Array<number | null>): number {
  const gap = Math.round((total - parts.reduce<number>((sum, v) => sum + (v ?? 0), 0)) * 100) / 100;
  return gap || 0;
}

/** The payments of a handed-over shift that are not zero. */
export const breakdown = (h: BranchHandover) =>
  PAYMENTS.map(([key, label]) => ({ label, amount: Number(h[`${key}_sales`] ?? 0) })).filter(
    (p) => p.amount
  );

const westernDigits = (text: string) =>
  text.replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660));

/** Reads "1,250.5", "١٢٥٠" or "" (= 0); null when it is not an amount. */
export function readAmount(text: string): number | null {
  const western = westernDigits(text.trim())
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
  not_found: 'التسليم ده مش موجود، حدّث الصفحة',
  reason_required: 'اكتب السبب',
  wrong_pin: 'الرقم السري غلط. اكتب نفس الرقم اللي بتدخل بيه التطبيق',
  pin_locked: 'الرقم السري اتكتب غلط ٥ مرات. استنى ربع ساعة وجرّب تاني',
  no_pin: 'الاسم ده مالوش رقم سري شغال في التطبيق. كلّم الإدارة',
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
/** A refused PIN comes back as an answer, not an error, so the database can keep count of the wrong ones. */
async function signed(name: string, args: Record<string, unknown>, pin: string) {
  const { data, error } = await supabase.rpc(name, { ...args, p_pin: westernDigits(pin.trim()) });
  if (error) throw error;
  const refused = (data as { error?: string } | null)?.error;
  if (refused) throw new Error(refused);
}
export const submitBranchShift = (branch: string, shift: ShiftSubmission, pin: string) =>
  signed('submit_branch_shift_v2', { p_branch: branch, p_shift: shift }, pin);
/** Takes the PIN of whoever handed the shift over. */
export const cancelBranchShift = (id: string, reason: string, pin: string) =>
  signed('cancel_branch_shift_v2', { p_handover_id: id, p_reason: reason }, pin);
