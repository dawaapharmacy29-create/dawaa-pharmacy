import { useEffect, useMemo, useState } from 'react';
import type { AccountantReport, AccountantTransaction } from '@/lib/accountantReport';
import { accountantSyncStale } from '@/lib/accountantReport';
import { VAULT_BRANCH } from '@/lib/shiftLedgerComparison';
import { auditMonths, dailyCashAudit, type AuditMonth } from '@/lib/purchaseReview/dailyCashAudit';
import { loadCashAuditMonth } from '@/lib/purchaseReview/dailyCashAuditService';
import {
  asCents as c,
  describeAuditDay,
  ledgerDestination,
  type AuditStatus,
} from '@/lib/purchaseReview/cashAuditPresentation';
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
const states = {
  review: { title: 'فرق يحتاج مراجعة', tone: 'danger' },
  timing: { title: 'فرق توقيت محتمل', tone: 'info' },
  missing: { title: 'بيانات ناقصة', tone: 'warning' },
  matched: { title: 'مطابق حسابيًا', tone: 'success' },
} as const;
type Row = ReturnType<typeof describeAuditDay>;
type Inspector = (t: AccountantTransaction) => void;

function Amount({ label, value, note }: { label: string; value: number | null; note?: string }) {
  return (
    <div className="dawaa-card rounded-xl p-3">
      <p className="dawaa-caption">{label}</p>
      <p className="dawaa-title text-lg font-black">{money(value)}</p>
      {note && <p className="dawaa-caption text-xs">{note}</p>}
    </div>
  );
}
function Tag({ status }: { status: AuditStatus }) {
  return (
    <span className={'dawaa-badge dawaa-badge--' + states[status].tone}>
      {states[status].title}
    </span>
  );
}
function Flow({ days }: { days: Row['day'][] }) {
  const f = ledgerDestination(days);
  const val = (n: number) => (f.covered ? n : null);
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Amount label="وارد المبيعات للخزنة" value={val(f.sales)} />
        <Amount label="وارد آخر" value={val(f.otherIn)} />
        <Amount label="مدفوعات الموردين" value={val(f.suppliers)} />
        <Amount label="سلف مسجلة" value={val(f.advances)} />
        <Amount label="مصروفات وصادر آخر" value={val(f.otherOut)} />
        <Amount
          label="صافي حركة الخزنة"
          value={val(f.net)}
          note="الوارد ناقص الصادر، وليس الرصيد الكلي"
        />
      </div>
      <p className="dawaa-caption text-xs">
        هذه حركات الخزنة المسجلة، وليست توزيعًا مؤكدًا لأموال الشيفتات. لا نخصم مدفوعات الموردين أو
        السلف من فرق التحصيل دون إثبات وسيلة الدفع.
      </p>
    </div>
  );
}

