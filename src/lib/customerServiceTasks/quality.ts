import { supabase } from '@/supabaseClient';

// مراجعة جودة الفريق (صاحب الصيدلية 2026-12-05): كل يوم البرنامج بيسحب ٥ متابعات من كل فرع (كانوا ١٠ لحد 6/12) من شغل الفريق بتاع
// امبارح، متوزعة على أنواع المتابعة، واللي ليها محادثة الأول. مسئولة خدمة العملاء بتقيّم كل واحدة في ٤ حاجات من ١
// لـ ٥ وبتكتب كان ممكن يبقى أحسن إزاي، ومن ده بتطلع درجة جودة لكل واحدة في الفريق (من ١٠٠).

export type QualityDimension = 's_message' | 's_reply' | 's_record' | 's_chance';

export const QUALITY_DIMENSIONS: Array<{
  key: QualityDimension;
  label: string;
  hint: string;
  /** Can be left empty (no exported chat to judge it from). */
  optional: boolean;
}> = [
  {
    key: 's_message',
    label: 'الرسالة',
    hint: 'أول رسالة: باسمه، واضحة، فيها سبب التواصل، مش منسوخة',
    optional: true,
  },
  {
    key: 's_reply',
    label: 'الرد',
    hint: 'ردت بسرعة وصح على أسئلته، ومافيش كلام ناشف',
    optional: true,
  },
  {
    key: 's_record',
    label: 'التسجيل',
    hint: 'النتيجة والسبب والمتابعة الجاية في الشيت مطابقين للي حصل',
    optional: false,
  },
  {
    key: 's_chance',
    label: 'الفرصة',
    hint: 'استغلت المكالمة: عرض مناسب، صنف ناقص اتسجل، طلب اتحوّل للفرع',
    optional: false,
  },
];

export type QualityChat = {
  id: string;
  started_at: string | null;
  message_count: number | null;
  staff_name: string | null;
  text: string | null;
};

export type QualitySample = {
  id: string;
  branch: string;
  source: string | null;
  picked_rank: number;
  staff_account_id: string | null;
  staff_name: string | null;
  status: 'pending' | 'done' | 'skipped';
  s_message: number | null;
  s_reply: number | null;
  s_record: number | null;
  s_chance: number | null;
  score: number | null;
  better_note: string | null;
  note: string | null;
  reviewed_by_name: string | null;
  reviewed_at: string | null;
  customer_name: string | null;
  customer_code: string | null;
  customer_phone: string | null;
  task_reason: string | null;
  reach: string | null;
  outcome: string | null;
  reason_code: string | null;
  result_note: string | null;
  followup_choice: string | null;
  next_followup_date: string | null;
  completed_at: string | null;
  contact_channel: string | null;
  bought: { day: string; net: number } | null;
  chat: QualityChat | null;
};

export type QualityTeamRow = {
  staff_account_id: string | null;
  staff_name: string | null;
  reviewed: number;
  pending: number;
  score: number | null;
  s_message: number | null;
  s_reply: number | null;
  s_record: number | null;
  s_chance: number | null;
};

export type QualitySheetRow = {
  branch: string;
  staff_account_id: string | null;
  staff_name: string | null;
  tasks: number;
  done: number;
};

export type QualityData = {
  day: string;
  from: string;
  sheets: QualitySheetRow[];
  samples: QualitySample[];
  team: QualityTeamRow[];
};

const num = (v: unknown): number | null => {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

function fail(message: string): Error {
  if (/function .* does not exist|Could not find the function/i.test(message))
    return new Error('الصفحة لسه مستنية تحديث قاعدة البيانات');
  return new Error(message || 'حصلت مشكلة في الاتصال، جرّب تاني');
}

/** day null = the last working day; from null = the start of the pay cycle (the 26th), for the team's averages. */
export async function loadQuality(
  day: string | null = null,
  from: string | null = null
): Promise<QualityData> {
  const { data, error } = await supabase.rpc('dawaa_cs_quality_v1', { p_day: day, p_from: from });
  if (error) throw fail(error.message);
  const d = data as QualityData;
  return {
    day: d.day,
    from: d.from,
    sheets: (d.sheets ?? []).map((s) => ({
      ...s,
      tasks: num(s.tasks) ?? 0,
      done: num(s.done) ?? 0,
    })),
    samples: (d.samples ?? []).map((s) => ({
      ...s,
      score: num(s.score),
      bought: s.bought ? { day: s.bought.day, net: num(s.bought.net) ?? 0 } : null,
    })),
    team: (d.team ?? []).map((t) => ({
      ...t,
      reviewed: num(t.reviewed) ?? 0,
      pending: num(t.pending) ?? 0,
      score: num(t.score),
      s_message: num(t.s_message),
      s_reply: num(t.s_reply),
      s_record: num(t.s_record),
      s_chance: num(t.s_chance),
    })),
  };
}

export type QualityScores = Record<QualityDimension, number | null>;

export async function saveQuality(
  id: string,
  status: 'done' | 'skipped' | 'pending',
  scores: QualityScores,
  better: string,
  note: string
): Promise<{ score: number | null }> {
  const { data, error } = await supabase.rpc('dawaa_cs_quality_save_v1', {
    p_id: id,
    p_status: status,
    p_message: scores.s_message,
    p_reply: scores.s_reply,
    p_record: scores.s_record,
    p_chance: scores.s_chance,
    p_better: better,
    p_note: note,
  });
  if (error) throw fail(error.message);
  return { score: num((data as { score?: unknown })?.score) };
}

/** The score out of 100 the database will save: the average of the filled dimensions × 20 (same as dawaa_cs_quality_save_v1). */
export function qualityScore(scores: QualityScores): number | null {
  const filled = QUALITY_DIMENSIONS.map((d) => scores[d.key]).filter((v): v is number => v != null);
  if (!filled.length) return null;
  return Math.round((filled.reduce((s, v) => s + v, 0) / filled.length) * 20);
}

/** What is missing before the review can be saved as done (message and reply may stay empty without a chat). */
export function missingScores(scores: QualityScores): string[] {
  return QUALITY_DIMENSIONS.filter((d) => !d.optional && scores[d.key] == null).map((d) => d.label);
}
