import { supabase } from '@/supabaseClient';
import { clean } from './youssefConversation';
import { planAssistant } from './youssefIntent';
import { namedStaff } from './youssefIdentity';
import type { StaffDirectoryIdentity } from './readModels/staffDirectoryReadModel';

export type ClaudeTurn = { role: 'user' | 'assistant'; text: string };
/** الكلام اللي ظهر لحد دلوقتي، أو يوسف بيعمل إيه. مؤقت لحد ما الرد النهائي يوصل. */
export type ClaudeLive = { partial: string; step?: string };
export type ClaudeReply = { text: string; suggestion?: string; followups?: string[] };

/** كلام محتاج نقاش أو تفسير، مش رقم مباشر. الأرقام المباشرة بتفضل من القواعد المجانية. */
export function needsThinking(text: string) {
  const s = clean(text);
  return /(?:^| )و?(?:ليه|لماذا|ماله|مالها|مالهم|رايك|تنصحني|انصحني|خطه|السبب|سبب|اسباب|حلل|حللي|حلللي|تحليل|فكر معايا|استشاره|ناقشني|اشرحلي|طمني علي|ايه اللي حصل|ايه الحل|ايه المشكله|ايه الحكايه|قيملي|تقييمك|افضل حاجه اعملها|اركز علي ايه|ابدا بايه|ازاي (?:ازود|احسن|نحسن|اعلي|نزود|نقلل|اقلل|ارفع))(?: |$)/.test(
    s
  );
}
/** متابعة لكلام Claude نفسه: «طب والشامي؟»، «بس ليه؟»، «ادخل في التفاصيل». */
export const continues = (text: string) =>
  /^(?:طب|طيب|يعني|ولو|لو|بس|والشامي|وشكري|وفرع|وايه|وليه|ليه|ازاي|كمل|وضح|فسر|اشرح|ادخل في|تفاصيل اكتر|قصدك|تقصد|تمام و|متاكد)(?: |$)/.test(
    clean(text)
  );
/** متابعة عامة لتقرير حالي، من غير طلب قسم أو فترة أو قرار جديد. */
export const discussionFollowup = (text: string) =>
  /^(?:(?:يا يوسف|يوسف|طب|طيب|طايب|ممكن|لو سمحت) )*(?:كمل(?: معايا| كلامك| التحليل| الشرح)?|ناقشني|ادخل في التفاصيل|فكر معايا|ايه اللي بعد كده)(?: (?:اكتر|شويه|لو سمحت|يا يوسف))*$/.test(
    clean(text)
  );
/** الحاجات دي ليها مسارها جوه التطبيق ومابتتبعتش لـ Claude. */
export function keepLocal(text: string) {
  return /مرتب|راتب|رواتب|مكاف|كافي|بصم|حضور|غياب|اتاخر|تاخير|اجازه|سلفه|جرعه|تشخيص|روشت|مريض|بديل دواء|دواء بديل|عميل(?:ه)? (?:اسمه|اسمها|رقم)|اخصم|خصم \d+ جنيه|تليفون|موبايل|(?:\d[ -]?){8,}/.test(
    clean(text)
  );
}
// أسماء شبه كلام عادي: «على»، «نور»، واسم الفرع نفسه.
const everyday = new Set(['علي', 'نور', 'امل', 'شكري', 'شامي', 'الشامي', 'عبد', 'ابو', 'ام']);
/** يشيل أسماء الموظفين قبل الإرسال. */
export function hideStaff(text: string, staff: StaffDirectoryIdentity[]) {
  // الاسم الكامل بيوقف الإرسال حتى لو الدليل مش قادر يحدد صاحبه.
  const bare = (value: string) =>
    ' ' +
    clean(value)
      .replace(/[^\p{L}\p{N} ]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim() +
    ' ';
  const whole = bare(text);
  const full = staff.some((r) => {
    const name = bare(r.name).replace(/^ د /, ' ').trim();
    return (
      name.includes(' ') &&
      [' ', ' ل', ' و', ' ب', ' ف'].some((p) => whole.includes(p + name + ' '))
    );
  });
  if (full || namedStaff(text, staff).length) return null;
  const first = new Set(
    staff
      .map(
        (r) =>
          clean(r.name)
            .replace(/^د ?[/.]? ?/, '')
            .split(' ')[0]
      )
      .filter((n) => n.length > 2 && !everyday.has(n))
  );
  return text
    .split(/(\s+)/)
    .map((word) => {
      const w = clean(word).replace(/[^\p{L}]/gu, '');
      return first.has(w) || first.has(w.replace(/^[ولبف]/, '')) ? 'موظف' : word;
    })
    .join('');
}
/** الزرار بيظهر بس لو يوسف فاهم الأمر فعلًا، وعمره ما بيكون أمر مالي. */
export function usableCommand(value: unknown) {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    value.length > 120 ||
    needsThinking(value) ||
    keepLocal(value)
  )
    return undefined;
  const steps = planAssistant(value.trim());
  return steps.length &&
    steps.every((x) =>
      ['report', 'section', 'design', 'pick', 'stockItem', 'fullReview'].includes(x.kind)
    )
    ? value.trim()
    : undefined;
}

