import { supabase } from '@/supabaseClient';

// ملاحظات صاحب الصيدلية لمسئولة خدمة العملاء، والتقرير اليومي اللي انستينكت بيقراه من القاعدة
// (صاحب الصيدلية 2026-12-05، المرحلة ٤). صاحب الصيدلية بيكتب، وهي بتعلّم «شفتها» أو «اتعملت» وبترد.

export type OwnerNoteStatus = 'open' | 'seen' | 'done';
export type OwnerNote = {
  id: string;
  created_at: string;
  author_name: string | null;
  about_day: string | null;
  note: string;
  status: OwnerNoteStatus;
  reply: string | null;
  replied_by_name: string | null;
  seen_at: string | null;
  done_at: string | null;
};
export type OwnerNotesData = { can_write: boolean; notes: OwnerNote[] };

function fail(message: string): Error {
  if (/function .* does not exist|Could not find the function/i.test(message))
    return new Error('الصفحة لسه مستنية تحديث قاعدة البيانات');
  return new Error(message || 'حصلت مشكلة في الاتصال، جرّب تاني');
}

export async function loadOwnerNotes(): Promise<OwnerNotesData> {
  const { data, error } = await supabase.rpc('dawaa_cs_owner_notes_v1');
  if (error) throw fail(error.message);
  const d = (data ?? {}) as Partial<OwnerNotesData>;
  return { can_write: !!d.can_write, notes: d.notes ?? [] };
}

export async function addOwnerNote(note: string, aboutDay: string | null): Promise<void> {
  const { error } = await supabase.rpc('dawaa_cs_owner_note_add_v1', {
    p_note: note,
    p_about_day: aboutDay,
  });
  if (error) throw fail(error.message);
}

export async function updateOwnerNote(
  id: string,
  status: OwnerNoteStatus,
  reply: string | null
): Promise<void> {
  const { error } = await supabase.rpc('dawaa_cs_owner_note_update_v1', {
    p_id: id,
    p_status: status,
    p_reply: reply,
  });
  if (error) throw fail(error.message);
}

/** The notes she has not opened yet (the checklist turns red for them). */
export function unseenNotes(notes: OwnerNote[]): number {
  return notes.filter((n) => n.status === 'open').length;
}

export type DailyReport = { day: string; report_text: string; updated_at: string } | null;

/** The stored daily report (the one Instinct reads), the last working day by default. */
export async function loadDailyReport(day?: string | null): Promise<DailyReport> {
  const { data, error } = await supabase.rpc('dawaa_cs_lead_daily_report_v1', {
    p_day: day ?? null,
  });
  if (error) throw fail(error.message);
  return (data as DailyReport) ?? null;
}
