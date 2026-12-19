import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, Circle, FolderUp, Loader2, RefreshCw, Upload } from 'lucide-react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Panel, SectionTitle } from '@/components/dashboard/DashboardPrimitives';
import { SalesInvoiceItemsImport } from '@/components/invoices/SalesInvoiceItemsImport';
import { useAuth } from '@/hooks/useAuth';
import { BRANCHES } from '@/lib/constants';
import {
  importCustomersToDB,
  importInvoicesToDB,
  parseCustomerFile,
  parseInvoiceFile,
  type CustomerParseResult,
  type ParseResult,
} from '@/lib/invoiceImporter';
import { importPurchaseReport, readEPlusFile } from '@/lib/purchaseReview/api';
import { fillSupplierCodes } from '@/lib/purchaseReview/ePlusReport';
import { normalizeName } from '@/lib/purchaseReview/ledger';
import {
  isHeld,
  loadHeldInvoices,
  rowsByBranch,
  rowsToImport,
  syncHeldInvoices,
} from '@/lib/customerServiceTasks/heldInvoices';
import { GroupUpload } from '@/components/customerService/GroupsTab';
import { loadGroupUploads, type GroupUploads } from '@/lib/customerServiceTasks/groups';
import {
  PURCHASE_STORES,
  cairoDay,
  dayOnlyLabel,
  freshness,
  loadMorningUploads,
  loadPurchaseSuppliers,
  timeLabel,
  type FileKind,
  type MorningUploads,
} from '@/lib/customerServiceTasks/morningFiles';

// «ملفات الصبح»: أول حاجة فريق خدمة العملاء بيعملها لما يوصل. نفس دوال الرفع اللي في صفحة الفواتير ومراجعة المشتريات
// (بنفس الحمايات: التكرار والتعارض والفرع)، من غير باقي الصفحتين. الحذف ممنوع على الفريق من الداتابيز.

const money = (v: number) => Math.round(v).toLocaleString('ar-EG');

function Step({
  n,
  title,
  hint,
  fresh,
  status,
  children,
}: {
  n: number;
  title: string;
  hint: string;
  fresh: boolean | null;
  status: string;
  children: React.ReactNode;
}) {
  return (
    <Panel>
      <div className="flex items-start gap-3">
        <span
          className={fresh ? 'text-[var(--dawaa-status-success-text)]' : 'opacity-50'}
          aria-hidden
        >
          {fresh ? <CheckCircle2 size={24} /> : <Circle size={24} />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-base font-black">
            {n}. {title}
          </div>
          <div className="text-xs opacity-70">{hint}</div>
          <div className="mt-1 text-xs font-bold">{status}</div>
        </div>
      </div>
      <div className="mt-3">{children}</div>
    </Panel>
  );
}

function FileButton({
  label,
  busy,
  multiple,
  onFiles,
}: {
  label: string;
  busy: boolean;
  multiple?: boolean;
  onFiles: (files: File[]) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <button
        className="btn-primary inline-flex items-center gap-1"
        disabled={busy}
        onClick={() => ref.current?.click()}
      >
        {busy ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />} {label}
      </button>
      <input
        ref={ref}
        type="file"
        accept=".xlsx,.xls,.csv"
        multiple={multiple}
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          if (ref.current) ref.current.value = '';
          if (files.length) onFiles(files);
        }}
      />
    </>
  );
}

