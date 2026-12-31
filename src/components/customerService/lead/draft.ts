import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  chatScore,
  complaintLate,
  countAr,
  lateAwareRate,
  scoreTask,
} from '@/lib/customerServiceTasks/leadPlan';
import { invoiceReviewScore } from '@/lib/evaluationLab/reviewSamples';
import type {
  BranchTeam,
  CameraSale,
  Chat,
  Complaint,
  GroupMessage,
  LeadActions,
  LeadRequest,
  LeadState,
  Opinion,
  QualityItem,
  Vip,
} from './model';

/** الأرقام الخام اللي الصفحات بتتحسب منها. */
export type LeadRaw = {
  elapsed: number;
  periodLabel: string;
  early?: boolean;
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
const say = (parts: Array<[number, string]>) =>
  parts
    .filter(([x]) => x > 0)
    .map(([x, t]) => `${ar(x)} ${t}`)
    .join(' · ');

export function leadView(r: LeadRaw): LeadState {
  const s = base(r);
  const all = Math.floor(
    Math.min(...s.tasks.filter((t) => !t.paused).map((t) => scoreTask(t, s.elapsed).share)) * 100
  );
  s.bonuses.push({
    key: 'all',
    title: 'أقل مهمة وصلت (كله ١٠٠٪)',
    value: all,
    steps: [{ at: 100, money: 150 }],
  });
  return s;
}
function base(r: LeadRaw): LeadState {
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
  const lateC = open.filter(complaintLate).length,
    lateR = req.filter((x) => x.ageHours >= 72).length;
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
    looseRequests: r.looseRequests ?? [],
    tasks: [
      {
        key: 'complaints',
        title: 'الشكاوى والآراء',
        amount: 250,
        parts: [
          { label: 'شكاوى اتحلت في ميعادها', kind: 'rate', ...cr, target: 100, note: note(lateC) },
          { label: 'آراء', kind: 'count', done: c.opinions, target: 20 },
        ],
      },
      {
        key: 'team',
        title: 'الفريق والجروب',
        amount: 600,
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
        amount: 500,
        parts: [{ label: 'محادثات', kind: 'count', done: c.chats, target: 126 }],
      },
      {
        key: 'vip',
        title: 'عملاء VIP',
        amount: 650,
        parts: [
          { label: 'اتكلموا', kind: 'count', done: c.contacted, target: 120 },
          { label: 'ردّوا', kind: 'count', done: c.replied, target: 50 },
        ],
      },
      {
        key: 'camera',
        title: 'الكاميرات',
        amount: 700,
        parts: [
          { label: 'اختيار البرنامج', kind: 'count', done: c.program, target: 52 },
          { label: 'اختيارك', kind: 'count', done: c.picked, target: 52 },
        ],
      },
      {
        key: 'points',
        title: 'نقاط العملاء',
        amount: 0,
        parts: [],
        paused: 'هتبدأ بعد مراجعة الأرصدة، ومبلغها على VIP مؤقتًا',
      },
    ],
    today: {
      complaints: join(
        cnt(open.length, ['شكوى مفتوحة', 'شكوتين مفتوحين', 'شكاوى مفتوحة', 'شكوى مفتوحة']),
        c.opinions < 20 ? `آراء ${ar(c.opinions)} من ٢٠` : ''
      ),
      team: join(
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
        say([[req.filter((x) => x.ageHours >= 48).length, 'مستعجلين']])
      ),
      conversations: chats && c.chatsToday < 5 ? `قيّمتي ${ar(c.chatsToday)} من ٥` : '',
      vip: c.vipToday < 5 ? `كلمتي ${ar(c.vipToday)} من ٥` : '',
      camera: cnt(sales, ['بيعة مستنية', 'بيعتين مستنيين', 'بيعات مستنية', 'بيعة مستنية']),
    },
    bonuses: [
      {
        key: 'vip',
        title: 'VIP اشتروا خلال ١٤ يوم',
        value: pct(c.bought, c.contacted),
        steps: [
          { at: 70, money: 150 },
          { at: 75, money: 300 },
        ],
      },
      {
        key: 'sold',
        title: 'طلبات اتباعت',
        value: pct(c.sold, rr.of),
        steps: [
          { at: 35, money: 100 },
          { at: 40, money: 200 },
        ],
      },
      {
        key: 'team',
        title: 'الفريق خلّص',
        value: pct(done, total),
        steps: [
          { at: 90, money: 100 },
          { at: 95, money: 200 },
        ],
      },
      {
        key: 'complaints',
        title: 'شكاوى اتحلت في ميعادها',
        value: pct(cr.done, cr.of),
        steps: [
          { at: 90, money: 75 },
          { at: 100, money: 150 },
        ],
      },
    ],
    conversations: { done: c.chats, target: 126, floor: 108, today: c.chatsToday },
    camera: { done: c.program + c.picked, target: 104, floor: 89 },
    complaints: r.complaints,
    opinions: r.opinions,
    opinionsTarget: 20,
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
      start.vips.find((v) => v.code === code) ?? start.requests.find((v) => v.code === code);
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
            d.opinions.unshift({ id: `o${d.seq}`, name: v.name, kind, body });
            d.c.opinions += 1;
            if (kind === 'شكوى')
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
      logVip(id, reach, outcome, note, next) {
        return up((d) => {
          const v = d.vips.find((x) => x.id === id)!;
          const before = v.state;
          const fresh = before === 'todo' || before === 'retry';
          if (fresh && reach !== 'no_answer') {
            d.c.contacted += 1;
            d.c.vipToday += 1;
          }
          if (reach === 'answered' && (fresh || before === 'waiting')) d.c.replied += 1;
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
          if (action !== 'مش محتاجة' && g.ageHours < 24) {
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
