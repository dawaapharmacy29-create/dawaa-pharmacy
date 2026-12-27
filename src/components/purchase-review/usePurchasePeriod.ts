import { useEffect, useMemo, useState } from 'react';
import {
  allPayments,
  monthRange,
  monthSummary,
  type PurchaseReviewData,
} from '@/lib/purchaseReview/ledger';

// Both month views use the same period, included invoices and payment dates.
export function usePurchasePeriod(
  data: PurchaseReviewData,
  today: string,
  onNeedFrom: (from: string) => void
) {
  const [monthOffset, setMonthOffset] = useState(0);
  const [custom, setCustom] = useState<{ from: string; to: string } | null>(null);
  const range = useMemo(
    () => custom ?? monthRange(today, monthOffset),
    [custom, today, monthOffset]
  );
  // A period starting before the loaded data asks the server for more.
  useEffect(() => {
    if (range.from < data.from) onNeedFrom(range.from);
  }, [range.from, data.from, onNeedFrom]);
  const through = range.to > today ? today : range.to;
  const month = useMemo(
    () => monthSummary(data, { from: range.from, to: through }),
    [data, range.from, through]
  );
  const payments = useMemo(() => {
    const sums = new Map<string, { cash: number; manual: number; count: number }>();
    for (const p of allPayments(data)) {
      if (p.amount <= 0 || p.paid_on < range.from || p.paid_on > through) continue;
      const key = p.supplier_code + '|' + p.branch;
      const group = sums.get(key) ?? { cash: 0, manual: 0, count: 0 };
      group[p.source === 'treasury' ? 'cash' : 'manual'] += p.amount;
      group.count++;
      sums.set(key, group);
    }
    return sums;
  }, [data, range.from, through]);
  return { monthOffset, setMonthOffset, custom, setCustom, range, through, month, payments };
}
