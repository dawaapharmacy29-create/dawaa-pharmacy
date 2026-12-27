import { useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, ChevronDown, ChevronLeft, Wallet } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { EmptyState, Panel } from '@/components/dashboard/DashboardPrimitives';
import type { AccountantVault } from '@/lib/accountantReport';
import {
  currentBalance, money, monthLabel, signedClass, type LedgerSelection, type summarizeMovements,
} from '@/lib/treasurySummary';

type Summary = ReturnType<typeof summarizeMovements>;
type OpenLedger = (filters?: LedgerSelection, vaultCode?: string) => void;

function VaultBalances({ vaults, month, open }: {
  vaults: AccountantVault[]; month: string; open: OpenLedger;
}) {
  const balance = currentBalance(vaults);
  return (
    <Panel className="p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-black">
          <Wallet size={17}/> {vaults.length === 1 ? 'الرصيد الحالي' : 'أرصدة الخزن الحالية'}
          <span className="dawaa-caption text-xs font-normal">منذ الافتتاح</span>
        </h2>
        <strong className={'text-xl tabular-nums ' + (balance == null ? '' : signedClass(balance))}>
          {money(balance)}
        </strong>
      </div>
      {vaults.length > 1 && (
        <div className="treasury-vault-row treasury-vault-labels dawaa-caption">
          <span>الخزنة</span><span>وارد الشهر</span><span>صادر الشهر</span><span>الرصيد الحالي</span>
        </div>
      )}
      {vaults.map(v => (
        <details key={v.code} className="treasury-fold">
          <summary className={vaults.length === 1 ? 'flex items-center justify-between gap-2' : 'treasury-vault-row'}>
            <b>{v.name}</b>
            {vaults.length > 1 ? <>
              <span className="treasury-vault-flow">{money(v.period_incoming)}</span>
              <span className="treasury-vault-flow">{money(v.period_outgoing)}</span>
              <strong className={signedClass(v.balance)}>{money(v.balance)}</strong>
            </> : <span className="dawaa-caption ms-auto text-xs">تفاصيل الخزنة</span>}
            <ChevronDown size={15} aria-hidden/>
          </summary>
          <div className="treasury-expanded">
            <p className="mb-2 font-bold">{monthLabel(month)}</p>
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <div><dt>رصيد بداية الشهر</dt><dd>{money(v.period_opening)}</dd></div>
              <div><dt>وارد الشهر</dt><dd>{money(v.period_incoming)}</dd></div>
              <div><dt>صادر الشهر</dt><dd>{money(v.period_outgoing)}</dd></div>
              <div><dt>رصيد الافتتاح</dt><dd>{money(v.opening_balance)} · <bdi>{v.opening_date || 'بدون تاريخ'}</bdi></dd></div>
              <div><dt>آخر حركة</dt><dd><bdi>{v.last_date || '—'}</bdi></dd></div>
              {v.source_details?.source_closing_date && <div>
                <dt>آخر رصيد في ملف المصدر</dt>
                <dd>{money(v.source_details.source_closing_balance)} · <bdi>{v.source_details.source_closing_date}</bdi></dd>
              </div>}
            </dl>
            <button className="treasury-button mt-3" onClick={() => open({}, v.code)}>
              حركات {v.name} <ChevronLeft size={14}/>
            </button>
          </div>
        </details>
      ))}
      {vaults.some(v => v.period_opening == null) && (
        <p className="treasury-warning-text text-xs">رصيد بداية الشهر غير متاح للخزن التي يبدأ سجلها بعد بداية الفترة.</p>
      )}
    </Panel>
  );
}

function Breakdown({ summary, direction, open }: {
  summary: Summary; direction: 'in' | 'out'; open: OpenLedger;
}) {
  const incoming = direction === 'in';
  const total = incoming ? summary.incoming : summary.outgoing;
  const groups = summary.groups[direction];
  return (
    <section className="min-w-0">
      <h3 className="mb-2 flex items-center gap-2 text-sm font-bold">
        {incoming ? <ArrowDownLeft className="treasury-positive" size={16}/> : <ArrowUpRight className="treasury-negative" size={16}/>}
        {incoming ? 'الوارد' : 'الصادر'}
      </h3>
      {!groups.length && <p className="dawaa-caption text-xs">لا توجد حركات</p>}
      {groups.map(g => (
        <details key={g.name} className="treasury-fold">
          <summary className="treasury-group-row">
            <span className="break-words font-bold">{g.name}</span>
            <span className="dawaa-caption text-xs">{total ? (100 * g.total / total).toLocaleString('ar-EG', { maximumFractionDigits: 1 }) + '٪' : '—'}</span>
            <strong>{money(g.total)}</strong>
            <ChevronDown size={15} aria-hidden/>
          </summary>
          <div className="treasury-expanded">
            <button className="mb-2 flex w-full items-center justify-between gap-2 text-start font-black"
              onClick={() => open({ direction, category: g.name })}>
              عرض كل حركات التصنيف ({g.count.toLocaleString('ar-EG')}) <ChevronLeft size={14}/>
            </button>
            <div className="max-h-60 overflow-y-auto">
              {[...g.items].sort((a, b) => b[1].total - a[1].total).map(([itemName, item]) => (
                <button key={itemName} className="treasury-item"
                  onClick={() => open({ direction, category: g.name, itemName })}>
                  <span className="break-words">{itemName} <small>({item.count.toLocaleString('ar-EG')})</small></span>
                  <b>{money(item.total)}</b>
                </button>
              ))}
            </div>
          </div>
        </details>
      ))}
    </section>
  );
}

