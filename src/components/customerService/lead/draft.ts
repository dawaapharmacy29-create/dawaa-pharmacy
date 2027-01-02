import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  chatScore,
  complaintLate,
  countAr,
  GROUP_HOURS,
  lateAwareRate,
} from '@/lib/customerServiceTasks/leadPlan';
import { invoiceReviewScore } from '@/lib/evaluationLab/reviewSamples';
import type {
  BranchTeam,
  CameraSale,
  Chat,
  Complaint,
  DoctorCodes,
  FreshCustomer,
  GroupMessage,
  LeadActions,
  LeadRequest,
  LeadState,
  MovedVip,
  Opinion,
  QualityItem,
  TeamFiles,
  Vip,
  VipMove,
} from './model';

/** الأرقام الخام اللي الصفحات بتتحسب منها. */
export type LeadRaw = {
  elapsed: number;
  periodLabel: string;
  early?: boolean;
  /** أيام الشغل على الصفحات في الشهر؛ المطلوب بيتحسب منها. */
  workDays: number;
  branchDay: boolean;
  firstMonth: boolean;
  files: TeamFiles[];
  coders: DoctorCodes[];
  moves: MovedVip[];
  fresh: FreshCustomer[];
  freshCounts: { due: number; back: number; smallDue: number; smallBack: number };
  moveCounts: Record<VipMove, number>;
  complaints: Complaint[];
  opinions: Opinion[];
  requests: LeadRequest[];
  looseRequests?: LeadState['looseRequests'];
  vips: Vip[];
  groups: GroupMessage[];
  quality: QualityItem[];
  team: BranchTeam[];
  chats: Chat[];
  sales: CameraSale[];
  choices: CameraSale[];
  c: {
    fixed: number;
    closed: number;
    opinions: number;
    answered: number;
    asked: number;
    sold: number;
    chats: number;
    chatsToday: number;
    contacted: number;
    replied: number;
    vipToday: number;
    freshToday: number;
    repliedToday: number;
    won: number;
    wonToday: number;
    opinionsToday: number;
    cameraToday: number;
    bought: number;
    program: number;
    picked: number;
    groupOk: number;
    groupAll: number;
  };
  seq: number;
};

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const ar = (x: number) => x.toLocaleString('ar-EG');
/** اللي لسه ناقص من شغل صاحب الفرع النهارده. */
export const missing = (f: TeamFiles) =>
  [
    !f.followups.ok && 'ملف المتابعات',
    !f.requests.ok && 'ملف الطلبات',
    !sheetOk(f) && (f.total ? `الشيت (${ar(f.done)} من ${ar(f.total)})` : 'الشيت'),
    !f.chats.ok && 'المحادثات',
  ].filter((x): x is string => !!x);
export const sheetOk = (f: TeamFiles) => f.total > 0 && f.done >= f.total * 0.85;
/** المطلوب في كل يوم شغل. الشهر = ده × أيام الشغل. */
export const DAILY = { chats: 5, vip: 5, fresh: 2, replied: 2, opinions: 1 };
/** بيعات الكاميرا في شهر كامل (٢٢ يوم شغل): نصهم اختيار البرنامج ونصهم اختيارها. */
const CAMERA_HALF = 52 / 22;
/** أقل حاجة من المحادثات والكاميرا عشان المكافآت تشتغل. */
const FLOOR = 0.85;

