import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Loader2, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import {
  EmptyState,
  MiniBox,
  Panel,
  SectionTitle,
} from '@/components/dashboard/DashboardPrimitives';
import {
  DEDUCTION_AMOUNT,
  DEDUCTION_OUTCOMES,
  DEDUCTIBLE_PROBLEMS,
  doctorErrorGroup,
  isDeductible,
  decideDoctorError,
  deductionBlockLabel,
  loadDoctorErrors,
  problemLabel,
  summarizeByDoctor,
  type DeductionOutcome,
  type DoctorError,
  type DoctorErrorsReport,
} from '@/lib/customerServiceTasks/morning';
import { compareTransferLines } from '@/lib/purchaseReview/invoiceLines';
import PaperSerialReport from './PaperSerialReport';

// أخطاء تسجيل فواتير المشتريات والتحويلات اللي فريق خدمة العملاء لقاها في مراجعة الصبح. للمدير العام والتنفيذي بس
// (الداتابيز بترفض أي حد تاني). الخصم ٥٠ ج ثابتة، وعلى الكمية وسعر البيع بس، تحت «دقة إدخال الفواتير».

const number = new Intl.NumberFormat('ar-EG');
const amount = (value: number | undefined | null) =>
  value == null ? '—' : `${number.format(value)} ج`;
const CHECK_STATUS: Record<string, string> = {
  ok: 'مطابقة',
  fixed: 'تم تسجيل تعديل',
  problem: 'فيها مشكلة',
};

const DECISION: Record<DoctorError['decision'], string> = {
  pending: 'مستني قرارك',
  deducted: 'اتخصم',
  dismissed: 'اتجاهل',
};

