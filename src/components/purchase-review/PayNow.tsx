import { useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Panel } from '@/components/dashboard/DashboardPrimitives';
import {
  DUE_SOON_DAYS,
  type CashPlan,
  type PayItem,
  type TreasuryItem,
} from '@/lib/purchaseReview/ledger';
import { count, dayLabel, money, shortBranch, weekdayLabel } from './shared';

// «المطلوب دفعه»: three numbers and who to pay this week, one row per supplier (both branches together).
// Suppliers under SMALL fold into one line so the big ones stay on top.

const SMALL = 5000;

export default function PayNow({
  plan,
  items: urgent,
  flexible,
  pending,
  onReview,
  treasury,
  treasuryError,
  today,
  onOpenSupplier,
}: {
  plan: CashPlan;
  items: PayItem[];
  flexible: PayItem[];
  pending: TreasuryItem[];
  onReview: () => void;
  treasury: number | null;
  treasuryError: string | null;
  today: string;
  onOpenSupplier: (code: string) => void;
}) {
  const [showSmall, setShowSmall] = useState(false);
  const [later, setLater] = useState(false);
  const items = later ? flexible : urgent;
  const need = urgent.reduce((s, i) => s + i.urgent, 0);
  const canWait = flexible.reduce((s, i) => s + i.amount, 0);
  const small = items.filter((i) => i.amount < SMALL);
  const shown = showSmall ? items : items.filter((i) => i.amount >= SMALL);
  const gap = treasury == null ? null : treasury - need;

  return (
    <div className="space-y-4">
      <div className="grid gap-2 sm:grid-cols-3">
        <Big
          label="رصيد شكري والشامي الدفتري"
          note={treasuryError ?? 'من التقارير المجمعة، راجع المتاح فعليًا'}
        >
          {treasury == null ? '—' : money(treasury)}
        </Big>
        <Big
          label={`مطلوب تدفعه لحد ${count(DUE_SOON_DAYS)} أيام`}
          note={[
            plan.overdue > 0.5 ? `منه ${money(plan.overdue)} متأخر` : 'مفيش متأخر',
            `وينتهي موعد ${money(need - plan.overdue)} خلال الأسبوع`,
          ]
            .filter(Boolean)
            .join(' · ')}
          tone={plan.overdue > 0.5 ? 'danger' : 'warning'}
        >
          {money(need)}
        </Big>
        <Big
          label={
            gap == null
              ? 'الفرق الدفتري'
              : gap >= 0
                ? 'فائض دفتري بعد المطلوب'
                : 'فجوة دفترية بعد المطلوب'
          }
          tone={gap == null ? undefined : gap >= 0 ? 'success' : 'danger'}
        >
          {gap == null ? '—' : money(Math.abs(gap))}
        </Big>
      </div>

      {pending.length > 0 && (
        <Panel className="p-4">
          <p className="font-bold">
            صادر غير مربوط من بداية المتابعة · {money(pending.reduce((n, t) => n + t.total, 0))}
          </p>
          <p>خُصم من الخزنة بالفعل. راجع المستفيد قبل تكرار الدفع. ربط البند بيشمل كل حركاته.</p>
          <button className="dawaa-tab text-sm" onClick={onReview}>
            مراجعة البنود المعلقة
          </button>
        </Panel>
      )}
      <Panel className="p-4">
        <div className="mb-3 flex flex-wrap gap-2">
          {[false, true].map((x) => (
            <button
              type="button"
              key={String(x)}
              aria-pressed={later === x}
              className={`dawaa-tab text-sm ${later === x ? 'is-active' : ''}`}
              onClick={() => {
                setLater(x);
                setShowSmall(false);
              }}
            >
              {x ? 'مهلة أطول، خارج المطلوب' : 'متأخر أو آخر موعده خلال أسبوع'} ·{' '}
              {money(x ? canWait : need)}
            </button>
          ))}
        </div>
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="dawaa-title text-lg">
            {later ? 'متاح دفعه وممكن يستنى' : 'المطلوب خلال الأسبوع'}
          </h2>
          <p className="dawaa-caption text-xs font-bold">اضغط على المورد تشوف فواتيره ودفعاته</p>
        </div>
        {items.length ? (
          <ul className="space-y-1.5">
            {shown.map((i) => (
              <li key={i.code}>
                <button
                  type="button"
                  onClick={() => onOpenSupplier(i.code)}
                  className="dawaa-theme-border flex w-full flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-start"
                  style={{
                    background: i.overdue
                      ? 'var(--dawaa-status-danger-bg)'
                      : 'var(--dawaa-theme-surface)',
                  }}
                >
                  <span className="min-w-0">
                    <span className="block text-sm font-black">{i.name}</span>
                    <span className="dawaa-caption block text-[11px] font-bold">
                      {i.branches
                        .map((b) => `${shortBranch(b.branch)} ${money(b.amount)}`)
                        .join(' · ')}
                      {i.running ? ` · لسه بيتجمع لحد ${dayLabel(i.runningTo ?? today)}` : ''}
                    </span>
                    {pending
                      .filter((t) => t.suggestion?.code === i.code)
                      .map((t) =>
                        i.branches.map((b) =>
                          t.branches[b.branch] ? (
                            <span
                              key={t.category + b.branch}
                              className="block text-xs font-black text-[var(--dawaa-status-danger-text)]"
                            >
                              راجع قبل الدفع · {shortBranch(b.branch)} · {t.category} ·{' '}
                              {money(t.branches[b.branch]!)} معلق، تشابه اسم فقط
                            </span>
                          ) : null
                        )
                      )}
                    {i.credits.length ? (
                      <span className="block text-[11px] font-black text-[var(--dawaa-status-success-text)]">
                        {i.credits
                          .map((c) => `${shortBranch(c.branch)} طالع لينا ${money(c.amount)}`)
                          .join(' · ')}{' '}
                        · راجعها قبل ما تدفع
                      </span>
                    ) : null}
                  </span>
                  <span className="flex shrink-0 items-center gap-2">
                    <span
                      className={`dawaa-badge ${i.overdue ? 'dawaa-badge--danger' : 'dawaa-badge--warning'} text-[11px]`}
                    >
                      {i.overdue ? (
                        <>
                          <AlertTriangle className="h-3 w-3" /> متأخر من {dayLabel(i.last)}
                        </>
                      ) : i.due <= today ? (
                        i.last === today ? (
                          'آخر يوم النهارده'
                        ) : (
                          `لحد ${dayLabel(i.last)}`
                        )
                      ) : i.last !== i.due ? (
                        `${weekdayLabel(i.due)} لـ ${dayLabel(i.last)}`
                      ) : (
                        weekdayLabel(i.due)
                      )}
                    </span>
                    <span className="text-base font-black tabular-nums">{money(i.amount)}</span>
                  </span>
                </button>
              </li>
            ))}
            {small.length && !showSmall ? (
              <li>
                <button
                  type="button"
                  onClick={() => setShowSmall(true)}
                  className="dawaa-theme-border flex w-full items-center justify-between gap-2 rounded-xl border border-dashed px-3 py-2 text-start text-xs font-bold"
                >
                  <span>
                    و{count(small.length)} موردين صغيرين (كل واحد أقل من {money(SMALL)})
                  </span>
                  <span className="text-sm font-black tabular-nums">
                    {money(small.reduce((s, i) => s + i.amount, 0))}
                  </span>
                </button>
              </li>
            ) : null}
          </ul>
        ) : (
          <p className="dawaa-caption text-sm font-bold">
            {later ? 'لا توجد مبالغ بمهلة أطول' : 'لا توجد مبالغ مستحقة الأسبوع ده'}
          </p>
        )}
        <p className="dawaa-caption mt-3 text-xs font-bold">
          علينا كله {money(plan.owed)}
          {plan.running > 0.5 ? ` · منه ${money(plan.running)} فواتير الشهر ده لسه بتتجمع` : ''}
          {plan.later > 0.5 ? ` · و${money(plan.later)} ميعادها بعد الأسبوع ده` : ''}
        </p>
      </Panel>
    </div>
  );
}

function Big({
  label,
  note,
  tone,
  children,
}: {
  label: string;
  note?: string;
  tone?: 'danger' | 'warning' | 'success';
  children: React.ReactNode;
}) {
  return (
    <div
      className="rounded-2xl p-4"
      style={{
        background: tone ? `var(--dawaa-status-${tone}-bg)` : 'var(--dawaa-theme-surface-raised)',
      }}
    >
      <p className="dawaa-caption text-xs font-black">{label}</p>
      <p
        className="text-3xl font-black tabular-nums"
        style={{ color: tone ? `var(--dawaa-status-${tone}-text)` : 'var(--dawaa-theme-heading)' }}
      >
        {children}
      </p>
      {note ? <p className="dawaa-caption text-xs font-bold">{note}</p> : null}
    </div>
  );
}
