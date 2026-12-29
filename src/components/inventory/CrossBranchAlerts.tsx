import { useEffect, useState } from 'react';
import { BellRing, ChevronDown, Search } from 'lucide-react';
import { Panel } from '@/components/dashboard/DashboardPrimitives';
import type { InventoryWorkspaceHeader } from '@/lib/inventory/stock';
import {
  crossPageSize,
  loadCrossBranch,
  type CrossMatch,
  type CrossReport,
  type CrossRisk,
  type CrossView,
} from '@/lib/inventory/crossBranch';

type Props = {
  upload: InventoryWorkspaceHeader['upload'];
  branch: string;
  onRefresh: () => void;
  onReview: (code: string) => void;
};
const count = (v: number) => v.toLocaleString('ar-EG', { maximumFractionDigits: 3 });
const date = (v: string | null) => (v ? v.split('-').reverse().join('/') : 'غير متاح');
const short = (s: string) => s.replace('فرع ', '');
const views = [
  ['bought', 'اتشرى في الفرع التاني'],
  ['sold', 'بيتباع في الفرع التاني'],
  ['empty', 'بيتباع ومفيش رصيد ظاهر هناك'],
] as const;
const risks = [
  ['all', 'كل الحالات'],
  ['dead', 'راكد'],
  ['over', 'أوفر ستوك'],
  ['near', 'نير إكسبير'],
] as const;
const numberOrGap = (v: number | null) => (v == null ? 'لا توجد حركة مسجلة' : count(v));
const button = (active: boolean) =>
  'rounded-xl border px-3 py-2 text-sm font-bold ' +
  (active
    ? 'border-[var(--dawaa-theme-primary)] bg-[var(--dawaa-theme-soft)]'
    : 'border-[var(--dawaa-theme-border)]');

function Match({ r, onReview }: { r: CrossMatch; onReview: Props['onReview'] }) {
  return (
    <article className="rounded-xl border border-[var(--dawaa-theme-border)] p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <bdi className="break-all font-black">{r.name || r.code}</bdi>
        <span className="dawaa-caption">
          كود <bdi>{r.code}</bdi>
        </span>
        {r.dead && <span className="dawaa-badge dawaa-badge--danger">راكد</span>}
        {r.excess && <span className="dawaa-badge dawaa-badge--warning">أوفر ستوك</span>}
        {r.near_qty > 0 && (
          <span className="dawaa-badge dawaa-badge--warning">
            نير إكسبير · {count(r.near_qty)} · أقرب تاريخ <bdi>{date(r.near_date)}</bdi>
          </span>
        )}
      </div>
      <div className="mt-2 grid items-start gap-3 text-xs leading-6 md:grid-cols-3">
        <div>
          <b className="text-sm">{short(r.src)} · مكان الرصيد</b>
          <p>
            الرصيد الحالي {r.listed ? count(r.qty) : 'غير ظاهر'} {r.unit}{' '}
            {r.listed && ' · منه في مخزن الدكتور ' + count(r.warehouse)}
          </p>
          <p>
            أقرب صلاحية سارية <bdi>{date(r.next_expiry)}</bdi>
          </p>
          {r.prior && (
            <p className="font-bold">
              رصيد قبل الفاتورة · {count(r.risk_qty)} في <bdi>{date(r.risk_day)}</bdi>
            </p>
          )}
        </div>
        <div>
          <b className="text-sm">
            {short(r.dst)} · {r.invoice_day ? 'الفرع المشتري' : 'الفرع اللي باع'}
          </b>
          <p>
            الرصيد الحالي {r.other_listed ? count(r.other_qty) : 'غير ظاهر في الملف'} · صافي البيع{' '}
            {numberOrGap(r.sold)}
          </p>
          {r.last_sale && (
            <p>
              آخر بيع خلال الفترة <bdi>{date(r.last_sale)}</bdi>
            </p>
          )}
          {r.empty_target && r.sold > 0 && (
            <b className="text-[var(--dawaa-status-success-text)]">أولوية مراجعة للتحويل</b>
          )}
        </div>
        <div>
          {r.invoice_day ? (
            <>
              <b>
                اشترى {count(r.bought)} · <bdi>{date(r.invoice_day)}</bdi>
              </b>
              <p>
                {r.supplier} · فاتورة <bdi>{r.serial}</bdi> · {r.store}
              </p>
              <p className="font-bold text-[var(--dawaa-status-warning-text)]">
                {r.prior ? 'التصنيف من ملف سابق للفاتورة' : 'تطابق مع الرصيد الحالي فقط'}
              </p>
            </>
          ) : (
            <>
              <b>
                في {short(r.src)} · {count(r.dated)} بتاريخ صلاحية متبقي عليه ٩٠ يوم على الأقل
              </b>
              <p>راجع احتياج الفرعين والتشغيلات قبل التحويل.</p>
            </>
          )}
          {r.check_units ? (
            <p className="font-bold">راجع الوحدة أو الرصيد السالب أولًا.</p>
          ) : (
            r.qty > 0 && (
              <button type="button" className="btn-secondary mt-1 text-xs" onClick={() => onReview(r.code)}>
                مراجعة التحويل بالكود ←
              </button>
            )
          )}
        </div>
      </div>
    </article>
  );
}