/** الرد اللي بيرجع لـ Claude مع السؤال اللي بعده: من غير المصدر، وتواريخه مابتتحسبش رقم تليفون. */
export function turnText(reply: string, local = keepLocal) {
  const text = reply
    .replace(/\n+المصدر: [^\n]*$/, '')
    .trim()
    .slice(0, 1200);
  return text && !local(text.replace(/\d{4}-\d{2}-\d{2}/g, ' ')) ? text : null;
}

/**
 * المحادثة المحفوظة لما تتفتح: آخر كلام مع Claude بيرجعله، عشان يكمّل منه.
 * `safe` بترجع السؤال من غير أسماء، أو null لو ماينفعش يخرج.
 */
export function savedTurns(
  lines: { role: 'owner' | 'youssef'; text: string; ai?: boolean }[],
  safe: (question: string) => string | null,
  local = keepLocal
): ClaudeTurn[] {
  const pairs: ClaudeTurn[] = [];
  // لا نرجع لموضوع Claude أقدم بعد تقرير محلي أو رد لم يكتمل.
  for (let i = lines.length - 1; i >= 1 && pairs.length < 6; i -= 2) {
    const line = lines[i];
    const asked = lines[i - 1];
    if (!line.ai || line.role !== 'youssef' || asked.role !== 'owner' || local(asked.text)) break;
    const question = safe(asked.text);
    const said = turnText(line.text, local);
    if (!question || question.length > 1200 || !said) break;
    pairs.unshift({ role: 'user', text: question }, { role: 'assistant', text: said });
  }
  return pairs;
}

/** بيقرا الأحداث سطر سطر. الرد النهائي بييجي في done، ولو ماوصلش يبقى الرد ماكملش. */
export async function readLive(
  body: ReadableStream<Uint8Array>,
  live: (state: ClaudeLive) => void
) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let rest = '';
  let partial = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) throw Error('claude cut off');
    const events = (rest + decoder.decode(value, { stream: true })).split('\n\n');
    rest = events.pop()!;
    for (const raw of events) {
      if (!raw.startsWith('data: ')) continue;
      const event = JSON.parse(raw.slice(6));
      if (event.type === 'done') return event;
      if (event.type === 'error') throw Error('claude unavailable');
      if (event.type === 'step') {
        partial = '';
        live({ partial, step: String(event.text) });
      } else if (event.type === 'text') {
        partial += event.text;
        live({ partial });
      }
    }
  }
}

async function call(
  body: Record<string, unknown>,
  signal: AbortSignal,
  usable: (command: unknown) => string | undefined = usableCommand,
  local = keepLocal,
  live?: (state: ClaudeLive) => void
): Promise<ClaudeReply> {
  const sent = await supabase.functions.invoke('youssef-claude', {
    body: live ? { ...body, live: true } : body,
    signal,
  });
  let data = sent.data;
  if (live && data instanceof Response && data.body) data = await readLive(data.body, live);
  if (sent.error || typeof data?.text !== 'string' || !data.text.trim())
    throw Error('claude unavailable');
  const followups = (Array.isArray(data.followups) ? data.followups : [])
    .filter((x: unknown) => typeof x === 'string' && x.trim() && x.length <= 70 && !local(x))
    .slice(0, 3) as string[];
  return { text: data.text, suggestion: usable(data.suggestion), followups };
}
export const askClaude = (
  message: string,
  history: ClaudeTurn[],
  signal: AbortSignal,
  usable?: (command: unknown) => string | undefined,
  local?: (text: string) => boolean,
  live?: (state: ClaudeLive) => void
) => call({ message, history, nonce: crypto.randomUUID() }, signal, usable, local, live);
export function claudeControl(text: string, signal: AbortSignal) {
  const s = clean(text);
  return call(
    {
      op: /^(?:وقف|اوقف|ايقاف|عطل)/.test(s)
        ? 'pause'
        : /^(?:شغل|تشغيل|فعل|استئناف)/.test(s)
          ? 'resume'
          : 'status',
    },
    signal
  );
}
