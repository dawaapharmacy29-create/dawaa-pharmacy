import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Copy, Loader2, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { EmptyState, MiniBox, Panel } from '@/components/dashboard/DashboardPrimitives';
import {
  PROBLEM_KINDS,
  autoMatched,
  groupProblems,
  loadProblemsDay,
  problemKindLabel,
  problemsByPerson,
  problemsReportText,
  type ProblemsDay,
} from '@/lib/purchaseReview/problemsDay';

// «مشاكل المشتريات اليومية»: السيستم فحص كل فاتورة مشتريات وتحويل دخلت من ٩ الصبح امبارح لـ ٩ الصبح،
// والصفحة بتعرض اللي فيه مشكلة بس، مقسم حسب نوع المشكلة، ومعاه نص التقرير للنسخ.

const fmt = (v: number) => v.toLocaleString('ar-EG', { maximumFractionDigits: 0 });
const money = (v: number) => v.toLocaleString('ar-EG', { maximumFractionDigits: 2 });
const time = (v: string | null) =>
  v
    ? new Date(v.replace(' ', 'T')).toLocaleString('ar-EG', {
        weekday: 'short',
        hour: 'numeric',
        minute: '2-digit',
      })
    : '';

export default function PurchaseProblems() {
  // اليوم في اللينك (?day=2026-12-02) عشان أي حد أو أي أداة تفتح تقرير يوم معين على طول.
  const [params, setParams] = useSearchParams();
  const asked = params.get('day') ?? '';
  const day = /^\d{4}-\d{2}-\d{2}$/.test(asked) ? asked : '';
  const setDay = useCallback(
    (v: string) => setParams(v ? { day: v } : {}, { replace: true }),
    [setParams]
  );
  const [data, setData] = useState<ProblemsDay | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const request = useRef(0);

  const load = useCallback(async () => {
    const id = ++request.current;
    setLoading(true);
    try {
      setError('');
      const result = await loadProblemsDay(day || null);
      if (id === request.current) setData(result);
    } catch (e) {
      if (id === request.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (id === request.current) setLoading(false);
    }
  }, [day]);
  useEffect(() => {
    void load();
  }, [load]);

  const groups = useMemo(() => (data ? groupProblems(data.items) : []), [data]);
  const people = useMemo(() => (data ? problemsByPerson(data.items) : []), [data]);

  async function copyReport() {
    if (!data) return;
    try {
      await navigator.clipboard.writeText(problemsReportText(data));
      toast.success('التقرير اتنسخ');
    } catch {
      toast.error('المتصفح منع النسخ');
    }
  }

  const s = data?.summary;
  const auto = s ? autoMatched(s) : 0;
  const autoShare = s && s.transfers ? Math.round((auto / s.transfers) * 100) : 0;

  return (
    <div className="space-y-4" dir="rtl">
      <section className="dawaa-card dawaa-card--raised">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="dawaa-title text-2xl">مشاكل المشتريات والتحويلات</h1>
            <p className="dawaa-caption mt-1 text-xs font-bold">
              السيستم بيفحص كل فاتورة لوحده، والمطابق مش بيظهر هنا.
              {data ? ` الفترة من ${data.from.slice(0, 10)} ٩ ص لـ ${data.to.slice(0, 10)} ٩ ص.` : ''}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="date"
              className="input-field !w-auto"
              aria-label="اليوم"
              value={day || data?.day || ''}
              onChange={(e) => {
                if (e.target.value) setDay(e.target.value);
              }}
            />
            {day ? (
              <button type="button" className="dawaa-tab text-xs" onClick={() => setDay('')}>
                النهارده
              </button>
            ) : null}
            <button
              type="button"
              className="dawaa-badge dawaa-badge--info gap-1 rounded-xl px-3 py-2 text-sm font-black"
              disabled={!data}
              onClick={() => void copyReport()}
            >
              <Copy className="h-4 w-4" /> انسخ التقرير
            </button>
            <button type="button" className="dawaa-tab text-xs" aria-label="تحديث" onClick={() => void load()}>
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>
      </section>

      {error ? (
        <Panel className="p-4">
          <EmptyState label={error} error onRetry={() => void load()} />
        </Panel>
      ) : !data || !s ? (
        <Panel className="p-6">
          <Loader2 className="mx-auto h-6 w-6 animate-spin" />
        </Panel>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            <MiniBox
              label={`تحويلات مطابقة تلقائي من ${fmt(s.transfers)}${s.transfers_auto_approved ? ` · ${fmt(s.transfers_auto_approved)} اتعمدوا لوحدهم` : ''}`}
              value={`${fmt(auto)} (${fmt(autoShare)}٪)`}
              tone="green"
            />
            <MiniBox
              label="تحويلات فيها مشاكل"
              value={fmt(s.transfers_with_problems + s.sales_without_purchase + s.duplicate_sales)}
              tone={s.transfers_with_problems + s.sales_without_purchase + s.duplicate_sales ? 'amber' : 'cyan'}
            />
            <MiniBox
              label={`مشتريات فيها مشاكل من ${fmt(s.purchases)}`}
              value={fmt(s.purchases_with_problems)}
              tone={s.purchases_with_problems ? 'amber' : 'cyan'}
            />
            <MiniBox label="قيمة الفواتير اللي فيها مشاكل" value={`${money(s.problem_money)} ج`} tone="blue" />
          </div>
          {s.transfers_no_details || s.purchases - s.purchases_with_details > 0 ? (
            <p className="text-xs font-bold opacity-75">
              {s.transfers_no_details ? `${fmt(s.transfers_no_details)} تحويل ` : ''}
              {s.purchases - s.purchases_with_details > 0
                ? `${s.transfers_no_details ? 'و' : ''}${fmt(s.purchases - s.purchases_with_details)} فاتورة شراء `
                : ''}
              من غير تفاصيل أصناف، فمااتفحصوش صنف صنف. ارفع تقرير المشتريات بالأصناف.
            </p>
          ) : null}

          {!groups.length ? (
            <Panel className="p-6">
              <EmptyState label="مفيش مشاكل جديدة في الفترة دي" />
            </Panel>
          ) : (
            groups.map((g) => {
              const kind = PROBLEM_KINDS[g.kind];
              const danger = kind?.tone === 'danger';
              return (
                <Panel key={g.kind} className="p-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h2
                      className={`text-base font-black ${
                        danger
                          ? 'text-[var(--dawaa-status-danger-text)]'
                          : 'text-[var(--dawaa-status-warning-text,#b45309)]'
                      }`}
                    >
                      {problemKindLabel(g.kind)} ({fmt(g.items.length)})
                    </h2>
                    {kind?.todo ? <span className="text-xs font-bold opacity-70">{kind.todo}</span> : null}
                  </div>
                  <ul className="mt-2 divide-y divide-[var(--dawaa-theme-border)]">
                    {g.items.map((x) => (
                      <li key={`${x.area}-${x.store ?? ''}-${x.serial}-${x.kind}`} className="py-2 text-sm">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-black">
                          <span>
                            {x.area === 'transfer' ? 'تحويل' : 'شراء'} {x.serial}
                          </span>
                          <span className="opacity-70">{x.branch}</span>
                          <span>{money(x.net)} ج</span>
                          {x.entered_by ? <span className="opacity-80">سجلها: {x.entered_by}</span> : null}
                          {x.sale_seller && x.area === 'transfer' ? (
                            <span className="opacity-80">باعها: {x.sale_seller}</span>
                          ) : null}
                          <span className="text-xs opacity-60">{time(x.at)}</span>
                        </div>
                        <p className="mt-0.5 text-xs font-bold opacity-80">{x.detail}</p>
                      </li>
                    ))}
                  </ul>
                </Panel>
              );
            })
          )}

          {people.length ? (
            <Panel className="p-3">
              <h2 className="text-base font-black">المشاكل حسب اللي سجل الفاتورة</h2>
              <div className="mt-2 flex flex-wrap gap-2">
                {people.map((p) => (
                  <span
                    key={p.name}
                    className="rounded-full bg-[var(--dawaa-theme-soft)] px-3 py-1 text-xs font-black"
                  >
                    {p.name}: {fmt(p.count)}
                  </span>
                ))}
              </div>
            </Panel>
          ) : null}

          {data.older.length ? (
            <Panel className="p-3">
              <h2 className="text-base font-black">مشاكل الفريق سجلها من قبل كده ولسه مفتوحة ({fmt(data.older.length)})</h2>
              <ul className="mt-2 divide-y divide-[var(--dawaa-theme-border)]">
                {data.older.map((o) => (
                  <li key={`${o.area}-${o.serial}`} className="py-2 text-sm">
                    <span className="font-black">
                      {o.area === 'transfer' ? 'تحويل' : 'شراء'} {o.serial}
                    </span>{' '}
                    <span className="opacity-70">
                      {o.branch} {o.at ? `· ${o.at.slice(0, 10)}` : ''}
                      {o.net != null ? ` · ${money(o.net)} ج` : ''}
                      {o.by ? ` · سجلها ${o.by}` : ''}
                    </span>
                    {o.note ? <p className="mt-0.5 text-xs font-bold opacity-80">{o.note}</p> : null}
                  </li>
                ))}
              </ul>
            </Panel>
          ) : null}

          <p className="text-xs font-bold opacity-70">
            التحويلات تتعمد أو تتصلح من{' '}
            <Link to="/customer-service-tasks?tab=transfers" className="underline">
              صفحة التحويلات
            </Link>
            ، والمشتريات من{' '}
            <Link to="/customer-service-tasks?tab=purchases" className="underline">
              فواتير مشتريات امبارح
            </Link>
            .
          </p>
        </>
      )}
    </div>
  );
}
