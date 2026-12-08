import { supabase } from '@/supabaseClient';
import type { DailyTask } from './api';

// «شغلي النهارده» (8/12): عميل واحد في المرة، وجنبه ليه وتقولي إيه، والتسجيل بزرار.
// الموظفة دايمًا شايفة ٣ حاجات بس: أنا فين (النهارده)، أعمل إيه (العميل الجاي)، وحققت إيه (رجعوا اشتروا).

export type MyProgress = {
  today_total: number;
  today_done: number;
  week_contacted: number;
  week_returned: number;
};

export async function loadMyProgress(staffAccountId?: string | null): Promise<MyProgress> {
  const { data, error } = await supabase.rpc('dawaa_cs_my_progress_v1', {
    p_staff_account_id: staffAccountId ?? null,
  });
  if (error) throw new Error(error.message);
  return data as MyProgress;
}

/** الجملة اللي تبدأ بيها المكالمة، حسب سبب دخول العميل الشيت. */
export const SAY: Record<string, string> = {
  doctor_case: 'نفّذي اللي الدكتور طلبه، ومكتوب تحت في السبب.',
  request: 'بنطمّن إنك لقيت الصنف اللي كنت محتاجه، ولو لسه نجيبهولك.',
  new_customer:
    'أهلًا بحضرتك في صيدليات دواء، سجّلنا رقمك عشان نتابع معاك، وعلى كل مشترياتك كاش باك.',
  uncoded_note: 'سجّليه باسمه ورقمه وابعتي الترحيب.',
  big_invoice: 'بنطمّن إن الطلب وصل كامل وكله تمام، ومحتاج أي حاجة تانية؟',
  regular_due: 'معاد علاجك قرّب، تحب نجهّزهولك ونبعته؟',
  declining: 'وحشتنا، بنطمّن عليك. فيه حاجة نقدر نعملها أحسن؟',
  lost: 'بقالنا فترة ماشفناكش، كل حاجة تمام؟ وعندك رصيد كاش باك مستنيك.',
  incubation: 'عرّفيه بنفسك وبالخدمة: توصيل، ومتابعة علاج، وكاش باك على كل شرا.',
};

const SOURCE_ORDER = [
  'doctor_case',
  'request',
  'new_customer',
  'uncoded_note',
  'big_invoice',
  'regular_due',
  'declining',
  'lost',
  'incubation',
];

/** الترتيب: الأولوية الأولى، بعدين حالات الدكاترة والطلبات، وبعدين الباقي. */
export function orderTasks(tasks: DailyTask[]): DailyTask[] {
  const rank = (t: DailyTask) => {
    const i = SOURCE_ORDER.indexOf(t.source);
    return (t.priority === '1' ? 0 : 100) + (i < 0 ? 50 : i);
  };
  return [...tasks].sort((a, b) => rank(a) - rank(b));
}

/** النتايج اللي تظهر لما العميل يرد. «شكر» بتتسجل «تمام» وبتتحفظ في صوت العميل. */
export const ANSWERED: Array<{
  key: string;
  label: string;
  outcome: string;
  needsNote?: boolean;
  thanks?: boolean;
}> = [
  { key: 'ok', label: 'تمام', outcome: 'satisfied' },
  { key: 'buy', label: 'هيشتري', outcome: 'will_buy' },
  { key: 'reg', label: 'اتسجل', outcome: 'registered' },
  { key: 'item', label: 'عاوز صنف', outcome: 'wants_item', needsNote: true },
  { key: 'thanks', label: 'شكر', outcome: 'satisfied', needsNote: true, thanks: true },
  { key: 'complaint', label: 'شكوى', outcome: 'complaint', needsNote: true },
  { key: 'no', label: 'مش محتاج', outcome: 'not_needed' },
];
