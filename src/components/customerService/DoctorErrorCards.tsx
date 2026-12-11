import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import {
  DEDUCTION_AMOUNT,
  DEDUCTION_OUTCOMES,
  DEDUCTIBLE_PROBLEMS,
  decideDoctorError,
  deductionSuspects,
  errorReasons,
  purchaseSide,
  saleSide,
  type DeductionOutcome,
  type DoctorError,
  type DoctorErrorsReport,
} from '@/lib/customerServiceTasks/morning';
import { compareTransferLines } from '@/lib/purchaseReview/invoiceLines';

// كروت صفحة أخطاء التسجيل: كارت القرار (الدليل ومين الغلطان)، وسطر المتابعة.

const n = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 });
export const egp = (v: number | null | undefined) => (v == null ? '—' : `${n.format(Number(v))} ج`);
export const dayLabel = (d: string | null) => (d ? d.split('-').reverse().slice(0, 2).join('/') : '');
const time = (v: string) =>
  new Date(v.replace(' ', 'T')).toLocaleString('ar-EG', { day: 'numeric', month: 'numeric', hour: 'numeric', minute: '2-digit' });

export function DismissButton({ row, onDone, label = 'تجاهل' }: { row: DoctorError; onDone: () => Promise<void>; label?: string }) {
  const [saving, setSaving] = useState(false);
  async function dismiss() {
    if (!window.confirm(`تشيل «${row.label ?? ''}» من الأخطاء؟`)) return;
    setSaving(true);
    try {
      await decideDoctorError(row.id, 'dismissed', null, '');
      toast.success('اتشالت');
      await onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }
  return (
    <button type="button" className="btn-secondary !px-2 !py-1 text-xs" disabled={saving} onClick={() => void dismiss()}>
      {label}
    </button>
  );
}

const TITLE: Record<(typeof DEDUCTIBLE_PROBLEMS)[number], string> = {
  qty: 'فرق كمية أو صنف',
  sale_price: 'سعر البيع مش متراجع',
  split_entry: 'تحويل اتسجل شراء على أكتر من مسلسل',
};

export function DecisionCard({ row: r, staff, onDone }: {
  row: DoctorError;
  staff: DoctorErrorsReport['staff'];
  onDone: () => Promise<void>;
}) {
  const suspects = deductionSuspects(r);
  const known = suspects.filter((s) => s.staffId && staff.some((x) => x.id === s.staffId));
  const unknown = suspects.filter((s) => !known.includes(s));
  const [staffId, setStaffId] = useState('');
  const [outcome, setOutcome] = useState<DeductionOutcome | ''>('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const person = staff.find((x) => x.id === staffId);

  async function approve() {
    if (!person || !outcome) return;
    if (!window.confirm(`تخصم ${egp(DEDUCTION_AMOUNT)} من مرتب ${person.name}؟\n${r.label ?? ''}`)) return;
    setSaving(true);
    try {
      await decideDoctorError(r.id, outcome, staffId, note, DEDUCTION_AMOUNT);
      toast.success(`اتسجل خصم ${egp(DEDUCTION_AMOUNT)} على ${person.name}`);
      await onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-3 rounded-2xl border border-[var(--dawaa-status-warning-border)] p-3 text-sm">
      <div>
        <div className="font-black">
          {DEDUCTIBLE_PROBLEMS.filter((k) => r.problems.includes(k)).map((k) => TITLE[k]).join(' + ')}
        </div>
        <div className="text-xs opacity-75">
          {dayLabel(r.day)} · {r.label}
          {r.net != null ? ` · ${egp(r.net)}` : ''} · لقتها {r.reported_by ?? '—'}
        </div>
        {r.note ? <div className="mt-1 text-xs font-bold">«{r.note}»</div> : null}
      </div>
      <Evidence row={r} />
      <div>
        <div className="mb-1 text-xs font-black">
          مين الغلطان؟
          {r.problems.includes('qty') && suspects.length > 1 ? ' (الأرقام بتثبت الفرق، ومابتقولش مين)' : ''}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {known.map((s) => (
            <button
              key={s.staffId}
              type="button"
              disabled={saving}
              aria-pressed={staffId === s.staffId}
              className={staffId === s.staffId ? 'btn-primary' : 'btn-secondary'}
              onClick={() => setStaffId(s.staffId!)}
            >
              {s.name} <small className="opacity-75">({s.why})</small>
            </button>
          ))}
          <select
            aria-label="اختار اسم تاني"
            className="input-field !w-auto"
            disabled={saving}
            value={known.some((s) => s.staffId === staffId) ? '' : staffId}
            onChange={(e) => setStaffId(e.target.value)}
          >
            <option value="">{known.length ? 'حد تاني' : 'اختار الاسم'}</option>
            {staff.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
                {x.branch ? ` · ${x.branch}` : ''}
              </option>
            ))}
          </select>
        </div>
        {unknown.length ? (
          <p className="mt-1 text-xs opacity-75">
            في الفاتورة: {unknown.map((s) => `${s.name} (${s.why})`).join('، ')}. اختاره من القايمة.
          </p>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label="سبب الخصم"
          className="input-field !w-auto"
          disabled={saving}
          value={outcome}
          onChange={(e) => setOutcome(e.target.value as DeductionOutcome | '')}
        >
          <option value="">سبب الخصم (بيظهر للموظف)</option>
          {(Object.keys(DEDUCTION_OUTCOMES) as DeductionOutcome[]).map((k) => (
            <option key={k} value={k}>
              {DEDUCTION_OUTCOMES[k]}
            </option>
          ))}
        </select>
        <input
          aria-label="ملاحظة"
          className="input-field !w-44"
          placeholder="ملاحظة (اختياري)"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
        <button type="button" className="btn-primary disabled:opacity-40" disabled={saving || !person || !outcome} onClick={() => void approve()}>
          {saving ? <Loader2 size={16} className="animate-spin" /> : null}
          {person ? `اخصم ${egp(DEDUCTION_AMOUNT)} من ${person.name}` : `اخصم ${egp(DEDUCTION_AMOUNT)}`}
        </button>
        <DismissButton row={r} onDone={onDone} />
      </div>
    </div>
  );
}

/** The proof in front of the manager: what differs, and the invoices on both sides. */
function Evidence({ row: r }: { row: DoctorError }) {
  const written = [...(r.check_after?.fix?.quantity_items ?? []), ...(r.check_after?.fix?.sale_price_items ?? [])];
  const purchases = r.evidence?.purchases ?? [];
  const sales = r.evidence?.sales ?? [];
  const gaps =
    r.problems.includes('qty') && purchases.length && sales.length
      ? compareTransferLines(
          sales.flatMap((s) => s.items.map(saleSide)),
          purchases.flatMap((p) => p.items.map(purchaseSide))
        ).filter((x) => x.check !== 'ok')
      : [];
  const list = (items: Array<{ name: string; qty: number }>) => items.map((x) => `${x.name} ×${n.format(x.qty)}`).join('، ');
  return (
    <div className="space-y-2 rounded-xl bg-[var(--dawaa-theme-soft)] p-2 text-xs">
      {written.length ? (
        <ul className="list-inside list-disc font-bold">
          {written.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      ) : null}
      {gaps.length ? (
        <table className="w-full text-right">
          <thead>
            <tr className="opacity-70">
              <th className="p-1">الصنف</th>
              <th className="p-1">اتباع</th>
              <th className="p-1">اتسجل شراء</th>
            </tr>
          </thead>
          <tbody>
            {gaps.map((g, i) => (
              <tr key={i} className="border-t border-[var(--dawaa-theme-border)] font-bold">
                <td className="p-1">{g.sale?.name ?? g.purchase?.name}</td>
                <td className="p-1">{g.sale ? n.format(g.sale.qty) : 'مفيش'}</td>
                <td className="p-1">{g.purchase ? n.format(g.purchase.qty) : 'مفيش'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      {sales.map((s) => (
        <div key={`s${s.invoice}`}>
          <b>بيع {s.invoice}</b> · {s.name ?? '—'} · {time(s.at)} · {egp(s.net)} · {list(s.items)}
        </div>
      ))}
      {purchases.map((p) => (
        <div key={`p${p.serial}`}>
          <b>شراء {p.serial}</b> · {p.name ?? '—'} · {time(p.at)} · {egp(p.net)} · {list(p.items)}
        </div>
      ))}
      {!written.length && !purchases.length && !sales.length ? <span>مفيش تفاصيل أصناف محفوظة</span> : null}
    </div>
  );
}

/** «كان ← بقى»: only what changed. */
function changes(r: DoctorError): string[] {
  const fix = r.check_after?.fix;
  const was = r.review_before;
  if (!fix) return [];
  const out: string[] = [];
  if (fix.supplier_invoice_no !== undefined)
    out.push(`رقم المورد: ${was?.supplier_invoice_no || 'فاضي'} ← ${fix.supplier_invoice_no || 'فاضي'}`);
  if (fix.serial) out.push(`المسلسل: ${was?.serial ?? '—'} ← ${fix.serial}`);
  if (fix.net != null) out.push(`الإجمالي: ${egp(was?.net ?? r.net)} ← ${egp(fix.net)}`);
  if (fix.supplier_name) out.push(`المورد: ${was?.supplier ?? '—'} ← ${fix.supplier_name}`);
  if (fix.store) out.push(`المخزن: ${was?.store ?? '—'} ← ${fix.store}`);
  return out;
}

export function FollowRows({ rows, onDone }: { rows: DoctorError[]; onDone: () => Promise<void> }) {
  return (
    <ul className="space-y-1.5 text-xs">
      {rows.map((r) => (
        <li key={r.id} className="flex items-center gap-2 rounded-lg bg-[var(--dawaa-theme-soft)] px-2 py-1.5">
          <div className="min-w-0 flex-1">
            <div className="font-bold">
              {dayLabel(r.day)} · {r.label}
              {r.net != null ? ` · ${egp(r.net)}` : ''}
            </div>
            <div className="opacity-80">
              {[...errorReasons(r), ...changes(r), r.note].filter(Boolean).join(' · ') || 'من غير تفاصيل'} · لقتها{' '}
              {r.reported_by ?? '—'}
            </div>
          </div>
          <DismissButton row={r} onDone={onDone} label="مش غلطة" />
        </li>
      ))}
    </ul>
  );
}
