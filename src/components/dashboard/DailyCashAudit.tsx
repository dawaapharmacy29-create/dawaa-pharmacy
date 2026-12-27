import { useEffect, useMemo, useState } from 'react';
import type { AccountantReport, AccountantTransaction } from '@/lib/accountantReport';
import { accountantSyncStale } from '@/lib/accountantReport';
import { VAULT_BRANCH } from '@/lib/shiftLedgerComparison';
import { auditMonths, dailyCashAudit, type AuditMonth } from '@/lib/purchaseReview/dailyCashAudit';
import { loadCashAuditMonth } from '@/lib/purchaseReview/dailyCashAuditService';
import { methods } from '@/lib/purchaseReview/reconciliation';
import { shortBranch } from '../purchase-review/shared';
import { Panel } from './DashboardPrimitives';
const money = (value: number | null) =>
  value === null
    ? 'غير متاح'
    : (value / 100).toLocaleString('ar-EG', { maximumFractionDigits: 2 }) + ' ج';
const delta = (value: number | null) =>
  value === null
    ? 'غير قابل للمقارنة'
    : value === 0
      ? 'متساوي'
      : (value > 0 ? 'التسليم أعلى بـ ' : 'الوارد أعلى بـ ') + money(Math.abs(value));
const c = (n: number | null) => (n === null ? null : Math.round(n * 100));
type Audit = ReturnType<typeof dailyCashAudit>;
type Day = Audit[number]['days'][number];

function DayDetails({ d, inspect }: { d: Day; inspect: (t: AccountantTransaction) => void }) {
  return (
    <details className="border-b py-3 dawaa-theme-border">
      <summary className="cursor-pointer font-bold">
        {d.date} · {shortBranch(d.branch)} · {delta(d.gap)}
      </summary>
      <div className="space-y-2 py-2">
        <p>
          صافي الفواتير {money(d.invoiceTotal)} · مبيعات الشيفتات {money(d.shiftSales)} · مصروف
          الدرج {money(d.drawer)}
        </p>
        <p>
          التسليم {money(d.handover)} · الوارد {money(d.covered ? d.incoming : null)}
        </p>
        <p>تراكمي السجلات المحمّلة حتى اليوم {delta(d.running)} · يشمل وارد الأيام بلا إقفال.</p>
        <p className="dawaa-caption">
          {d.reasons.join(' · ') || 'لا يظهر فرق في القيد؛ تحقق من مستند التحصيل عند الحاجة.'}
        </p>
        {d.trace.channels.map((x, i) => (
          <div key={x.name}>
            {x.name} · تسليم {money(c(x.submitted))} · وارد{' '}
            {i === 4 ? 'بلا بند مستقل' : money(d.covered ? c(x.recorded) : null)} ·{' '}
            {i === 4 ? '' : delta(d.covered ? c(x.gap) : null)}
          </div>
        ))}
        {d.trace.rows.map((x) => (
          <p key={x.s.id} className="dawaa-caption">
            {x.s.shift_type} · إقفال {x.closed ?? 'غير متاح'} ·{' '}
            {methods.map((m, i) => m + ' ' + money(c(x.parts[i]))).join(' · ')}
          </p>
        ))}
        <p>
          صادر الموردين {money(d.suppliers.reduce((a, t) => a + Math.round(t.amount * 100), 0))} ·
          لا يُخصم من فرق التسليم بدون إثبات وسيلة الدفع.
        </p>
        {d.trace.pairs.map((p) => (
          <p key={p.incoming.id}>
            طرفان بنفس السطر والقيمة · {money(c(p.incoming.amount))} · أثرهما الصافي صفر.
          </p>
        ))}
        {d.ledger.map((t) => (
          <button
            key={t.id}
            className="treasury-button m-1 whitespace-normal"
            onClick={() => inspect(t)}
          >
            {t.direction === 'in' ? 'وارد' : 'صادر'} · {t.category_name ?? t.classification} ·{' '}
            {money(c(t.amount))} ·{' '}
            {t.source_details?.source_row != null ? 'سطر ' + t.source_details.source_row : 'تفاصيل'}
          </button>
        ))}
      </div>
    </details>
  );
}

