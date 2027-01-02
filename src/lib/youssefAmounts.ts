// Interpretation only. Payroll approval and the inventory price remain in their own services.
function digits(value: string) {
  return value.replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/٫/g, '.').replace(/[\u064B-\u065Fـ]/g, '')
    .replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/\s+/g, ' ').trim();
}

// Never extract money from a free-text reason, staff number, time or date.
const beforeReason = (text: string) => digits(text).split(/(?:بسبب|علشان|عشان|والسبب|السبب)/)[0];

export function parsePayrollAmount(text: string): number | null {
  const command = beforeReason(text).match(/(?:^| )(?:اخصم|خصملي|نخصم|خصم) (.+)$/);
  return command ? singleAmount(command[1], /^(?:$| (?:من|للموظف|للدكتور|علي) )/) : null;
}

/** «كافئ هاجر ٢٠٠ جنيه» أو «مكافأة ٢٠٠ جنيه لهاجر». مبلغ واحد بالجنيه قبل السبب، غير كده null. */
export function parseRewardAmount(text: string): number | null {
  const instruction = beforeReason(text).replace(/(^| )ب ?(?=\d)/g, '$1');
  return singleAmount(instruction, /^(?:$| ل)/);
}

function singleAmount(instruction: string, bareEnd: RegExp): number | null {
  if (/[٪%]|في الميه|بالميه|خصم/.test(instruction)) return null;
  const rest = instruction.replace(/(?:^| )(?:كود|رقم) (?:الموظف )?[:#]? *\d+(?= |$)/g, ' ');
  const hits = [...rest.matchAll(/(?:^| )((?:ب?مبلغ|ب?قيمه) *[:=]? *)?(\d{1,6}(?:\.\d{1,2})?) *(جنيه(?:ا)?|ج\.?م\.?|ج)?(?=[ ،,؟!]|$)/g)];
  if (hits.length !== 1 || (!hits[0][1] && !hits[0][3])) return null;
  const m = hits[0];
  if (/\d/.test(rest.slice(0, m.index) + rest.slice(m.index! + m[0].length))) return null;
  if (!m[3] && !bareEnd.test(rest.slice(m.index! + m[0].length))) return null;
  const n = Number(m[2]);
  return n > 0 && n <= 100000 ? n : null;
}

export type CashOffer = { kind: 'amount' | 'final'; value: number; expected?: number };
type Promotion = { discount?: number; cash?: CashOffer; error?: string };
const unclear = { error: 'حدّد عرض واحد، مثل «خصم ٣٠٪» أو «خصم ٣٠ جنيه» أو «بسعر ١٠٠ بدل ١٥٠».' };

export function parsePromotion(text: string): Promotion {
  const s = digits(text).toLowerCase().replace(/ى/g, 'ي');
  const discounts = [...s.matchAll(/(?:خصم|بنسبه) *(?:قدره |قيمته )?(\d+(?:\.\d{1,2})?) *(جنيه(?:ا)?|ج\.?م\.?|ج|egp|٪|%|في الميه|بالميه)?(?=[ ،,؟!?]|$)/g)];
  const prices = [...s.matchAll(/(?:بسعر|سعر العرض|سعر خاص|السعر النهائي) *[:=]? *(\d+(?:\.\d{1,2})?) *(?:جنيه|ج\.?م\.?|ج|egp)?(?=[ ،,؟!?]|$)/g)];
  const percentages = [...s.matchAll(/(?:^| )(\d+(?:\.\d{1,2})?) *(?:٪|%|في الميه|بالميه)/g)];
  const before = [...s.matchAll(/بدل *(\d+(?:\.\d{1,2})?) *(?:جنيه|ج\.?م\.?|ج|egp)?(?=[ ،,؟!?]|$)/g)];
  const currencies = [...s.matchAll(/\d *(?:جنيه(?:ا)?|ج\.?م\.?|ج|egp)(?=[ ،,؟!?]|$)/g)];
  if (/\d[,،٬]\d/.test(s) || currencies.length > 1 + before.length ||
      discounts.length + prices.length > 1 || percentages.length > 1 ||
      before.length > 1 || (s.includes('بدل') && (!prices.length || !before.length))) return unclear;
  if (prices.length) {
    const value = Number(prices[0][1]);
    const expected = before.length ? Number(before[0][1]) : undefined;
    if (percentages.length || /[٪%]|خصم/.test(s) || !Number.isFinite(value) || value <= 0 ||
        (expected !== undefined && (!Number.isFinite(expected) || expected <= value))) return unclear;
    return { cash: { kind: 'final', value, expected } };
  }
  if (/بسعر *\d|سعر العرض|السعر النهائي/.test(s)) return unclear;
  if (discounts.length) {
    const [, raw, unit] = discounts[0];
    const value = Number(raw);
    if (!Number.isFinite(value) || value <= 0 || (percentages.length && percentages[0][1] !== raw)) return unclear;
    if (unit && /^(?:ج|egp)/.test(unit))
      return percentages.length || /[%٪]/.test(s) ? unclear : { cash: { kind: 'amount', value } };
    if (currencies.length) return unclear;
    if (!unit && /(?:خصم|بنسبه) *\d+(?:\.\d+)? +(?!علي |في |لمده |لو |لصنف |من غير |بدون |ف |بس |يا |لمنتج )/.test(s)) return unclear;
    return value < 100 ? { discount: value } : unclear;
  }
  if (percentages.length) {
    if (currencies.length) return unclear;
    const discount = Number(percentages[0][1]);
    return discount > 0 && discount < 100 ? { discount } : unclear;
  }
  if (currencies.length || /[٪%]|(?:خصم|بنسبه) *[-+.\d]/.test(s)) return unclear;
  return {};
}
