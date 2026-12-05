import { supabase } from '@/supabaseClient';
import type { Overview, TaskMember } from './api';

// التشيك ليست اليومية لمسئولة خدمة العملاء (د علياء، صاحب الصيدلية 2026-12-03): توزيع ومتابعة مهام الفريق،
// متابعة المحادثات، ومراجعة فواتير المبيعات على الكاميرا. مفيهاش مشتريات.
// البند بيتعلّم لوحده لما البيانات تقول إنه خلص، وإلا هي بتعلّمه بإيدها، والعلامات بتتحفظ في cs_lead_checklist_v1
// عشان المدير العام يشوف مين خلّص إيه.

export type LeadSlot = 'open' | 'quality' | 'close';
export const LEAD_SLOTS: Array<{ key: LeadSlot; title: string; hint: string }> = [
  { key: 'open', title: 'أول اليوم: التوزيع', hint: 'الفريق يبدأ وكل حاجة ليها مسئول' },
  { key: 'quality', title: 'وسط اليوم: الجودة', hint: 'الكاميرا والمحادثات والشكاوى' },
  { key: 'close', title: 'آخر اليوم: القفل', hint: 'الشيتات اترفعت والمعلّق ليه قرار' },
];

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
  const started = working.filter((m) => (byId.get(m.staff_account_id)?.tasks ?? 0) > 0);
  const tasks = working.reduce((s, m) => s + (byId.get(m.staff_account_id)?.tasks ?? 0), 0);
  const done = working.reduce((s, m) => s + (byId.get(m.staff_account_id)?.done ?? 0), 0);
  const complaints = live.overview?.complaints.filter((c) => c.queue_date === today).length ?? 0;
  const exportsToday = (live.overview?.chat_exports ?? [])
    .filter((e) => e.day === today)
    .reduce((s, e) => s + e.n, 0);
  const pct = tasks ? Math.round((done / tasks) * 100) : 0;
  const teamLoaded = live.overview != null;
  const q = live.quality;
  const shortDay = (d: string) => d.slice(5).split('-').reverse().join('/');
  // Each branch with tasks that day: how many were done. A branch where nothing was done is the red flag.
  const branchSheets = q
    ? [...new Set(q.sheets.map((r) => r.branch))].map((b) => {
        const rows = q.sheets.filter((r) => r.branch === b);
        return {
          branch: b,
          tasks: rows.reduce((s, r) => s + r.tasks, 0),
          done: rows.reduce((s, r) => s + r.done, 0),
          idle: rows.filter((r) => r.tasks > 0 && r.done === 0).map((r) => r.staff_name ?? '—'),
        };
      })
    : [];
  const idle = branchSheets.flatMap((b) => b.idle);
  const rt = live.routing;

  const on = live.ownerNotes;

  return [
    ...(on === undefined
      ? []
      : [
          {
            key: 'owner_notes',
            slot: 'open' as const,
            title: 'ملاحظات صاحب الصيدلية',
            todo: 'اقري ملاحظاته الأول وعلّمي «شفتها»، ولما تتعمل علّمي «اتعملت» واكتبي عملتي إيه.',
            link: '/customer-service-tasks?tab=board',
            metric: on === null ? LOAD_FAILED : on ? `${n(on)} ملاحظة لسه ماتشافتش` : 'مفيش ملاحظات جديدة',
            auto: on === 0,
            urgent: !!on,
          },
        ]),
    {
      key: 'team_sheets',
      slot: 'open',
      title: 'الفريق نزّل شيت النهارده',
      todo: 'كل واحدة شغالة لازم يبقى عندها مهام النهارده. لو حد مانزّلش، كلّميه.',
      link: '/customer-service-tasks?tab=team',
      metric: teamLoaded
        ? `${n(started.length)} من ${n(working.length)} نزّلوا · ${n(tasks)} مهمة`
        : LOAD_FAILED,
      auto: teamLoaded && working.length > 0 && started.length === working.length,
      urgent: !teamLoaded || (working.length > 0 && started.length < working.length),
    },
    ...(q === undefined
      ? []
      : [
          {
            key: 'yesterday_sheets',
            slot: 'open' as const,
            title: 'الفريق خلّص ورفع شيت آخر يوم',
            todo: 'كل واحدة رفعت شيتها بالنتايج. اللي مارفعتش أو ماخلصتش، اسأليها ليه، والمتابعات اللي فاتت تتوزع النهارده.',
            link: '/customer-service-tasks?tab=quality',
            metric: !q
              ? LOAD_FAILED
              : branchSheets.length
                ? `${shortDay(q.day)}: ${branchSheets
                    .map((b) => `${b.branch.replace('فرع ', '')} ${n(b.done)} من ${n(b.tasks)}`)
                    .join(' · ')}${idle.length ? ` · مارفعتش: ${idle.join('، ')}` : ''}`
                : 'مفيش شيتات',
            auto: !!q && branchSheets.length > 0 && branchSheets.every((b) => b.done >= b.tasks),
            urgent: !q || idle.length > 0,
          },
        ]),
    {
      key: 'leave_cover',
      slot: 'open',
      title: 'مهام اللي في إجازة اتوزعت',
      todo: 'اللي في إجازة اتعلّمت في «الفريق والمتابعة» عشان مهامها تروح لغيرها.',
      link: '/customer-service-tasks?tab=team',
      metric: onLeave.length
        ? `في إجازة: ${onLeave.map((m) => m.name).join('، ')}`
        : 'مفيش حد في إجازة',
      auto: onLeave.length === 0,
      urgent: false,
    },
    {
      key: 'late_followups',
      slot: 'open',
      title: 'المتابعات المتأخرة من امبارح',
      todo: 'اللي ماتردش عليه امبارح يتوزع النهارده أو يتصعّد، ومايفضلش من غير مسئول.',
      link: '/customer-service-tasks?tab=team',
      metric: null,
      auto: false,
      urgent: false,
    },
    {
      key: 'groups',
      slot: 'open',
      title: 'توجيه متابعات الجروب',
      todo: 'كل متابعة كتبها دكتور في الجروب تروح لحد: لهاجر أو لهبه أو ليكي، أو تتشال بسبب. اللي من غير عميل اختاري عميلها.',
      link: '/customer-service-tasks?tab=route',
      metric:
        rt === undefined
          ? null
          : !rt
            ? LOAD_FAILED
            : rt.needsCustomer
              ? `${n(rt.needsCustomer)} متابعة من غير عميل ومش في أي شيت`
              : 'كل المتابعات ليها مسئول',
      auto: !!rt && rt.needsCustomer === 0,
      urgent: !!rt && rt.needsCustomer > 0,
    },
    {
      key: 'customer_requests',
      slot: 'open',
      title: 'طلبات العملاء: لسه ليه؟',
      todo: 'الطلب اللي العميل مااشتراش بعد ٣ أيام بيدخل الشيت يتسأل. شوفي اللي لسه ومفيش سبب، واتأكدي إنه هيتسأل.',
      link: '/customer-service-tasks?tab=route',
      metric:
        rt === undefined
          ? null
          : !rt
            ? LOAD_FAILED
            : rt.stuckRequests
              ? `${n(rt.stuckRequests)} طلب لسه ومفيش سبب`
              : 'مفيش طلبات متعلقة',
      auto: !!rt && rt.stuckRequests === 0,
      urgent: false,
    },
    ...(live.myTasks && live.myTasks.tasks > 0
      ? [
          {
            key: 'my_calls',
            slot: 'quality' as const,
            title: 'مكالماتك مع العملاء المهمين',
            todo: 'أهم عملاء الفرع اللي بدأوا يقلّوا أو بطّلوا، والشكاوى اللي اتأجلت. اسمعي السبب واكتبيه في الشيت.',
            link: '/customer-service-tasks',
            metric: `اتعمل ${n(live.myTasks.done)} من ${n(live.myTasks.tasks)}`,
            auto: live.myTasks.done >= live.myTasks.tasks,
            urgent: false,
          },
        ]
      : []),
    {
      key: 'camera_reviews',
      slot: 'quality',
      title: 'مراجعة المبيعات على الكاميرا',
      todo: 'راجعي الفواتير المسحوبة، الأقدم الأول، قبل ما الكاميرا تمسحها بعد ٥ أيام.',
      link: '/weekly-reviews',
      metric: !live.cameraLoaded
        ? LOAD_FAILED
        : live.cameraPending
          ? `${n(live.cameraPending)} فاتورة مستنية${live.cameraExpiringToday ? ` · ${n(live.cameraExpiringToday)} آخر يوم ليها النهارده` : ''}`
          : 'مفيش فواتير مستنية',
      auto: live.cameraLoaded && live.cameraPending === 0,
      urgent: !live.cameraLoaded || live.cameraExpiringToday > 0,
    },
    ...(q === undefined
      ? []
      : [
          {
            key: 'quality_sample',
            slot: 'quality' as const,
            title: 'مراجعة جودة عينة الفريق',
            todo: '١٠ متابعات من كل فرع من شغل آخر يوم، البرنامج بيختارهم. قيّمي كل واحدة واكتبي كان ممكن تبقى أحسن إزاي.',
            link: '/customer-service-tasks?tab=quality',
            metric: !q
              ? LOAD_FAILED
              : q.samples
                ? `اتراجع ${n(q.samples - q.pending)} من ${n(q.samples)}`
                : 'مفيش عينة النهارده',
            auto: !!q && q.pending === 0,
            urgent: !q,
          },
        ]),
    {
      key: 'chat_sample',
      slot: 'quality',
      title: 'متابعة المحادثات',
      todo: 'الفريق بيصدّر المحادثات وبتوصل للتطبيق، وعينة المحادثات اتراجعت.',
      link: '/customer-service-tasks?tab=conversations',
      metric: teamLoaded
        ? `${n(exportsToday)} محادثة اتصدّرت النهارده${live.conversationsToReview ? ` · ${n(live.conversationsToReview)} عينة مستنية` : ''}`
        : LOAD_FAILED,
      auto: false,
      urgent: false,
    },
    {
      key: 'complaints',
      slot: 'quality',
      title: 'الشكاوى',
      todo: 'كل عميل اشتكى النهارده تكلّميه بنفسك أو توصّليه للي يحل المشكلة.',
      link: '/customer-service-tasks?tab=team',
      metric: teamLoaded ? `${n(complaints)} شكوى النهارده` : LOAD_FAILED,
      auto: teamLoaded && complaints === 0,
      urgent: !teamLoaded || complaints > 0,
    },
    {
      key: 'sheets_closed',
      slot: 'close',
      title: 'الفريق رفع الشيت',
      todo: 'كل واحدة رفعت شيتها آخر اليوم، واللي ماخلصش يتعرف ليه.',
      link: '/customer-service-tasks?tab=team',
      metric: !teamLoaded
        ? LOAD_FAILED
        : tasks
          ? `اتعمل ${n(done)} من ${n(tasks)} (${n(pct)}٪)`
          : null,
      auto: tasks > 0 && done >= tasks,
      urgent: false,
    },
    {
      key: 'manager_cases',
      slot: 'close',
      title: 'الحالات اللي محتاجة قرار',
      todo: 'أي حالة معلّقة: تاخدي فيها قرار أو تصعّديها للمدير العام النهارده.',
      link: '/customer-service-tasks?tab=team',
      metric: null,
      auto: false,
      urgent: false,
    },
    {
      key: 'day_summary',
      slot: 'close',
      title: 'ملخص اليوم للمدير العام',
      todo: 'سطرين: إيه اللي اتعمل، وإيه المشكلة، وإيه محتاج قرار منه.',
      link: '/customer-service-tasks?tab=lead',
      metric: null,
      auto: false,
      urgent: false,
      needsNote: true,
    },
  ];
}

/** The reminder of the day of the week (Cairo calendar): camera samples are drawn on Wednesday and Saturday. */
export function weeklyReminder(today: string): string | null {
  const dow = new Date(`${today}T00:00:00Z`).getUTCDay();
  if (dow === 3)
    return 'النهارده الأربع: اتسحبت فواتير كاميرا جديدة (من السبت للتلات). راجعيها قبل ما تتمسح.';
  if (dow === 6)
    return 'النهارده السبت: فواتير كاميرا جديدة (من الأربع للجمعة) وعينة محادثات الأسبوع، وراجعي تقرير خدمة العملاء والمسابقة.';
  return null;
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
