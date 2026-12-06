import { supabase } from '@/supabaseClient';
import type { Overview, TaskMember } from './api';

// يوم مسئولة خدمة العملاء (د علياء). صاحب الصيدلية 2026-12-06 طلب إنه يبقى أبسط بكتير: ٣ حاجات بس كل يوم
// (الفريق شغال، الجروبات اتوجّهت، العينة اتراجعت)، والباقي بيظهر بس لما يبقى فيه حاجة (ملاحظات المالك اللي
// ماتشافتش، فواتير كاميرا مستنية، مكالماتها هي). البند بيتعلّم لوحده من البيانات، وإلا بتعلّمه بإيدها، والعلامات
// بتتحفظ في cs_lead_checklist_v1. ملخص آخر اليوم اتشال: التقرير اليومي بيتعمل لوحده (cs_lead_daily_reports_v1).

/** One list now (it used to be morning / mid-day / end of day). */
export type LeadSlot = 'open';

export type LeadLive = {
  members: TaskMember[];
  /** null = the team's numbers did not load: nothing built on them is shown or ticked. */
  overview: Overview | null;
  /** false = the camera samples did not load (a failed load is never read as «nothing waiting»). */
  cameraLoaded: boolean;
  /** Camera samples still waiting for her (her own are left out). */
  cameraPending: number;
  cameraNextDeadline: string | null;
  cameraExpiringToday: number;
  conversationsToReview: number;
  /** Her own calls today (top customers who slipped, held complaints); null = she isn't the lead or it didn't load. */
  myTasks?: { tasks: number; done: number } | null;
  /**
   * The last working day's sheets and its quality sample (dawaa_cs_quality_v1). undefined = not asked for,
   * null = did not load.
   */
  quality?: {
    day: string;
    sheets: Array<{ branch: string; staff_name: string | null; tasks: number; done: number }>;
    samples: number;
    pending: number;
  } | null;
  /** Group follow-ups with no customer (no task yet) and requests stuck past 3 days; undefined = not asked for. */
  routing?: { needsCustomer: number; stuckRequests: number } | null;
  /** The owner's notes she has not opened yet; undefined = not asked for, null = did not load. */
  ownerNotes?: number | null;
};

export type LeadItemState = {
  key: string;
  slot: LeadSlot;
  title: string;
  todo: string;
  link: string;
  /** What the data says right now (null when the app can't measure it). */
  metric: string | null;
  /** The data says it is done, so it counts without a tick. */
  auto: boolean;
  /** Needs attention now (shown red). */
  urgent: boolean;
  /** Needs a written note when ticked. */
  needsNote?: boolean;
};

const n = (value: number) => value.toLocaleString('ar-EG');
export const LOAD_FAILED = 'تعذر التحميل، اعملي تحديث';