export default function MorningFilesTab({ today, restrictedBranch }: { today: string; restrictedBranch?: string | null }) {
  const { user } = useAuth();
  const [uploads, setUploads] = useState<MorningUploads | null>(null);
  const [error, setError] = useState('');
  const [groups, setGroups] = useState<GroupUploads | null>(null);

  const load = useCallback(async () => {
    try {
      setError('');
      const [u, g] = await Promise.all([
        loadMorningUploads(),
        loadGroupUploads().catch(() => null),
      ]);
      setUploads(u);
      setGroups(g);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const scope = uploads?.restricted_branch ?? restrictedBranch ?? null;
  const branches = scope ? [scope] : BRANCHES;
  const stores = PURCHASE_STORES.filter(({ branch }) => branches.includes(branch));
  const fresh: Record<FileKind, boolean> | null = uploads ? freshness({ ...uploads, restricted_branch: scope }, today) : null;
  const groupFresh = {
    followups: !!groups && cairoDay(groups.followups.at) === today,
    requests: !!groups && cairoDay(groups.requests.at) === today,
  };
  const done = fresh
    ? Object.values(fresh).filter(Boolean).length + Object.values(groupFresh).filter(Boolean).length
    : 0;
  const groupLine = (g: GroupUploads['followups'] | undefined) =>
    g
      ? `آخر رفع ${timeLabel(g.at, today)} · آخر رسالة فيه ${timeLabel(g.last_message, today)}`
      : '…';
  const branchLine = (rows: MorningUploads['sales']) =>
    branches.map((b) => {
      const r = rows.find((x) => x.branch === b);
      return `${b.replace('فرع ', '')}: آخر يوم فيه فواتير ${dayOnlyLabel(r?.last_invoice_at, today)}`;
    }).join(' · ');

  return (
    <div className="space-y-4">
      <Panel>
        <SectionTitle
          icon={<FolderUp size={18} />}
          title={scope ? `ملفات الصبح — ${scope}` : "ملفات الصبح"}
          subtitle="أول ما توصلي ارفعي الملفات بالترتيب، وبعدين ارجعي للشيت ودوسي «جهّز مهام النهارده»"
        />
        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
          <span className="font-black">
            {fresh ? `${done} من 6 جاهزين` : <Loader2 size={16} className="animate-spin" />}
          </span>
          <button
            className="btn-secondary inline-flex items-center gap-1"
            onClick={() => void load()}
          >
            <RefreshCw size={16} /> تحديث
          </button>
        </div>
        {error ? (
          <p className="mt-2 text-xs text-[var(--dawaa-status-danger-text)]">{error}</p>
        ) : null}
        <p className="mt-2 text-xs opacity-70">
          الملفات دي من بي كونكت وإي بلس زي ما هي. الرفع بيكمّل على اللي موجود ومابيمسحش حاجة، ولو
          ملف اترفع مرتين الفواتير المكررة بتتساب لوحدها.
        </p>
      </Panel>

      <Step
        n={1}
        title="ملف المبيعات (آخر ١٠ أيام)"
        hint="ملف المبيعات لكل فرع من ١٠ أيام لحد النهارده، عشان الفواتير المعلقة القديمة تبان. الجديد بس اللي بيتحفظ. من غيره مفيش عملاء جداد ولا تحويلات ولا مهام امبارح."
        fresh={fresh?.sales ?? null}
        status={uploads ? branchLine(uploads.sales) : '…'}
      >
        <SalesUpload
          key={`sales:${branches.join(',')}`}
          branches={branches}
          userId={user?.id ?? null}
          lastDay={(b) => cairoDay(uploads?.sales.find((x) => x.branch === b)?.last_invoice_at)}
          onDone={load}
        />
      </Step>

      <Step
        n={2}
        title="ملف أصناف المبيعات"
        hint="تفاصيل أصناف الفواتير: بتظهر في شيت العملاء الجداد (اشترى إيه) وفي التحويلات."
        fresh={fresh?.items ?? null}
        status={uploads ? branchLine(uploads.items) : '…'}
      >
        <SalesInvoiceItemsImport key={`items:${branches.join(',')}`} branches={branches} />
        <button className="btn-secondary mt-2 text-xs" onClick={() => void load()}>
          خلصت؟ حدّث الحالة
        </button>
      </Step>

      <Step
        n={3}
        title="ملف العملاء"
        hint={scope ? `ملف العملاء — ${scope}` : "العملاء الجداد اللي اتكودوا امبارح."}
        fresh={fresh?.customers ?? null}
        status={
          uploads ? `آخر تحديث للعملاء ${timeLabel(uploads.customers.uploaded_at, today)}` : '…'
        }
      >
        {scope ? <p className="text-xs font-bold text-[var(--dawaa-status-warning-text)]">استيراد العملاء مؤقتًا من الإدارة لحين تفعيل الاستيراد المقيد بالفرع.</p> : <CustomersUpload onDone={load} />}
      </Step>

      <Step
        n={4}
        title={scope ? `ملفات مشتريات ${scope}` : "ملفات المشتريات (المخازن الأربعة)"}
        hint={scope ? "ارفعي تقرير مشتريات الفرع والمخزن التابع له فقط." : "تقرير مشتريات إي بلس لكل مخزن. ممكن تختاري الأربع ملفات مرة واحدة."}
        fresh={fresh?.purchases ?? null}
        status={
          uploads
            ? stores.map(({ store }) => {
                const p = uploads.purchases.find((x) => x.store === store);
                return `${store}: ${timeLabel(p?.uploaded_at, today)}`;
              }).join(' · ')
            : '…'
        }
      >
        <PurchasesUpload branches={branches} onDone={load} />
      </Step>

      <Step
        n={5}
        title="جروب المتابعات (واتساب)"
        hint="صدّري جروب المتابعات من غير وسائط: كل حالة فيها كود أو رقم عميل بتبقى مهمة في شيت النهارده وبتتحسب للدكتور."
        fresh={groups ? groupFresh.followups : null}
        status={groupLine(groups?.followups)}
      >
        <GroupUpload key={`followups:${scope ?? "all"}`} restrictedBranch={scope} kind="followups" onDone={() => void load()} />
      </Step>

      <Step
        n={6}
        title="جروب طلبات العملاء (واتساب)"
        hint="صدّري جروب الطلبات: كل طلب بيتسجل بأصنافه وكمياته وتتابعيه من «الجروبات»."
        fresh={groups ? groupFresh.requests : null}
        status={groupLine(groups?.requests)}
      >
        <GroupUpload key={`requests:${scope ?? "all"}`} restrictedBranch={scope} kind="requests" onDone={() => void load()} />
      </Step>
    </div>
  );
}

function SalesUpload({
  branches,
  userId,
  lastDay,
  onDone,
}: {
  branches: readonly string[];
  userId: string | null;
  lastDay: (branch: string) => string | null;
  onDone: () => Promise<void>;
}) {
  const [branch, setBranch] = useState<string>(branches[0]);
  const [parsed, setParsed] = useState<{ file: string; result: ParseResult } | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [summary, setSummary] = useState('');

  async function read(file: File) {
    setBusy(true);
    setSummary('');
    try {
      const result = parseInvoiceFile(await file.arrayBuffer(), file.name, branch);
      if (result.rows.some((r) => BRANCHES.includes(r.branch) && !branches.includes(r.branch))) {
        toast.error('الملف يحتوي فواتير لفرع غير مسموح. ارفعي ملف فرعك فقط.');
        setParsed(null);
        return;
      }
      if (!result.rows.length) toast.error('الملف ده مفيهوش فواتير مبيعات');
      setParsed({ file: file.name, result });
    } catch (e) {
      toast.error(`الملف ده مش مقروء: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (!parsed?.result.rows.length) return;
    setBusy(true);
    setProgress(0);
    try {
      const batch = `import-sales-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}`;
      // المعلقة مش لازم توقف رفع المبيعات: لو قايمتها ماتحمّلتش الملف بيتحفظ كله.
      const open = await loadHeldInvoices().catch(() => null);
      // ملف «الكل» فيه الفرعين: كل فرع بيتحفظ لوحده وفواتيره المعلقة بتتابع على فرعها.
      const groups = rowsByBranch(parsed.result.rows, branch, BRANCHES);
      if (!branches.includes(branch) || groups.some((g) => !branches.includes(g.branch))) throw new Error('لا يسمح بالرفع لفرع آخر');
      const lines: string[] = [];
      let failed = false;
      for (const [i, g] of groups.entries()) {
        const all = g.rows;
        const s = await importInvoicesToDB(
          open
            ? rowsToImport(
                all,
                lastDay(g.branch),
                open.rows.filter((h) => h.branch === g.branch)
              )
            : all,
          g.branch,
          groups.length > 1 ? `${batch}-${i + 1}` : batch,
          (d, t) => setProgress(t ? Math.round(((i + d / t) / groups.length) * 100) : 0),
          {
            fileName: parsed.file,
            importedBy: userId,
            importedAt: new Date().toISOString(),
            parseErrors: i === 0 ? parsed.result.errors : [],
          }
        );
        const confirmed = s.confirmedExistingInvoices ?? s.updatedInvoices ?? 0;
        const mismatch = (s.errors || []).find((e) => e.field === 'الفرع');
        if (!mismatch)
          await syncHeldInvoices(all, g.branch).catch((e) =>
            toast.error(
              `${g.branch}: المبيعات اترفعت، بس الفواتير المعلقة لأ: ${e instanceof Error ? e.message : String(e)}`
            )
          );
        else {
          failed = true;
          toast.error(`${g.branch}: ${mismatch.message}`, { duration: 15000 });
        }
        const held = all.filter(isHeld).length;
        lines.push(
          `${g.branch}: اتضاف ${s.insertedRows} فاتورة جديدة، و${confirmed} كانت موجودة${
            s.skippedDuplicates ? `، و${s.skippedDuplicates} مكررة اتسابت` : ''
          }${s.needsReviewRows ? `، و${s.needsReviewRows} محتاجة مراجعة الإدارة` : ''}${held ? `، و${held} معلقة` : ''}.`
        );
      }
      setSummary(lines.join(' '));
      if (!failed) toast.success('ملف المبيعات اترفع');
      setParsed(null);
      await onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const rows = parsed?.result.rows ?? [];
  const total = rows.reduce((s, r) => s + Number(r.netAmount ?? r.amount ?? 0), 0);
  const dates = rows
    .map((r) => r.date)
    .filter(Boolean)
    .sort();
  const fileBranches = rowsByBranch(rows, branch, BRANCHES);
  const heldDays = rows
    .filter(isHeld)
    .map((r) => r.date)
    .sort();

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-sm font-bold">
          الفرع
          <select
            className="input-field mr-1 w-auto"
            value={branch}
            disabled={busy || branches.length === 1}
            onChange={(e) => {
              setBranch(e.target.value);
              setParsed(null);
            }}
          >
            {branches.map((b) => (
              <option key={b}>{b}</option>
            ))}
          </select>
        </label>
        <FileButton
          label="اختاري ملف المبيعات"
          busy={busy && !parsed}
          onFiles={(f) => void read(f[0])}
        />
      </div>
      {parsed ? (
        <div className="rounded-2xl border border-[var(--dawaa-theme-border)] p-3 text-sm">
          <div className="font-black">{parsed.file}</div>
          <div className="mt-1">
            {fileBranches.length > 1
              ? fileBranches
                  .map((g) => `${g.branch} ${g.rows.length.toLocaleString('ar-EG')}`)
                  .join(' + ')
              : branch}{' '}
            · {rows.length.toLocaleString('ar-EG')} فاتورة · {money(total)} ج
            {dates.length ? ` · من ${dates[0]} لـ ${dates[dates.length - 1]}` : ''}
            {parsed.result.errors.length ? ` · ${parsed.result.errors.length} صف مش مقروء` : ''}
          </div>
          {heldDays.length ? (
            <div className="mt-1 text-xs">
              {`فيه ${heldDays.length.toLocaleString('ar-EG')} فاتورة معلقة، أقدمها يوم ${heldDays[0]}: ارفعي من اليوم ده أو قبله لحد ما تتقفل.`}
            </div>
          ) : null}
          <div className="mt-2 flex gap-2">
            <button
              className="btn-primary inline-flex items-center gap-1"
              disabled={busy || !rows.length}
              onClick={() => void save()}
            >
              {busy ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />} ارفعي{' '}
              {busy && progress ? `${progress}%` : ''}
            </button>
            <button className="btn-secondary" disabled={busy} onClick={() => setParsed(null)}>
              إلغاء
            </button>
          </div>
          <p className="mt-1 text-xs opacity-70">
            {fileBranches.length > 1
              ? 'الملف فيه الفرعين: كل فاتورة هتتحفظ على فرعها من عمود المخزن.'
              : 'اتأكدي إن الفرع اللي فوق هو فرع الملف قبل ما ترفعي.'}
          </p>
        </div>
      ) : null}
      {summary ? <p className="text-sm font-bold">{summary}</p> : null}
    </div>
  );
}

function CustomersUpload({ onDone }: { onDone: () => Promise<void> }) {
  const [parsed, setParsed] = useState<{ file: string; result: CustomerParseResult } | null>(null);
  const [busy, setBusy] = useState(false);
  const [summary, setSummary] = useState('');

  async function read(file: File) {
    setBusy(true);
    setSummary('');
    try {
      const result = parseCustomerFile(await file.arrayBuffer(), file.name);
      // لما الملف مايتقريش لازم يبان السبب (عمود ناقص، والأعمدة اللي لقاها) مش «مفيهوش عملاء» وبس.
      if (!result.rows.length) {
        const why = result.errors.map((e) => e.message).join('، ');
        const cols = result.headers.filter((h) => !/^Column \d+$/.test(h)).slice(0, 12);
        toast.error(
          `الملف ده ماطلعش منه عملاء${why ? `: ${why}` : ''}${
            cols.length ? ` · الأعمدة اللي لقيتها: ${cols.join('، ')}` : ''
          }`,
          { duration: 20000 }
        );
      }
      setParsed({ file: file.name, result });
    } catch (e) {
      toast.error(`الملف ده مش مقروء: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (!parsed?.result.rows.length) return;
    setBusy(true);
    try {
      const batch = `import-customers-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}`;
      const s = await importCustomersToDB(parsed.result.rows, batch);
      const failed = s.errors?.[0]?.message;
      setSummary(
        `اتضاف ${s.newCustomers} عميل جديد واتحدث ${s.updatedCustomers}${
          s.needsReviewRows ? `، و${s.needsReviewRows} محتاجين مراجعة` : ''
        }.${failed ? ` حصلت مشكلة في ${s.errors.length} جزء: ${failed}` : ''}`
      );
      if (failed && !s.newCustomers && !s.updatedCustomers)
        toast.error(failed, { duration: 15000 });
      else toast.success('ملف العملاء اترفع');
      setParsed(null);
      await onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <FileButton
        label="اختاري ملف العملاء"
        busy={busy && !parsed}
        onFiles={(f) => void read(f[0])}
      />
      {parsed ? (
        <div className="rounded-2xl border border-[var(--dawaa-theme-border)] p-3 text-sm">
          <div className="font-black">{parsed.file}</div>
          <div className="mt-1">
            {parsed.result.rows.length.toLocaleString('ar-EG')} عميل
            {parsed.result.errors.length ? ` · ${parsed.result.errors.length} صف مش مقروء` : ''}
          </div>
          <div className="mt-2 flex gap-2">
            <button
              className="btn-primary inline-flex items-center gap-1"
              disabled={busy || !parsed.result.rows.length}
              onClick={() => void save()}
            >
              {busy ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />} ارفعي
            </button>
            <button className="btn-secondary" disabled={busy} onClick={() => setParsed(null)}>
              إلغاء
            </button>
          </div>
        </div>
      ) : null}
      {summary ? <p className="text-sm font-bold">{summary}</p> : null}
    </div>
  );
}

// Keep in step with the morning review RPCs' Cairo 09:00 cutoff and transfer supplier rules.
function purchaseReviewLinks(report: Awaited<ReturnType<typeof readEPlusFile>>) {
  const windows = new Map<string, { tab: string; day: string; count: number }>();
  for (const invoice of report.invoices) {
    const [date, time] = invoice.invoice_at.split('T');
    const end = new Date(`${date}T00:00:00Z`);
    if (time >= '09:00:00') end.setUTCDate(end.getUTCDate() + 1);
    const day = end.toISOString().slice(0, 10);
    const shokry = report.branch === 'فرع شكري';
    const internal =
      invoice.supplier_code === (shokry ? '475' : '300') ||
      invoice.supplier_name.trim() === (shokry ? 'دواء الشامي' : 'دواء ابو العزم');
    const tab = internal ? 'transfers' : 'purchases';
    const key = `${tab}:${day}`;
    const count = (windows.get(key)?.count ?? 0) + 1;
    windows.set(key, { tab, day, count });
  }
  return Array.from(windows.values()).map(({ tab, day, count }) => ({
    href: `?${new URLSearchParams({ tab, reviewDay: day, reviewBranch: report.branch })}`,
    label: `${tab === 'transfers' ? 'التحويلات' : 'المشتريات'} · ${day} حتى ٩ ص · ${count} فاتورة`,
  }));
}

type PurchaseUploadMessage = {
  ok: boolean;
  text: string;
  links?: ReturnType<typeof purchaseReviewLinks>;
};

function PurchasesUpload({ branches, onDone }: { branches: readonly string[]; onDone: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<PurchaseUploadMessage[]>([]);

  async function upload(files: File[]) {
    setBusy(true);
    const out: PurchaseUploadMessage[] = [];
    let suppliers: Array<{ code: string; name: string }> = [];
    try {
      suppliers = await loadPurchaseSuppliers();
    } catch {
      // التقرير اللي فيه أكواد مش محتاج القايمة؛ المجمّع بالمورد هيقول مين ناقص كود.
    }
    for (const file of files) {
      try {
        const { report, unknown } = fillSupplierCodes(
          await readEPlusFile(file),
          suppliers,
          (name) => normalizeName(name, false)
        );
        if (!branches.includes(report.branch)) throw new Error('الملف يخص فرع آخر — ارفعي ملف فرعك فقط');
        const r = await importPurchaseReport(report, file.name);
        out.push({
          ok: true,
          links: purchaseReviewLinks(report),
          text: `${report.store}: ${r.invoices} فاتورة لحد ${r.last_day}${
            unknown.length ? ` · مورد جديد من غير كود: ${unknown.join('، ')}` : ''
          }`,
        });
      } catch (e) {
        out.push({
          ok: false,
          text: `${file.name}: ${e instanceof Error ? e.message : String(e)}`,
        });
      }
      setLog([...out]);
    }
    setBusy(false);
    if (out.some((l) => l.ok)) toast.success('ملفات المشتريات اترفعت');
    await onDone();
  }

  return (
    <div className="space-y-2">
      <FileButton
        label="اختاري ملفات المشتريات"
        busy={busy}
        multiple
        onFiles={(f) => void upload(f)}
      />
      {log.length ? (
        <ul className="space-y-1 text-sm">
          {log.map((l, i) => (
            <li key={i} className={l.ok ? '' : 'font-bold text-[var(--dawaa-status-danger-text)]'}>
              {l.ok ? '✔' : '✖'} {l.text}
              {l.links?.length ? (
                <div className="mt-1 flex flex-wrap gap-1">
                  {l.links.map((link) => (
                    <Link key={link.href} className="btn-secondary text-xs" to={link.href}>
                      {link.label}
                    </Link>
                  ))}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
