import { supabase } from '@/supabaseClient';
import { clean } from './youssefConversation';
import { planAssistant } from './youssefIntent';
import { namedStaff } from './youssefIdentity';
import type { StaffDirectoryIdentity } from './readModels/staffDirectoryReadModel';

export type ClaudeTurn = { role: 'user' | 'assistant'; text: string };
export type ClaudeReply = { text: string; suggestion?: string };

/** كلام محتاج نقاش أو تفسير، مش رقم مباشر. الأرقام المباشرة بتفضل من القواعد المجانية. */
export function needsThinking(text: string) {
  const s = clean(text);
  return /(?:^| )(?:ليه|لماذا|ماله|مالها|مالهم|رايك|تنصحني|انصحني|خطه|السبب|سبب|اسباب|حلل|حللي|حلللي|تحليل|فكر معايا|استشاره|ناقشني|اشرحلي|طمني علي|ايه اللي حصل|ايه الحل|اركز علي ايه|ابدا بايه|ازاي (?:ازود|احسن|نحسن|اعلي|نزود|نقلل|اقلل|ارفع))(?: |$)/.test(
    s
  );
}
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

async function call(body: Record<string, unknown>, signal: AbortSignal): Promise<ClaudeReply> {
  const { data, error } = await supabase.functions.invoke('youssef-claude', { body, signal });
  if (error || typeof data?.text !== 'string' || !data.text.trim())
    throw Error('claude unavailable');
  return { text: data.text, suggestion: usableCommand(data.suggestion) };
}
export const askClaude = (message: string, history: ClaudeTurn[], signal: AbortSignal) =>
  call({ message, history, nonce: crypto.randomUUID() }, signal);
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