export function leadChecklist(live: LeadLive, today: string): LeadItemState[] {
  // اللي ساب الشغل (حسابه اتقفل، زي نور 30/11) بيفضل في قايمة الفريق لحد ما يتشال، فمابيتحسبش هنا.
  const team = live.members.filter((m) => m.has_permission !== false);
  const working = team.filter((m) => !m.on_leave);
  const onLeave = team.filter((m) => m.on_leave);
  const byId = new Map((live.overview?.members ?? []).map((m) => [m.staff_account_id ?? '', m]));
  const notStarted = working.filter((m) => (byId.get(m.staff_account_id)?.tasks ?? 0) === 0);
  const complaints = live.overview?.complaints.filter((c) => c.queue_date === today).length ?? 0;
  const teamLoaded = live.overview != null;
  const q = live.quality;
  // The last working day: who had tasks and did none (the red flag of the morning).
  const idle = (q?.sheets ?? [])
    .filter((r) => r.tasks > 0 && r.done === 0)
    .map((r) => r.staff_name ?? '—');
  const lastDay = q
    ? [...new Set(q.sheets.map((r) => r.branch))].map((b) => {
        const rows = q.sheets.filter((r) => r.branch === b);
        const t = rows.reduce((s, r) => s + r.tasks, 0);
        const d = rows.reduce((s, r) => s + r.done, 0);
        return `${b.replace('فرع ', '')} ${n(t ? Math.round((d / t) * 100) : 0)}٪`;
      })
    : [];
  const rt = live.routing;
  const on = live.ownerNotes;

  // ١) الفريق شغال: النهارده نزّلوا الشيت، وآخر يوم اتخلّص، واللي في إجازة، والشكاوى.
  const teamParts = !teamLoaded
    ? [LOAD_FAILED]
    : [
        notStarted.length
          ? `لسه مانزّلتش شيت النهارده: ${notStarted.map((m) => m.name).join('، ')}`
          : 'الكل نزّل شيت النهارده',
        ...(lastDay.length ? [`آخر يوم: ${lastDay.join(' · ')}`] : []),
        ...(idle.length ? [`ماعملتش حاجة آخر يوم: ${idle.join('، ')}`] : []),
        ...(onLeave.length ? [`في إجازة: ${onLeave.map((m) => m.name).join('، ')}`] : []),
        ...(complaints ? [`${n(complaints)} شكوى النهارده`] : []),
      ];
  const teamOk = teamLoaded && working.length > 0 && notStarted.length === 0 && idle.length === 0;

  // ٢) الجروبات: كل متابعة ليها مسئول، وكل طلب واقف ليه سبب.
  const groupsMetric =
    rt === undefined
      ? null
      : !rt
        ? LOAD_FAILED
        : rt.needsCustomer || rt.stuckRequests
          ? [
              rt.needsCustomer ? `${n(rt.needsCustomer)} متابعة من غير مسئول` : '',
              rt.stuckRequests ? `${n(rt.stuckRequests)} طلب واقف` : '',
            ]
              .filter(Boolean)
              .join(' · ')
          : 'كله ليه مسئول';

  // ٣) العينة: عينة الجودة بتاعة آخر يوم.
  const reviewMetric =
    q === undefined
      ? null
      : !q
        ? LOAD_FAILED
        : q.samples
          ? `اتراجع ${n(q.samples - q.pending)} من ${n(q.samples)}`
          : 'مفيش عينة النهارده';

  return [
    ...(on === null || (on ?? 0) > 0
      ? [
          {
            key: 'owner_notes',
            slot: 'open' as const,
            title: 'ملاحظات صاحب الصيدلية',
            todo: 'اقريها وعلّمي «شفتها».',
            link: '/customer-service-tasks?tab=board',
            metric: on === null ? LOAD_FAILED : `${n(on ?? 0)} ملاحظة جديدة`,
            auto: false,
            urgent: true,
          },
        ]
      : []),
    {
      key: 'team',
      slot: 'open',
      title: 'الفريق شغال',
      todo: 'لو حد مانزّلش الشيت أو ماعملش حاجة، كلّميه.',
      link: '/customer-service-tasks?tab=board',
      metric: teamParts.join('\n'),
      auto: teamOk,
      urgent: !teamLoaded || notStarted.length > 0 || idle.length > 0,
    },
    {
      key: 'groups',
      slot: 'open',
      title: 'وجّهي الجروبات',
      todo: 'كل رسالة من الدكاترة تروح لحد، وكل طلب واقف يتعرف سببه.',
      link: '/customer-service-tasks?tab=route',
      metric: groupsMetric,
      auto: !!rt && rt.needsCustomer === 0 && rt.stuckRequests === 0,
      urgent: !!rt && rt.needsCustomer > 0,
    },
    {
      key: 'review',
      slot: 'open',
      title: 'راجعي العينة',
      todo: '٥ متابعات من كل فرع، البرنامج بيختارهم. قيّمي كل واحدة.',
      link: '/customer-service-tasks?tab=quality',
      metric: reviewMetric,
      auto: !!q && q.pending === 0,
      urgent: q === null,
    },
    // بيظهروا بس لما يبقى فيه حاجة.
    ...(live.cameraLoaded && live.cameraPending > 0
      ? [
          {
            key: 'camera_reviews',
            slot: 'open' as const,
            title: 'فواتير الكاميرا',
            todo: 'الأقدم الأول، قبل ما الكاميرا تمسحها.',
            link: '/weekly-reviews',
            metric: `${n(live.cameraPending)} فاتورة مستنية${live.cameraExpiringToday ? ` · ${n(live.cameraExpiringToday)} آخر يوم ليها النهارده` : ''}`,
            auto: false,
            urgent: live.cameraExpiringToday > 0,
          },
        ]
      : []),
    ...(live.myTasks && live.myTasks.tasks > live.myTasks.done
      ? [
          {
            key: 'my_calls',
            slot: 'open' as const,
            title: 'مكالماتك',
            todo: 'أهم العملاء والحضانة.',
            link: '/customer-service-tasks?tab=mine',
            metric: `اتعمل ${n(live.myTasks.done)} من ${n(live.myTasks.tasks)}`,
            auto: false,
            urgent: false,
          },
        ]
      : []),
  ];
}

export type LeadTick = {
  staff_account_id: string;
  name: string | null;
  item_key: string;
  done_at: string;
  note: string | null;
};
export type LeadTicks = { day: string; me: string; rows: LeadTick[] };

export async function loadLeadTicks(day: string): Promise<LeadTicks> {
  const { data, error } = await supabase.rpc('dawaa_cs_lead_checklist_v1', { p_day: day });
  if (error) throw new Error(error.message);
  return data as LeadTicks;
}

export async function markLeadItem(
  itemKey: string,
  done: boolean,
  note: string | null
): Promise<void> {
  const { error } = await supabase.rpc('dawaa_cs_lead_checklist_mark_v1', {
    p_item_key: itemKey,
    p_done: done,
    p_note: note,
  });
  if (error) throw new Error(error.message);
}
