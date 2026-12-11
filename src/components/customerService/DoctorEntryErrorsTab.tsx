import { Fragment, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ChevronDown, Loader2, RefreshCw } from 'lucide-react';
import { EmptyState, MiniBox, Panel, SectionTitle } from '@/components/dashboard/DashboardPrimitives';
import {
  deductionBlockLabel,
  errorPlace,
  followByPerson,
  loadDoctorErrors,
  type DoctorError,
  type DoctorErrorsReport,
  type ErrorPlace,
} from '@/lib/customerServiceTasks/morning';
import { DecisionCard, DismissButton, FollowRows, dayLabel, egp } from './DoctorErrorCards';
import PaperSerialReport from './PaperSerialReport';

// صفحة اعتماد الخصم للمدير العام والتنفيذي بس (الداتابيز بترفض أي حد تاني). صاحب الصيدلية ١١/١٢: من غير تعقيد.
// فوق: الخصم اللي مستني قرار فعلًا (غلطة مؤكدة). تحته: أخطاء للمتابعة من غير قرار. والباقي مقفول لحد ما يتفتح.

const n = new Intl.NumberFormat('ar-EG');

/** Closed until asked for, and its content is not loaded before that. */
function More({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <Panel>
      <button
        type="button"
        className="flex w-full items-center gap-2 text-right text-sm font-black"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <ChevronDown size={16} className={open ? 'rotate-180' : ''} /> {title}
      </button>
      {open ? <div className="mt-3">{children}</div> : null}
    </Panel>
  );
}

