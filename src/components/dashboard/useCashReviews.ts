import { useEffect, useRef, useState } from 'react';
import { fetchReviews, persistReview } from '@/lib/purchaseReview/cashReviewService';
import type { Action, Review } from '@/lib/purchaseReview/cashReviews';

export function useCashReviews(range: { from: string; to: string; rev: number }, canEdit: boolean) {
  const [data, setData] = useState<Review[] | null>(null);
  const [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const active = useRef(0),
    pending = useRef(false);
  useEffect(() => {
    const token = ++active.current;
    setData(null);
    setError('');
    setNotice('');
    void fetchReviews(range.from, range.to)
      .then((rows) => {
        if (active.current === token) setData(rows);
      })
      .catch((e) => {
        if (active.current === token)
          setError(e instanceof Error ? e.message : 'تعذّر تحميل المراجعات.');
      });
    return () => {
      active.current = token + 1;
    };
  }, [range]);
  async function save(action: Action) {
    if (pending.current || !data || !canEdit) return false;
    pending.current = true;
    setSaving(true);
    setNotice('');
    const token = active.current;
    let saved = false;
    try {
      await persistReview(action, canEdit);
      saved = true;
      const rows = await fetchReviews(range.from, range.to);
      if (active.current !== token) return false;
      const record = rows.find((r) => r.id === action.id);
      if (!record || (action.op === 'void') !== !!record.voided) throw new Error();
      setData(rows);
      setNotice(
        action.op === 'void'
          ? 'اتلغى الربط ورجع المبلغ للمراجعة.'
          : !action.cents
            ? 'اتحفظت الملاحظة. المبلغ لسه مفتوح.'
            : !record.valid
              ? 'اتحفظت المراجعة لكن القيد اتغيّر. راجع الربط.'
              : 'اتحفظ الربط في سجل المراجعات واتحدّث المتبقي.'
      );
      return true;
    } catch (e) {
      if (active.current === token) {
        if (saved) {
          setData(null);
          setError('تم الحفظ لكن تعذّر تأكيد السجل الجديد. حدّث البيانات.');
        } else setNotice(e instanceof Error ? e.message : 'تعذّر تأكيد الحفظ. حدّث السجل.');
      }
      return false;
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }
  return { data, error, notice, saving, save };
}