export default function DoctorEntryErrorsTab({ today }: { today: string }) {
  const [from, setFrom] = useState(() => {
    const d = new Date(`${today}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - 30);
    return d.toISOString().slice(0, 10);
  });
  const [report, setReport] = useState<DoctorErrorsReport | null>(null);
  const [error, setError] = useState('');
  const [onlyQuantity, setOnlyQuantity] = useState(false);
  const [onlyPending, setOnlyPending] = useState(true);
  const [selected, setSelected] = useState<string | null>(null);
  const invoiceSection = useRef<HTMLDivElement>(null);

  function openInvoices(key: string) {
    setSelected(key);
    setOnlyPending(false);
    invoiceSection.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    invoiceSection.current?.focus({ preventScroll: true });
  }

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

  const summary = useMemo(() => summarizeByDoctor(report?.rows ?? []), [report]);

  if (error)
    return (
      <Panel>
        <EmptyState label={error} />
      </Panel>
    );
  if (!report)
    return (
      <div className="flex justify-center p-10">
        <Loader2 className="animate-spin" />
      </div>
    );

  const doctor = summary.find((entry) => entry.key === selected);
  const quantityRows = report.rows.filter((row) => isDeductible(row.problems));
  const rows = [...quantityRows, ...report.rows.filter((row) => !isDeductible(row.problems))].filter(
    (row) => (!doctor || doctorErrorGroup(row) === doctor.key) &&
      (!onlyPending || row.decision === 'pending') &&
      (!onlyQuantity || isDeductible(row.problems))
  );
  const pending = report.rows.filter((r) => r.decision === 'pending').length;

  return (
    <div className="space-y-4">
      <Panel>
        <SectionTitle
          title="أخطاء تسجيل الفواتير"
          subtitle="من مراجعة الصبح بتاعة خدمة العملاء · ظاهرة ليك بس، والفريق مايعرفش بالخصم"
        />
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <label className="text-xs font-bold">
            من
            <input
              type="date"
              className="input-field mr-1 w-auto"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
          </label>
          <button
            className="btn-secondary inline-flex items-center gap-1"
            onClick={() => void load()}
          >
            <RefreshCw size={16} /> تحديث
          </button>
         </div>
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
          <MiniBox
            label="فواتير فيها أخطاء"
            value={String(report.rows.filter((r) => r.decision !== 'dismissed').length)}
            tone="amber"
          />
          <MiniBox
            label="مستنية قرارك"
            value={String(pending)}
            tone={pending ? 'amber' : 'green'}
          />
          <MiniBox label="عليها خصم (كمية أو سعر بيع)" value={number.format(quantityRows.length)} tone="amber" />
        </div>
      </Panel>

      <Panel>
        <SectionTitle title="كل واحد سجّل" subtitle="اضغط على سطر أي اسم لعرض فواتيره وقراراتها" />
        {summary.length === 0 ? (
          <EmptyState label="مفيش أخطاء في الفترة دي" />
        ) : (
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-right opacity-70">
                  <th className="p-2">الاسم</th>
                  <th className="p-2">فواتير فيها أخطاء</th>
                  <th className="p-2">مستنية قرار</th>
                  <th className="p-2">الخصومات بالجنيه</th>
                  <th className="p-2">الأخطاء</th>
                </tr>
              </thead>
              <tbody>
                {summary.map((s) => (
                  <tr
                    key={s.key}
                    onClick={() => openInvoices(s.key)}
                    className={`cursor-pointer border-t border-[var(--dawaa-theme-border)] hover:bg-[var(--dawaa-status-info-bg)] ${doctor?.key === s.key ? 'bg-[var(--dawaa-status-info-bg)]' : ''}`}
                  >
                    <td className="p-2">
                      <button
                        type="button"
                        className="inline-flex items-center gap-2 text-right font-black"
                        aria-pressed={doctor?.key === s.key}
                        onClick={(event) => {
                          event.stopPropagation();
                          openInvoices(s.key);
                        }}
                      >
                        <ChevronDown size={16} />
                        <span>
                          {s.name}
                          {s.branch ? <small className="block dawaa-caption">{s.branch}</small> : null}
                        </span>
                      </button>
                    </td>
                    <td className="p-2">{s.invoices}</td>
                    <td className="p-2">{number.format(s.pending)}</td>
                    <td className="p-2">{amount(report.rows.filter((row) => doctorErrorGroup(row) === s.key).reduce((sum, row) => sum + Number(row.deduction_amount ?? 0), 0))}</td>
                    <td className="p-2 text-xs">
                      {s.problems.qty ? (
                        <span className="dawaa-badge dawaa-badge--warning ml-2 inline-flex px-2 py-1 font-bold">
                          كمية أو صنف · {number.format(s.problems.qty)}
                        </span>
                      ) : null}
                      {s.problems.sale_price ? (
                        <span className="dawaa-badge dawaa-badge--warning ml-2 inline-flex px-2 py-1 font-bold">
                          سعر بيع · {number.format(s.problems.sale_price)}
                        </span>
                      ) : null}
                      {Object.entries(s.problems)
                        .filter(([key]) => !(DEDUCTIBLE_PROBLEMS as readonly string[]).includes(key))
                        .map(([k, n]) => `${problemLabel(k)} ${n}`)
                        .join(' · ')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <div ref={invoiceSection} tabIndex={-1} className="scroll-mt-24">
        <Panel>
          <SectionTitle title={doctor ? `فواتير ${doctor.name}` : 'الفواتير'} />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className="dawaa-caption text-xs">{number.format(rows.length)} فاتورة</span>
            {doctor ? (
              <button type="button" className="btn-secondary" onClick={() => setSelected(null)}>
                عرض كل الأسماء
              </button>
            ) : null}
            <label className="inline-flex items-center gap-2 text-xs">
              <input type="checkbox" checked={onlyPending} onChange={(e) => setOnlyPending(e.target.checked)} />
              المستنية قرار فقط
            </label>
            <label className="inline-flex items-center gap-2 text-xs font-bold">
              <input type="checkbox" checked={onlyQuantity} onChange={(e) => setOnlyQuantity(e.target.checked)} />
              اللي عليها خصم بس (كمية أو سعر بيع)
            </label>
          </div>
          {rows.length === 0 ? (
            <EmptyState label="مفيش" />
          ) : (
            <div className="mt-2 space-y-2">
              {rows.map((r) => (
                <ErrorRow key={r.id} row={r} staff={report.staff} onDone={load} />
              ))}
            </div>
          )}
        </Panel>

      </div>

      <PaperSerialReport from={from} to={today} />
    </div>
  );
}

const staffSearchText = (value: string) => value.toLowerCase()
  .normalize('NFKD').replace(/\p{M}/gu, '').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
  .replace(/[^\p{L}\p{N}]+/gu, '');

function ErrorRow({
  row: r,
  staff,
  onDone,
}: {
  row: DoctorError;
  staff: DoctorErrorsReport['staff'];
  onDone: () => Promise<void>;
}) {
  const quantityError = isDeductible(r.problems);
  const blocked = quantityError && r.decision === 'pending' ? deductionBlockLabel(r.deduction_block) : '';
  const [outcome, setOutcome] = useState<DeductionOutcome>('negligence');
  const [staffId, setStaffId] = useState('');
  const [staffSearch, setStaffSearch] = useState('');
  const selectedStaff = staff.find((person) => person.id === staffId);
  const registrarName = staffSearchText(r.responsible ?? '');
  const nameMatches = staff.filter((person) => registrarName &&
    staffSearchText(person.name) === registrarName && person.branch === r.branch);
  const suggestion = staff.find((person) => person.id === r.responsible_staff_id) ??
    (nameMatches.length === 1 ? nameMatches[0] : undefined);
  const matches = staff.filter((person) =>
    staffSearchText(`${person.name} ${person.branch ?? ''}`).includes(staffSearchText(staffSearch))
  );
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  async function decide(what: DeductionOutcome | 'dismissed') {
    if (what !== 'dismissed' && !selectedStaff) {
      toast.error('اختار الموظف اللي هيتخصم منه');
      return;
    }
    setSaving(true);
    try {
      await decideDoctorError(r.id, what, staffId || null, note, what === 'dismissed' ? null : DEDUCTION_AMOUNT);
      toast.success(what === 'dismissed' ? 'اتجاهل' : 'اتسجل الخصم');
      await onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className={`rounded-2xl border p-3 text-sm ${quantityError
      ? 'border-[var(--dawaa-status-warning-border)]'
      : 'border-[var(--dawaa-theme-border)]'}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-black">مسجّل الفاتورة · {r.responsible ?? 'مش معروف'}</span>
        {r.problems.includes('qty') ? (
          <span className="dawaa-badge dawaa-badge--warning inline-flex px-2 py-1 text-xs font-bold">
            {r.kind === 'transfer' ? 'فرق صنف أو كمية' : 'خطأ كمية'}
          </span>
        ) : null}
        {r.problems.includes('sale_price') ? (
          <span className="dawaa-badge dawaa-badge--warning inline-flex px-2 py-1 text-xs font-bold">
            سعر بيع مش متراجع
          </span>
        ) : null}
        {r.problems.includes('split_entry') ? (
          <span className="dawaa-badge dawaa-badge--warning inline-flex px-2 py-1 text-xs font-bold">
            اتدخلت شراء على مرتين
          </span>
        ) : null}
        <span className="text-xs opacity-70">
          {r.day} · {r.label} · {r.net != null ? `${Number(r.net).toLocaleString('ar-EG')} ج` : ''}
        </span>
        <span className="mr-auto text-xs font-black">
          {DECISION[r.decision]}
          {r.deduction_amount ? ` · خصم ${amount(r.deduction_amount)}` : r.points ? ' · خصم بالنظام السابق' : ''}
        </span>
      </div>
      <div className="mt-1 text-xs">
        <span className="font-bold text-[var(--dawaa-status-danger-text)]">
          {r.problems.filter((key) => !(DEDUCTIBLE_PROBLEMS as readonly string[]).includes(key)).map(problemLabel).join('، ')}
        </span>
        {r.note ? ` · ${r.note}` : ''} · لقتها {r.reported_by ?? '—'}
      </div>
      {r.problems.includes('qty') ? <QuantityEvidence row={r} /> : null}
      {r.check_after?.fix?.sale_price_items?.length ? (
        <section className="mt-3 rounded-xl bg-[var(--dawaa-status-warning-bg)] p-3 text-xs">
          <h4 className="font-black">أصناف سعر البيع</h4>
          <ul className="mt-1 list-inside list-disc">
            {r.check_after.fix.sale_price_items.map((item) => <li key={item}>{item}</li>)}
          </ul>
        </section>
      ) : null}
      <ReviewComparison row={r} />
      {r.decision === 'pending' ? (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-[var(--dawaa-theme-border)] p-3">
          {blocked ? <p className="w-full text-xs font-bold">مش هينفع يتخصم: {blocked}</p> : null}
          {quantityError && !blocked ? <>
          <div className="w-full space-y-2">
            {suggestion ? (
              <button type="button" className="btn-secondary" disabled={saving}
                onClick={() => setStaffId(suggestion.id)}>
                اقتراح حسب مسجّل الفاتورة · {suggestion.name}{suggestion.branch ? ` · ${suggestion.branch}` : ''}
              </button>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <input aria-label="ابحث عن موظف بالاسم أو الفرع" placeholder="ابحث بالاسم أو الفرع"
                className="input-field w-auto" value={staffSearch} disabled={saving}
                onChange={(event) => setStaffSearch(event.target.value)} />
              <select aria-label="الموظف اللي هيتخصم منه" className="input-field w-auto"
                disabled={saving} value={staffId} onChange={(event) => setStaffId(event.target.value)}>
                <option value="">اختار الموظف اللي هيتخصم منه</option>
                {selectedStaff && !matches.includes(selectedStaff) ? (
                  <option value={selectedStaff.id}>{selectedStaff.name} · {selectedStaff.branch}</option>
                ) : null}
                {matches.map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.name}{person.branch ? ` · ${person.branch}` : ''}
                  </option>
                ))}
              </select>
            </div>
            {!matches.length ? <p className="text-xs">مفيش موظفين مطابقين للبحث</p> : null}
          </div>
          <select
            aria-label="نوع الخصم"
            className="input-field w-auto"
            disabled={saving}
            value={outcome}
            onChange={(e) => {
              const next = e.target.value as DeductionOutcome;
              setOutcome(next);
            }}
          >
            {(Object.keys(DEDUCTION_OUTCOMES) as DeductionOutcome[]).map((k) => (
              <option key={k} value={k}>
                {DEDUCTION_OUTCOMES[k]}
              </option>
            ))}
          </select>
          </> : null}
          <input
            aria-label="ملاحظة القرار"
            className="input-field w-48"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="ملاحظة"
          />
          {quantityError && !blocked ? (
            <button className="btn-primary" disabled={saving || !selectedStaff} onClick={() => void decide(outcome)}>
              {saving ? <Loader2 size={16} className="animate-spin" /> : null} اعتمد الخصم {amount(DEDUCTION_AMOUNT)}{selectedStaff ? ` من ${selectedStaff.name}` : ''}
            </button>
          ) : null}
          <button
            className="btn-secondary"
            disabled={saving}
            onClick={() => void decide('dismissed')}
          >
            تجاهل
          </button>
        </div>
      ) : (
        <div className="mt-1 text-xs opacity-70">
          {r.decision === 'deducted' ? `اتخصم من · ${r.deducted_from ?? 'الاسم غير متاح'}` : ''}
          {r.decided_by ? ` · اعتمد القرار ${r.decided_by}` : ''}
          {r.outcome && r.outcome in DEDUCTION_OUTCOMES ? ` · ${DEDUCTION_OUTCOMES[r.outcome as DeductionOutcome]}` : ''}
          {r.decision_note ? ` · ${r.decision_note}` : ''}
        </div>
      )}
    </div>
  );
}

function ReviewComparison({ row }: { row: DoctorError }) {
  const before = row.review_before;
  const previous = row.check_before;
  const after = row.check_after;
  const fix = after?.fix;
  const fields: Array<[string, string | undefined | null, string | undefined | null]> =
    row.kind === 'purchase'
      ? [
          ['المورد', before?.supplier, fix?.supplier_name],
          ['كود المورد', before?.supplier_code, fix?.supplier_code],
          ['رقم فاتورة المورد', before?.supplier_invoice_no, fix?.supplier_invoice_no],
          ['مسلسل الفاتورة', before?.serial, fix?.serial],
          ['المخزن', before?.store, fix?.store],
          ['إجمالي الفاتورة', amount(before?.net ?? row.net), fix?.net == null ? undefined : amount(fix.net)],
        ]
      : [['فاتورة البيع المرتبطة', previous?.sale_invoice, after?.sale_invoice]];
  const statuses = (status?: string) => status ? CHECK_STATUS[status] ?? status : '—';
  return (
    <div className="mt-3 overflow-x-auto rounded-xl border border-[var(--dawaa-theme-border)]">
      <table className="w-full text-right text-xs">
        <thead className="bg-[var(--dawaa-status-info-bg)]">
          <tr>
            <th scope="col" className="p-2">البند</th>
            <th scope="col" className="p-2">قبل التعديل</th>
            <th scope="col" className="p-2">بعد التعديل المسجّل</th>
          </tr>
        </thead>
        <tbody>
          {fields.filter(([, old, next]) => old != null || next != null).map(([label, old, next]) => (
            <tr key={label} className="border-t border-[var(--dawaa-theme-border)]">
              <th scope="row" className="p-2">{label}</th>
              <td className="p-2">{old ?? '—'}</td>
              <td className="p-2 font-bold">
                {next ?? (row.kind === 'transfer' && after?.sale_invoice === null ? 'بدون ربط' : '—')}
              </td>
            </tr>
          ))}
          <tr className="border-t border-[var(--dawaa-theme-border)]">
            <th scope="row" className="p-2">حالة المراجعة</th>
            <td className="p-2">{statuses(previous?.status)}</td>
            <td className="p-2">{after ? statuses(after.status) : 'مفيش تعديل محفوظ في سجل المراجعة'}</td>
          </tr>
          <tr className="border-t border-[var(--dawaa-theme-border)]">
            <th scope="row" className="p-2">الملاحظات</th>
            <td className="p-2">{previous?.note ?? row.note ?? '—'}</td>
            <td className="p-2">{after?.note ?? '—'}</td>
          </tr>
        </tbody>
      </table>
      {row.check_by ? <p className="p-2 dawaa-caption text-xs">آخر مراجعة بواسطة {row.check_by}{row.check_at ? ` · ${new Date(row.check_at).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo' })}` : ''}</p> : null}
    </div>
  );
}

function QuantityEvidence({ row }: { row: DoctorError }) {
  const namedItems = row.check_after?.fix?.quantity_items ?? [];
  const purchase = row.quantity_evidence?.purchase ?? [];
  const sale = row.quantity_evidence?.sale ?? [];
  const differences = row.quantity_evidence?.comparable
    ? compareTransferLines(sale, purchase).filter((item) => item.check !== 'ok')
    : [];
  const items = differences.length
    ? differences.map(({ sale, purchase }) => ({
        name: sale?.name ?? purchase?.name,
        code: [sale?.code, purchase?.code].filter(Boolean).filter((value, index, all) => all.indexOf(value) === index).join(' / '),
        sold: sale?.qty,
        received: purchase?.qty,
      }))
    : [...sale.map((item) => ({ ...item, sold: item.qty, received: undefined })),
       ...purchase.map((item) => ({ ...item, received: item.qty, sold: undefined }))];
  return (
    <section className="mt-3 rounded-xl bg-[var(--dawaa-status-warning-bg)] p-3 text-xs">
      <h4 className="font-black">الأصناف والكميات</h4>
      {namedItems.length ? (
        <ul className="mt-1 list-inside list-disc">
          {namedItems.map((item) => <li key={item}>{item}</li>)}
        </ul>
      ) : items.length ? (
        <>
          <p className="mt-1">
            {differences.length ? 'الفروق بين الشراء والبيع المرتبطين'
              : 'الأصناف المسجّلة في الفواتير المتاحة. الفرق بين الطرفين غير مؤكد من البيانات.'}
          </p>
          <div className="mt-1 overflow-x-auto">
            <table className="w-full text-right">
              <thead><tr><th scope="col">الصنف والكود</th><th scope="col">كمية البيع</th><th scope="col">كمية الشراء</th></tr></thead>
              <tbody>
                {items.map((item, index) => (
                  <tr key={`${item.code}-${index}`} className="border-t border-[var(--dawaa-theme-border)]">
                    <td className="py-1">{item.name ?? '—'} {item.code ? <span dir="ltr">({item.code})</span> : null}</td>
                    <td>{item.sold == null ? '—' : number.format(Number(item.sold))}</td>
                    <td>{item.received == null ? '—' : number.format(Number(item.received))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : <p className="mt-1">اسم الصنف غير محفوظ للحالة دي.</p>}
      {row.note ? <p className="mt-2 font-bold">ملاحظة المراجعة · {row.note}</p> : null}
    </section>
  );
}
