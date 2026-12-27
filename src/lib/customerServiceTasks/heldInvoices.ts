import { supabase } from '@/supabaseClient';
import type { RawInvoiceRow } from '@/lib/invoiceImporter';
import { cairoDay } from './morningFiles';
import { readHeldNote } from './heldNote';

// الفواتير المعلقة (صاحب الصيدلية 2026-12-11): جاية من ملف المبيعات نفسه. الرفع بيسيبها بره المبيعات، وهنا بنتابعها.

export const HELD_AMOUNT = 50;
/** أقصى خصم على الفاتورة الواحدة مهما طوّلت (صاحب الصيدلية 2026-12-27)؛ نفس الحد في dawaa_held_invoice_decide_v1. */
export const HELD_MAX = 100;

/** What a deduction would take now: 50 a day, never past the cap once earlier deductions on the invoice are counted. */
export const heldDeduction = (h: Pick<HeldInvoice, 'pending' | 'deducted'>) =>
  Math.max(0, Math.min(HELD_AMOUNT * h.pending, HELD_MAX - h.deducted));

export type HeldInvoice = {
  id: string;
  branch: string;
  number: string;
  day: string;
  at: string;
  code: string | null;
  customer: string | null;
  net: number;
  seller: string | null;
  staff_id: string | null;
  staff_name: string | null;
  driver: string | null;
  note: string | null;
  note_kind: 'clear' | 'weak' | null;
  note_due: string | null;
  note_days: number;
  hours: number;
  seen_at: string;
  grace_until: string | null;
  state: 'open' | 'saved' | 'gone';
  closed_at: string | null;
  marks: Array<{ day: string; kind: 'no_note' | 'weak' | 'overdue' | 'late'; note: string | null }>;
  pending: number;
  deducted: number;
};

export type HeldReport = {
  can_decide: boolean;
  staff: Array<{ id: string; name: string }>;
  rows: HeldInvoice[];
};

const ERRORS: Record<string, string> = {
  already_decided: 'الفاتورة دي اتغيرت أو اتقرر فيها، حدّث الصفحة',
  cap_reached: 'الفاتورة دي وصلت لأقصى خصم (١٠٠ جنيه)',
  payroll_closed: 'مرتب الشهر ده اتقفل للموظف، فالخصم مش هينزل',
  unknown_staff: 'اختار اسم الدكتور',
  not_authorized: 'الخصم للمدير بس',
};

function fail(message: string): Error {
  const known = Object.keys(ERRORS).find((k) => message.includes(k));
  if (/Could not find the function/i.test(message))
    return new Error('الصفحة لسه مستنية تحديث قاعدة البيانات');
  return new Error(known ? ERRORS[known] : message || 'حصلت مشكلة في الاتصال، جرّب تاني');
}

type Row = Pick<RawInvoiceRow, 'invoiceNumber' | 'date' | 'importValidationStatus'>;
export const isHeld = (r: Pick<Row, 'importValidationStatus'>) =>
  r.importValidationStatus === 'pending_not_finalized';

const keyOf = (number: string, day: string) => `${String(number).trim()}|${day}`;

function minusDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

/**
 * The file now covers ten days so a held invoice stays visible in it, but saving ten days of sales every morning is
 * slow. Keeps what is new: from the day before the last one saved (never less than the file's last two days), the held
 * invoices, and any invoice that was held and is now saved.
 */
export function rowsToImport<T extends Row>(
  rows: T[],
  lastSavedDay: string | null,
  open: Array<Pick<HeldInvoice, 'number' | 'day'>>
): T[] {
  const last = rows.reduce((m, r) => (r.date > m ? r.date : m), '');
  if (!last || !lastSavedDay) return rows;
  const a = minusDays(last, 2);
  const b = minusDays(lastSavedDay, 1);
  const from = a < b ? a : b;
  const held = new Set(open.map((h) => keyOf(h.number, h.day)));
  return rows.filter(
    (r) => r.date >= from || isHeld(r) || held.has(keyOf(r.invoiceNumber, r.date))
  );
}

/**
 * A file exported for «all stores» holds both branches; each row already carries its branch from the store column.
 * Groups the rows by branch so each branch is saved and its held invoices tracked on their own (صاحب الصيدلية
 * 2026-12-13). A row with no known branch goes with the branch picked on the page.
 */