export function leadView(r: LeadRaw): LeadState {
  const c = r.c,
    elapsed = r.elapsed;
  const open = r.complaints.filter((x) => !x.closed),
    req = r.requests.filter((x) => !x.answer);
  const groups = r.groups.filter((g) => !g.action).length,
    quality = r.quality.filter((q) => !q.result).length;
  const done = r.team.reduce((a, b) => a + b.done, 0),
    total = r.team.reduce((a, b) => a + b.total, 0);
  const sales = r.sales.filter((x) => x.score === null).length,
    chats = r.chats.filter((x) => x.score === null).length;
  const lateC = open.filter((x) => !x.old && complaintLate(x)).length,
    lateR = req.filter((x) => !x.old && x.ageHours >= 72).length;
  const goal = {
    chats: DAILY.chats * r.workDays,
    vip: DAILY.vip * r.workDays,
    replied: DAILY.replied * r.workDays,
    // واحد كل ليلة شغل. أول شهر ١٤: آخر مكالماته نتيجتها بتبان بعده
    won: r.firstMonth ? 14 : r.workDays,
    opinions: DAILY.opinions * r.workDays,
    camera: Math.round(CAMERA_HALF * r.workDays),
  };
  const noCode = r.coders.filter((x) => x.noCode > 0 && !x.talked).length;
  const cr = lateAwareRate(c.fixed, c.closed, lateC),
    rr = lateAwareRate(c.answered, c.asked, lateR);
  const note = (x: number) => (x ? `منهم ${ar(x)} متأخر لسه مفتوح` : undefined);
  const cnt = (x: number, w: [string, string, string, string]) =>
    x === 0 ? '' : x <= 2 ? (x === 1 ? w[0] : w[1]) : countAr(x, w);
  const join = (...p: string[]) => p.filter(Boolean).join(' · ');
  return {
    last: null,
    elapsed,
    periodLabel: r.periodLabel,
    early: !!r.early,
    branchDay: r.branchDay,
    daily: {
      ...DAILY,
      camera: Math.max(1, Math.round((goal.camera * 2) / Math.max(1, r.workDays))),
    },
    todayDone: {
      chats: c.chatsToday,
      vip: c.vipToday,
      fresh: c.freshToday,
      replied: c.repliedToday,
      won: c.wonToday,
      camera: c.cameraToday,
      opinions: c.opinionsToday,
    },
    files: r.files,
    coders: r.coders,
    moves: r.moves,
    fresh: r.fresh,
    freshCounts: r.freshCounts,
    moveCounts: r.moveCounts,
    looseRequests: r.looseRequests ?? [],
    tasks: [
      {
        key: 'complaints',
        title: 'الشكاوى والآراء',
        amount: 300,
        parts: [
          { label: 'شكاوى اتحلت في ميعادها', kind: 'rate', ...cr, target: 100, note: note(lateC) },
          { label: 'آراء', kind: 'count', done: c.opinions, target: goal.opinions },
        ],
      },
      {
        key: 'team',
        title: 'الفريق والجروب',
        amount: 300,
        parts: [
          { label: 'الفريق خلّص', kind: 'rate', done, of: total, target: 85 },
          {
            label: 'رسايل الجروب في ميعادها',
            kind: 'rate',
            done: c.groupOk,
            of: c.groupAll,
            target: 100,
          },
        ],
      },
      {
        key: 'requests',
        title: 'طلبات العملاء',
        amount: 300,
        parts: [
          { label: 'اترد في ٣ أيام على', kind: 'rate', ...rr, target: 60, note: note(lateR) },
        ],
      },
      {
        key: 'conversations',
        title: 'تقييم المحادثات',
        amount: 700,
        parts: [{ label: 'محادثات', kind: 'count', done: c.chats, target: goal.chats }],
      },
      {
        key: 'vip',
        title: 'العملاء: VIP والجداد',
        amount: 700,
        parts: [
          { label: 'ردّوا عليكي', kind: 'count', done: c.replied, target: goal.replied },
          { label: 'VIP رجعوا اشتروا', kind: 'count', done: c.won, target: goal.won },
          {
            label: 'جداد اشتروا تاني',
            kind: 'rate',
            done: r.freshCounts.back,
            of: r.freshCounts.due,
            target: 30,
          },
        ],
      },
      {
        key: 'camera',
        title: 'الكاميرات',
        amount: 700,
        parts: [
          { label: 'اختيار البرنامج', kind: 'count', done: c.program, target: goal.camera },
          { label: 'اختيارك', kind: 'count', done: c.picked, target: goal.camera },
        ],
      },
      {
        key: 'points',
        title: 'نقاط العملاء',
        amount: 0,
        parts: [],
        paused: 'هتبدأ بعد مراجعة الأرصدة',
      },
    ],
    today: {
      complaints: join(
        cnt(open.length, ['شكوى مفتوحة', 'شكوتين مفتوحين', 'شكاوى مفتوحة', 'شكوى مفتوحة']),
        c.opinionsToday < DAILY.opinions ? 'سجّلي رأي عميل واحد' : ''
      ),
      team: join(
        r.files.some((f) => missing(f).length) ? 'كمّلي الناقص من الفريق' : '',
        cnt(noCode, [
          'دكتور محتاج تكلميه',
          'دكتورين محتاجين تكلميهم',
          'دكاترة محتاجين تكلميهم',
          'دكتور محتاج تكلميه',
        ]),
        cnt(groups, ['رسالة جروب', 'رسالتين جروب', 'رسايل جروب', 'رسالة جروب']),
        cnt(quality, [
          'متابعة في العينة',
          'متابعتين في العينة',
          'متابعات في العينة',
          'متابعة في العينة',
        ])
      ),
      requests: join(
        cnt(req.length, ['طلب مستني', 'طلبين مستنيين', 'طلبات مستنية', 'طلب مستني']),
        cnt(req.filter((x) => x.ageHours >= 48).length, [
          'واحد مستعجل',
          'اتنين مستعجلين',
          'مستعجلين',
          'مستعجل',
        ])
      ),
      conversations:
        chats && c.chatsToday < DAILY.chats
          ? `قيّمتي ${ar(c.chatsToday)} من ${ar(DAILY.chats)}`
          : '',
      vip: join(
        c.vipToday < DAILY.vip ? `VIP: كلمتي ${ar(c.vipToday)} من ${ar(DAILY.vip)}` : '',
        c.freshToday < DAILY.fresh && r.fresh.some((x) => x.state === 'todo')
          ? `جداد: ${ar(c.freshToday)} من ${ar(DAILY.fresh)}`
          : ''
      ),
      camera: cnt(sales, ['بيعة مستنية', 'بيعتين مستنيين', 'بيعات مستنية', 'بيعة مستنية']),
    },
    // الزيادة على النتيجة مش على عدد المكالمات: أعلى مكافأة عند ١٥٠٪ من المطلوب
    bonuses: [
      {
        key: 'vip',
        title: 'VIP رجعوا اشتروا',
        value: pct(c.won, goal.won * (elapsed || 1)),
        steps: [
          { at: 125, money: 150 },
          { at: 150, money: 400 },
        ],
      },
      {
        key: 'fresh',
        title: 'جداد اشتروا تاني',
        value: pct(r.freshCounts.back, r.freshCounts.due * 0.3),
        steps: [
          { at: 125, money: 125 },
          { at: 150, money: 300 },
        ],
      },
      {
        key: 'sold',
        title: 'طلبات اتباعت فعلًا',
        // المطلوب ٤٠٪ من الطلبات تتباع
        value: pct(c.sold, rr.of * 0.4),
        steps: [
          { at: 125, money: 125 },
          { at: 150, money: 300 },
        ],
      },
    ],
    conversations: {
      done: c.chats,
      target: goal.chats,
      floor: Math.round(goal.chats * FLOOR),
      today: c.chatsToday,
    },
    camera: {
      done: c.program + c.picked,
      target: goal.camera * 2,
      floor: Math.round(goal.camera * 2 * FLOOR),
    },
    complaints: r.complaints,
    opinions: r.opinions,
    opinionsTarget: goal.opinions,
    opinionsDone: c.opinions,
    requests: r.requests,
    vips: r.vips,
    vipToday: c.vipToday,
    groups: r.groups,
    quality: r.quality,
    team: r.team,
    chats: r.chats,
    cameraSales: r.sales,
    cameraChoices: r.choices,
  };
}