export default function DailyCashAudit({
  report,
  vaults,
  salesAllowed,
  inspect,
}: {
  report: AccountantReport;
  vaults: string[];
  salesAllowed: boolean;
  inspect: (t: AccountantTransaction) => void;
}) {
  const current = report.today.slice(0, 7);
  const start = current >= '2026-08' && current <= '2027-07' ? '2026-08' : current;
  const [from, setFrom] = useState(start),
    [to, setTo] = useState(current);
  const [request, setRequest] = useState({ from: start, to: current, rev: 0 });
  const [loaded, setLoaded] = useState<AuditMonth[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [status, setStatus] = useState(''),
    [busy, setBusy] = useState(true);
  const [dayMonth, setDayMonth] = useState('all'),
    [only, setOnly] = useState('review');
  const [selected, setSelected] = useState('all');
  const [sort, setSort] = useState('gap');
  const [page, setPage] = useState(1);
  const scope = vaults.filter((v) => !!VAULT_BRANCH[v]).join(',');
  useEffect(() => {
    let active = true;
    setLoaded([]);
    setErrors({});
    setBusy(true);
    setStatus('');
    void (async () => {
      try {
        for (const month of auditMonths(request.from, request.to)) {
          if (!active) return;
          setStatus('جارٍ تحميل ' + month + '…');
          try {
            const next = await loadCashAuditMonth(month, report, salesAllowed, request.rev > 0);
            if (active) setLoaded((old) => [...old, next]);
          } catch (e) {
            if (active)
              setErrors((old) => ({
                ...old,
                [month]: e instanceof Error ? e.message : 'تعذّر التحميل',
              }));
          }
        }
      } catch (e) {
        if (active) setErrors({ period: e instanceof Error ? e.message : 'فترة غير صالحة' });
      } finally {
        if (active) {
          setBusy(false);
          setStatus('');
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [request, report, salesAllowed]);
  const result = useMemo(() => {
    try {
      return { branches: dailyCashAudit(loaded, scope.split(',').filter(Boolean)), error: null };
    } catch (e) {
      return { branches: [], error: e instanceof Error ? e.message : 'تعذرت المطابقة' };
    }
  }, [loaded, scope]);
  const failed = Object.keys(errors).length > 0;
  const branches = result.branches.filter(
    (x) => selected === 'all' || !scope.split(',').includes(selected) || x.vaultCode === selected
  );
  const days = branches
    .flatMap((x) => x.days)
    .filter(
      (d) =>
        (dayMonth === 'all' || d.date.startsWith(dayMonth)) &&
        (only === 'all' ||
          (only === 'review'
            ? d.gap !== 0 || d.missing.length > 0 || d.repeated.length > 0 || d.equalCash.length > 0
            : only === 'missing'
              ? d.missing.length > 0
              : !d.covered))
    );
  days.sort((a, b) =>
    sort === 'date'
      ? b.date.localeCompare(a.date)
      : Math.abs(b.gap ?? 0) - Math.abs(a.gap ?? 0) || b.date.localeCompare(a.date)
  );
  useEffect(() => setPage(1), [selected, dayMonth, only, sort, request]);
  let invalid = false;
  try {
    auditMonths(from, to);
    invalid = to > current;
  } catch {
    invalid = true;
  }
  if (!scope) return <p>اختار خزنة شكري أو الشامي. باقي الفروع لا يوجد لها إقفالات مقابلة.</p>;
  return (
    <div className="space-y-3 text-sm">
      <Panel className="space-y-3 p-4">
        <h2 className="dawaa-title text-lg">المطابقة المالية اليومية</h2>
        <p className="dawaa-caption">
          حساب مباشر من دفتر الخزنة وإقفالات الشيفتات. لا يستخدم ذكاء اصطناعي ولا يعدّل القيود.
          تاريخ الإقفال يستخدم للفيزا، ويوم التشغيل للمبيعات.
        </p>
        <div className="flex flex-wrap items-end gap-2">
          <label>
            من شهر{' '}
            <input
              className="dawaa-input"
              type="month"
              max={to}
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
          </label>
          <label>
            إلى شهر{' '}
            <input
              className="dawaa-input"
              type="month"
              min={from}
              max={current}
              value={to}
              onChange={(e) => setTo(e.target.value)}
            />
          </label>
          <button
            className="treasury-button font-bold"
            disabled={invalid || busy}
            onClick={() => setRequest({ from, to, rev: request.rev + 1 })}
          >
            احسب الفترة / تحديث
          </button>
          <label>
            الفرع{' '}
            <select
              className="dawaa-input"
              value={selected}
              onChange={(e) => setSelected(e.target.value)}
            >
              <option value="all">الخزن المختارة</option>
              {scope.split(',').map((v) => (
                <option key={v} value={v}>
                  {shortBranch(VAULT_BRANCH[v])}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p>
          الفترة المعروضة {request.from} — {request.to} · {loaded.length} شهر محمّل.
        </p>
        {invalid && <p role="alert">اختار لحد ١٢ شهر وحتى الشهر الحالي.</p>}
        {busy && <p role="status">{status || 'جارٍ التحميل…'} النتائج مؤقتة حتى اكتمال القراءة.</p>}
        {Object.entries(errors).map(([m, e]) => (
          <p key={m} role="alert" className="treasury-warning-text">
            {m} · {e} · الشهر غير محسوب.
          </p>
        ))}
        {result.error && <p role="alert">{result.error}</p>}
        {loaded.some((m) => m.report.last_error || accountantSyncStale(m.report.synced_at)) && (
          <p role="alert" className="treasury-warning-text">
            دفتر الخزنة قد يكون غير محدّث؛ تحقق من آخر تاريخ.
          </p>
        )}
        {loaded.some((m) => m.sales === null) && (
          <p className="dawaa-caption">
            قراءة الفواتير المستقلة غير متاحة في بعض الشهور؛ لا نستبدلها بصفر.
          </p>
        )}
      </Panel>
      {!loaded.length && !busy && <p>لم تُقرأ أي بيانات؛ جرّب تحديث الفترة.</p>}
      {branches.map((b) => (
        <Panel key={b.vaultCode} className="space-y-2 p-4">
          <h3 className="font-black">
            {shortBranch(b.branch)} · {busy || failed ? 'نتيجة جزئية' : delta(b.gap)}
          </h3>
          <p className="dawaa-caption">
            حتى {b.cutoff ?? 'تغطية غير معروفة'} · {b.comparable} يوم فيه إقفال وخزنة · وارد أيام
            بلا إقفال ظاهر {money(b.incomingWithoutShifts)}. فرق الفترة قد يشمل إقفالات ناقصة
            وتوريدات أيام أخرى.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full whitespace-nowrap text-start">
              <thead>
                <tr>
                  {[
                    'شهر',
                    'فواتير البيع',
                    'مبيعات الشيفتات',
                    'التسليم',
                    'وارد البيع',
                    'فرق الشهر',
                    'إقفالات غير ظاهرة',
                    'صادر الموردين',
                  ].map((x) => (
                    <th className="p-2 text-start" key={x}>
                      {x}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {b.monthly.map((m) => (
                  <tr key={m.month} className="dawaa-theme-border border-t">
                    <td className="p-2">
                      <button
                        className="underline"
                        onClick={() => {
                          setSelected(b.vaultCode);
                          setDayMonth(m.month);
                          setOnly('all');
                        }}
                      >
                        {m.month}
                      </button>
                      <small className="block">
                        {m.paired}/{m.days} يوم مقارن
                      </small>
                    </td>
                    <td className="p-2">
                      {money(m.invoice)}
                      <small className="block">
                        {m.invoiceDays}/{m.days} يوم ظاهر
                      </small>
                    </td>
                    <td className="p-2">{money(m.sales)}</td>
                    <td className="p-2">{money(m.handover)}</td>
                    <td className="p-2">{money(m.incoming)}</td>
                    <td className="p-2">{delta(m.gap)}</td>
                    <td className="p-2">{m.missing}</td>
                    <td className="p-2">{money(m.issued)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <details>
            <summary className="cursor-pointer font-bold">
              تفصيل وسائل الدفع للفترة المحمّلة
            </summary>
            {b.trace.channels.map((x, i) => (
              <p key={x.name}>
                {x.name} · {money(c(x.submitted))} تسليم ·{' '}
                {i === 4 ? 'بلا بند مستقل' : money(c(x.recorded)) + ' وارد · ' + delta(c(x.gap))}
              </p>
            ))}
          </details>
          <details>
            <summary className="cursor-pointer font-bold">
              الفلوس دخلت وخرجت فين حسب دفتر الخزنة
            </summary>
            <p>
              كل الوارد {money(c(b.trace.incoming))} · كل الصادر {money(c(b.trace.outgoing))} · صافي
              الخزنة {money(c(b.trace.incoming - b.trace.outgoing))}
            </p>
            <p>
              سلف موصوفة بالخزنة {money(c(b.trace.advancesTotal))} · {b.trace.pairs.length} زوج وارد
              وصادر بنفس السطر والقيمة، أثرهم الصافي صفر.
            </p>
            <p className="dawaa-caption">
              السلف جزء من الصادر. الصادر للموردين والمصروفات لا يثبت خصمه من وسيلة تحصيل بعينها.
            </p>
            {b.trace.groups.map((g) => (
              <details key={g.name} className="py-1">
                <summary>
                  {g.name} · {money(c(g.amount))}
                </summary>
                {g.entries.map((t) => (
                  <button key={t.id} className="treasury-button m-1" onClick={() => inspect(t)}>
                    {t.date} · {t.category_name ?? t.classification} · {money(c(t.amount))}
                  </button>
                ))}
              </details>
            ))}
          </details>
          {!busy && !failed && b.card && (
            <details>
              <summary className="cursor-pointer font-bold">
                الفيزا · {money(b.card.older)} قديمة بلا مقابل حتى في سيناريو التوزيع
              </summary>
              <p>
                توزيع احتمالي بالترتيب من الأقدم في نفس الفرع، بعد يومين تقويميين على الأقل. لا
                يُنسب نفس القيد مرتين. لا يثبت استلام البنك أو العمولات، وقد يخص الوارد أول المدة
                بيعًا سابقًا.
              </p>
              <p>
                داخل مهلة ٣ أيام {money(b.card.pending)} · إقفال مجهول أو بعد قطع الخزنة{' '}
                {money(b.card.unknown)} · وارد لم نجد له تسليمًا مؤهلًا{' '}
                {money(b.card.unassigned.reduce((n, x) => n + x.amount, 0))}
              </p>
              <details>
                <summary>الإقفالات القديمة المتبقية ({b.card.overdue.length})</summary>
                {b.card.overdue.map((x) => (
                  <p key={x.s.id}>
                    {x.s.shift_date} · {x.s.shift_type} · إقفال {x.closed} · {money(x.remaining)}
                  </p>
                ))}
              </details>
              <details>
                <summary>توزيع محتمل ({b.card.allocations.length})</summary>
                {b.card.allocations.map((x, i) => (
                  <p key={i}>
                    {x.shift.shift_date} · {x.shift.shift_type} ← {x.receipt.date} ·{' '}
                    {money(x.amount)}{' '}
                    <button className="underline" onClick={() => inspect(x.receipt)}>
                      القيد
                    </button>
                  </p>
                ))}
              </details>
            </details>
          )}
          {!busy && !failed && !b.card && (
            <p>لا يوجد تقدير فيزا موثوق من الفترة (تغطية غير متاحة أو مرتجعات تحتاج مستندًا).</p>
          )}
        </Panel>
      ))}
      {!!branches.length && !!loaded.length && (
        <Panel className="space-y-2 p-4">
          <h3 className="font-black">راجع الأيام · {days.length} نتيجة</h3>
          <p className="dawaa-caption">
            السبب الظاهر دليل من التسجيل. زيادة الكاش لا تثبت حرقًا أو خطأ، والصرف لا يثبت أنه من
            محفظة بدون مرجع. لا يوجد حكم بعجز نقدي تلقائي.
          </p>
          <div className="flex flex-wrap gap-2">
            <select
              className="dawaa-input"
              aria-label="شهر التفاصيل"
              value={dayMonth}
              onChange={(e) => setDayMonth(e.target.value)}
            >
              <option value="all">كل الشهور</option>
              {loaded.map((m) => (
                <option key={m.report.month}>{m.report.month}</option>
              ))}
            </select>
            <select
              className="dawaa-input"
              aria-label="حالة اليوم"
              value={only}
              onChange={(e) => setOnly(e.target.value)}
            >
              <option value="review">محتاج مراجعة</option>
              <option value="all">كل الأيام</option>
              <option value="missing">إقفال ناقص</option>
              <option value="outside">خارج تغطية الخزنة</option>
            </select>
            <select
              className="dawaa-input"
              aria-label="ترتيب الأيام"
              value={sort}
              onChange={(e) => setSort(e.target.value)}
            >
              <option value="gap">أكبر فرق</option>
              <option value="date">الأحدث</option>
            </select>
          </div>
          {days.slice((page - 1) * 25, page * 25).map((d) => (
            <DayDetails key={d.branch + d.date} d={d} inspect={inspect} />
          ))}
          <div className="flex items-center gap-2">
            <button
              className="treasury-button"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
            >
              السابق
            </button>
            <span>
              {page} / {Math.max(1, Math.ceil(days.length / 25))}
            </span>
            <button
              className="treasury-button"
              disabled={page * 25 >= days.length}
              onClick={() => setPage((p) => p + 1)}
            >
              التالي
            </button>
          </div>
        </Panel>
      )}
    </div>
  );
}
