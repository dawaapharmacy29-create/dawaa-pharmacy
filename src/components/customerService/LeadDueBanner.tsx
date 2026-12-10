import { useEffect, useState } from 'react';
import { loadDue } from '@/lib/customerServiceTasks/leadWorkspace';

// فوق «النهارده»: لو فيه عملاء ميعاد متابعتهم جه، سطر واحد يفتح «عملائي».
export default function LeadDueBanner({ onOpen }: { onOpen: () => void }) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    let alive = true;
    loadDue()
      .then((d) => alive && setCount(d.length))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  if (!count) return null;
  return (
    <button
      type="button"
      onClick={onOpen}
      className="dawaa-card flex w-full items-center gap-2 border-[var(--dawaa-status-danger-border)] p-3 text-right"
    >
      <span className="text-base font-black">
        {count.toLocaleString('ar-EG')} عميل ميعاد متابعتهم جه
      </span>
      <span className="btn-primary mr-auto text-sm">افتحي عملائي</span>
    </button>
  );
}