export function rowsByBranch<T extends { branch: string }>(
  rows: T[],
  picked: string,
  known: readonly string[]
): Array<{ branch: string; rows: T[] }> {
  const groups = new Map<string, T[]>();
  for (const r of rows) {
    const b = known.includes(r.branch) ? r.branch : picked;
    if (!groups.has(b)) groups.set(b, []);
    groups.get(b)!.push(r);
  }
  return Array.from(groups, ([branch, list]) => ({ branch, rows: list })).sort(
    (a, b) => known.indexOf(a.branch) - known.indexOf(b.branch)
  );
}

export function syncPayload(rows: RawInvoiceRow[], today: string) {
  const days = rows.map((r) => r.date).sort();
  return {
    p_from: days[0],
    p_to: days[days.length - 1],
    p_held: rows.filter(isHeld).map((r) => {
      const note = readHeldNote(r.notes, today);
      return {
        n: r.invoiceNumber,
        // الوقت في الملف هو وقت القاهرة، ومتخزن بعلامة UTC.
        at: r.invoiceDateTime.slice(0, 19),
        code: r.customerCode,
        name: r.name,
        net: r.netAmount ?? r.amount,
        seller: r.seller,
        driver: r.deliveryStaff,
        note: note ? r.notes : '',
        note_kind: note?.kind ?? null,
        note_due: note?.due ?? null,
      };
    }),
    p_saved: rows.filter((r) => !isHeld(r)).map((r) => [r.invoiceNumber, r.date]),
  };
}

export async function syncHeldInvoices(rows: RawInvoiceRow[], branch: string): Promise<void> {
  if (!rows.length) return;
  const { error } = await supabase.rpc('dawaa_held_invoices_sync_v1', {
    p_branch: branch,
    ...syncPayload(rows, cairoDay(new Date().toISOString())!),
  });
  if (error) throw fail(error.message);
}

export async function loadHeldInvoices(): Promise<HeldReport> {
  const { data, error } = await supabase.rpc('dawaa_held_invoices_list_v1');
  if (error) throw fail(error.message);
  return data as HeldReport;
}

export async function decideHeldInvoice(
  h: HeldInvoice,
  action: 'deduct' | 'dismiss',
  staffId: string | null,
  note: string
): Promise<void> {
  const { error } = await supabase.rpc('dawaa_held_invoice_decide_v1', {
    p_id: h.id,
    p_action: action,
    p_staff_id: staffId,
    p_pending: h.pending,
    p_note: note || null,
  });
  if (error) throw fail(error.message);
}

/** What has to be done about it now; null while it is younger than a day, or its note promises a day still to come. */
export function heldProblem(h: HeldInvoice, today: string): string | null {
  if (h.state !== 'open' || h.hours < 24) return null;
  if (!h.note_kind) return 'من غير ملحوظة';
  if (h.note_kind === 'clear')
    return h.note_due && h.note_due < today ? `ميعاد الملحوظة فات (${shortDay(h.note_due)})` : null;
  const missing = readHeldNote(h.note, today)?.missing;
  return missing === 'when'
    ? 'الملحوظة ناقصة: إمتى؟'
    : missing === 'what'
      ? 'الملحوظة ناقصة: هيحصل إيه؟'
      : 'الملحوظة ناقصة: هيحصل إيه وإمتى؟';
}

export const shortDay = (d: string) => d.slice(0, 10).split('-').reverse().slice(0, 2).join('/');

export const heldAge = (hours: number) =>
  hours < 24
    ? 'أقل من يوم'
    : hours < 48
      ? 'يوم'
      : hours < 72
        ? 'يومين'
        : `${Math.floor(hours / 24)} أيام`;

/** The message for one branch's doctors group; empty when nothing needs them. */
export function heldMessage(rows: HeldInvoice[], branch: string, today: string): string {
  const todo = rows.filter((h) => h.branch === branch && heldProblem(h, today));
  if (!todo.length) return '';
  return [
    `فواتير معلقة محتاجة متابعة (${branch}):`,
    ...todo.map(
      (h) =>
        `• ${h.number} · ${h.customer ?? 'من غير اسم'} · ${Math.round(h.net)} ج · ${h.staff_name ?? h.seller ?? '—'} · بقالها ${heldAge(h.hours)} · ${heldProblem(h, today)}`
    ),
    'اقفل الفاتورة، أو اكتب عليها ملحوظة واضحة: هيحصل إيه، وإمتى (مثال: «هيحول بكرة»). من غير متابعة فيها خصم ٥٠ جنيه في اليوم، بحد أقصى ١٠٠ جنيه للفاتورة.',
  ].join('\n');
}