export default function DoctorEntryErrorsTab({ today }: { today: string }) {
  const [from, setFrom] = useState(() => {
    const d = new Date(`${today}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - 30);
    return d.toISOString().slice(0, 10);
  });
  const [report, setReport] = useState<DoctorErrorsReport | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setError('');
      setReport(await loadDoctorErrors(from, today));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [from, today]);
  useEffect(() => {
    void load();
  }, [load]);

  const { decide, recheck, follow, note, decided, dismissed } = useMemo(() => {
    const by: Record<ErrorPlace, DoctorError[]> = { decide: [], recheck: [], follow: [], note: [], decided: [], dismissed: [] };
    for (const r of report?.rows ?? []) by[errorPlace(r)].push(r);
    return by;
  }, [report]);
  const deducted = decided.reduce((t, r) => t + Number(r.deduction_amount ?? 0), 0);

  if (error)
    return (
      <Panel>
        <EmptyState label={error} />
        <button className="btn-secondary mt-2" onClick={() => void load()}>
          إعادة المحاولة
        </button>
      </Panel>
    );
  if (!report)
    return (
      <div className="flex justify-center p-10">
        <Loader2 className="animate-spin" />
      </div>
    );

  return (
    <div className="space-y-4">
      <Panel>
        <SectionTitle title="أخطاء تسجيل الفواتير" subtitle="ظاهرة للإدارة بس" />
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <label className="text-xs font-bold">
            من يوم
            <input
              type="date"
              className="input-field mr-1 !w-auto"
              value={from}
              onChange={(e) => e.target.value && setFrom(e.target.value)}
            />
          </label>
          <button className="btn-secondary inline-flex items-center gap-1" onClick={() => void load()}>
            <RefreshCw size={16} /> تحديث
          </button>
        </div>
        <div className="mt-3 grid grid-cols-3 gap-2">
          <MiniBox label="خصم مستني قرارك" value={n.format(decide.length)} tone={decide.length ? 'amber' : 'green'} />
          <MiniBox label="أخطاء للمتابعة" value={n.format(follow.length)} tone="blue" />
          <MiniBox label="اتخصم" value={egp(deducted)} tone="cyan" />
        </div>
      </Panel>

      <Panel>
        <SectionTitle
          title="خصم مستني قرارك"
          subtitle={decide.length ? 'راجع الدليل، اختار الغلطان، واعتمد أو تجاهل' : undefined}
        />
        {decide.length ? (
          <div className="mt-3 space-y-3">
            {decide.map((r) => (
              <DecisionCard key={r.id} row={r} staff={report.staff} onDone={load} />
            ))}
          </div>
        ) : (
          <p className="mt-2 text-sm font-black text-[var(--dawaa-status-success-text)]">✓ مفيش خصم مستني قرارك</p>
        )}
        {recheck.length ? (
          <div className="mt-4 space-y-2">
            <p className="text-xs font-black">مش هتتخصم دلوقتي ({n.format(recheck.length)}):</p>
            {recheck.map((r) => (
              <div
                key={r.id}
                className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--dawaa-theme-border)] p-2 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <div className="font-bold">
                    {r.label} · {r.responsible ?? 'مش معروف'}
                  </div>
                  <div className="text-[var(--dawaa-status-warning-text)]">{deductionBlockLabel(r.deduction_block)}</div>
                </div>
                <DismissButton row={r} onDone={load} />
              </div>
            ))}
          </div>
        ) : null}
      </Panel>

      <FollowPanel rows={follow} onDone={load} />

      {decided.length || dismissed.length ? (
        <More title={`قرارات سابقة (اتخصم ${n.format(decided.length)} · اتجاهل ${n.format(dismissed.length)})`}>
          <ul className="space-y-1.5 text-xs">
            {[...decided, ...dismissed].map((r) => (
              <li key={r.id} className="rounded-lg bg-[var(--dawaa-theme-soft)] px-2 py-1.5">
                <span className="font-black">
                  {r.decision === 'deducted'
                    ? `اتخصم ${r.deduction_amount ? `${egp(r.deduction_amount)} ` : ''}من ${r.deducted_from ?? '—'}`
                    : 'اتجاهل'}
                </span>{' '}
                · {dayLabel(r.day)} · {r.label}
                {r.note ? ` · ${r.note}` : ''}
                {r.decided_by ? ` · قرار ${r.decided_by}` : ''}
                {r.decision_note ? ` (${r.decision_note})` : ''}
              </li>
            ))}
          </ul>
        </More>
      ) : null}
      {note.length ? (
        <More title={`ملاحظات مش محسوبة على حد (${n.format(note.length)})`}>
          <p className="mb-2 text-xs opacity-75">
            فرق أقل من جنيه، أو إجمالي متصحح بصفر، أو «حاجة تانية» من غير غلطة محددة.
          </p>
          <FollowRows rows={note} onDone={load} />
        </More>
      ) : null}
      <More title="تقرير المسلسل على الفاتورة الورق">
        <div className="space-y-4">
          <PaperSerialReport from={from} to={today} />
        </div>
      </More>
    </div>
  );
}

function FollowPanel({ rows, onDone }: { rows: DoctorError[]; onDone: () => Promise<void> }) {
  const people = useMemo(() => followByPerson(rows), [rows]);
  const [open, setOpen] = useState('');
  return (
    <Panel>
      <SectionTitle title="أخطاء للمتابعة (من غير خصم)" subtitle="دوس على الاسم تشوف فواتيره" />
      {!people.length ? (
        <EmptyState label="مفيش أخطاء في الفترة دي" />
      ) : (
        <table className="mt-2 w-full text-sm">
          <thead>
            <tr className="text-right text-xs opacity-70">
              <th className="p-2">الاسم</th>
              <th className="p-2">فواتير</th>
              <th className="p-2">إيه الغلط</th>
            </tr>
          </thead>
          <tbody>
            {people.map((p) => (
              <Fragment key={p.key}>
                <tr className="border-t border-[var(--dawaa-theme-border)] align-top">
                  <td className="p-2">
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 text-right font-black"
                      aria-expanded={open === p.key}
                      onClick={() => setOpen(open === p.key ? '' : p.key)}
                    >
                      <ChevronDown size={14} className={`shrink-0 ${open === p.key ? 'rotate-180' : ''}`} />
                      <span>
                        {p.name}
                        {p.branch ? <small className="block font-normal opacity-70">{p.branch}</small> : null}
                      </span>
                    </button>
                  </td>
                  <td className="p-2 font-black">{n.format(p.rows.length)}</td>
                  <td className="p-2 text-xs">{p.reasons.map(([k, c]) => `${k} (${n.format(c)})`).join('، ')}</td>
                </tr>
                {open === p.key ? (
                  <tr>
                    <td colSpan={3} className="px-2 pb-3">
                      <FollowRows rows={p.rows} onDone={onDone} />
                    </td>
                  </tr>
                ) : null}
              </Fragment>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}