/** كل التسجيل هنا في الذاكرة بس: التجربة والمعاينة، من غير أي حفظ. */
export function useLeadDraft(initial: () => LeadRaw, text: { missing: string; contact: string }) {
  const [r, setR] = useState<{ now: LeadRaw; before: LeadRaw | null; msg: string | null }>(() => ({
    now: initial(),
    before: null,
    msg: null,
  }));
  const act = useMemo<LeadActions>(() => {
    const up = (fn: (d: LeadRaw) => void, msg: string) => {
      setR((old) => {
        const d = structuredClone(old.now);
        d.seq += 1;
        fn(d);
        return { now: d, before: old.now, msg };
      });
      return null;
    };
    const start = initial();
    const who = (code: string) =>
      start.vips.find((v) => v.code === code) ??
      start.moves.find((v) => v.code === code) ??
      start.fresh.find((v) => v.code === code) ??
      start.requests.find((v) => v.code === code);
    const NO = text.missing;
    const finish = (d: LeadRaw, x: LeadRequest) => {
      d.c.asked += 1;
      if (x.ageHours < 72) d.c.answered += 1;
    };
    return {
      undo() {
        setR((old) => ({ now: old.before ?? old.now, before: null, msg: null }));
        toast.success('رجعنا خطوة');
        return null;
      },
      contact(kind, phone) {
        toast.info(`${text.contact} ${kind === 'call' ? 'اتصال' : 'واتساب'} على ${phone}`);
      },
      linkComplaint(id, code) {
        const v = who(code);
        if (!v) return NO;
        return up((d) => {
          Object.assign(d.complaints.find((c) => c.id === id)!, {
            code,
            name: v.name,
            phone: v.phone,
          });
        }, `اتربطت بـ ${v.name}`);
      },
      replyComplaint(id, text) {
        return up((d) => {
          const c = d.complaints.find((x) => x.id === id)!;
          c.replyLate = c.ageHours >= 24;
          c.reply = text;
        }, 'اتسجل الرد');
      },
      closeComplaint(id, fix, happy) {
        return up(
          (d) => {
            const c = d.complaints.find((x) => x.id === id)!;
            if (!happy) {
              c.fix = fix;
              if (c.reply === null) {
                c.replyLate = c.ageHours >= 24;
                c.reply = fix;
              }
              return;
            }
            const onTime = !complaintLate(c);
            c.closed = true;
            c.fix = fix;
            d.c.closed += 1;
            if (onTime) d.c.fixed += 1;
          },
          happy ? 'الشكوى اتقفلت' : 'اتسجلت، ولسه مفتوحة'
        );
      },
      addOpinion(code, kind, body) {
        const v = who(code);
        if (!v) return NO;
        return up(
          (d) => {
            d.opinions.unshift({
              id: `o${d.seq}`,
              name: v.name,
              kind,
              body,
              code,
              branch: v.branch,
              day: 'النهارده',
              result: kind === 'شكوى' ? 'لسه مفتوحة' : null,
            });
            if (kind !== 'شكوى') {
              d.c.opinions += 1;
              d.c.opinionsToday += 1;
            } else
              d.complaints.push({
                id: `n${d.seq}`,
                branch: v.branch,
                code,
                name: v.name,
                phone: v.phone,
                body,
                ageHours: 0,
                reply: null,
                fix: null,
                closed: false,
              });
          },
          kind === 'شكوى' ? 'اتسجلت ونزلت في الشكاوى' : 'الرأي اتسجل'
        );
      },
      answerRequest(id, answer, note) {
        return up((d) => {
          const x = d.requests.find((q) => q.id === id)!;
          x.answer = answer;
          x.note = note;
          finish(d, x);
        }, 'اتسجل الرد');
      },
      remindRequest(id) {
        return up((d) => {
          d.requests.find((q) => q.id === id)!.reminded = true;
        }, 'الفريق هيلاقي التذكير في شيت بكرة');
      },
      linkRequest(id, code) {
        const v = who(code);
        if (!v) return NO;
        return up((d) => {
          Object.assign(d.requests.find((q) => q.id === id)!, { code, name: v.name });
        }, `الطلب اتربط بـ ${v.name}`);
      },
      talkedDoctor(id) {
        return up((d) => {
          d.coders.filter((x) => x.id === id).forEach((x) => (x.talked = 'النهارده'));
        }, 'اتسجل إنك كلمتي الدكتور');
      },
      logVip(id, reach, outcome, note, next) {
        return up((d) => {
          // نفس العميل ممكن يبقى في القايمة وفي «زادوا وقلّوا»
          const moved = d.moves.find((x) => x.id === id);
          const newer = d.fresh.find((x) => x.id === id);
          const v = newer ?? d.vips.find((x) => x.id === id) ?? moved!;
          const before = v.state;
          const fresh = before === 'todo' || before === 'retry';
          if (fresh && reach !== 'no_answer') {
            d.c.contacted += 1;
            if (newer) d.c.freshToday += 1;
            else d.c.vipToday += 1;
          }
          if (reach === 'answered' && (fresh || before === 'waiting')) {
            d.c.replied += 1;
            d.c.repliedToday += 1;
          }
          if (before !== 'bought')
            v.state =
              reach === 'answered'
                ? 'answered'
                : before === 'answered'
                  ? before
                  : fresh && reach === 'no_answer'
                    ? 'retry'
                    : 'waiting';
          v.next = next;
          v.history.unshift({
            when: 'النهارده',
            text: [
              reach === 'answered' ? 'اتكلمنا' : reach === 'whatsapp' ? 'واتساب اتبعت' : 'مفيش رد',
              outcome,
              note,
            ]
              .filter(Boolean)
              .join(' · '),
          });
          if (moved && moved !== v)
            Object.assign(moved, { state: v.state, next: v.next, history: v.history });
          if (outcome === 'عنده مشكلة')
            d.complaints.push({
              id: `n${d.seq}`,
              branch: v.branch,
              code: v.code,
              name: v.name,
              phone: v.phone,
              body: note,
              ageHours: 0,
              reply: null,
              fix: null,
              closed: false,
            });
          if (outcome === 'عايز صنف')
            d.requests.push({
              id: `n${d.seq}`,
              branch: v.branch,
              code: v.code,
              name: v.name,
              phone: v.phone,
              items: note,
              doctor: 'مسئولة خدمة العملاء',
              ageHours: 0,
              team: null,
              reminded: false,
              answer: null,
              note: '',
            });
        }, 'اتسجلت');
      },
      routeGroup(id, action, code) {
        return up((d) => {
          const g = d.groups.find((x) => x.id === id)!;
          g.action = action;
          g.code = code ?? g.code;
          if (action !== 'مش محتاجة' && g.ageHours < GROUP_HOURS) {
            d.c.groupAll += 1;
            d.c.groupOk += 1;
          }
        }, `الرسالة: ${action}`);
      },
      rateQuality(id, result, note) {
        return up((d) => {
          Object.assign(d.quality.find((q) => q.id === id)!, { result, note });
        }, 'اتحفظ');
      },
      remindTeam(branch) {
        return up((d) => {
          d.team.find((b) => b.branch === branch)!.reminded = true;
        }, 'اتسجل التذكير');
      },
      rateChat(id, rates) {
        const { score } = chatScore(rates, rates[1]);
        return up((d) => {
          d.chats.find((x) => x.id === id)!.score = score;
          d.c.chats += 1;
          d.c.chatsToday += 1;
        }, 'التقييم اتحفظ');
      },
      skipChat(id) {
        return up((d) => {
          const i = d.chats.findIndex((x) => x.id === id);
          const [x] = d.chats.splice(i, 1);
          if (d.chats.filter((y) => y.score === null).length < 1) d.chats.push(x);
        }, 'اتبدلت');
      },
      rateCamera(id, criteria, note) {
        const score = invoiceReviewScore(criteria) ?? 0;
        return up((d) => {
          const x = d.sales.find((y) => y.id === id)!;
          x.score = score;
          x.note = note;
          d.c.cameraToday += 1;
          if (x.origin === 'program') d.c.program += 1;
          else d.c.picked += 1;
        }, 'المراجعة اتحفظت');
      },
      swapCamera(id) {
        return up((d) => {
          const x = d.sales.find((y) => y.id === id)!;
          Object.assign(x, {
            id: `w${d.seq}`,
            when: 'النهارده 10:10 ص',
            net: x.net + 60,
            left: 'باقي 4 أيام',
          });
        }, 'جت بيعة تانية لنفس الدكتور');
      },
      pickCamera(id) {
        return up((d) => {
          const i = d.choices.findIndex((y) => y.id === id);
          d.sales.push(...d.choices.splice(i, 1));
        }, 'اتضافت، راجعيها');
      },
    };
  }, [initial, text]);
  return {
    state: useMemo(() => ({ ...leadView(r.now), last: r.msg }), [r]),
    act,
    reset: () => {
      setR({ now: initial(), before: null, msg: null });
      toast.success('رجعنا من الأول');
    },
  };
}
