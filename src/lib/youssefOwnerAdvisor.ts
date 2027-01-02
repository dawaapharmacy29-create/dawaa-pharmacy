import { supabase } from '@/supabaseClient';
import { clean } from './youssefConversation';

export function ownerCommand(text: string) {
  const s = clean(text);
  return /^(?:مصاريف (?:يوسف|الذكاء|الذكاء الاصطناعي)|تكلفه (?:يوسف|الذكاء)|استهلاك يوسف|رصيد الذكاء|حاله الذكاء|\/cost|(?:وقف|اوقف|ايقاف|عطل|شغل|تشغيل|فعل|استئناف) (?:الذكاء|ذكاء يوسف|الذكاء الاصطناعي))$/.test(
    s
  );
}

/** قراءة فقط من نفس عداد OpenAI اللي بيستخدمه تليجرام؛ مش سؤال للنموذج. */
export async function readTelegramUsage(signal: AbortSignal): Promise<string[]> {
  const { data, error } = await supabase.functions.invoke('youssef-telegram/advisor', {
    body: { message: 'مصاريف يوسف', nonce: crypto.randomUUID() },
    signal,
  });
  if (error || typeof data?.text !== 'string') throw Error('telegram meter unavailable');
  const rows = data.text.split('\n');
  // السيرفر ممكن يرد برسالة تعذّر. ما نعرضهاش كأنها عداد صحيح.
  if (rows.length !== 7 || !rows[0].startsWith('مصاريف ذكاء يوسف • '))
    throw Error('telegram meter unavailable');
  // آخر سطر أمر خاص بتليجرام؛ داخل الإدارة أوامر الذكاء بتخص Claude.
  return rows.slice(0, -1);
}
