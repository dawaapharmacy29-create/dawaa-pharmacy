import { supabase } from '@/supabaseClient';
import type { LeadRaw } from '@/components/customerService/lead/draft';
import type {
  CameraSale,
  Chat,
  Contact,
  DoctorCodes,
  FileState,
  FreshCustomer,
  MovedVip,
  TeamFiles,
  Vip,
  VipMove,
  VipState,
} from '@/components/customerService/lead/model';
import { parseWhatsAppExport } from '@/lib/whatsappConversationParser';
import { countAr, daysAr, hoursAr, isBranchDay, workDays } from './leadPlan';
import { LEAD_PAGES_FROM } from './leadStart';
import { FOLLOWUP_KINDS } from './followupUnderstanding';
import { cleanDoctorName } from './routing';

// معاينة صفحات مسئولة خدمة العملاء ببيانات حقيقية للمدير العام. قراءة بس من dawaa_cs_lead_preview_v1.

type Call = {
  at: string;
  reach: string;
  outcome: string | null;
  note: string | null;
  next_on: string | null;
};
type VipRow = {
  branch: string;
  code: string;
  name: string | null;
  phone: string | null;
  state: string | null;
  reason: string | null;
  year: number | null;
  month: number | null;
  prev: number | null;
  gap: number | null;
  last: number | null;
  bought: { day: string; net: number } | null;
  calls: Call[] | null;
};
type RequestRow = {
  id: string;
  branch: string;
  code: string | null;
  name: string | null;
  phone: string | null;
  items: string | null;
  doctor: string | null;
  age: number;
  team: string | null;
  reminded?: boolean;
  answer?: string | null;
  note?: string | null;
  old?: boolean;
};
export type LeadPreviewData = {
  today: string;
  from: string;
  to: string;
  complaints: Array<{
    id: string;
    branch: string;
    code: string | null;
    name: string | null;
    phone: string | null;
    body: string | null;
    age: number;
    reply: string | null;
    reply_after: number | null;
    fix?: string | null;
    old?: boolean;
  }>;
  closed: { all: number; fixed: number };
  opinions: number;
  opinion_rows?: Array<{
    id: string;
    name: string | null;
    kind: string;
    body: string | null;
    code?: string | null;
    branch?: string;
    day?: string;
    open?: boolean;
    result?: string | null;
  }>;
  files?: Array<{
    branch: string;
    member?: string | null;
    present: boolean;
    done: number;
    total: number;
    followups: string | null;
    requests: string | null;
    chats: string | null;
  }>;
  coders?: Array<{
    id: string;
    doctor: string;
    branch: string;
    total: number;
    no_code: number;
    thin: number;
    example: string | null;
    talked: string | null;
  }>;
  moves?: Array<VipRow & { move: VipMove; all: number }>;
  fresh?: Array<VipRow & { first: string; net1: number; items: string | null }>;
  fresh_counts?: {
    due: number;
    back: number;
    small_due: number;
    small_back: number;
    today: number;
  };
  day_counts?: { opinions: number; replied: number; won?: number; camera: number };
  requests: RequestRow[];
  requests_done?: RequestRow[];
  loose_requests?: Array<{ id: string; branch: string; body: string | null }>;
  request_counts: { asked: number; answered: number; sold: number };
  old_requests: number;
  vips: VipRow[];
  vip_counts: { contacted: number; replied: number; bought: number; won?: number; today: number };
  groups: Array<{
    id: string;
    branch: string;
    doctor: string | null;
    kind: string;
    body: string | null;
    code: string | null;
    age: number;
    guesses: Array<{ code: string; name: string | null }> | null;
  }>;
  group_counts: { all: number; ok: number; late: number; open: number };
  quality: Array<{
    id: string;
    day: string;
    branch: string;
    kind: string | null;
    recorded: string;
    bought: number | null;
    after: number | null;
  }>;
  team: Array<{
    branch: string;
    done: number;
    total: number;
    last_day: string;
    last_done: number;
    reminded?: boolean;
  }>;
  chats: Array<{
    id: string;
    doctor: string;
    branch: string;
    customer: string | null;
    text: string;
  }>;
  chat_counts: { all: number; today: number };
  camera: Array<{
    id: string;
    origin: string;
    doctor: string | null;
    branch: string;
    at: string;
    net: number;
    items: number;
    deadline: string;
  }>;
  camera_counts: { program: number; picked: number };
};

const DAY = 86_400_000;
const dayNo = (d: string) => Date.parse(`${d.slice(0, 10)}T00:00:00Z`) / DAY;
const cairoDay = (at: string) =>
  new Date(at).toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
