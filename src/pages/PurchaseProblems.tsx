import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertOctagon,
  ArrowLeft,
  CheckCircle2,
  Clock3,
  Copy,
  Eye,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { toast } from 'sonner';
import { EmptyState, Panel } from '@/components/dashboard/DashboardPrimitives';
import {
  PROBLEM_KINDS,
  PROBLEM_SECTIONS,
  autoMatched,
  casesByBranch,
  loadProblemsDay,
  problemCases,
  problemKindLabel,
  problemsByPerson,
  problemsReportText,
  reviewDayOf,
  reviewLink,
  type OlderProblem,
  type ProblemCase,
  type ProblemSection,
  type ProblemsDay,
} from '@/lib/purchaseReview/problemsDay';

// «مشاكل المشتريات اليومية»: السيستم فحص كل فاتورة مشتريات وتحويل دخلت من ٩ الصبح امبارح لـ ٩ الصبح،
// والصفحة بتعرض اللي فيه مشكلة بس، مقسم ٣ أقسام: لازم يتصلح، محتاج مراجعة، ومتابعة.
// كل مشكلة جنبها «افتح» بيودي على الفاتورة نفسها في صفحة التحويلات أو المشتريات.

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

const SECTIONS: ProblemSection[] = ['fix', 'check', 'follow'];
const SECTION_STYLE: Record<ProblemSection, { tone: string; icon: ReactNode }> = {
  fix: { tone: 'danger', icon: <AlertOctagon className="h-5 w-5" /> },
  check: { tone: 'warning', icon: <Eye className="h-5 w-5" /> },
  follow: { tone: 'info', icon: <Clock3 className="h-5 w-5" /> },
};
const toneVars = (tone: string) => ({
  borderColor: `var(--dawaa-status-${tone}-border)`,
  background: `var(--dawaa-status-${tone}-bg)`,
  color: `var(--dawaa-status-${tone}-text)`,
});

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
  const [branch, setBranch] = useState('');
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

  const allCases = useMemo(() => (data ? problemCases(data) : []), [data]);
  const branches = useMemo(
    () => (data ? casesByBranch(allCases, data.older) : []),
    [allCases, data]
  );
  const cases = branch ? allCases.filter((c) => c.branch === branch) : allCases;
  const older = (data?.older ?? []).filter((o) => !branch || o.branch === branch);
  const people = useMemo(() => (data ? problemsByPerson(data.items) : []), [data]);
  const bySection = (sec: ProblemSection) => cases.filter((c) => c.section === sec);
  const counts: Record<ProblemSection, number> = {
    fix: bySection('fix').length,
    check: bySection('check').length,
    follow: bySection('follow').length + older.length,
  };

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
  const missingDetails = s ? s.purchases - s.purchases_with_details : 0;

  return (
    <div className="space-y-4" dir="rtl">
      <section className="dawaa-card dawaa-card--raised">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="dawaa-title text-2xl">مشاكل المشتريات والتحويلات</h1>
            <p className="dawaa-caption mt-1 text-xs font-bold">
              السيستم بيفحص كل فاتورة لوحده، والمطابق مش بيظهر هنا.
              {data
                ? ` الفترة من ${data.from.slice(0, 10)} ٩ ص لـ ${data.to.slice(0, 10)} ٩ ص.`
                : ''}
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
            <button
              type="button"
              className="dawaa-tab text-xs"
              aria-label="تحديث"
              onClick={() => void load()}
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>
        {s ? (
          <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs font-black opacity-80">
            <span>
              التحويلات {fmt(s.transfers)} · اتطابقوا لوحدهم {fmt(auto)} ({fmt(autoShare)}٪)
            </span>
            <span>المشتريات {fmt(s.purchases)}</span>
            <span>قيمة الفواتير اللي فيها مشاكل {money(s.problem_money)} ج</span>
          </p>
        ) : null}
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
          {/* الخلاصة: ٣ أرقام بس، والضغط على أي واحد بينزل على القسم بتاعه */}
          <div className="grid grid-cols-3 gap-2">
            {SECTIONS.map((sec) => (
              <a
                key={sec}
                href={`#problems-${sec}`}
                onClick={(e) => {
                  e.preventDefault();
                  document
                    .getElementById(`problems-${sec}`)
                    ?.scrollIntoView({ behavior: 'smooth' });
                }}
                className="rounded-2xl border p-3 transition hover:opacity-90"
                style={toneVars(counts[sec] ? SECTION_STYLE[sec].tone : 'success')}
              >
                <div className="flex items-center gap-2 text-sm font-black">
                  {counts[sec] ? SECTION_STYLE[sec].icon : <CheckCircle2 className="h-5 w-5" />}
                  {PROBLEM_SECTIONS[sec].title}
                </div>
                <div className="mt-1 text-3xl font-black">{fmt(counts[sec])}</div>
              </a>
            ))}
          </div>

          {branches.length > 1 ? (
            <div className="flex flex-wrap gap-2" role="group" aria-label="الفرع">
              <button
                type="button"
                className={`dawaa-tab text-xs ${branch ? '' : 'is-active'}`}
                onClick={() => setBranch('')}
              >
                الفرعين ({fmt(allCases.length + data.older.length)})
              </button>
              {branches.map((b) => (
                <button
                  key={b.branch}
                  type="button"
                  className={`dawaa-tab text-xs ${branch === b.branch ? 'is-active' : ''}`}
                  onClick={() => setBranch(b.branch)}
                >
                  {b.branch} ({fmt(b.count)})
                </button>
              ))}
            </div>
          ) : null}

          {s.transfers_no_details || missingDetails > 0 ? (
            <p className="text-xs font-bold opacity-75">
              {s.transfers_no_details ? `${fmt(s.transfers_no_details)} تحويل ` : ''}
              {missingDetails > 0
                ? `${s.transfers_no_details ? 'و' : ''}${fmt(missingDetails)} فاتورة شراء `
                : ''}
              من غير تفاصيل أصناف، فمااتفحصوش صنف صنف. ارفع تقرير المشتريات بالأصناف.
            </p>
          ) : null}

          {!cases.length && !older.length ? (
            <Panel className="p-6">
              <EmptyState label="مفيش مشاكل في الفترة دي" />
            </Panel>
          ) : null}

          {SECTIONS.map((sec) =>
            counts[sec] ? (
              <ProblemSectionPanel key={sec} section={sec} count={counts[sec]}>
                <CasesByKind cases={bySection(sec)} />
                {sec === 'follow' && older.length ? (
                  <div>
                    <h3 className="text-sm font-black">من أيام قبل كده ({fmt(older.length)})</h3>
                    <ul className="mt-1 space-y-2">
                      {older.map((o, i) => (
                        <OlderRow key={`${o.area}-${o.serial}-${i}`} o={o} fallbackDay={data.day} />
                      ))}
                    </ul>
                  </div>
                ) : null}
              </ProblemSectionPanel>
            ) : null
          )}

          {people.length ? (
            <Panel className="p-3">
              <h2 className="text-sm font-black">مين سجّل الفواتير اللي فيها مشاكل</h2>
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
        </>
      )}
    </div>
  );
}