export default function TreasuryOverview({ summary, vaults, month, open }: {
  summary: Summary; vaults: AccountantVault[]; month: string; open: OpenLedger;
}) {
  const [daily, setDaily] = useState(false);
  if (!vaults.length) return <EmptyState label="لا توجد خزنة متاحة لهذا الاختيار"/>;
  return (
    <>
      <Panel className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="dawaa-title text-lg">حركة {monthLabel(month)}</h2>
          <button className="flex items-center gap-1 text-xs font-bold" onClick={() => open()}>
            كشف الحركات ({summary.count.toLocaleString('ar-EG')}) <ChevronLeft size={15}/>
          </button>
        </div>
        <div className="treasury-metrics mt-3">
          <button onClick={() => open({ direction: 'in' })}>
            <span><ArrowDownLeft size={15}/> الوارد</span>
            <strong className="treasury-positive">{money(summary.incoming)}</strong>
          </button>
          <button onClick={() => open({ direction: 'out' })}>
            <span><ArrowUpRight size={15}/> الصادر</span>
            <strong className="treasury-negative">{money(summary.outgoing)}</strong>
          </button>
          <div>
            <span>صافي حركة الشهر</span>
            <strong className={signedClass(summary.net)}>{money(summary.net)}</strong>
          </div>
        </div>
      </Panel>
      <VaultBalances vaults={vaults} month={month} open={open}/>
      <Panel className="space-y-4 p-4">
        <div className="flex flex-wrap gap-1" role="group" aria-label="تحليل حركة الشهر">
          <button className={'dawaa-tab text-sm ' + (!daily ? 'is-active' : '')}
            aria-pressed={!daily} onClick={() => setDaily(false)}>حسب التصنيف</button>
          <button className={'dawaa-tab text-sm ' + (daily ? 'is-active' : '')}
            aria-pressed={daily} onClick={() => setDaily(true)}>حسب اليوم</button>
        </div>
        {!summary.count ? <EmptyState label="لا توجد حركات في هذا الشهر"/> : daily ? <>
        <div className="h-64 mt-4" dir="ltr">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={summary.daily}>
              <CartesianGrid
                strokeDasharray="3 3"
                vertical={false}
                stroke="var(--dawaa-theme-border)"
              />
              <XAxis
                dataKey="date"
                tickFormatter={(d) => String(d).slice(8)}
                tick={{ fontSize: 11 }}
              />
              <YAxis
                tickFormatter={(n) => Number(n).toLocaleString('en', { notation: 'compact' })}
                tick={{ fontSize: 11 }}
              />
              <Tooltip
                formatter={(v: number) => money(v)}
                contentStyle={{
                  background: 'var(--dawaa-theme-surface)',
                  borderColor: 'var(--dawaa-theme-border)',
                  borderRadius: 12,
                  color: 'var(--dawaa-theme-text)',
                }}
              />
              <Legend />
              <Bar
                isAnimationActive={false}
                dataKey="incoming"
                name="الوارد"
                fill="var(--dawaa-theme-primary)"
                radius={[4, 4, 0, 0]}
              />
              <Bar
                isAnimationActive={false}
                dataKey="outgoing"
                name="الصادر"
                fill="var(--dawaa-status-warning-text)"
                radius={[4, 4, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
          <div className="max-h-72 overflow-y-auto">
            <div className="treasury-day-row dawaa-caption">
              <span>اليوم</span><span>الوارد</span><span>الصادر</span><span>الصافي</span>
            </div>
            {summary.daily.map(d => (
              <button className="treasury-day-row treasury-item" key={d.date}
                onClick={() => open({ from: d.date, to: d.date })}>
                <bdi>{d.date.slice(8)} / {d.date.slice(5,7)}</bdi>
                <span>{money(d.incoming)}</span><span>{money(d.outgoing)}</span>
                <strong className={signedClass(d.incoming - d.outgoing)}>{money(d.incoming - d.outgoing)}</strong>
              </button>
            ))}
          </div>
        </> : <div className="grid gap-5 lg:grid-cols-2 lg:gap-8">
          <Breakdown summary={summary} direction="in" open={open}/>
          <Breakdown summary={summary} direction="out" open={open}/>
        </div>}
      </Panel>
    </>
  );
}
