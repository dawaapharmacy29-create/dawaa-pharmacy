import type { Incentive3000, Incentive3000Key } from '@/lib/evaluationLab/incentive3000';

const LABELS: Record<Incentive3000Key, string> = {
  branch_target: 'مبيعات الفرع',
  conversation_quality: 'المحادثات',
  invoice_review: 'مراجعة الكاميرات',
  followup_requests: 'طلبات المتابعة',
  avg_invoice_target: 'متوسط الفاتورة',
};
const egp = (value: number) => `${Math.round(value).toLocaleString('ar-EG')} ج`;

/** v8.0: the doctor's incentive line by line, in EGP, then the attendance share. */
export function Incentive3000Details({ scheme }: { scheme: Incentive3000 }) {
  const { presence } = scheme;
  return (
    <div className="mt-3 rounded-xl border border-[var(--dawaa-theme-border)] p-3 text-xs font-bold">
      <div className="flex items-center justify-between gap-2 text-sm font-black text-[var(--dawaa-theme-heading)]"><span>الحافز</span><span>{egp(scheme.total)}</span></div>
      <ul className="mt-2 space-y-1.5">
        {scheme.items.map((item) => (
          <li key={item.key} className="flex items-center justify-between gap-2">
            <span>{LABELS[item.key]}{item.missing ? <span className="dawaa-theme-muted"> · لسه ما اتقاسش</span> : null}</span>
            <span className="shrink-0">{egp(item.amount)} <span className="dawaa-theme-muted">من {egp(item.max)}</span></span>
          </li>
        ))}
        <li className="flex items-center justify-between gap-2 border-t border-[var(--dawaa-theme-border)] pt-1.5">
          <span>أيام الحضور: {presence.days.toLocaleString('ar-EG')}{presence.leaveDays ? ` + ${presence.leaveDays.toLocaleString('ar-EG')} إجازة` : ''}{presence.projectedDays !== presence.days + presence.leaveDays ? ` (متوقع ${presence.projectedDays.toLocaleString('ar-EG')})` : ''}</span>
          <span className="shrink-0">× {Math.round(presence.factor * 100).toLocaleString('ar-EG')}٪</span>
        </li>
      </ul>
    </div>
  );
}