function ProblemSectionPanel({
  section,
  count,
  children,
}: {
  section: ProblemSection;
  count: number;
  children: ReactNode;
}) {
  const tone = SECTION_STYLE[section].tone;
  return (
    <Panel
      id={`problems-${section}`}
      className="scroll-mt-20 border-r-4 p-3"
      style={{ borderRightColor: `var(--dawaa-status-${tone}-border)` }}
    >
      <div
        className="flex flex-wrap items-center gap-2"
        style={{ color: `var(--dawaa-status-${tone}-text)` }}
      >
        {SECTION_STYLE[section].icon}
        <h2 className="text-lg font-black">
          {PROBLEM_SECTIONS[section].title} ({fmt(count)})
        </h2>
        <span className="text-xs font-bold opacity-80">{PROBLEM_SECTIONS[section].hint}</span>
      </div>
      <div className="mt-2 space-y-3">{children}</div>
    </Panel>
  );
}

function CasesByKind({ cases }: { cases: ProblemCase[] }) {
  const kinds = [...new Set(cases.map((c) => c.kind))];
  return (
    <>
      {kinds.map((kind) => {
        const list = cases.filter((c) => c.kind === kind);
        return (
          <div key={kind}>
            <div className="flex flex-wrap items-baseline gap-x-2">
              <h3 className="text-sm font-black">
                {problemKindLabel(kind)} ({fmt(list.length)})
              </h3>
              {PROBLEM_KINDS[kind]?.todo ? (
                <span className="text-xs font-bold opacity-70">
                  المطلوب: {PROBLEM_KINDS[kind].todo}
                </span>
              ) : null}
            </div>
            <ul className="mt-1 space-y-2">
              {list.map((c) => (
                <CaseRow key={c.key} c={c} />
              ))}
            </ul>
          </div>
        );
      })}
    </>
  );
}

