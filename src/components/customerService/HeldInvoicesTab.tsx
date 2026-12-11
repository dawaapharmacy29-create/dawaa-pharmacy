import { useCallback, useEffect, useState } from 'react';
import { Copy, Loader2, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { EmptyState, Panel, SectionTitle } from '@/components/dashboard/DashboardPrimitives';
import { BRANCHES } from '@/lib/constants';
import {
  HELD_AMOUNT,
  decideHeldInvoice,
  heldAge,
  heldMessage,
  heldProblem,
  loadHeldInvoices,
  type HeldInvoice,
  type HeldReport,
} from '@/lib/customerServiceTasks/heldInvoices';

const n = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 });
const egp = (v: number) => `${n.format(v)} ج`;
const day = (d: string) => d.slice(0, 10).split('-').reverse().slice(0, 2).join('/');

export default function HeldInvoicesTab() {
  const [report, setReport] = useState<HeldReport | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setError('');
      setReport(await loadHeldInvoices());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  if (error)
    return (
      <Panel>
        <p className="text-sm font-bold text-[var(--dawaa-status-danger-text)]">{error}</p>
        <button type="button" className="btn-secondary mt-2" onClick={() => void load()}>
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

  const open = report.rows.filter((h) => h.state === 'open');
  const todo = open.filter(heldProblem);
  const fine = open.filter((h) => !heldProblem(h) && h.hours >= 24);
  const fresh = open.filter((h) => h.hours < 24);
  const decide = report.can_decide ? report.rows.filter((h) => h.pending > 0) : [];

  async function copy(branch: string) {
    try {
      await navigator.clipboard.writeText(heldMessage(report!.rows, branch));
      toast.success('الرسالة اتنسخت، الصقها في الجروب');
    } catch {
      toast.error('النسخ ماشتغلش');
    }
  }

  return (
    <div className="space-y-4">
      {decide.length ? (
        <Panel>
          <SectionTitle title={`مستني قرارك (${n.format(decide.length)})`} subtitle="مفيش خصم بيتسجل غير لما توافق" />
          <div className="mt-3 space-y-3">
            {decide.map((h) => (
              <DecisionCard key={`${h.id}:${h.pending}`} h={h} staff={report.staff} onDone={load} />
            ))}
          </div>
        </Panel>
      ) : null}

      <Panel>
        <SectionTitle
          title={`محتاجة متابعة (${n.format(todo.length)})`}
          subtitle="تتقفل، أو الدكتور يكتب عليها في إي بلس: مين، وهيعمل إيه، وإمتى"
        />
        <div className="mt-2 flex flex-wrap gap-2">
          {BRANCHES.filter((b) => todo.some((h) => h.branch === b)).map((b) => (
            <button key={b} type="button" className="btn-primary inline-flex items-center gap-1" onClick={() => void copy(b)}>
              <Copy size={16} /> انسخ رسالة {b}
            </button>
          ))}
          <button type="button" className="btn-secondary inline-flex items-center gap-1" onClick={() => void load()}>
            <RefreshCw size={16} /> تحديث
          </button>
        </div>
        {todo.length ? <List rows={todo} /> : <EmptyState label="مفيش فواتير معلقة محتاجة متابعة" />}
      </Panel>

      {fine.length ? (
        <Panel>
          <SectionTitle title={`عليها ملحوظة (${n.format(fine.length)})`} />
          <List rows={fine} />
        </Panel>
      ) : null}

      <p className="text-xs opacity-70">
        {fresh.length ? `و${n.format(fresh.length)} فاتورة معلقة لسه ماعدّاش عليها يوم. ` : ''}
        الصفحة بتتحدث مع ملف المبيعات كل صبح.
      </p>
    </div>
  );
}

function List({ rows }: { rows: HeldInvoice[] }) {
  return (
    <ul className="mt-3 space-y-1.5 text-sm">
      {rows.map((h) => (
        <li key={h.id} className="rounded-lg bg-[var(--dawaa-theme-soft)] px-3 py-2">
          <Facts h={h} />
        </li>
      ))}
    </ul>
  );
}

function Facts({ h }: { h: HeldInvoice }) {
  const problem = heldProblem(h);
  return (
    <>
      <div className="font-bold">
        {h.number} · {h.customer ?? 'من غير اسم'} · {egp(h.net)}
      </div>
      <div className="text-xs opacity-80">
        {h.staff_name ?? h.seller ?? 'من غير دكتور'} · {h.branch.replace('فرع ', '')} · {day(h.day)} · بقالها{' '}
        {heldAge(h.hours)}
        {h.driver ? ` · مع ${h.driver}` : ''}
      </div>
      {h.note ? <div className="text-xs">«{h.note}»</div> : null}
      {problem ? <div className="text-xs font-black text-[var(--dawaa-status-danger-text)]">{problem}</div> : null}
    </>
  );
}

function DecisionCard({ h, staff, onDone }: { h: HeldInvoice; staff: HeldReport['staff']; onDone: () => Promise<void> }) {
  const [staffId, setStaffId] = useState(h.staff_id ?? '');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const person = staff.find((s) => s.id === staffId);
  const amount = HELD_AMOUNT * h.pending;
  const days = h.marks
    .slice(-h.pending)
    .map((m) => `${day(m.day)} ${m.kind === 'no_note' ? 'يوم من غير ملحوظة' : 'معدّية ٥ أيام'}`);

  async function go(action: 'deduct' | 'dismiss') {
    const ask =
      action === 'deduct'
        ? `تخصم ${egp(amount)} من مرتب ${person?.name}؟\nفاتورة ${h.number}`
        : `من غير خصم على فاتورة ${h.number}؟`;
    if (!window.confirm(ask)) return;
    setSaving(true);
    try {
      await decideHeldInvoice(h, action, staffId || null, note);
      toast.success(action === 'deduct' ? `اتسجل خصم ${egp(amount)} على ${person?.name}` : 'اتشالت من غير خصم');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
    await onDone();
  }

  return (
    <div className="space-y-2 rounded-2xl border border-[var(--dawaa-status-warning-border)] p-3 text-sm">
      <Facts h={h} />
      <div className="text-xs font-bold">{days.join('، ')}</div>
      {h.state !== 'open' ? <div className="text-xs">اتقفلت بعد كده</div> : null}
      {h.deducted > 0 ? <div className="text-xs">اتخصم عليها قبل كده {egp(h.deducted)}</div> : null}
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="الدكتور" className="input-field !w-auto" disabled={saving} value={staffId} onChange={(e) => setStaffId(e.target.value)}>
          <option value="">اختار الدكتور</option>
          {staff.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <input aria-label="ملاحظة" className="input-field !w-44" placeholder="ملاحظة (اختياري)" value={note} onChange={(e) => setNote(e.target.value)} />
        <button type="button" className="btn-primary disabled:opacity-40" disabled={saving || !person} onClick={() => void go('deduct')}>
          اخصم {egp(amount)}
        </button>
        <button type="button" className="btn-secondary" disabled={saving} onClick={() => void go('dismiss')}>
          من غير خصم
        </button>
      </div>
    </div>
  );
}
