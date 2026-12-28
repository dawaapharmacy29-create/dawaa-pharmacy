import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownLeft, ArrowUpRight, ChevronLeft, ChevronRight, Download, ExternalLink, Eye,
  Loader2, RefreshCw, Search, SlidersHorizontal, Wallet,
} from 'lucide-react';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Panel, SectionTitle, EmptyState } from '@/components/dashboard/DashboardPrimitives';
import TreasuryOverview from '@/components/dashboard/TreasuryOverview';
import { filtersForView, money, monthLabel, signedClass, summarizeMovements, type LedgerSelection } from '@/lib/treasurySummary';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import {
  accountantExportText,
  accountantFilter,
  accountantHistoryRows,
  accountantSyncStale,
  loadAccountantReport,
  type AccountantReport,
  type AccountantReportScope,
  type AccountantTransaction,
} from '@/lib/accountantReport';
import CollectionSettlementPanel from '@/components/dashboard/CollectionSettlementPanel';
import ShiftLedgerComparisonPanel from '@/components/dashboard/ShiftLedgerComparisonPanel';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { canSeeAllBranches } from '@/lib/core/permissionSystem';
import { lazy, Suspense } from 'react';
import './ConsolidatedReports.css';

const DailyCashAudit = lazy(() => import('@/components/dashboard/DailyCashAudit'));
const SupplierReconciliation = lazy(() => import('@/components/dashboard/SupplierReconciliation'));

const ALL = 'all',
  PAGE_SIZE = 50;
const timeLabel = (value?: string | null) =>
  value ? new Date(value).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo' }) : 'لم تتم المزامنة';

// scope «shokry» is the «تقارير شكري» page under «بصمات د وائل»: خزنة شكري only, no cross-branch collections.
export default function ConsolidatedReports({
  scope = 'all',
}: { scope?: AccountantReportScope } = {}) {
  // Switching between the full report and a restricted route must discard all prior results.
  const { user } = useAuth();
  return <ReportWorkspace key={scope + '|' + user?.id} scope={scope}/>;
}