const rowClass =
  'flex flex-wrap items-start justify-between gap-2 rounded-2xl border border-[var(--dawaa-theme-border)] bg-[var(--dawaa-theme-surface)] p-3 text-sm';
const chipClass = 'rounded-lg bg-[var(--dawaa-theme-soft)] px-2 py-0.5 text-xs font-black';
const openClass = 'dawaa-tab inline-flex items-center gap-1 text-xs';

function CaseRow({ c }: { c: ProblemCase }) {
  return (
    <li className={rowClass}>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className={chipClass}>{c.area === 'transfer' ? 'تحويل' : 'شراء'}</span>
          <span className="text-base font-black">{c.serials.join(' + ')}</span>
          <span className="font-bold opacity-70">{c.branch}</span>
          <span className="font-black">{money(c.net)} ج</span>
        </div>
        <p className="mt-1 font-bold">{c.detail}</p>
        <p className="mt-1 flex flex-wrap gap-x-3 text-xs font-bold opacity-70">
          {c.people.length ? <span>سجلها: {c.people.join('، ')}</span> : null}
          {c.seller ? <span>باعها: {c.seller}</span> : null}
          {c.at ? <span>{time(c.at)}</span> : null}
        </p>
      </div>
      <div className="flex flex-wrap gap-1">
        {c.serials.map((serial) => (
          <Link key={serial} to={reviewLink(c.area, c.branch, c.day, serial)} className={openClass}>
            افتح{c.serials.length > 1 ? ` ${serial}` : ''} <ArrowLeft className="h-3.5 w-3.5" />
          </Link>
        ))}
      </div>
    </li>
  );
}

function OlderRow({ o, fallbackDay }: { o: OlderProblem; fallbackDay: string }) {
  return (
    <li className={rowClass}>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className={chipClass}>{o.area === 'transfer' ? 'تحويل' : 'شراء'}</span>
          {o.serial ? <span className="text-base font-black">{o.serial}</span> : null}
          {o.branch ? <span className="font-bold opacity-70">{o.branch}</span> : null}
          {o.net ? <span className="font-black">{money(o.net)} ج</span> : null}
          {o.at ? <span className="text-xs font-bold opacity-70">{o.at.slice(0, 10)}</span> : null}
        </div>
        {o.note ? <p className="mt-1 font-bold">{o.note}</p> : null}
        {o.by ? <p className="mt-1 text-xs font-bold opacity-70">سجلها مشكلة: {o.by}</p> : null}
      </div>
      {o.serial ? (
        <Link
          to={reviewLink(o.area, o.branch, reviewDayOf(o.at, fallbackDay), o.serial)}
          className={openClass}
        >
          افتح <ArrowLeft className="h-3.5 w-3.5" />
        </Link>
      ) : null}
    </li>
  );
}
