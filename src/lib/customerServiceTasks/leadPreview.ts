import { supabase } from '@/supabaseClient';
import type { LeadRaw } from '@/components/customerService/lead/draft';
import type {
  CameraSale,
  Chat,
  Contact,
  Vip,
  VipState,
} from '@/components/customerService/lead/model';
import { parseWhatsAppExport } from '@/lib/whatsappConversationParser';
import { countAr, daysAr, hoursAr } from './leadPlan';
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
  }>;
  closed: { all: number; fixed: number };
  opinions: number;
  opinion_rows?: Array<{ id: string; name: string | null; kind: string; body: string | null }>;
  requests: RequestRow[];
  requests_done?: RequestRow[];
  loose_requests?: Array<{ id: string; branch: string; body: string | null }>;
  request_counts: { asked: number; answered: number; sold: number };
  old_requests: number;
  vips: VipRow[];
  vip_counts: { contacted: number; replied: number; bought: number; today: number };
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
export function requestItems(items: string | null): string {
  const clean = (items ?? '')
    .split(' · ')
    .filter((x) => !/^\s*(\(?p\.?\s*\d+\)?|\[?forwarded\]?|@)?\s*$/i.test(x));
  return clean.join(' · ') || 'مش مكتوب';
}

const VOICE: Record<string, string> = { thanks: 'شكر', note: 'اقتراح', need: 'محتاج صنف' };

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
  const total = dayNo(d.to) - dayNo(d.from) + 1,
    passed = dayNo(d.today) - dayNo(d.from) + 1;
  const open = new Set(d.complaints.map((c) => c.code).filter(Boolean));
  return {
    elapsed: Math.min(1, passed / total),
    periodLabel: `فات ${daysAr(passed)} من ${total.toLocaleString('ar-EG')}`,
    early: passed <= 7,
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
    })),
    opinions: (d.opinion_rows ?? []).map((o) => ({
      id: o.id,
      name: o.name ?? 'عميل',
      kind: VOICE[o.kind] ?? 'رأي',
      body: o.body ?? '',
    })),
    requests: [...d.requests, ...(d.requests_done ?? [])].map((r) => ({
      id: r.id,
      branch: r.branch,
      code: r.code ?? '',
      name: r.name ?? 'عميل من غير كود',
      phone: r.phone,
      items: requestItems(r.items),
      doctor: requestWriter(r.doctor),
      ageHours: r.age,
      team: r.team,
      reminded: !!r.reminded,
      answer: r.answer ?? null,
      note: r.note ?? '',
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