const shortDay = (d: string) =>
  new Date(`${d.slice(0, 10)}T00:00:00Z`).toLocaleDateString('ar-EG', {
    day: 'numeric',
    month: 'numeric',
    timeZone: 'UTC',
  });
const REACH: Record<string, string> = {
  answered: 'اتكلمنا',
  whatsapp: 'واتساب اتبعت',
  no_answer: 'مفيش رد',
  wrong_number: 'الرقم غلط',
};
const OUTCOME: Record<string, string> = {
  fine: 'تمام',
  will_buy: 'هيشتري',
  complaint_solved: 'الشكوى اتحلت',
  complaint_open: 'الشكوى لسه',
  moved_away: 'مش هيرجع',
  other: '',
};

/** حالة العميل النهارده من آخر مكالمة في الدورة، أو آخر ٧ أيام عشان ما نكلمهوش مرتين ورا بعض. */
export function vipState(
  v: Pick<VipRow, 'calls' | 'bought'>,
  today: string,
  from: string
): VipState {
  if (v.bought) return 'bought';
  const last = v.calls?.[0];
  if (!last) return 'todo';
  const day = cairoDay(last.at);
  if (last.next_on ? last.next_on <= today : day < from && dayNo(today) - dayNo(day) >= 7)
    return 'todo';
  if (last.reach === 'answered') return 'answered';
  if (last.reach === 'whatsapp') return 'waiting';
  return day < today ? 'todo' : 'retry';
}

function toVip(v: VipRow, today: string, from: string, complaint: boolean): Vip {
  const last = v.last ?? 0,
    every = Math.max(1, Math.round(v.gap ?? 0));
  const away = !!v.gap && last > every * 2;
  const state = vipState(v, today, from);
  const history: Contact[] = (v.calls ?? []).map((c) => ({
    when: shortDay(cairoDay(c.at)),
    text: [REACH[c.reach] ?? c.reach, c.outcome ? OUTCOME[c.outcome] : '', c.note]
      .filter(Boolean)
      .join(' · '),
  }));
  const why =
    v.reason ??
    (away
      ? `متعود ييجي كل ${daysAr(every)}، وبقاله ${daysAr(last)}.`
      : last
        ? `آخر شرا من ${daysAr(last)}، وماشي على عادته.`
        : 'من عملاء القايمة.');
  return {
    id: `${v.branch}:${v.code}`,
    branch: v.branch,
    code: v.code,
    name: v.name ?? `عميل ${v.code}`,
    phone: v.phone ?? '',
    why:
      state === 'bought' && v.bought
        ? `اشترى بـ ${Math.round(v.bought.net).toLocaleString('ar-EG')} ج يوم ${shortDay(v.bought.day)}.`
        : why,
    say:
      state !== 'todo'
        ? ''
        : complaint
          ? 'ابدئي بالاعتذار، وقولي له الشكوى وصلت لإيه.'
          : away || v.state
            ? 'اطمّني عليه، واسألي لو فيه حاجة مش بيلاقيها عندنا.'
            : 'اطمّني عليه، واسألي لو علاجه قرّب يخلص.',
    tag:
      v.state === 'overdue' ? 'فات ميعاده' : away || v.state === 'vip_slipping' ? 'بيبعد' : 'VIP',
    spendYear: v.year ?? 0,
    spendMonth: v.month ?? 0,
    spendPrev: v.prev ?? 0,
    every: v.gap ? every : 0,
    lastDays: last,
    items: [],
    state,
    history,
    next:
      v.calls?.[0]?.next_on && v.calls[0].next_on > today
        ? `يوم ${shortDay(v.calls[0].next_on)}`
        : null,
  };
}