export default function CrossBranchAlerts({ upload, branch, onReview, onRefresh }: Props) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<CrossView>('bought');
  const [days, setDays] = useState<7 | 30>(7);
  const [risk, setRisk] = useState<CrossRisk>('all');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [response, setResponse] = useState<{ key: string; data?: CrossReport; error?: string }>();
  const key = JSON.stringify([upload.day, upload.at, branch, view, days, risk, query.trim(), page]);
  const current = response?.key === key ? response : null;
  const data = current?.data;
  useEffect(() => {
    let active = true;
    const timer = setTimeout(
      () => {
        void loadCrossBranch(upload, branch, view, days, risk, query.trim(), page)
          .then((data) => {
            if (active) setResponse({ key, data });
          })
          .catch((e) => {
            if (active) setResponse({ key, error: e instanceof Error ? e.message : 'تعذّر تحميل التنبيهات' });
          });
      },
      query.trim() ? 350 : 80,
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [upload, branch, view, days, risk, query, key, page]);
  const coverage = data?.coverage.filter((c) => c.branch !== branch);
  const missing = coverage?.some((c) => !c.sales_day || !c.purchases_day || c.purchases_day < data.start);
  return (
    <Panel>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="dawaa-title flex items-center gap-2 text-lg">
            <BellRing size={20} />
            تنبيهات الشراء والبيع بين الفرعين
          </h2>
          <p className="dawaa-caption mt-1 text-xs">
            مكان الراكد أو الفائض أو قرب الصلاحية · {branch || 'الاتجاهين'} · آخر{' '}
            {days === 7 ? '٧ أيام' : '٣٠ يوم'}
            {data && (
              <>
                {' '}
                · <bdi>{date(data.start)}</bdi> إلى <bdi>{date(data.today)}</bdi>
              </>
            )}
          </p>
        </div>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => {
            if (open) {
              setRisk('all');
              setQuery('');
              setPage(0);
            }
            setOpen(!open);
          }}
          className="btn-secondary flex items-center gap-2 text-sm"
        >
          {open ? 'إخفاء التفاصيل' : 'مراجعة الأصناف'}
          <ChevronDown size={15} />
        </button>
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-3">
        {views.map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={
              button(open && id === view) + ' flex flex-wrap items-center justify-between gap-2 text-right'
            }
            aria-pressed={open && id === view}
            onClick={() => {
              setOpen(true);
              setView(id);
              setPage(0);
            }}
          >
            {label}
            <b
              className={
                'text-lg ' + (id === 'bought' && data?.bought ? 'text-[var(--dawaa-status-warning-text)]' : '')
              }
            >
              {data ? count(data[id]) : '—'}
            </b>
          </button>
        ))}
      </div>
      {!current ? (
        <p role="status" className="mt-2 text-xs">
          مراجعة الأرصدة والفواتير…
        </p>
      ) : current.error ? (
        <p role="alert" className="mt-2 text-sm">
          {current.error}{' '}
          <button className="btn-secondary" type="button" onClick={onRefresh}>
            تحديث البيانات
          </button>
        </p>
      ) : null}
      {data && (
        <p className="dawaa-caption mt-2 text-xs leading-5">
          كل كود مرة لكل اتجاه. من حالات الشراء، {count(data.prior)} لها رصد سابق للفاتورة. الباقي للمراجعة حسب
          الرصيد الحالي فقط.{missing && ' بعض ملفات البيع أو المشتريات ناقصة.'}
        </p>
      )}
      {open && (
        <div className="mt-3 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            {([7, 30] as const).map((n) => (
              <button
                type="button"
                key={n}
                aria-pressed={days === n}
                className={button(days === n)}
                onClick={() => {
                  setDays(n);
                  setPage(0);
                }}
              >
                {n === 7 ? '٧ أيام' : '٣٠ يوم'}
              </button>
            ))}
            <select
              aria-label="تصنيف الصنف"
              value={risk}
              className="input-field !w-auto text-sm"
              onChange={(e) => {
                setRisk(e.target.value as CrossRisk);
                setPage(0);
              }}
            >
              {risks.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
            <label className="relative w-full sm:w-auto sm:min-w-52 sm:flex-1">
              <Search size={16} className="absolute right-2 top-3" />
              <input
                aria-label="بحث في تنبيهات الفروع"
                className="input-field min-w-0 !pr-8 text-sm"
                maxLength={80}
                placeholder="اسم أو كود أو فاتورة أو مورد"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPage(0);
                }}
              />
            </label>
            {(query || risk !== 'all') && (
              <button
                className="btn-secondary text-xs"
                type="button"
                onClick={() => {
                  setRisk('all');
                  setQuery('');
                  setPage(0);
                }}
              >
                مسح الفلاتر
              </button>
            )}
          </div>
          {data && (
            <>
              <div className="rounded-xl bg-[var(--dawaa-theme-soft)] p-3 text-xs leading-6">
                {coverage.map((c) => (
                  <p key={c.branch}>
                    {c.branch} · آخر حركة بيع مسجلة <bdi>{date(c.sales_day)}</bdi> · آخر فاتورة بتفاصيل الأصناف{' '}
                    <bdi>{date(c.purchases_day)}</bdi>
                  </p>
                ))}
                <p>
                  الشراء من فواتير الموردين بعد خصم المرتجع واستبعاد التحويلات والجرد والبونص. الرصد السابق من
                  آخر ملف قبل يوم الشراء بحد أقصى ٣ أيام. التطابق مش دليل إن الشراء كان غلط.
                </p>
                <p>
                  الأولوية لصنف اتباع ورصيد الفرع اللي باع صفر أو مش ظاهر، وعند الفرع التاني وحدة على الأقل
                  بصلاحية ٩٠ يوم أو أكتر. مفيش تحويل تلقائي.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <b>
                  {view === 'bought' ? 'عدد بنود الشراء بعد تجميع الكود داخل الفاتورة' : 'عدد الحالات'} ·{' '}
                  {count(data.total)}
                </b>
                <div className="flex items-center gap-2">
                  <button
                    className="btn-secondary"
                    type="button"
                    disabled={!page}
                    onClick={() => setPage((p) => p - 1)}
                  >
                    السابق
                  </button>
                  <span>
                    {count(page + 1)} / {count(Math.max(1, Math.ceil(data.total / crossPageSize)))}
                  </span>
                  <button
                    className="btn-secondary"
                    type="button"
                    disabled={(page + 1) * crossPageSize >= data.total}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    التالي
                  </button>
                </div>
              </div>
              {!data.rows.length ? (
                <p className="text-sm">لا توجد مطابقات في البيانات المتاحة للفلاتر دي.</p>
              ) : (
                data.rows.map((r) => (
                  <Match key={JSON.stringify([r.src, r.code, r.store, r.serial])} r={r} onReview={onReview} />
                ))
              )}
            </>
          )}
        </div>
      )}
    </Panel>
  );
}
