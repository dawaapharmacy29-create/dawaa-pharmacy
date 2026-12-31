import LeadWorkspace from '@/components/customerService/lead/LeadWorkspace';
import { useLeadLive } from '@/lib/customerServiceTasks/leadLive';

/** شغل مسئولة خدمة العملاء بالحفظ الحقيقي. السيرفر بيفتحها لحسابها بس، وبعد موافقة الإدارة. */
export default function CustomerServiceLead() {
  const { state, act, busy, error, load } = useLeadLive();
  return (
    <div
      className="mx-auto max-w-2xl px-4 pb-10"
      dir="rtl"
      aria-busy={busy}
      style={busy ? { opacity: 0.6, pointerEvents: 'none' } : undefined}
    >
      {state ? (
        <LeadWorkspace s={state} act={act} />
      ) : error ? (
        <div className="dawaa-card space-y-3 p-4 text-center">
          <p className="text-sm font-black">{error}</p>
          <button type="button" className="btn-primary px-4 py-2 text-sm" onClick={load}>
            جرّبي تاني
          </button>
        </div>
      ) : (
        <div className="dawaa-card p-6 text-center text-sm font-black">بيحمّل شغلك…</div>
      )}
    </div>
  );
}