function DayDetails({ r, inspect }: { r: Row; inspect: Inspector }) {
  const d = r.day;
  return (
    <details className="dawaa-card rounded-xl p-3">
      <summary className="cursor-pointer">
        <span className="inline-flex flex-wrap items-center gap-2 font-bold">
          <Tag status={r.status} />
          {shortBranch(d.branch)} · {d.date}
        </span>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <span className="font-black">
            {r.main}
            {r.issues[0]?.amount != null ? ' · ' + money(r.issues[0].amount) : ''}
          </span>
          <span className="dawaa-title font-bold">{delta(d.gap)}</span>
        </div>
        <p className="dawaa-caption mt-1 text-xs">
          {r.issues[0]?.action ?? 'افتح التفاصيل إذا احتجت مراجعة المستندات.'}
        </p>
      </summary>
      <div className="mt-3 space-y-4 border-t pt-3 dawaa-theme-border">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Amount label="مبيعات الفواتير" value={d.invoiceTotal} />
          <Amount label="مبيعات الشيفتات" value={d.shiftSales} />
          <Amount label="التسليم" value={d.handover} />
          <Amount label="وارد المبيعات" value={d.covered ? d.incoming : null} />
        </div>
        {d.drawer !== 0 && (
          <p>
            مصروف الدرج المسجل: <strong>{money(d.drawer)}</strong>
          </p>
        )}
        <div className="space-y-2">
          <h4 className="font-black">السبب الظاهر — المطلوب مراجعته</h4>
          {r.issues.length === 0 && <p>الأرقام اليومية متطابقة حسابيًا، وليست إثباتًا بنكيًا.</p>}
          {r.issues.map((x, i) => (
            <div key={i} className="dawaa-card rounded-lg p-3">
              <div className="flex flex-wrap justify-between gap-2 font-bold">
                <span>{x.title}</span>
                {x.amount !== null && <span>{money(x.amount)}</span>}
              </div>
              <p className="dawaa-caption">{x.detail}</p>
              <p className="mt-1">المطلوب: {x.action}</p>
              {x.sources?.length ? (
                <div className="mt-2">
                  <p className="dawaa-caption text-xs">
                    أكبر قيود الوارد لهذه الوسيلة في نفس اليوم:
                  </p>
                  {x.sources.map((t) => (
                    <button key={t.id} className="treasury-button m-1" onClick={() => inspect(t)}>
                      {t.category_name ?? t.classification} · {money(c(t.amount))} ·{' '}
                      {t.source_details?.source_row != null
                        ? 'سطر ' + t.source_details.source_row
                        : 'فتح القيد'}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          ))}
          {r.issues.length > 1 && (
            <p className="dawaa-caption text-xs">
              الأسباب قد تتداخل؛ لا تجمع مبالغها كأنها عجز مستقل.
            </p>
          )}
        </div>
        {r.card &&
          (r.card.matched !== 0 ||
            r.card.pending !== 0 ||
            r.card.overdue !== 0 ||
            r.card.unknown !== 0) && (
            <div className="dawaa-card rounded-xl p-3 space-y-2">
              <h4 className="font-black">تتبّع الفيزا من تاريخ إقفال هذا اليوم</h4>
              <p>
                وارد محتمل مرتبط بالإقفال: <strong>{money(r.card.matched)}</strong> · داخل مهلة
                التسوية: {money(r.card.pending)} · قديم بلا مقابل: {money(r.card.overdue)} · تاريخ
                غير مؤكد: {money(r.card.unknown)}
              </p>
              <p className="dawaa-caption text-xs">
                توزيع تقديري بعد يومين أو أكثر، لا يثبت التحويل البنكي. القيد لا يستخدم مرتين.
              </p>
              {r.card.allocations.map((a, i) => (
                <button className="treasury-button m-1" key={i} onClick={() => inspect(a.receipt)}>
                  وارد {a.receipt.date} · {money(a.amount)} · فتح القيد
                </button>
              ))}
            </div>
          )}
        <h4 className="font-black">أين تحركت الفلوس في دفتر الخزنة؟</h4>
        <Flow days={[d]} />
        <details>
          <summary className="cursor-pointer font-bold">وسائل الدفع والإقفالات الأصلية</summary>
          <div className="overflow-x-auto mt-2">
            <table className="w-full text-start whitespace-nowrap">
              <thead>
                <tr>
                  {['الوسيلة', 'التسليم', 'الوارد', 'الفرق'].map((x) => (
                    <th className="p-2 text-start" key={x}>
                      {x}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {d.trace.channels.map((x, i) => (
                  <tr className="border-t dawaa-theme-border" key={x.name}>
                    <td className="p-2">{x.name}</td>
                    <td className="p-2">{money(c(x.submitted))}</td>
                    <td className="p-2">
                      {i === 4 ? 'بلا بند مستقل' : money(d.covered ? c(x.recorded) : null)}
                    </td>
                    <td className="p-2">{i === 4 ? '—' : delta(d.covered ? c(x.gap) : null)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {d.trace.rows.map((x) => (
            <p className="dawaa-caption py-1" key={x.s.id}>
              {x.s.shift_type} · إقفال {x.closed ?? 'غير متاح'} ·{' '}
              {methods.map((m, i) => m + ' ' + money(c(x.parts[i]))).join(' · ')}
            </p>
          ))}
          <p className="dawaa-caption">
            التراكمي حتى اليوم: {delta(d.running)} (يشمل الوارد في أيام بلا إقفال).
          </p>
        </details>
        <details>
          <summary className="cursor-pointer font-bold">
            القيود الأصلية في الخزنة ({d.ledger.length})
          </summary>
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
              {t.source_details?.source_row != null
                ? 'سطر ' + t.source_details.source_row
                : 'تفاصيل'}
            </button>
          ))}
        </details>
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
  inspect: Inspector;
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
  const [dayMonth, setDayMonth] = useState(current);
  const [only, setOnly] = useState<AuditStatus | 'attention' | 'all'>('attention');
  const [selected, setSelected] = useState('all');
  const [sort, setSort] = useState('gap'),
    [page, setPage] = useState(1);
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
  const presented = useMemo(
    () => result.branches.flatMap((b) => b.days.map((d) => describeAuditDay(d, b))),
    [result]
  );
  const visible = presented.filter(
    (r) =>
      branches.some((b) => b.branch === r.day.branch) &&
      (dayMonth === 'all' || r.day.date.startsWith(dayMonth))
  );
  const counts = { review: 0, timing: 0, missing: 0, matched: 0 };
  for (const r of visible) counts[r.status]++;
  const rows = visible
    .filter(
      (r) => only === 'all' || (only === 'attention' ? r.status !== 'matched' : r.status === only)
    )
    .sort((a, b) =>
      sort === 'date'
        ? b.day.date.localeCompare(a.day.date)
        : b.priority - a.priority || b.day.date.localeCompare(a.day.date)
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
    <div className="space-y-4 text-sm" dir="rtl">
      <Panel className="space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="dawaa-title text-xl">المطابقة المالية اليومية</h2>
            <p className="dawaa-caption">اعرف الفرق، سببه الظاهر، وأول حاجة تراجعها.</p>
          </div>
          <span className="dawaa-badge dawaa-badge--info">حساب تلقائي بدون كريديت AI</span>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label>
            الشهر المعروض{' '}
            <select
              className="dawaa-input"
              value={dayMonth}
              onChange={(e) => setDayMonth(e.target.value)}
            >
              <option value="all">كل الفترة</option>
              {auditMonths(request.from, request.to)
                .slice()
                .reverse()
                .map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
            </select>
          </label>
          <label>
            الفرع{' '}
            <select
              className="dawaa-input"
              value={selected}
              onChange={(e) => setSelected(e.target.value)}
            >
              <option value="all">كل الفروع المتاحة</option>
              {scope.split(',').map((v) => (
                <option key={v} value={v}>
                  {shortBranch(VAULT_BRANCH[v])}
                </option>
              ))}
            </select>
          </label>
          <button
            className="treasury-button"
            disabled={busy}
            onClick={() => setRequest((r) => ({ ...r, rev: r.rev + 1 }))}
          >
            تحديث
          </button>
        </div>
        <details>
          <summary className="cursor-pointer font-bold">
            تغيير فترة التحليل ({request.from} — {request.to})
          </summary>
          <div className="mt-2 flex flex-wrap items-end gap-2">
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
              className="treasury-button"
              disabled={invalid || busy}
              onClick={() => {
                setDayMonth(to);
                setRequest({ from, to, rev: request.rev + 1 });
              }}
            >
              احسب الفترة
            </button>
            {invalid && <p role="alert">اختار لحد ١٢ شهر وحتى الشهر الحالي.</p>}
          </div>
        </details>
        <p className="dawaa-caption">
          {loaded.length} شهر محمّل ·{' '}
          {busy
            ? 'النتائج مؤقتة حتى اكتمال القراءة.'
            : 'بيانات الخزنة حتى ' + branches.map((b) => b.cutoff ?? 'غير معروف').join(' / ')}
        </p>
        {busy && <p role="status">{status || 'جارٍ التحميل…'}</p>}
        {Object.entries(errors).map(([m, e]) => (
          <p key={m} role="alert" className="treasury-warning-text">
            {m} · {e} · الشهر غير محسوب.
          </p>
        ))}
        {result.error && <p role="alert">{result.error}</p>}
        {loaded.some((m) => m.report.last_error || accountantSyncStale(m.report.synced_at)) && (
          <p role="alert" className="treasury-warning-text">
            دفتر الخزنة قد يكون غير محدّث؛ النتائج حسب آخر حركة متاحة.
          </p>
        )}
      </Panel>
      {visible.length === 0 ? (
        <Panel className="p-4">
          {busy ? 'جارٍ قراءة الفترة المختارة…' : 'لا توجد بيانات محمّلة للفترة المختارة.'}
        </Panel>
      ) : (
        <>
          <Panel className="p-4 space-y-3">
            <h3 className="dawaa-title text-lg">
              إيه اللي محتاج تدخلك؟ {busy || failed ? '(نتائج جزئية)' : ''}
            </h3>
            <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
              {(['review', 'missing', 'timing', 'matched'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={only === s}
                  onClick={() => setOnly(only === s ? 'attention' : s)}
                  className={
                    'dawaa-card rounded-xl p-3 text-start ' +
                    (only === s ? 'ring-2 ring-[var(--dawaa-theme-focus)]' : '')
                  }
                >
                  <Tag status={s} />
                  <p className="dawaa-title text-3xl font-black mt-2">
                    {counts[s].toLocaleString('ar-EG')}
                  </p>
                  <p className="dawaa-caption">يوم / فرع</p>
                </button>
              ))}
            </div>
            <p className="dawaa-caption">
              اضغط على الحالة لعرض أيامها. الأحمر فرق يحتاج مستندًا، البرتقالي بيانات ناقصة؛ ولا
              واحد منهم معناه فلوس مفقودة مؤكدة.
            </p>
          </Panel>
          <Panel className="p-4 space-y-3">
            <h3 className="dawaa-title text-lg">فلوس الفترة دخلت وخرجت فين؟</h3>
            <Flow days={visible.map((r) => r.day)} />
            <div className="space-y-2">
              {branches.map((b) => {
                const m = b.monthly.filter((m) => dayMonth === 'all' || m.month === dayMonth);
                const days = m.reduce((n, x) => n + x.days, 0),
                  paired = m.reduce((n, x) => n + x.paired, 0);
                const known = m.some((x) => x.gap !== null);
                const hand = m.reduce((n, x) => n + (x.handover ?? 0), 0),
                  incoming = m.reduce((n, x) => n + (x.incoming ?? 0), 0);
                const without = m.reduce((n, x) => n + x.unmatchedDayReceipts, 0);
                const cardRows = visible.filter((r) => r.day.branch === b.branch && r.card);
                const card = cardRows.length
                  ? cardRows.reduce(
                      (a, r) => ({
                        pending: a.pending + r.card!.pending,
                        older: a.older + r.card!.overdue,
                        linked: a.linked + r.card!.matched,
                        unknown: a.unknown + r.card!.unknown,
                      }),
                      { pending: 0, older: 0, linked: 0, unknown: 0 }
                    )
                  : null;
                return (
                  <details className="dawaa-card rounded-xl p-3" key={b.vaultCode}>
                    <summary className="cursor-pointer font-bold">
                      {shortBranch(b.branch)} · {delta(known ? hand - incoming : null)} · {paired}/
                      {days} يوم مقارن
                    </summary>
                    <div className="mt-2 space-y-2">
                      <p>
                        التسليم المسجل {money(known ? hand : null)} · وارد المبيعات{' '}
                        {money(days ? incoming : null)}
                      </p>
                      <p>
                        وارد أيام بدون تسليم ظاهر: {money(days ? without : null)}. الفرق الكلي يشمل
                        هذا الوارد ولا يمثل عجزًا.
                      </p>
                      {card && !busy && !failed && (
                        <p>
                          الفيزا: توزيع محتمل {money(card.linked)} · داخل المهلة{' '}
                          {money(card.pending)} · قديم بلا مقابل {money(card.older)} · إقفال غير
                          مؤكد {money(card.unknown)}. ليس كشفًا بنكيًا.
                        </p>
                      )}
                      <p className="dawaa-caption">
                        حرق الأصناف المختلط بالكاش ودفعات المحافظ بدون مرجع لا يمكن فصلها يقينًا.
                      </p>
                    </div>
                  </details>
                );
              })}
            </div>
          </Panel>
          <Panel className="p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="dawaa-title text-lg">قائمة المراجعة · {rows.length}</h3>
              <div className="flex flex-wrap gap-2">
                <select
                  className="dawaa-input"
                  aria-label="حالة اليوم"
                  value={only}
                  onChange={(e) => setOnly(e.target.value as typeof only)}
                >
                  <option value="attention">كل ما يحتاج متابعة</option>
                  <option value="all">كل الأيام</option>
                  {Object.entries(states).map(([k, x]) => (
                    <option key={k} value={k}>
                      {x.title}
                    </option>
                  ))}
                </select>
                <select
                  className="dawaa-input"
                  aria-label="ترتيب الأيام"
                  value={sort}
                  onChange={(e) => setSort(e.target.value)}
                >
                  <option value="gap">أكبر مبلغ أولًا</option>
                  <option value="date">الأحدث أولًا</option>
                </select>
              </div>
            </div>
            {rows.length === 0 && <p>لا توجد أيام في هذه الحالة ضمن البيانات المحمّلة.</p>}
            {rows.slice((page - 1) * 15, page * 15).map((r) => (
              <DayDetails key={r.day.branch + r.day.date} r={r} inspect={inspect} />
            ))}
            {rows.length > 15 && (
              <div className="flex items-center gap-2">
                <button
                  className="treasury-button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                >
                  السابق
                </button>
                <span>
                  {page} / {Math.ceil(rows.length / 15)}
                </span>
                <button
                  className="treasury-button"
                  disabled={page * 15 >= rows.length}
                  onClick={() => setPage((p) => p + 1)}
                >
                  التالي
                </button>
              </div>
            )}
          </Panel>
          <Panel className="p-4">
            <details>
              <summary className="cursor-pointer dawaa-title font-bold text-lg">
                التفاصيل الشهرية لكل الفترات
              </summary>
              {branches.map((b) => (
                <div className="mt-4" key={b.vaultCode}>
                  <h4 className="font-black">{shortBranch(b.branch)}</h4>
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
                            'إقفالات ناقصة',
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
                          <tr className="border-t dawaa-theme-border" key={m.month}>
                            <td className="p-2">
                              <button
                                className="underline"
                                onClick={() => {
                                  setSelected(b.vaultCode);
                                  setDayMonth(m.month);
                                  setOnly('attention');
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
                </div>
              ))}
            </details>
          </Panel>
        </>
      )}
    </div>
  );
}