/** المحادثة للعرض، والحاجات اللي بتتحسب لوحدها: سرعة أول رد، والترحيب، واسم الدكتور. */
export function toChat(c: LeadPreviewData['chats'][number]): Chat {
  const rows = parseWhatsAppExport(c.text).filter((m) => m.direction !== 'system' && m.text.trim());
  const ask = rows.findIndex((m) => m.direction === 'inbound');
  const reply = ask < 0 ? undefined : rows.slice(ask).find((m) => m.direction === 'outbound');
  const mine = rows
    .filter((m) => m.direction === 'outbound')
    .map((m) => m.text)
    .join('\n');
  const minutes = reply
    ? Math.max(0, Math.round((reply.timestamp.getTime() - rows[ask].timestamp.getTime()) / 60_000))
    : null;
  return {
    id: c.id,
    doctor: c.doctor,
    branch: c.branch,
    customer: c.customer ?? 'عميل',
    score: null,
    auto: [
      minutes === null
        ? 'مفيش رد بعد رسالة العميل'
        : minutes < 1
          ? 'أول رد في أقل من دقيقة'
          : `أول رد في ${minutes < 60 ? countAr(minutes, ['دقيقة', 'دقيقتين', 'دقايق', 'دقيقة']) : hoursAr(minutes / 60)}`,
      /[أا]هلا|أهلًا|اهلًا|السلام|مساء|صباح|نور|ترحب/.test(mine) ? 'رحّب' : 'مارحّبش',
      /مع\s+حضرتك|معاك[يم]?\s+د/.test(mine) ? 'ذكر اسمه' : 'ماذكرش اسمه',
    ],
    messages: rows.map((m) => ({ me: m.direction === 'outbound', text: m.text })),
  };
}

/** «You» في ملف الجروب = حساب الصيدلية اللي اتصدّر منه الملف. */
export const requestWriter = (name: string | null) =>
  !name || /^you$/i.test(name.trim()) ? 'حساب الصيدلية' : (cleanDoctorName(name) ?? 'دكتور');

/** الأصناف من غير حد السعر (p.300) وعلامات الواتساب. */
export function requestItems(items: string | null, name?: string | null): string {
  const clean = (items ?? '')
    .split(' · ')
    .filter((x) => !/^\s*(\(?p\.?\s*\d+\)?|\[?forwarded\]?|@.*)?\s*$/i.test(x))
    .join(' · ');
  // رسالة فيها اسم العميل ورقمه بس: الصنف نفسه مااتكتبش
  const rest = (name ? clean.replace(name, '') : clean).replace(/كود|رقم|[\d\s/.,:+-]/g, '');
  return rest ? clean : 'مش مكتوب';
}

/** اسم العميل، أو من غير اسم لو اللي اتسجل منشن لزميل أو سؤال. */
export const requestName = (name: string | null): string =>
  !name || /[@؟?]/.test(name) ? 'عميل من غير اسم' : name;

const VOICE: Record<string, string> = {
  thanks: 'شكر',
  note: 'اقتراح',
  need: 'محتاج صنف',
  complaint: 'شكوى',
};

const fileState = (at: string | null, today: string): FileState => ({
  ok: !!at && cairoDay(at) === today,
  last: at
    ? cairoDay(at) === today
      ? 'اترفع النهارده'
      : `آخر رفع ${shortDay(cairoDay(at))}`
    : 'ماترفعش من فترة',
});

const MOVE_WHY: Record<VipMove, (v: VipRow) => string> = {
  more: (v) => `زاد عن متوسط شهره بـ ${money((v.month ?? 0) - (v.prev ?? 0))} ج.`,
  less: (v) => `قلّ عن متوسط شهره بـ ${money((v.prev ?? 0) - (v.month ?? 0))} ج.`,
  fell: (v) => `نزل جامد: قلّ ${money((v.prev ?? 0) - (v.month ?? 0))} ج عن متوسط شهره.`,
  gone: (v) =>
    `ماشتراش من ${daysAr(v.last ?? 0)}، وكان بييجي كل ${daysAr(Math.max(1, v.gap ?? 30))}.`,
};
const MOVE_SAY: Record<VipMove, string> = {
  more: 'اشكريه، واسأليه لو محتاج حاجة نوفّرهاله بانتظام.',
  less: 'اطمّني عليه، واسألي لو فيه صنف مابيلاقيهوش عندنا.',
  fell: 'اعرفي السبب: سعر، ولا صنف ناقص، ولا حاجة ضايقته.',
  gone: 'اطمّني عليه الأول، وبعدها اعرفي بيشتري منين دلوقتي وليه.',
};
const money = (x: number) => Math.round(x).toLocaleString('ar-EG');

function toFresh(
  v: VipRow & { first: string; net1: number; items: string | null },
  today: string,
  from: string
): FreshCustomer {
  const vip = toVip(v, today, from, false);
  return {
    ...vip,
    tag: 'جديد',
    why: `أول مرة اشترى يوم ${shortDay(v.first)} بـ ${money(v.net1)} ج${v.items ? `: ${v.items}` : ''}.${v.bought ? ` واشترى تاني يوم ${shortDay(v.bought.day)}.` : ''}`,
    say: 'اطمّني إن اللي أخده جاب نتيجة، واسأليه محتاج إيه تاني، وعرّفيه إن التوصيل لحد البيت.',
    firstNet: v.net1,
    firstDay: shortDay(v.first),
    days: v.last ?? 0,
  };
}

