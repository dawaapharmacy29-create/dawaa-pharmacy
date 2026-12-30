import { branches, clean, mentionedBranch, type Branch } from './youssefConversation';

export type ReviewMode = 'review' | 'ideas' | 'results';
export type ReviewContext = { branch: Branch; mode: ReviewMode };

// An elliptical reply only refers to the immediately preceding review in this chat.
// Match whole questions. Never route instructions containing a payment or another action.
export function reviewRequest(input: string, prior?: ReviewContext): ReviewContext | undefined {
  const text = clean(input)
    .replace(
      /^(?:(?:يا يوسف|يوسف|طيب|طب|لو سمحت|ممكن|دلوقتي|قولي|قوللي|عاوز اعرف|عايز اعرف) )+/,
      ''
    )
    .replace(/(?: لو سمحت| دلوقتي| من فضلك| ان شاء الله)+$/, '');
  const branch = mentionedBranch(text);
  const body = text
    .replace(
      /(?:^| )(?:(?:في|ف|بتاع|عند|علي|ع) )?(?:و?فرع )?و?(?:شكري|الشامي|شامي|الفرعين|الفرع التاني)(?= |$)/g,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();
  const other = /الفرع التاني/.test(text);
  if (other && !prior?.branch) return;
  const scope = other
    ? branches.find((b) => b !== prior.branch)!
    : branch === undefined
      ? (prior?.branch ?? null)
      : branch;
  if (branch !== undefined && body === 'طمني علي') return { mode: 'review', branch: scope };
  if (prior && !body && (branch !== undefined || other)) return { branch: scope, mode: prior.mode };
  if (
    /^(?:(?:هات|شوف|راجع|راجعلي|تابع|وريني|اعرض|طمني علي|ايه) )?(?:نتايج|نتائج|نتيجه|اثر|تاثير|متابعه) (?:القرارات|قراراتي|القرارات اللي (?:اخدناها|خدناها)|القرار ده|قراراتنا)(?: ايه)?$/.test(
      body
    ) ||
    /^(?:قراراتي|قراراتنا|القرارات|القرار ده) (?:عملت ايه|عمل ايه|جابت نتيجه|جاب نتيجه|فرقت|نفعت|وصلت لايه|اتحسنت|جابت ايه)$/.test(
      body
    ) ||
    (prior &&
      /^(?:والنتيجه|ايه النتيجه|اتحسنت ولا لا|في تحسن|اتغير ايه|ايه اللي اتحسن|طب والنتايج|فيه تحسن|والنتايج)$/.test(
        body
      ))
  )
    return { branch: scope, mode: 'results' };
  if (
    /^(?:(?:شوف|شوفلي|راجعلي|راجع لي|راجع|وريني|جيبلي) )?(?:ايه )?(?:اهم |اكبر )?(?:مشاكل|المشاكل|مشكلات|مشاكل الشغل|مشاكل الفروع|اللي محتاج تدخلي|اللي محتاج متابعه|اللي محتاجني|اللي محتاج يتراجع|اللي محتاج قرار)(?: ايه| فين| النهارده| عندنا)?$/.test(
      body
    ) ||
    /^(?:الشغل عامل ايه|الدنيا ماشيه ازاي|الدنيا عامله ايه|طمني علي الشغل|طمني ع الشغل|طمني علي الفروع|راجع لي الشغل|راجع الشغل كله|ايه اللي مش مظبوط|فيه مشاكل ايه|عندنا مشاكل ايه)$/.test(
      body
    )
  )
    return { branch: scope, mode: 'review' };
  if (
    /^(?:اربط(?:لي| لي)? (?:المشاكل|الملاحظات|المشاكل دي|المشكلات)(?: ببعض| ببعضها| مع بعض)?|ايه العلاقه بين المشاكل|ايه المشاكل المرتبطه ببعض|اقترح(?:لي| لي)? (?:قرار|قرارات|حلول)(?: للشغل| للمشاكل دي)?|ايه القرارات المقترحه|اقترح عليا اعمل ايه|ابدا بايه النهارده|ايه اهم قرار اخده|اخد قرار ايه|محتاج اخد قرار ايه)$/.test(
      body
    ) ||
    (prior &&
      /^(?:اربطهم ببعض|ايه العلاقه بينهم|ليه كده|ليه كدا|ده سببه ايه|ايه سبب ده|فهمني اكتر|فهمني|اعمل ايه|اتصرف ازاي|ايه الحل|ابدا بايه|ابدا منين|ايه السبب|ايه اللي اعمله|تنصحني بايه|ايه اقتراحك|اعمل ايه فيها|قول لي اعمل ايه|نعمل ايه|تقترح ايه|الحل ايه|ايه القرار|اقترح حل|ايه اللي مرتبط ببعضه|ايه اللي رابطهم)$/.test(
        body
      ))
  )
    return { branch: scope, mode: 'ideas' };
}
