import { useCallback, useEffect, useState } from 'react';
import LeadWorkspace from '@/components/customerService/lead/LeadWorkspace';
import { useLeadDraft, type LeadRaw } from '@/components/customerService/lead/draft';
import { loadLeadPreview, toLeadRaw } from '@/lib/customerServiceTasks/leadPreview';

const TEXT = {
  missing: 'المعاينة بتعرف كود العملاء اللي ظاهرين فيها بس.',
  contact: 'لما تتفعّل هيفتح',
};

function Preview({ raw, old }: { raw: LeadRaw; old: number }) {
  const start = useCallback(() => raw, [raw]);
  const { state, act, reset } = useLeadDraft(start, TEXT);
  const [run, setRun] = useState(0);
  return (
    <>
      <div
        className="dawaa-card mb-3 flex flex-wrap items-center justify-between gap-2"
        style={{ padding: 12 }}
      >
        <div>
          <div className="text-sm font-black">بيانات حقيقية، والتسجيل هنا تجربة ومابيتحفظش</div>
          <div className="text-xs font-bold text-[var(--dawaa-theme-muted)]">
            ظاهرة لحسابك إنت بس.
            {old
              ? ` فيه كمان ${old.toLocaleString('ar-EG')} طلب مفتوح من الشهر اللي فات، مش محسوبين هنا.`
              : ''}
          </div>
        </div>
        <button
          type="button"
          className="btn-secondary px-3 py-1 text-xs"
          onClick={() => {
            reset();
            setRun(run + 1);
          }}
        >
          من الأول
        </button>
      </div>
      <LeadWorkspace key={run} s={state} act={act} />
    </>
  );
}

export default function CustomerServiceLeadPreview() {
  const [data, setData] = useState<{ raw: LeadRaw; old: number } | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    setError('');
    loadLeadPreview().then(
      (d) => setData({ raw: toLeadRaw(d), old: d.old_requests }),
      (e: Error) => setError(e.message)
    );
  }, []);
  useEffect(load, [load]);
  return (
    <div className="mx-auto max-w-2xl px-4 pb-10" dir="rtl">
      {data ? (
        <Preview raw={data.raw} old={data.old} />
      ) : error ? (
        <div className="dawaa-card space-y-3 p-4 text-center">
          <p className="text-sm font-black">{error}</p>
          <button type="button" className="btn-primary px-4 py-2 text-sm" onClick={load}>
            جرّب تاني
          </button>
        </div>
      ) : (
        <div className="dawaa-card p-6 text-center text-sm font-black">بيحمّل البيانات…</div>
      )}
    </div>
  );
}
