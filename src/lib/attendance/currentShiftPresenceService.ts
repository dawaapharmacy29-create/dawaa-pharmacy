import { isSupabaseConfigured, supabase } from '@/lib/supabase';

export type ShiftPresencePerson = {
  id: string;
  name: string;
  role: string;
  branch: string;
  shift_name?: string | null;
  day_name?: string | null;
  shift_start: string | null;
  shift_end: string | null;
  attendance_status: 'موجود الآن' | 'خرج' | 'متأخر' | 'لم يبصم' | 'غير مجدول';
  source: 'day_name' | 'shift_date' | 'date' | 'fallback';
};

export type CurrentShiftPresence = {
  doctors: ShiftPresencePerson[];
  assistants: ShiftPresencePerson[];
  delivery: ShiftPresencePerson[];
  total: number;
  loadedAt: Date;
  debug?: {
    todayArabic: string;
    todayDate: string;
    fetchedShiftCount: number;
    activeShiftCount: number;
    attendanceCount: number;
    source: 'day_name' | 'shift_date' | 'date' | 'mixed' | 'fallback';
  };
};

type PresenceRow = {
  staff_id: string;
  name: string;
  role: string | null;
  branch: string | null;
  shift_start: string | null;
  shift_end: string | null;
  scheduled: boolean;
  presence: 'present' | 'left' | 'none';
  first_in: string | null;
};

function normalizeText(value: unknown) {
  return String(value ?? '')
    .replace(/[\u064B-\u065F\u0640]/g, '')
    .replace(/[إأآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function categorizeShiftRole(role?: string | null, name?: string | null): 'doctors' | 'assistants' | 'delivery' {
  const r = normalizeText(role);
  const n = normalizeText(name);
  if (/توصيل|دليفري|delivery|rider/.test(r)) return 'delivery';
  if (/مساعد|assistant|فريق|team_dawaa|خدمه عملاء|customer_service|ممرض|nurse/.test(r)) return 'assistants';
  // Pharmacists, branch managers and the purchasing manager stand with the doctors.
  if (/صيد|دكتور|pharmacist|doctor|مدير|manager/.test(r) || /^د\s*\/?/.test(n)) return 'doctors';
  return 'assistants';
}

function statusOf(row: PresenceRow): ShiftPresencePerson['attendance_status'] {
  if (row.presence === 'present') return 'موجود الآن';
  if (row.presence === 'left') return 'خرج';
  return row.scheduled ? 'لم يبصم' : 'غير مجدول';
}

/**
 * Who is on shift now and who is inside now, from current_shift_presence_v1: the published schedule (today and
 * yesterday's overnight shift) and the real attendance (attendance summary plus fresh fingerprint punches).
 * Staff hidden from the schedule page still appear while on shift or inside.
 */
export async function fetchCurrentShiftPresence(): Promise<CurrentShiftPresence> {
  const result: CurrentShiftPresence = { doctors: [], assistants: [], delivery: [], total: 0, loadedAt: new Date() };
  if (!isSupabaseConfigured) return result;

  const { data, error } = await supabase.rpc('current_shift_presence_v1');
  if (error) throw error;
  const rows = ((data as { rows?: PresenceRow[] } | null)?.rows || []) as PresenceRow[];

  for (const row of rows) {
    const person: ShiftPresencePerson = {
      id: row.staff_id,
      name: String(row.name || '').trim(),
      role: row.role || '',
      branch: row.branch || 'غير محدد',
      shift_start: row.shift_start,
      shift_end: row.shift_end,
      attendance_status: statusOf(row),
      source: 'shift_date',
    };
    result[categorizeShiftRole(row.role, row.name)].push(person);
  }
  result.total = result.doctors.length + result.assistants.length + result.delivery.length;
  return result;
}
