import { TriangleAlert } from 'lucide-react';
import type { InvoiceAlert } from '@/lib/customerServiceTasks/morning';

/** The warnings on one invoice: entered twice, or a selling price that changed. */
export default function InvoiceAlerts({ alerts }: { alerts?: InvoiceAlert[] }) {
  if (!alerts?.length) return null;
  return (
    <ul className="mt-1 space-y-1">
      {alerts.map((a) => (
        <li key={a.text} className="flex items-start gap-1 rounded-lg bg-[var(--dawaa-status-warning-bg,#fef3c7)] px-2 py-1 text-xs font-bold text-[var(--dawaa-status-warning-text,#b45309)]">
          <TriangleAlert size={13} className="mt-0.5 shrink-0" /> {a.text}
        </li>
      ))}
    </ul>
  );
}
