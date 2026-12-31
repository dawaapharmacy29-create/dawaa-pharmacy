import type { ReactNode } from 'react';

export const n = (x: number) => Math.round(x).toLocaleString('ar-EG');
/** مبلغ صغير بكسر واحد: ٤٫٥ */
export const n1 = (x: number) => x.toLocaleString('ar-EG', { maximumFractionDigits: 1 });
export const short = (branch: string) => branch.replace('فرع ', '');

type Tone = 'danger' | 'warning' | 'success';
export function Tag({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span
      className="shrink-0 rounded-full px-2.5 py-0.5 text-xs font-black"
      style={{
        background: `var(--dawaa-status-${tone}-bg)`,
        color: `var(--dawaa-status-${tone}-text)`,
      }}
    >
      {children}
    </span>
  );
}

/** pace: المستوى قصاد الأيام اللي فاتت، لو الشريط نفسه بيقيس الشهر كله. */
export function Bar({ share, pace = share }: { share: number; pace?: number }) {
  const tone = pace >= 0.9 ? 'success' : pace >= 0.7 ? 'warning' : 'danger';
  return (
    <div
      className="mt-1.5 h-1.5 overflow-hidden rounded-full"
      style={{ background: 'var(--dawaa-theme-border)' }}
    >
      <div
        className="h-full rounded-full"
        style={{
          width: `${Math.min(100, Math.round(share * 100))}%`,
          background: `var(--dawaa-status-${tone}-text)`,
        }}
      />
    </div>
  );
}

export function Card({ children }: { children: ReactNode }) {
  return (
    <li className="dawaa-card list-none space-y-2" style={{ padding: 12 }}>
      {children}
    </li>
  );
}

export function Head({
  title,
  meta,
  tag,
  onOpen,
}: {
  title: string;
  meta?: string;
  tag?: ReactNode;
  onOpen?: () => void;
}) {
  return (
    <div className="flex items-start justify-between gap-2">
      <div className="min-w-0">
        {onOpen ? (
          <button
            type="button"
            className="text-base font-black underline-offset-4 hover:underline"
            onClick={onOpen}
          >
            {title}
          </button>
        ) : (
          <div className="text-base font-black">{title}</div>
        )}
        {meta ? (
          <div className="text-xs font-bold text-[var(--dawaa-theme-muted)]">{meta}</div>
        ) : null}
      </div>
      {tag}
    </div>
  );
}

export function Btn({
  on,
  disabled,
  onClick,
  children,
}: {
  on?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={on}
      className={`${on ? 'btn-primary' : 'btn-secondary'} px-3 py-1.5 text-sm disabled:opacity-50`}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

export function Chips<T extends string>({
  value,
  onChange,
  items,
}: {
  value: T;
  onChange: (v: T) => void;
  items: Array<[T, string]>;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {items.map(([key, label]) => (
        <button
          key={key}
          type="button"
          aria-pressed={value === key}
          className={`${value === key ? 'btn-primary' : 'btn-secondary'} rounded-full px-3 py-1 text-xs`}
          onClick={() => onChange(key)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export function Title({ children, side }: { children: ReactNode; side?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2 pt-1">
      <h3 className="text-base font-black">{children}</h3>
      {side ? (
        <span className="text-xs font-bold text-[var(--dawaa-theme-muted)]">{side}</span>
      ) : null}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="dawaa-card p-4 text-center text-sm font-black text-[var(--dawaa-status-success-text)]">
      {children}
    </div>
  );
}

export function Box({ children }: { children: ReactNode }) {
  return (
    <div className="space-y-2 rounded-xl border border-[var(--dawaa-theme-border)] p-3">
      {children}
    </div>
  );
}

export function Input({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
}) {
  return (
    <input
      className="input-field w-full text-sm"
      value={value}
      placeholder={placeholder}
      aria-label={placeholder}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}