function ReportWorkspace({ scope }: { scope: AccountantReportScope }) {
  const { user, checkPermission } = useAuth();
  const canReconcile =
    scope === 'all' && checkPermission('view_purchases') && canSeeAllBranches(user?.role);
  const [params] = useSearchParams();
  const linkedMonth = params.get('month') ?? '';
  const txRef =
    scope === 'all' && /^\d{4}-(0[1-9]|1[0-2])$/.test(linkedMonth) ? params.get('movement') : null;
  const [report, setReport] = useState<AccountantReport | null>(null);
  const [month, setMonth] = useState<string | null>(txRef ? linkedMonth : null),
    [vault, setVault] = useState(ALL);
  // ?tab=shifts opens the shift handover comparison (linked from «تسليم الشيفتات»).
  const [tab, setTab] = useState(() =>
      txRef
        ? 'ledger'
        : canReconcile && params.get('tab') === 'audit'
          ? 'audit'
          : canReconcile && params.get('tab') === 'suppliers'
            ? 'suppliers'
            : scope !== 'shokry' && params.get('tab') === 'shifts'
              ? 'shifts'
              : 'overview'
    ),
    [direction, setDirection] = useState(''),
    [category, setCategory] = useState('');
  const [itemName, setItemName] = useState('');
  const [advanced, setAdvanced] = useState(false);
  const [exportError, setExportError] = useState('');
  const [query, setQuery] = useState(txRef ?? ''),
    [from, setFrom] = useState(''),
    [to, setTo] = useState('');
  const [page, setPage] = useState(1),
    [detail, setDetail] = useState<AccountantTransaction | null>(null);
  const opened = useRef(false);
  useEffect(() => {
    if (txRef && !opened.current && report?.month === linkedMonth) {
      opened.current = true;
      setDetail(report.transactions.find((t) => t.id === txRef) ?? null);
    }
  }, [txRef, linkedMonth, report]);
  const [loading, setLoading] = useState(true),
    [error, setError] = useState(''),
    [exporting, setExporting] = useState(false);
  const request = useRef(0);
  const load = useCallback(
    async (target: string | null) => {
      const id = ++request.current;
      setLoading(true);
      setError('');
      try {
        const next = await loadAccountantReport(target, scope);
        if (target && next.month !== target) throw new Error('لم يتوفر تقرير الشهر المختار.');
        if (id === request.current) setReport(next);
      } catch (e) {
        if (id === request.current) {
          setReport(null);
          setError(e instanceof Error ? e.message : 'تعذّر تحميل التقرير');
        }
      } finally {
        if (id === request.current) setLoading(false);
      }
    },
    [scope]
  );
  useEffect(() => {
    void load(month);
    const requests = request;
    return () => {
      ++requests.current;
    };
  }, [load, month]);
  useEffect(() => {
    setPage(1);
  }, [vault, direction, category, query, from, to, month, itemName]);
  const vaults = report?.vaults ?? [];
  const chosenVaults = vaults.filter((v) => vault === ALL || v.code === vault);
  const rows = useMemo(
    () => accountantFilter(report?.transactions ?? [], filtersForView(tab, {
      vault: vault === ALL ? null : vault, direction, category, query, from, to, itemName,
    })),
    [report, tab, vault, direction, category, query, from, to, itemName]
  );
  const history = useMemo(
    () => accountantHistoryRows(report?.history ?? [], vault === ALL ? null : vault),
    [report, vault]
  );
  const summary = useMemo(() => summarizeMovements(rows), [rows]);
  const categories = useMemo(() => [...new Set((report?.transactions ?? [])
    .filter(t => (vault === ALL || t.vault_code === vault) && (!direction || t.direction === direction))
    .map(t => t.classification))].sort(), [report, vault, direction]);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE)),
    currentPage = Math.min(page, pages);
  const name = (code: string) => vaults.find((v) => v.code === code)?.name ?? code;
  const reset = () => {
    setAdvanced(false);
    setExportError('');
    setPage(1);
    setItemName('');
    setDirection('');
    setCategory('');
    setQuery('');
    setFrom('');
    setTo('');
  };
  const openLedger = (selection: LedgerSelection = {}, code?: string) => {
    reset();
    if (code) setVault(code);
    setDirection(selection.direction ?? '');
    setCategory(selection.category ?? '');
    setItemName(selection.itemName ?? '');
    setFrom(selection.from ?? '');
    setTo(selection.to ?? '');
    setTab('ledger');
  };
  const invalidDates = tab === 'ledger' && !!from && !!to && from > to;
  const exportRows = async () => {
    setExporting(true);
    setExportError('');
    try {
      const XLSX = await import('xlsx'),
        wb = XLSX.utils.book_new();
      const data = rows.map((t) => ({
        التاريخ: t.date,
        الخزنة: accountantExportText(name(t.vault_code)),
        البيان: accountantExportText(t.description),
        البند: accountantExportText(t.category_name),
        التصنيف: accountantExportText(t.classification),
        الوارد: t.direction === 'in' ? Number(t.amount) : 0,
        الصادر: t.direction === 'out' ? Number(t.amount) : 0,
        'رصيد الخزنة بعد الحركة': Number(t.running_balance),
        المسجل: accountantExportText(t.created_by_name),
        'البيان الأصلي': accountantExportText(t.source_details?.original_description),
        'صف المصدر': t.source_details?.source_row ?? '',
        'رقم الحركة': accountantExportText(t.id),
      }));
      const ws = XLSX.utils.json_to_sheet(data);
      ws['!cols'] = [
        { wch: 14 },
        { wch: 24 },
        { wch: 40 },
        { wch: 30 },
        { wch: 22 },
        ...Array.from({ length: 8 }, () => ({ wch: 22 })),
      ];
      if (data.length) ws['!autofilter'] = { ref: ws['!ref']! };
      XLSX.utils.book_append_sheet(wb, ws, 'حركات الفترة');
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet(
          history.map((h) => ({
            الشهر: h.month,
            'رصيد البداية': h.opening ?? 'غير مكتمل',
            الوارد: h.incoming,
            الصادر: h.outgoing,
            الفرق: h.incoming - h.outgoing,
          }))
        ),
        'ستة أشهر'
      );
      wb.Workbook = { Views: [{ RTL: true }] };
      XLSX.writeFile(wb, `Dawaa_Treasury_${report?.month}.xlsx`);
    } catch {
      setExportError('تعذر تصدير الملف. حاول مرة أخرى.');
    } finally {
      setExporting(false);
    }
  };
  if (loading && !report)
    return (
      <div className="flex justify-center p-12" role="status">
        <Loader2 className="animate-spin" />
        <span className="sr-only">جارٍ تحميل دفتر الخزن</span>
      </div>
    );
  if (!report) return (
    <div className="space-y-3" dir="rtl">
      <EmptyState label={error || 'تعذر تحميل التقرير'} error onRetry={() => void load(month)} />
      {month && <button className="treasury-button" onClick={() => { reset(); setMonth(null); }}>
        العودة للشهر الحالي
      </button>}
    </div>
  );
  const stale = !!report.last_error || accountantSyncStale(report.synced_at);
  const monthEnd = new Date(
    Number(report.month.slice(0, 4)),
    Number(report.month.slice(5, 7)),
    0,
    12
  ).getDate();
  const matches = [
    ...(canReconcile ? [['audit', 'المطابقة اليومية']] : []),
    ...(scope === 'all' ? [['collections', 'تسوية التحصيلات'], ['shifts', 'تسليم الشيفتات']] : []),
    ...(canReconcile ? [['suppliers', 'التوريدات وسداد الموردين']] : []),
  ];
  const matching = matches.some(([id]) => id === tab);
  const independent = tab === 'audit' || tab === 'collections';
  const monthBusy = month !== null && month !== report.month;
  const visibleFilter = !!(direction || query || category || from || to || itemName);
  const changeMonth = (value: string) => {
    reset();
    setDetail(null);
    setMonth(value);
  };
  const [year, monthNumber] = report.month.split('-').map(Number);
  const months = [...new Set([report.month, ...report.months])].sort().reverse();
  return (
    <div className="treasury-report space-y-3" dir="rtl" aria-busy={loading}>
      <h1 className="sr-only">{scope === 'shokry' ? 'تقارير شكري' : 'التقارير المجمعة'}</h1>
      <nav className="treasury-nav" aria-label="أقسام التقرير">
        {[
          ['overview', 'الملخص'], ['ledger', 'كشف الحركات'], ['history', 'مقارنة ٦ أشهر'],
          ...(matches.length ? [['match', 'المطابقات والتسويات']] : []),
        ].map(([id, label]) => {
          const active = id === 'match' ? matching : tab === id;
          return (
            <button key={id} type="button" aria-pressed={active}
              className={'dawaa-tab text-sm ' + (active ? 'is-active' : '')}
              onClick={() => {
                if (active) return;
                setExportError('');
                setTab(id === 'match' ? matches[0][0] : id);
              }}>{label}</button>
          );
        })}
      </nav>
      {matching && <nav aria-label="نوع المطابقة" className="flex flex-wrap gap-2">
        {matches.map(([id, label]) => (
          <button key={id} className={'dawaa-tab text-xs ' + (tab === id ? 'is-active' : '')}
            aria-pressed={tab === id} onClick={() => setTab(id)}>{label}</button>
        ))}
      </nav>}
      {!independent && <>
        <div className="treasury-toolbar">
          <div className="flex flex-wrap items-center gap-1">
            {vaults.length > 1 && (
              <select aria-label="الخزنة" className="dawaa-input min-w-0 max-w-full" value={vault}
                onChange={e => { setVault(e.target.value); reset(); }}>
                <option value={ALL}>كل الخزن</option>
                {vaults.map(v => <option key={v.code} value={v.code}>{v.name}</option>)}
              </select>
            )}
            <button className="treasury-button" disabled={loading} aria-label="الشهر السابق" title="الشهر السابق"
              onClick={() => changeMonth(new Date(Date.UTC(year, monthNumber - 2, 1)).toISOString().slice(0, 7))}>
              <ChevronRight size={16}/>
            </button>
            <select aria-label="شهر التقرير" className="dawaa-input" disabled={loading}
              value={report.month} onChange={e => changeMonth(e.target.value)}>
              {months.map(m => <option key={m} value={m}>{monthLabel(m)}</option>)}
            </select>
            <button className="treasury-button" disabled={loading || report.month >= report.today.slice(0, 7)}
              aria-label="الشهر التالي" title="الشهر التالي"
              onClick={() => changeMonth(new Date(Date.UTC(year, monthNumber, 1)).toISOString().slice(0, 7))}>
              <ChevronLeft size={16}/>
            </button>
            {report.month !== report.today.slice(0, 7) && (
              <button className="treasury-button" disabled={loading}
                onClick={() => changeMonth(report.today.slice(0, 7))}>الشهر الحالي</button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button className="treasury-button" disabled={loading} onClick={() => void load(month)}>
              <RefreshCw size={15} className={loading ? 'animate-spin' : ''}/>تحديث
            </button>
            {!matching && (
              <button className="treasury-button" disabled={exporting || loading || invalidDates || monthBusy || !chosenVaults.length}
                onClick={() => void exportRows()}>
                <Download size={15}/>{exporting ? 'جارٍ التصدير' : tab === 'ledger' && visibleFilter ? 'تصدير النتائج' : 'تصدير Excel'}
              </button>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="dawaa-caption">آخر مزامنة مع دواء بيلز · {timeLabel(report.synced_at)}</span>
          <a className="inline-flex items-center gap-1" href="https://dawaabill.lovable.app/accountant"
            target="_blank" rel="noopener noreferrer">دفتر المحاسب <ExternalLink size={13}/></a>
        </div>
        {exportError && <p role="alert" className="treasury-negative">{exportError}</p>}
        {stale && (
          <div role="status" className="dawaa-alert dawaa-alert--danger">
            {report.last_error ? 'تعذر تحديث المصدر.' : 'تأخرت المزامنة المجدولة.'} المعروض من آخر مزامنة ناجحة.
          </div>
        )}
      </>}
      {monthBusy && !independent && <p role="status">جارٍ تحميل {monthLabel(month ?? report.month)}…</p>}
      {tab === 'audit' && canReconcile && !loading && !error && (
        <Suspense fallback={<p role="status">جارٍ التحميل…</p>}>
          <DailyCashAudit
            canReview={checkPermission('manage_purchases')}
            key={String(user?.id) + String(checkPermission('view_analytics'))}
            report={report}
            vaults={vaults.map((v) => v.code)}
            salesAllowed={checkPermission('view_analytics')}
            inspect={setDetail}
          />
        </Suspense>
      )}
      {tab === 'suppliers' && !monthBusy && canReconcile && !loading && !error && (
        <Suspense fallback={<p role="status">جارٍ التحميل…</p>}>
          <SupplierReconciliation
            key={report.month + String(user?.id) + String(checkPermission('view_analytics'))}
            report={report}
            vaults={chosenVaults.map((v) => v.code)}
            inspect={setDetail}
            salesAllowed={checkPermission('view_analytics')}
          />
        </Suspense>
      )}
      {tab === 'collections' && scope !== 'shokry' && <CollectionSettlementPanel />}
      {tab === 'shifts' && !monthBusy && scope !== 'shokry' && (
        <ShiftLedgerComparisonPanel
          coverage={chosenVaults}
          month={report.month}
          today={report.today}
          vaults={chosenVaults.map((v) => v.code)}
          transactions={report.transactions}
          vaultName={name}
        />
      )}
      {!monthBusy && tab === 'overview' && (
        <TreasuryOverview key={report.month + '|' + vault} summary={summary} vaults={chosenVaults}
          month={report.month} open={openLedger}/>
      )}
      {!monthBusy && tab === 'ledger' && (
        <Panel className="space-y-3 p-3 sm:p-4">
          <div className="flex flex-wrap items-center gap-2">
            <label className="relative min-w-0 flex-auto sm:basis-60">
              <span className="sr-only">بحث في الحركات</span>
              <Search size={16} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2"/>
              <input type="search" className="dawaa-input w-full !ps-9"
                placeholder="البيان أو البند أو المسجل أو رقم الحركة" value={query}
                onChange={e => setQuery(e.target.value)}/>
            </label>
            <select className="dawaa-input" aria-label="نوع الحركة" value={direction}
              onChange={e => { setDirection(e.target.value); setItemName(''); setCategory(''); }}>
              <option value="">وارد وصادر</option>
              <option value="in">وارد فقط</option>
              <option value="out">صادر فقط</option>
            </select>
            <button className="treasury-button" aria-expanded={advanced} onClick={() => setAdvanced(!advanced)}>
              <SlidersHorizontal size={15}/>التصنيف والتاريخ
            </button>
            {visibleFilter && <button className="text-xs underline" onClick={reset}>مسح الفلاتر</button>}
          </div>
          {advanced && <div className="grid gap-2 text-xs sm:grid-cols-3">
            <label>التصنيف
              <select className="dawaa-input block w-full" value={category} onChange={e => {
                setCategory(e.target.value); setItemName('');
              }}>
                <option value="">كل التصنيفات</option>
                {categories.map(c => <option key={c}>{c}</option>)}
              </select>
            </label>
            <label>من
              <input aria-label="من تاريخ" type="date" className="dawaa-input block w-full"
                min={report.month + '-01'} max={report.month + '-' + monthEnd}
                value={from} onChange={e => setFrom(e.target.value)}/>
            </label>
            <label>إلى
              <input aria-label="إلى تاريخ" type="date" className="dawaa-input block w-full"
                min={report.month + '-01'} max={report.month + '-' + monthEnd}
                value={to} onChange={e => setTo(e.target.value)}/>
            </label>
          </div>}
          {(itemName || (!advanced && (category || from || to))) && (
            <div className="flex flex-wrap items-center gap-2">
              {!advanced && category && <button className="treasury-badge" onClick={() => {
                setCategory(''); setItemName('');
              }} aria-label="إلغاء التصنيف">{category} ×</button>}
              {itemName && <button className="treasury-badge" aria-label="إلغاء تحديد البند"
                onClick={() => setItemName('')}>{itemName} ×</button>}
              {!advanced && (from || to) && (
                <button className="treasury-badge" aria-label="إلغاء التاريخ" onClick={() => { setFrom(''); setTo(''); }}>
                  <bdi>{from && from === to ? from : (from || report.month + '-01') + ' – ' + (to || report.month + '-' + monthEnd)}</bdi> ×
                </button>
              )}
            </div>
          )}
          {invalidDates ? <p role="alert" className="treasury-negative">تاريخ البداية بعد تاريخ النهاية.</p> : <>
            <div role="status" className="treasury-ledger-sum">
              <b>{summary.count.toLocaleString('ar-EG')} حركة</b>
              <span>وارد <b className="treasury-positive">{money(summary.incoming)}</b></span>
              <span>صادر <b className="treasury-negative">{money(summary.outgoing)}</b></span>
              <span>الصافي <b>{money(summary.net)}</b></span>
            </div>
            {!rows.length ? <EmptyState label="لا توجد حركات مطابقة للفلاتر"/> : <>
              {visibleFilter && <p className="dawaa-caption text-xs">الرصيد بعد الحركة يخص خزنتها ويظل ثابتًا عند الفلترة.</p>}
              <div className="treasury-entry treasury-head dawaa-caption">
                <span>التاريخ</span><span>البيان والخزنة</span><span>التصنيف والبند</span>
                <span>الحركة</span><span>الرصيد بعدها</span>
              </div>
              {rows.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE).map(t => (
                <button key={t.id} className="treasury-entry treasury-item !mt-0"
                  onClick={() => setDetail(t)} title={'تفاصيل حركة ' + t.id}>
                  <bdi>{t.date}</bdi>
                  <span className="treasury-entry-name">
                    <b className="line-clamp-2">{t.description || 'بدون بيان'}</b>
                    <small className="dawaa-caption">{name(t.vault_code)}</small>
                  </span>
                  <span className="treasury-entry-category">
                    {t.classification}<small className="dawaa-caption">{t.category_name || 'بدون بند'}</small>
                  </span>
                  <strong className={t.direction === 'in' ? 'treasury-positive' : 'treasury-negative'}>
                    {t.direction === 'in' ? <ArrowDownLeft size={15}/> : <ArrowUpRight size={15}/>}
                    {t.direction === 'in' ? 'وارد ' : 'صادر '}{money(t.amount)}
                  </strong>
                  <span className="treasury-after"><small className="dawaa-caption">الرصيد بعدها </small>{money(t.running_balance)}</span>
                  <Eye aria-label="تفاصيل الحركة" size={15}/>
                </button>
              ))}
            </>}
            {pages > 1 && (
              <div className="flex justify-between flex-wrap items-center gap-2 text-sm">
                <span>
                  صفحة {currentPage} من {pages} · إجمالي {rows.length} حركة
                </span>
                <div className="flex gap-2">
                  <button
                    className="treasury-button"
                    disabled={currentPage === 1}
                    onClick={() => setPage(currentPage - 1)}
                  >
                    السابق
                  </button>
                  <button
                    className="treasury-button"
                    disabled={currentPage === pages}
                    onClick={() => setPage(currentPage + 1)}
                  >
                    التالي
                  </button>
                </div>
              </div>
            )}
          </>}
        </Panel>
      )}
      {!monthBusy && tab === 'history' && (
        <Panel className="p-5 space-y-4">
          <SectionTitle title="تطور الخزنة خلال ٦ أشهر" icon={<Wallet size={18} />} />
          <p className="dawaa-caption text-sm">
            رصيد البداية يوم ١ قبل حركات اليوم، والشهر الحالي حتى {report.today}. اختر شهرًا من
            الجدول لفتح تفاصيله.
          </p>
          <div className="h-64" dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={history}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--dawaa-theme-border)" />
                <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                <YAxis
                  tickFormatter={(n) => Number(n).toLocaleString('en', { notation: 'compact' })}
                  tick={{ fontSize: 11 }}
                />
                <Tooltip
                  formatter={(v: number) => money(v)}
                  contentStyle={{
                    background: 'var(--dawaa-theme-surface)',
                    borderRadius: 12,
                    color: 'var(--dawaa-theme-text)',
                  }}
                />
                <Legend />
                <Line
                  dataKey="opening"
                  name="رصيد بداية الشهر"
                  stroke="var(--dawaa-theme-primary)"
                  strokeWidth={3}
                  connectNulls={false}
                  isAnimationActive={false}
                />
                <Line
                  dataKey="incoming"
                  name="الوارد"
                  stroke="var(--dawaa-status-info-text, var(--dawaa-theme-text))"
                  strokeWidth={2}
                  isAnimationActive={false}
                />
                <Line
                  dataKey="outgoing"
                  name="الصادر"
                  stroke="var(--dawaa-status-warning-text)"
                  strokeWidth={2}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <div className="overflow-x-auto">
            <table className="treasury-table treasury-history">
              <thead>
                <tr>
                  {['الشهر', 'رصيد بداية الشهر', 'الوارد', 'الصادر', 'صافي الحركة', 'عدد الحركات'].map(
                    (h) => (
                      <th key={h}>{h}</th>
                    )
                  )}
                </tr>
              </thead>
              <tbody>
                {history.map((h) => (
                  <tr key={h.month}>
                    <td>
                      <button
                        className="underline font-bold"
                        disabled={loading}
                        onClick={() => {
                          changeMonth(h.month);
                          setTab('ledger');
                        }}
                      >
                        {monthLabel(h.month)}
                      </button>
                    </td>
                    <td data-label="رصيد البداية">
                      {money(h.opening)}
                      {h.opening === null && (
                        <small className="block dawaa-caption">قبل / خلال بداية السجل</small>
                      )}
                    </td>
                    <td data-label="الوارد" className="treasury-positive">{money(h.incoming)}</td>
                    <td data-label="الصادر" className="treasury-negative">{money(h.outgoing)}</td>
                    <td data-label="صافي الحركة" className={signedClass(h.incoming - h.outgoing)}>
                      {money(h.incoming - h.outgoing)}
                    </td>
                    <td data-label="عدد الحركات">{h.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
      <Dialog
        open={!!detail}
        onOpenChange={(open) => {
          if (!open) setDetail(null);
        }}
      >
        <DialogContent dir="rtl" className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogTitle>تفاصيل حركة الخزنة</DialogTitle>
          <DialogDescription>
            {detail ? name(detail.vault_code) + ' · ' + detail.date : ''}
          </DialogDescription>
          {detail && (
            <div className="space-y-4">
              <p
                className={`text-3xl font-black ${detail.direction === 'in' ? 'treasury-positive' : 'treasury-negative'}`}
              >
                {detail.direction === 'in' ? '+' : '−'}
                {money(detail.amount)}
              </p>
              <dl className="treasury-detail">
                {[
                  ['البيان', detail.description],
                  ['البند', detail.category_name],
                  ['التصنيف', detail.classification],
                  ['المسجل', detail.created_by_name],
                  ['الرصيد بعد الحركة', money(detail.running_balance)],
                  ['البيان الأصلي', detail.source_details?.original_description],
                  [
                    'مصدر التصنيف',
                    detail.source_details?.source_classification_override
                      ? 'معدّل لهذه الحركة'
                      : detail.source_details?.alias_applied
                        ? 'الدليل الموحد'
                        : 'البند الأصلي',
                  ],
                  ['ورقة المصدر', detail.source_details?.source_sheet],
                  ['صف المصدر', detail.source_details?.source_row],
                  [
                    'تاريخ المصدر الأصلي',
                    detail.source_details?.source_date_adjusted
                      ? detail.source_details?.source_original_date
                      : null,
                  ],
                  [
                    'آخر تعديل للبيان',
                    detail.source_details?.description_edited_at
                      ? timeLabel(detail.source_details.description_edited_at)
                      : null,
                  ],
                  ['عدّل البيان', detail.source_details?.description_edited_by],
                  ['قيد متعادل', detail.is_offset_pair ? 'نعم' : null],
                  ['معرّف الحركة', detail.id],
                ].filter(([, value]) => value != null && value !== '').map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value ?? '—'}</dd>
                  </div>
                ))}
              </dl>
              <a
                className="treasury-button"
                href={
                  'https://dawaabill.lovable.app/accountant/' +
                  encodeURIComponent(detail.vault_code) +
                  '?movement=' +
                  encodeURIComponent(detail.id)
                }
                target="_blank"
                rel="noopener noreferrer"
              >
                <ExternalLink size={16} />
                فتح الحركة في دواء بيلز
              </a>
            </div>
          )}
        </DialogContent>
      </Dialog>
      {!independent && (
        <footer
          className="dawaa-caption text-xs border-t pt-4"
          style={{ borderColor: 'var(--dawaa-theme-border)' }}
        >
          الحركات الملغاة والتجريبية مستبعدة. التعديل في دواء بيلز، والمزامنة الساعة ٢ ظهرًا و٢ صباحًا.
        </footer>
      )}
    </div>
  );
}