function toMoved(v: VipRow & { move: VipMove }, today: string, from: string): MovedVip {
  const vip = toVip(v, today, from, false);
  return { ...vip, why: MOVE_WHY[v.move](v), say: MOVE_SAY[v.move], move: v.move };
}

/** وقت الفاتورة متسجل بساعة الفرع، فبيتعرض زي ما هو من غير تحويل. */
export const toSale = (r: {
  invoiceId: string;
  staffName: string;
  branch: string | null;
  invoiceAt: string;
  net: number;
  items: number | null;
}): CameraSale => ({
  id: r.invoiceId,
  origin: 'picked',
  doctor: r.staffName,
  branch: r.branch ?? '',
  when: saleTime(r.invoiceAt),
  net: r.net,
  items: r.items ?? 0,
  left: '',
  score: null,
  note: null,
});
const saleTime = (at: string) =>
  new Date(at).toLocaleString('ar-EG', {
    day: 'numeric',
    month: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'UTC',
  });

export function toLeadRaw(d: LeadPreviewData): LeadRaw {
  // الحساب من أول يوم شغل على الصفحات، وبأيام الشغل بس (من غير الأحد والجمعة).
  const start = d.today < LEAD_PAGES_FROM || d.from > LEAD_PAGES_FROM ? d.from : LEAD_PAGES_FROM;
  const total = workDays(start, d.to);
  // النهارده لسه بيتشتغل، فالمطلوب بيتحسب لحد امبارح (إلا آخر يوم في الشهر).
  const passed = Math.max(
    0,
    workDays(start, d.today) - (isBranchDay(d.today) || d.today >= d.to ? 0 : 1)
  );
  const moves = d.moves ?? [];
  const moveCount = (k: VipMove) => moves.find((m) => m.move === k)?.all ?? 0;
  const open = new Set(d.complaints.map((c) => c.code).filter(Boolean));
  return {
    elapsed: Math.min(1, passed / total),
    periodLabel: passed
      ? `فات ${daysAr(passed)} شغل من ${total.toLocaleString('ar-EG')}`
      : `أول يوم شغل من ${total.toLocaleString('ar-EG')}`,
    early: passed < 5,
    workDays: total,
    // المكالمة بتجيب نتيجتها خلال أسبوعين، وأول شهر مالوش مكالمات قبله
    firstMonth: start === LEAD_PAGES_FROM,
    branchDay: isBranchDay(d.today),
    files: (d.files ?? []).map(
      (f): TeamFiles => ({
        branch: f.branch,
        member: f.member ?? null,
        present: f.present,
        done: f.done,
        total: f.total,
        followups: fileState(f.followups, d.today),
        requests: fileState(f.requests, d.today),
        chats: fileState(f.chats, d.today),
      })
    ),
    coders: (d.coders ?? []).map(
      (x): DoctorCodes => ({
        id: x.id,
        doctor: cleanDoctorName(x.doctor) ?? 'دكتور',
        branch: x.branch,
        total: x.total,
        noCode: x.no_code,
        thin: x.thin,
        example: x.example,
        talked: x.talked ? shortDay(x.talked) : null,
      })
    ),
    fresh: (d.fresh ?? []).map((x) => toFresh(x, d.today, d.from)),
    freshCounts: {
      due: d.fresh_counts?.due ?? 0,
      back: d.fresh_counts?.back ?? 0,
      smallDue: d.fresh_counts?.small_due ?? 0,
      smallBack: d.fresh_counts?.small_back ?? 0,
    },
    moves: moves.map((m) => toMoved(m, d.today, d.from)),
    moveCounts: {
      more: moveCount('more'),
      less: moveCount('less'),
      fell: moveCount('fell'),
      gone: moveCount('gone'),
    },
    looseRequests: (d.loose_requests ?? []).map((r) => ({ ...r, body: r.body ?? '' })),
    complaints: d.complaints.map((c) => ({
      id: c.id,
      branch: c.branch,
      code: c.code,
      name: c.name,
      phone: c.phone,
      body: c.body || 'اتسجلت من غير تفاصيل.',
      ageHours: c.age,
      reply: c.reply,
      replyLate: (c.reply_after ?? 0) >= 24,
      fix: c.fix ?? null,
      closed: false,
      old: !!c.old,
    })),
    opinions: (d.opinion_rows ?? []).map((o) => ({
      id: o.id,
      name: o.name ?? 'عميل',
      kind: VOICE[o.kind] ?? 'رأي',
      body: o.body ?? '',
      code: o.code ?? null,
      branch: o.branch,
      day: o.day ? shortDay(o.day) : undefined,
      result: o.kind === 'complaint' ? (o.open ? 'لسه مفتوحة' : (o.result ?? 'اتحلت')) : null,
    })),
    requests: [...d.requests, ...(d.requests_done ?? [])].map((r) => ({
      id: r.id,
      branch: r.branch,
      code: r.code ?? '',
      name: requestName(r.name),
      phone: r.phone,
      items: requestItems(r.items, r.name),
      doctor: requestWriter(r.doctor),
      ageHours: r.age,
      team: r.team,
      reminded: !!r.reminded,
      answer: r.answer ?? null,
      note: r.note ?? '',
      old: !!r.old,
    })),
    vips: d.vips.map((v) => toVip(v, d.today, d.from, open.has(v.code))),
    groups: d.groups.map((g) => ({
      id: g.id,
      branch: g.branch,
      doctor: cleanDoctorName(g.doctor) ?? 'دكتور',
      ageHours: g.age,
      kind: FOLLOWUP_KINDS[g.kind as keyof typeof FOLLOWUP_KINDS] ?? 'متابعة',
      body: g.body ?? '',
      code: g.code,
      guesses: (g.guesses ?? []).map((x) => ({ code: x.code, name: x.name ?? '' })),
      action: null,
    })),
    quality: d.quality.map((q) => ({
      id: q.id,
      branch: q.branch,
      kind: `${q.kind ?? 'متابعة'} · ${shortDay(q.day)}`,
      recorded: q.recorded || 'مفيش نتيجة مكتوبة',
      after: q.bought
        ? `اشترى بعدها بـ ${daysAr(q.after ?? 0)} بـ ${Math.round(q.bought).toLocaleString('ar-EG')} ج`
        : 'مااشتراش بعدها لحد دلوقتي',
      result: null,
      note: '',
    })),
    team: d.team.map((t) => ({
      branch: t.branch,
      done: t.done,
      total: t.total,
      ok: t.last_done > 0,
      reminded: !!t.reminded,
      sheet:
        t.last_done > 0
          ? `شيت ${shortDay(t.last_day)} اترفع`
          : `شيت ${shortDay(t.last_day)} ماترفعش`,
    })),
    chats: d.chats.map(toChat).filter((c) => c.messages.length > 2),
    sales: d.camera.map((c) => ({
      id: c.id,
      origin: c.origin === 'manual' ? ('picked' as const) : ('program' as const),
      doctor: c.doctor ?? 'دكتور',
      branch: c.branch,
      when: saleTime(c.at),
      net: c.net,
      items: c.items,
      left:
        dayNo(c.deadline) <= dayNo(d.today)
          ? 'آخر يوم'
          : `باقي ${daysAr(dayNo(c.deadline) - dayNo(d.today))}`,
      lastDay: dayNo(c.deadline) <= dayNo(d.today),
      score: null,
      note: null,
    })),
    choices: [],
    c: {
      fixed: d.closed.fixed,
      closed: d.closed.all,
      opinions: d.opinions,
      answered: d.request_counts.answered,
      asked: d.request_counts.asked,
      sold: d.request_counts.sold,
      chats: d.chat_counts.all,
      chatsToday: d.chat_counts.today,
      contacted: d.vip_counts.contacted,
      replied: d.vip_counts.replied,
      vipToday: d.vip_counts.today,
      freshToday: d.fresh_counts?.today ?? 0,
      repliedToday: d.day_counts?.replied ?? 0,
      won: d.vip_counts.won ?? 0,
      wonToday: d.day_counts?.won ?? 0,
      opinionsToday: d.day_counts?.opinions ?? 0,
      cameraToday: d.day_counts?.camera ?? 0,
      bought: d.vip_counts.bought,
      program: d.camera_counts.program,
      picked: d.camera_counts.picked,
      groupOk: d.group_counts.ok,
      groupAll: d.group_counts.all + d.group_counts.late,
    },
    seq: 1,
  };
}

export async function loadLeadPreview(): Promise<LeadPreviewData> {
  const { data, error } = await supabase.rpc('dawaa_cs_lead_preview_v1' as never);
  if (error)
    throw new Error(
      /does not exist|Could not find/i.test(error.message)
        ? 'المعاينة لسه مستنية تحديث قاعدة البيانات'
        : error.message
    );
  return data as LeadPreviewData;
}
