import { z } from 'zod';
import { supabase } from '../supabase';
import { monthRange } from './ledger';
import { reviewNames, type Action, type Kind, type Review } from './cashReviews';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const cents = z.number().int().safe();
const subject = z.object({
  date,
  kind: z.custom<Kind>((k) => typeof k === 'string' && Object.hasOwn(reviewNames, k)),
  gap: cents,
  basis: z.string().min(1),
});
const entry = z.object({
  date,
  vault: z.string(),
  id: z.string().min(1),
  direction: z.enum(['in', 'out']),
  cents: cents.positive(),
  description: z.string().nullable(),
  classification: z.string(),
  category: z.string().nullable(),
});
const rows = z.array(
  z
    .object({
      id: z.string().uuid(),
      vault: z.enum(['shokry', 'shamy']),
      subject,
      peer: subject.nullable(),
      entry: entry.nullable(),
      cents: cents.nonnegative(),
      note: z.string(),
      actor: z.string(),
      created: z.string(),
      voided: z.string().nullable(),
      voidedBy: z.string().nullable(),
      valid: z.boolean(),
    })
    .refine((r) =>
      r.cents > 0
        ? !!r.entry &&
          r.entry.vault === r.vault &&
          r.cents <= Math.abs(r.subject.gap) &&
          r.cents <= r.entry.cents &&
          (!r.peer || r.cents <= Math.abs(r.peer.gap))
        : !r.entry && !r.peer
    )
);
export async function fetchReviews(from: string, to: string): Promise<Review[]> {
  const { data, error } = await supabase.rpc('get_cash_audit_reviews_v1', {
    p_from: from + '-01',
    p_to: monthRange(to + '-01').to,
  });
  if (error)
    throw new Error(
      error.message?.includes('shorter_period_required')
        ? 'اختار فترة أقصر لعرض المراجعات.'
        : 'تعذّر تحميل سجل المراجعات. الفروق معروضة بالكامل من غير خصم أي ربط.'
    );
  const parsed = rows.safeParse(data?.reviews);
  if (!parsed.success || new Set(parsed.data.map((r) => r.id)).size !== parsed.data.length)
    throw new Error('سجل المراجعات غير مكتمل. حدّث الصفحة.');
  return parsed.data as Review[];
}
export async function persistReview(action: Action, canEdit: boolean) {
  if (!canEdit) throw new Error('حفظ المراجعات محتاج صلاحية إدارة المشتريات.');
  const { data, error } = await supabase.rpc('save_cash_audit_review_v1', { p_action: action });
  if (error || data !== action.id) {
    const msg = error?.message || '';
    if (msg.includes('not_authorized'))
      throw new Error('راجع صلاحية إدارة المشتريات وجلسة الدخول.');
    if (msg.includes('entry_used'))
      throw new Error('القيد اتربط قبل كده أو اتغيّر. حدّث البيانات وراجع المتاح منه.');
    if (/review_conflict|entry_changed/.test(msg))
      throw new Error('الفرق أو القيد اتغيّر. حدّث البيانات وراجع السجل قبل الحفظ.');
    throw new Error('تعذّر تأكيد الحفظ. حدّث السجل قبل إعادة المحاولة.');
  }
}
