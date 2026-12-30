// شغل مسئولة خدمة العملاء: المهام السبعة بترتيب ملف الشرح، والمطلوب من كل مهمة، وحساب نسبتها ومبلغها.
// حساب بس، من غير تحميل: الصفحة بتديله الأعداد وهو بيرجّع النسبة والمبلغ.

export type LeadTaskKey =
  | 'complaints'
  | 'team'
  | 'requests'
  | 'conversations'
  | 'vip'
  | 'camera'
  | 'points';

/** count: عدد بيتجمع طول الشهر. rate: نسبة لحد دلوقتي (done من of)، والمطلوب target في المية. */
export type LeadPart =
  | { label: string; kind: 'count'; done: number; target: number }
  | { label: string; kind: 'rate'; done: number; of: number; target: number; note?: string };

export type LeadTaskInput = {
  key: LeadTaskKey;
  title: string;
  amount: number;
  parts: LeadPart[];
  paused?: string;
};
export type LeadTaskScore = LeadTaskInput & { share: number; money: number };

/** أقل من كده المهمة مابتاخدش حاجة. */
export const MIN_SHARE = 0.7;

export function partShare(part: LeadPart, elapsed: number): number {
  if (part.kind === 'rate')
    return part.of <= 0 ? 1 : Math.min(1, (part.done / part.of) * (100 / part.target));
  const due = part.target * Math.min(1, Math.max(elapsed, 0));
  return due <= 0 ? 1 : Math.min(1, part.done / due);
}

/** نسبة المهمة = متوسط أجزاءها، والمبلغ على قد النسبة (صفر لو أقل من ٧٠٪). elapsed: اللي عدّى من الشهر (٠ لـ ١). */
export function scoreTask(task: LeadTaskInput, elapsed: number): LeadTaskScore {
  if (task.paused || !task.parts.length) return { ...task, share: 0, money: 0 };
  const share = task.parts.reduce((s, p) => s + partShare(p, elapsed), 0) / task.parts.length;
  return { ...task, share, money: share + 1e-9 < MIN_SHARE ? 0 : Math.round(task.amount * share) };
}

export type LeadBonusInput = {
  key: string;
  title: string;
  value: number;
  steps: Array<{ at: number; money: number }>;
};
export type LeadBonusScore = LeadBonusInput & {
  money: number;
  next: { at: number; money: number } | null;
};

export function scoreBonus(bonus: LeadBonusInput): LeadBonusScore {
  const reached = bonus.steps.filter((s) => bonus.value + 1e-9 >= s.at);
  return {
    ...bonus,
    money: reached.length ? reached[reached.length - 1].money : 0,
    next: bonus.steps.find((s) => bonus.value + 1e-9 < s.at) ?? null,
  };
}

/** العدد المتوقع آخر الشهر لو كمّلت بنفس المعدل. */
export const projected = (done: number, elapsed: number) =>
  elapsed <= 0 ? 0 : Math.round(done / Math.min(1, elapsed));

export const REPLY_HOURS = 24;
export const SOLVE_HOURS = 72;

/** الشكوى متأخرة لو عدّى ٣ أيام من غير حل، أو ٢٤ ساعة من غير رد، أو الرد نفسه جه بعد ٢٤ ساعة. */
export const complaintLate = (c: { ageHours: number; reply: string | null; replyLate?: boolean }) =>
  c.ageHours >= SOLVE_HOURS ||
  c.replyLate === true ||
  (c.reply === null && c.ageHours >= REPLY_HOURS);

/** المتأخر اللي لسه مفتوح بيدخل في العدد كأنه خلص متأخر، فسيبانه مفتوح مابيخبّيش التأخير. */
export function lateAwareRate(onTime: number, finished: number, openLate: number) {
  return { done: onTime, of: finished + openLate };
}

/** عدد ومعدوده بالعامية: يوم، يومين، ٣ أيام، ١١ يوم. */
export function countAr(
  x: number,
  [one, two, few, many]: readonly [string, string, string, string]
): string {
  const v = Math.round(x);
  if (v === 1) return one;
  if (v === 2) return two;
  return `${v.toLocaleString('ar-EG')} ${v >= 3 && v <= 10 ? few : many}`;
}
const DAYS = ['يوم', 'يومين', 'أيام', 'يوم'] as const;
const HOURS = ['ساعة', 'ساعتين', 'ساعات', 'ساعة'] as const;
export const daysAr = (d: number) => countAr(d, DAYS);
export const hoursAr = (h: number) =>
  h < 1
    ? 'أقل من ساعة'
    : h < 24
      ? countAr(Math.floor(h), HOURS)
      : countAr(Math.floor(h / 24), DAYS);

/** أقصى درجة لمحادثة فيها ضعف في الاستشارة أو الجرعة: غلطة الجرعة مابتعوضهاش باقي البنود. */
export const DOSE_WEAK_CAP = 50;

/** درجة المحادثة من ١٠٠. البند ٢ ممتاز، ١ كويس، ٠ ضعيف، و null يعني مش موجود في المحادثة. */
export function chatScore(
  rates: ReadonlyArray<number | null | undefined>,
  dose: number | null | undefined
) {
  const values = rates.filter((v): v is number => typeof v === 'number');
  const raw = values.length
    ? Math.round((values.reduce((a, b) => a + b, 0) / (values.length * 2)) * 100)
    : 0;
  const capped = dose === 0 && raw > DOSE_WEAK_CAP;
  return { score: capped ? DOSE_WEAK_CAP : raw, capped, rated: values.length };
}

/** ترتيب المميزين: اللي عنده شكوى مفتوحة الأول، وبعده الأعلى صرفًا. */
export function sortVips<T extends { code: string; spendYear: number }>(
  vips: readonly T[],
  openComplaintCodes: ReadonlySet<string>
): T[] {
  return [...vips].sort(
    (a, b) =>
      Number(openComplaintCodes.has(b.code)) - Number(openComplaintCodes.has(a.code)) ||
      b.spendYear - a.spendYear
  );
}
