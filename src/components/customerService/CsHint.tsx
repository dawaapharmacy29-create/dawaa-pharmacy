import type { ReactNode } from 'react';
import { Info } from 'lucide-react';

// شرح الصفحات بيتقري مرة واحدة: بيفضل مقفول تحت زرار صغير عشان الأرقام تبان الأول.
export default function CsHint({
  children,
  label = 'إزاي بيشتغل؟',
  className = '',
}: {
  children: ReactNode;
  label?: string;
  className?: string;
}) {
  return (
    <details className={`text-xs font-bold text-[var(--dawaa-theme-muted)] ${className}`}>
      <summary className="inline-flex cursor-pointer select-none list-none items-center gap-1 hover:text-[var(--dawaa-theme-text)] [&::-webkit-details-marker]:hidden">
        <Info size={14} />
        {label}
      </summary>
      <div className="mt-1 leading-6">{children}</div>
    </details>
  );
}

/** جزء بيتفتح وقت الحاجة بس (إعدادات، عروض، جداول طويلة). */
export function CsFold({
  title,
  meta,
  children,
  defaultOpen = false,
}: {
  title: string;
  meta?: ReactNode;
  children: ReactNode;
  defaultOpen?: boolean;
}) {
  return (
    <details open={defaultOpen} className="group dawaa-card dawaa-card--raised rounded-3xl">
      <summary className="flex cursor-pointer select-none list-none items-center gap-2 p-4 [&::-webkit-details-marker]:hidden">
        <span className="text-base font-black">{title}</span>
        {meta ? (
          <span className="text-xs font-bold text-[var(--dawaa-theme-muted)]">{meta}</span>
        ) : null}
        <span className="mr-auto text-xs font-black text-[var(--dawaa-theme-muted)]">
          <span className="group-open:hidden">افتح ▾</span>
          <span className="hidden group-open:inline">اقفل ▴</span>
        </span>
      </summary>
      <div className="px-4 pb-4">{children}</div>
    </details>
  );
}
