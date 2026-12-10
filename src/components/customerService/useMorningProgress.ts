import { useCallback, useEffect, useState } from 'react';
import {
  loadPurchaseDay,
  loadTransferDay,
  pairTransfers,
  transferProgress,
} from '@/lib/customerServiceTasks/morning';
import { freshness, loadMorningUploads } from '@/lib/customerServiceTasks/morningFiles';
import { cairoToday } from '@/lib/evaluationLab/reviewSamples';

/** Done out of total; null while loading. */
export type MorningCount = { done: number; total: number } | null;

export const isMorningDone = (count?: MorningCount) => !!count && count.done >= count.total;

/** How far the morning review is: the four files, yesterday's purchase invoices, and the transfers. */
export function useMorningProgress() {
  const [purchases, setPurchases] = useState<MorningCount>(null);
  const [transfers, setTransfers] = useState<MorningCount>(null);
  const [files, setFiles] = useState<MorningCount>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    // ملفات الصبح لوحدها، عشان لو فشلت ماتوقفش باقي البنود.
    loadMorningUploads()
      .then((u) => {
        const f = freshness(u, cairoToday());
        setFiles({ done: Object.values(f).filter(Boolean).length, total: 4 });
      })
      .catch(() => setFiles({ done: 0, total: 4 }));
    try {
      const [p, t] = await Promise.all([loadPurchaseDay(null), loadTransferDay(null)]);
      setPurchases({ done: p.invoices.filter((i) => i.check).length, total: p.invoices.length });
      setTransfers(transferProgress(pairTransfers(t.purchases, t.sales, t)));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setPurchases({ done: 0, total: 0 });
      setTransfers({ done: 0, total: 0 });
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  return { files, purchases, transfers, error, reload: load };
}
