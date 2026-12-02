import { useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ClipboardList, FileSpreadsheet, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { readCountUpload } from '@/lib/inventory/dailyCountUpload';
import { readNativeCount } from '@/lib/inventory/nativeBConnectCount';
import { EmptyState, Panel, SectionTitle } from '@/components/dashboard/DashboardPrimitives';
import { isBranchManagerRole, useAuth } from '@/hooks/useAuth';
import { normalizeBranchName } from '@/lib/branch';
import { BRANCHES } from '@/lib/constants';
import { canSeeAllBranches } from '@/lib/core/branchScope';
import {
  REVIEW_RESULT_LABELS,
  WEEKLY_COUNT_STATUS_LABELS,
  createWeeklyCount,
  listWeeklyCountItems,
  listWeeklyCountSessions,
  COUNTER_SCOPE_LABELS,
  listInventoryCounters,
  readCountedFile,
  readWeeklyCountFile,
  reviewWeeklyCount,
  saveCountedQuantities,
  submitWeeklyCount,
  weeklyCountErrorMessage,
  type ParsedWeeklyCountFile,
  type ReviewResult,
  type WeeklyCountItem,
  type WeeklyCountSession,
  type WeeklyCountStatus,
} from '@/lib/inventory/weeklyInventoryCounts';

// Weekly branch inventory: the week's items come from the pharmacy program's Excel, the assistants
// count, the branch manager reviews the differences and approves.

const CAIRO_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' });
const today = () => CAIRO_DAY.format(new Date());
const addDays = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) + days * 864e5).toISOString().slice(0, 10);
const fmt = (value: number | null | undefined) => (value === null || value === undefined ? '—' : Number(value).toLocaleString('ar-EG'));
const statusLabel = (status: string | null) => WEEKLY_COUNT_STATUS_LABELS[status as WeeklyCountStatus] || status || '—';
const inputClass =
  'rounded-xl border border-[var(--dawaa-theme-border)] bg-[var(--dawaa-theme-surface)] px-3 py-2 text-sm font-bold text-[var(--dawaa-theme-heading)]';
const buttonClass =
  'inline-flex items-center gap-2 rounded-xl border border-[var(--dawaa-theme-accent-border)] bg-[var(--dawaa-theme-surface)] px-4 py-2 text-sm font-black text-[var(--dawaa-theme-heading)] disabled:opacity-50';

type ReviewDraft = { result: ReviewResult; qty: string; reason: string };

export default function InventoryCounts() {
  const { user, checkPermission } = useAuth();
  const allBranches = canSeeAllBranches(user?.role);
  const ownBranch = BRANCHES.find((b) => normalizeBranchName(b) === normalizeBranchName(user?.branch || '')) || null;
  const [pickedBranch, setPickedBranch] = useState<string>(BRANCHES[0]);
  const branch = allBranches ? pickedBranch : ownBranch;
  // Planning and review: inventory managers, the branch manager and top management (enforced again by the RPCs).
  const canManage = checkPermission('manage_inventory') || isBranchManagerRole(user?.role) || allBranches;
  const [openId, setOpenId] = useState<string | null>(null);
  const [showLegacy, setShowLegacy] = useState(false);

  const sessions = useQuery({
    queryKey: ['weekly-inventory-sessions', branch],
    queryFn: () => listWeeklyCountSessions(branch),
    enabled: Boolean(branch) && showLegacy,
  });

  if (!canManage || !branch) {
    return (
      <div dir="rtl" className="space-y-4 p-4 md:p-6">
        <DailyAssignedTasks />
      </div>
    );
  }

  return (
    <div dir="rtl" className="space-y-4 p-4 md:p-6">
      <Panel className="p-5">
        <SectionTitle
          icon={<ClipboardList className="h-5 w-5" />}
          title="جرد اليوم"
          subtitle="اختار الموظفين المتاحين ووزّع قوائم الجرد. التنفيذ على B-Connect."
        />
        {allBranches ? (
          <select
            className={inputClass}
            value={pickedBranch}
            onChange={(e) => {
              setPickedBranch(e.target.value);
              setOpenId(null);
            }}
          >
            {BRANCHES.filter(b => ['فرع شكري','فرع الشامي'].some(x => normalizeBranchName(x) === normalizeBranchName(b))).map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
        ) : (
          <span className="dawaa-badge dawaa-badge--info">{branch}</span>
        )}
      </Panel>

      <DailyInventoryProposal key={branch} branch={branch} />
      <NativeCountDocumentPreview key={'native-'+branch} branch={branch} />
      <DailyAssignedTasks key={branch} branch={branch} />
      <button className={buttonClass} type="button" onClick={() => setShowLegacy(v=>!v)}>{showLegacy ? 'إخفاء الجرد الأسبوعي السابق' : 'الجرد الأسبوعي السابق'}</button>
      {showLegacy ? <>


      {canManage ? <PlanWeek branch={branch} onCreated={(id) => setOpenId(id)} /> : null}

      {canManage ? <CountersList /> : null}

      <Panel className="p-5">
        <SectionTitle title="جرد الأسابيع" subtitle="اضغط على الأسبوع عشان تفتح أصنافه" />
        {sessions.isLoading ? <Loader2 className="mx-auto h-6 w-6 animate-spin" /> : null}
        {sessions.isError ? <EmptyState label="" error onRetry={() => sessions.refetch()} /> : null}
        {sessions.data && !sessions.data.length ? <EmptyState label="لسه مفيش جرد أسبوعي متسجل للفرع" /> : null}
        <div className="space-y-2">
          {(sessions.data || []).map((session) => (
            <div key={session.id} className="rounded-2xl border border-[var(--dawaa-theme-border)]">
              <button
                type="button"
                className="flex w-full flex-wrap items-center justify-between gap-2 p-3 text-right"
                onClick={() => setOpenId(openId === session.id ? null : session.id)}
              >
                <span className="text-sm font-black text-[var(--dawaa-theme-heading)]">{session.title || `أسبوع ${session.week_start}`}</span>
                <span className="dawaa-caption text-xs font-bold">
                  التسليم {session.due_date || '—'} · {statusLabel(session.status)}
                </span>
              </button>
              {openId === session.id ? <SessionDetail session={session} canManage={canManage} /> : null}
            </div>
          ))}
        </div>
      </Panel>
      </> : null}
    </div>
  );
}

/** The named inventory counters: only they count (enforced by the database). */
function CountersList() {
  const counters = useQuery({ queryKey: ['inventory-counters'], queryFn: listInventoryCounters });
  if (!counters.data?.length) return null;
  return (
    <Panel className="p-5">
      <SectionTitle title="المسئولين عن الجرد" subtitle="هما بس اللي يقدروا يسجلوا كميات الجرد" />
      <div className="flex flex-wrap gap-2">
        {counters.data.map((counter) => (
          <span
            key={counter.staff_account_id}
            className={`dawaa-badge ${counter.active && counter.can_login ? 'dawaa-badge--info' : 'dawaa-badge--warning'}`}
          >
            {counter.name} · {COUNTER_SCOPE_LABELS[counter.branch_scope]}
            {!counter.can_login ? ' · الحساب من غير دخول' : ''}
          </span>
        ))}
      </div>
    </Panel>
  );
}

type DailyProposalRow = { slot: number; code: string; name: string; zone: string; location: string | null; route_verified: boolean; reasons: string[] };
type DailyProposal = { total_codes?:number; never_counted?:number; counted_60d?:number; recently_assigned?:number; plan_day: string; snapshot_day: string | null; branch?: string; carried?: boolean; unmapped_count?: number; rows: DailyProposalRow[] };

/** Read-only proposal: no stock adjustments or employee completion until B-Connect evidence is imported. */
function DailyInventoryProposal({ branch }: { branch: string }) {
  const queryClient = useQueryClient();
  const [counterCount, setCounterCount] = useState(normalizeBranchName(branch) === normalizeBranchName('فرع شكري') ? 5 : 3);
  const [itemsPerCounter,setItemsPerCounter]=useState(normalizeBranchName(branch) === normalizeBranchName('فرع شكري') ? 30 : 50);
  const maxCounters = normalizeBranchName(branch) === normalizeBranchName('فرع شكري') ? 5 : 3;
  const [selected, setSelected] = useState<Record<number, string>>({});
  const [plan, setPlan] = useState<DailyProposal | null>(null);
  const [expanded, setExpanded] = useState<number | null>(null);
  const counters = useQuery({ queryKey: ['inventory-counters'], queryFn: listInventoryCounters });
  const eligible = (counters.data || []).filter(c => c.active && c.can_login &&
    c.branch_scope !== 'ALL' && normalizeBranchName(COUNTER_SCOPE_LABELS[c.branch_scope]) === normalizeBranchName(branch));
  const generate = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc('dawaa_daily_inventory_proposal_v2', { p_branch: branch, p_counters: counterCount,p_items_per_counter:itemsPerCounter });
      if (error) throw error;
      return data as DailyProposal;
    },
    onSuccess: data => { setPlan(data); setSelected({}); setExpanded(null); },
    onError: error => toast.error(weeklyCountErrorMessage(error)),
  });
  const slots = [...new Set((plan?.rows || []).map(r => r.slot))];
  const saved = useQuery({ queryKey: ['daily-inventory-tasks',branch], queryFn: ()=>fetchDailyTasks(branch), staleTime: 0 });
  const publish = useMutation({
    mutationFn: async () => {
      if (!plan || slots.some(s=>!selected[s])) throw new Error('اختار مسؤول لكل مجموعة');
      const { error } = await supabase.rpc('dawaa_save_daily_inventory_plan_v2', { p_branch:branch,p_assignees:slots.map(s=>selected[s]),p_preview_codes:plan.rows.map(r=>r.code),p_items_per_counter:itemsPerCounter });
      if (error) throw error;
    },
    onSuccess:()=>{ setPlan(null); setSelected({}); toast.success('تم توزيع جرد اليوم'); void queryClient.invalidateQueries({queryKey:['daily-inventory-tasks']}); },
    onError:(e)=>toast.error(weeklyCountErrorMessage(e)),
  });
  const exportSlot = async (slot: number) => {
    if (!plan || !selected[slot]) return;
    const staff = eligible.find(c => c.staff_account_id === selected[slot]);
    if (!staff) return;
    const rows = plan.rows.filter(r => r.slot === slot);
    try {
      const XLSX = await import('xlsx');
      const sheet = XLSX.utils.aoa_to_sheet([
        ['كود الصنف', 'اسم الصنف', 'القسم المقترح', 'المكان المسجل', 'سبب الاختيار', 'المساعد', 'الفرع', 'يوم الخطة', 'تاريخ مصدر الرصيد','الجزء'],
        ...rows.map((r,i) => [r.code, r.name, r.zone, r.location || 'غير مسجل - تحقق', r.reasons.join('، '), staff.name || '', branch, plan.plan_day, plan.snapshot_day || '',Math.floor(i/10)+1]),
      ]);
      sheet['!cols'] = [{wch:14},{wch:42},{wch:28},{wch:28},{wch:48},{wch:24},{wch:20},{wch:15},{wch:18},{wch:8}];
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, sheet, 'قائمة الجرد');
      XLSX.writeFile(wb, 'جرد-' + plan.plan_day + '-' + branch + '-' + slot + '.xlsx');
    } catch { toast.error('تعذر تصدير قائمة الجرد'); }
  };
  if (!['فرع شكري','فرع الشامي'].some(b => normalizeBranchName(b) === normalizeBranchName(branch))) return null;
  if (saved.isLoading) return <Panel className="p-3"><Loader2 className="h-5 w-5 animate-spin" /></Panel>;
  if (saved.isError) return <Panel className="p-3"><EmptyState label="تعذر التحقق من خطة اليوم" error onRetry={()=>saved.refetch()} /></Panel>;
  if (saved.data?.length) return null;
  return (
    <Panel className="p-5">
      <SectionTitle title="جرد اليوم الذكي · B-Connect" subtitle="قائمة مقترحة من آخر ملف رصيد للمخزن الرئيسي فقط، مقسمة إلى مجموعات متجاورة قدر الإمكان. الجرد الفعلي على برنامج الصيدلية." />
      <div className="flex flex-wrap items-end gap-3">
        <label className="space-y-1 text-xs font-bold">
          <span className="block">عدد المساعدين المتاحين</span>
          <select className={inputClass} value={counterCount} onChange={e => { setCounterCount(Number(e.target.value)); setPlan(null); setSelected({}); }} disabled={generate.isPending}>
            {Array.from({length:maxCounters}, (_,i)=>i+1).map(n => <option key={n} value={n}>{n} · حتى {n*itemsPerCounter} صنف</option>)}
          </select>
        </label>
        <label className="space-y-1 text-xs font-bold"><span className="block">عدد الأصناف لكل مساعد</span><select className={inputClass} value={itemsPerCounter} disabled={generate.isPending||publish.isPending} onChange={e=>{setItemsPerCounter(Number(e.target.value));setPlan(null);setSelected({});}}><option value={30}>30 صنفًا</option><option value={50}>50 صنفًا</option></select></label>
        <button type="button" className={buttonClass} onClick={() => generate.mutate()} disabled={generate.isPending}>
          {generate.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null} اقتراح قوائم اليوم
        </button>
      </div>
      {plan ? <div className="mt-4 space-y-3">
        <p className="dawaa-caption text-sm">مصدر الرصيد: {plan.snapshot_day || 'غير متاح'} · يوم الخطة: {plan.plan_day} · {plan.rows.length} صنف</p>
        {plan.total_codes!==undefined?<div className="grid grid-cols-2 gap-2 text-sm"><p>إجمالي أصناف الرصيد: {plan.total_codes}</p><p>لا يوجد لها جرد معتمد سابق: {plan.never_counted}</p><p>جرد معتمد في آخر 60 يومًا: {plan.counted_60d}</p><p>تكليف آخر 7 أيام (ليس إنجازًا): {plan.recently_assigned}</p></div>:null}
        {plan.carried ? <p className="text-sm font-bold">تنبيه: الرصيد من يوم سابق؛ القائمة للتخطيط فقط وليست إثباتًا للكمية الحالية.</p> : null}
        {plan.unmapped_count ? <p className="text-xs font-bold">{plan.unmapped_count.toLocaleString('ar-EG')} صنف غير مصنف ولا مكان مسجل له: مستبعد مؤقتًا من اقتراح المسار لحين تحديد القسم.</p> : null}
        {!plan.rows.length ? <EmptyState label="لا يوجد رصيد جاهز للتخطيط لهذا الفرع" /> : null}
        <p className="dawaa-caption text-xs">المكان المسجل له الأولوية. عند غيابه، التقسيم حسب الشكل الدوائي المستنتج والاسم، ويجب تأكيد مكانه الفعلي. بعد اختيار الأسماء اضغط توزيع جرد اليوم. لا يحتسب إنجاز إلا بدليل الجرد.</p>
        {slots.map(slot => {
          const rows = plan.rows.filter(r => r.slot === slot);
          return <div key={slot} className="space-y-2 rounded-xl border border-[var(--dawaa-theme-border)] p-3">
            <div className="flex flex-wrap items-center gap-2">
              <strong>مجموعة {slot} · {rows.length} صنف</strong>
              <span className="dawaa-caption">{rows[0]?.location || rows[0]?.zone} · {rows[0]?.name} — {rows[rows.length-1]?.name}</span>
            </div>
            <div className="flex flex-wrap gap-2">
              <select aria-label={'المساعد للمجموعة '+slot} className={inputClass} value={selected[slot] || ''} onChange={e => setSelected(prev => ({...prev,[slot]:e.target.value}))}>
                <option value="">اختر المساعد المتاح</option>
                {eligible.map(c => <option key={c.staff_account_id} value={c.staff_account_id} disabled={Object.entries(selected).some(([s,id]) => Number(s)!==slot && id===c.staff_account_id)}>{c.name}</option>)}
              </select>
              <button type="button" className={buttonClass} disabled={!selected[slot]} onClick={() => void exportSlot(slot)}>تحميل قائمة المساعد</button>
              <button type="button" className={buttonClass} onClick={() => setExpanded(expanded===slot?null:slot)}>{expanded===slot?'إخفاء الأصناف':'عرض الأصناف'}</button>
            </div>
            {expanded===slot ? <div className="max-h-72 overflow-auto"><table className="w-full text-right text-xs"><thead><tr><th>الكود</th><th>الصنف</th><th>سبب الاختيار</th></tr></thead><tbody>{rows.map(r => <tr key={r.code}><td className="p-1">{r.code}</td><td className="p-1">{r.name}</td><td className="p-1">{r.reasons.join('، ')}</td></tr>)}</tbody></table></div> : null}
          </div>;
        })}
        {slots.length ? <button type="button" className={buttonClass} disabled={publish.isPending || slots.some(s=>!selected[s])} onClick={()=>publish.mutate()}>توزيع جرد اليوم</button> : null}
      </div> : null}
    </Panel>
  );
}

type DailyTask = { plan_id:string; branch:string; plan_day:string; snapshot_day:string; staff_account_id:string; staff_name:string; slot:number; position:number; code:string; name:string; zone:string; location:string|null; uploaded_at?:string|null; upload_name?:string|null };
async function fetchDailyTasks(branch?:string): Promise<DailyTask[]> {
  const {data,error}=await supabase.rpc('dawaa_daily_inventory_tasks_v1',{p_branch:branch||null});
  if(error) throw error;
  return (data||[]) as DailyTask[];
}
function DailyCountPartUpload({rows}:{rows:DailyTask[]}) {
  const queryClient=useQueryClient();
  const [preview,setPreview]=useState<Awaited<ReturnType<typeof readCountUpload>>|null>(null);
  const [reading,setReading]=useState(false);
  const [error,setError]=useState('');
  const upload=useMutation({mutationFn:async()=>{
    if(!preview||preview.errors.length||preview.missing.length||!rows.length)throw new Error('invalid_count_upload');
    const {error}=await supabase.rpc('dawaa_stage_daily_count_upload_v1',{p_plan_id:rows[0].plan_id,p_slot:rows[0].slot,p_part:Math.ceil(rows[0].position/10),p_filename:preview.fileName,p_sha:preview.sha,p_rows:preview.rows});
    if(error)throw error;
  },onSuccess:()=>{setPreview(null);toast.success('تم حفظ نتائج الجزء للمراجعة');void queryClient.invalidateQueries({queryKey:['daily-inventory-tasks']});},onError:()=>setError('تعذر حفظ الملف. راجع إذا تم رفع الجزء سابقًا أو تغيّر التكليف. لا يوجد اعتماد تلقائي.')});
  if(rows[0]?.uploaded_at)return <p className="text-xs font-bold">تم رفع نتيجة الجزء · بانتظار المراجعة · {rows[0].upload_name}</p>;
  return <div className="space-y-2"><label className="block text-xs font-bold">رفع نتيجة هذا الجزء من B-Connect
    <input type="file" accept=".xlsx,.xls,.csv" className={inputClass} disabled={reading||upload.isPending} onChange={async e=>{const file=e.target.files?.[0];e.target.value='';if(!file)return;setPreview(null);setError('');setReading(true);try{setPreview(await readCountUpload(file,rows.map(r=>r.code)));}catch(err){setError(err instanceof Error?err.message:'تعذر قراءة الملف');}finally{setReading(false);}}}/></label>
    {reading?<p className="text-xs">جاري فحص الملف…</p>:null}{error?<p role="alert" className="text-xs">{error}</p>:null}
    {preview?<div className="space-y-1 text-xs"><p>{preview.fileName} · {new Set(preview.rows.map(r=>r.code)).size} / {rows.length} صنف</p>
      {preview.missing.length?<p>أكواد ناقصة: {preview.missing.join('، ')}</p>:null}{preview.errors.slice(0,8).map((x,i)=><p key={i}>{x}</p>)}{preview.errors.length>8?<p>و{preview.errors.length-8} أخطاء أخرى</p>:null}
      {!preview.errors.length&&!preview.missing.length?<><p>الملف مطابق للتكليف. الحفظ للمراجعة فقط، وليس اعتماد العجز أو تعديل الرصيد.</p><button type="button" className={buttonClass} disabled={upload.isPending} onClick={()=>upload.mutate()}>حفظ نتيجة الجزء</button></>:null}</div>:null}
  </div>;
}
function NativeCountDocumentPreview({branch}:{branch:string}) {
  const [preview,setPreview]=useState<Awaited<ReturnType<typeof readNativeCount>>|null>(null);
  const [busy,setBusy]=useState(false);
  const [confirmed,setConfirmed]=useState(false);
  const [saved,setSaved]=useState(false);
  const save=useMutation({mutationFn:async()=>{
    if(!confirmed||!preview||preview.errors.length||preview.summary.some(r=>r.conflict))throw new Error('invalid_native_count');
    const {error}=await supabase.rpc('stage_native_inventory_count_v1',{p_branch:branch,p_filename:preview.fileName,p_sha:preview.sha,p_rows:preview.rows});
    if(error)throw error;
  },onSuccess:()=>{setSaved(true);toast.success('تم حفظ المستند للمراجعة دون اعتماد العجز');},onError:()=>setError('تعذر الحفظ: تأكد من الفرع والمستند وعدم وجود نسخة مختلفة محفوظة سابقًا.')});
  const [error,setError]=useState('');
  return <Panel className="p-5 space-y-3">
    <SectionTitle title="مستند الجرد الأصلي من B-Connect" subtitle="ارفع المستند كما هو، دون تعديل الأعمدة. يعرض الفرق بعد تجميع الكميات لكل كود داخل كل مستند."/>
    <p className="text-sm font-bold">الفرع المختار: {branch} · المستند لا يحتوي على الفرع؛ تأكد منه قبل المراجعة.</p>
    <input type="file" accept=".xlsx,.xls" className={inputClass} disabled={busy||save.isPending} onChange={async e=>{const file=e.target.files?.[0];e.target.value='';if(!file)return;setBusy(true);setError('');setPreview(null);setConfirmed(false);setSaved(false);try{setPreview(await readNativeCount(file));}catch(err){setError(err instanceof Error?err.message:'تعذر قراءة المستند');}finally{setBusy(false);}}}/>
    {busy?<p>جاري فحص المستند…</p>:null}{error?<p role="alert">{error}</p>:null}
    {preview?<div className="space-y-2 text-sm">
      <p className="font-bold">{preview.fileName} · {preview.rows.length} سطر · {preview.summary.length} نتيجة صنف/مستند</p>
      <p>{new Set(preview.rows.map(r=>r.document)).size} مستند · المستخدم: {[...new Set(preview.rows.map(r=>r.user_name))].join('، ')}</p>
      <p>عجز كمية: {preview.summary.filter(r=>r.status==='shortage').length} · زيادة: {preview.summary.filter(r=>r.status==='surplus').length} · اختلاف صلاحية فقط: {preview.summary.filter(r=>r.status==='expiry_only').length}</p>
      {preview.errors.length?<p role="alert">المستند غير جاهز للمراجعة: {preview.errors.slice(0,8).join('؛ ')}</p>:null}
      <div className="max-h-80 overflow-auto"><table className="w-full text-right text-xs"><thead><tr><th>المستند</th><th>الصنف</th><th>قبل</th><th>بعد</th><th>العجز</th><th>النتيجة</th></tr></thead><tbody>{preview.summary.map(r=><tr key={r.document+':'+r.code} className="border-b border-[var(--dawaa-theme-border)]"><td className="p-1">{r.document}</td><td className="p-1">{r.name} · {r.code}</td><td>{r.before}</td><td>{r.after}</td><td>{r.shortage??'—'}</td><td>{({shortage:'عجز كمية',surplus:'زيادة',expiry_only:'اختلاف صلاحية',matched:'مطابق',needs_review:'تحتاج مراجعة'})[r.status]}</td></tr>)}</tbody></table></div>
      <p className="dawaa-caption">الحفظ للمراجعة فقط. لا يترتب عليه خصم أو تعديل مخزون، ولا يعتبر المستخدم المسجل منفذًا فعليًا إلا بدليل.</p>
      {!preview.errors.length&&!preview.summary.some(r=>r.conflict)?<><label className="flex gap-2 items-center"><input type="checkbox" checked={confirmed} disabled={saved||save.isPending} onChange={e=>setConfirmed(e.target.checked)}/> أؤكد أن المستند يخص {branch}</label><button type="button" className={buttonClass} disabled={!confirmed||saved||save.isPending} onClick={()=>save.mutate()}>{saved?'تم الحفظ للمراجعة':'حفظ المستند للمراجعة'}</button></>:null}
    </div>:null}
  </Panel>;
}

function DailyAssignedTasks({branch}:{branch?:string}) {
  const tasks=useQuery({queryKey:['daily-inventory-tasks',branch||'mine'],queryFn:()=>fetchDailyTasks(branch),staleTime:0,refetchOnMount:'always'});
  const [opened,setOpened]=useState<string|null>(null);
  const grouped=useMemo(()=>{
    const groups=new Map<string,DailyTask[]>();
    for(const r of tasks.data||[]) {
      const key=r.plan_id+':'+r.slot+':'+Math.ceil(r.position/10);
      if(!groups.has(key)) groups.set(key,[]);
      groups.get(key)!.push(r);
    }
    return [...groups.entries()];
  },[tasks.data]);
  const exportDay=async()=>{
    const rows=tasks.data||[];
    if(!rows.length)return;
    try{
      const XLSX=await import('xlsx');
      const wb=XLSX.utils.book_new();
      const staffGroups=new Map<string,DailyTask[]>();
      for(const r of rows){const key=r.plan_id+':'+r.slot; if(!staffGroups.has(key))staffGroups.set(key,[]);staffGroups.get(key)!.push(r);}
      const overview=XLSX.utils.aoa_to_sheet([['الموظف','الفرع','تاريخ التكليف','عدد الأصناف','عدد الأجزاء'],...[...staffGroups.values()].map(g=>[g[0].staff_name,g[0].branch,g[0].plan_day,g.length,Math.ceil(g.length/10)])]);
      overview['!cols']=[{wch:26},{wch:24},{wch:16},{wch:15},{wch:15}];
      XLSX.utils.book_append_sheet(wb,overview,'ملخص اليوم');
      for(const [i,g] of [...staffGroups.values()].entries()){
        const sheet=XLSX.utils.aoa_to_sheet([['الجزء','الترتيب','كود الصنف','اسم الصنف','القسم','المكان المسجل','الموظف','الفرع','تاريخ التكليف'],...g.map(r=>[Math.ceil(r.position/10),r.position,r.code,r.name,r.zone,r.location||'غير مؤكد',r.staff_name,r.branch,r.plan_day])]);
        sheet['!cols']=[{wch:10},{wch:10},{wch:16},{wch:42},{wch:25},{wch:24},{wch:25},{wch:20},{wch:16}];
        XLSX.utils.book_append_sheet(wb,sheet,'مجموعة '+(i+1));
      }
      XLSX.writeFile(wb,'جرد-'+rows[0].plan_day+'-'+(branch||rows[0].staff_name)+'.xlsx');
    }catch{toast.error('تعذر تحميل قوائم اليوم');}
  };
  const exportPart=async(rows:DailyTask[])=>{
    if(!rows.length)return;
    try {
      const XLSX=await import('xlsx');
      const wb=XLSX.utils.book_new();
      const sheet=XLSX.utils.aoa_to_sheet([['كود الصنف','اسم الصنف','القسم','المكان المسجل','الموظف','الفرع','التاريخ','رقم الجزء'],...rows.map(r=>[r.code,r.name,r.zone,r.location||'',r.staff_name,r.branch,r.plan_day,Math.ceil(r.position/10)])]);
      sheet['!cols']=[{wch:16},{wch:42},{wch:25},{wch:24},{wch:25},{wch:20},{wch:16},{wch:12}];
      XLSX.utils.book_append_sheet(wb,sheet,'الأصناف المطلوبة');
      XLSX.writeFile(wb,'جرد-'+rows[0].plan_day+'-'+rows[0].staff_name+'-جزء-'+Math.ceil(rows[0].position/10)+'.xlsx');
    } catch {toast.error('تعذر تحميل القائمة');}
  };
  return <Panel className="p-5 space-y-3">
    <SectionTitle title={branch?'قوائم جرد اليوم':'جردي اليوم'} subtitle="جرد الأصناف على B-Connect. كل جزء حتى 10 أصناف متجاورة قدر الإمكان. القائمة تكليف فقط وليست إثبات إنجاز." />
    {tasks.isLoading?<Loader2 className="h-5 w-5 animate-spin"/>:tasks.isError?<EmptyState label="تعذر تحميل مهام الجرد" error onRetry={()=>tasks.refetch()}/>:!tasks.data?.length?<EmptyState label="لا توجد قائمة جرد مسندة اليوم"/>:<>
      <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-bold">{tasks.data.length} صنف مطلوب · {grouped.length} جزء</p><button type="button" className={buttonClass} onClick={()=>void exportDay()}>{branch?'تحميل جميع قوائم الفرع Excel':'تحميل قائمة اليوم كاملة Excel'}</button></div>
      {grouped.map(([key,rows])=><div key={key} className="space-y-2 rounded-xl border border-[var(--dawaa-theme-border)] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div><strong>{branch?rows[0].staff_name+' · ':''}الجزء {Math.ceil(rows[0].position/10)} · {rows.length} صنف</strong><p className="dawaa-caption text-xs">{rows[0].branch} · {rows[0].location||rows[0].zone}</p></div>
          <div className="flex gap-2"><button type="button" className={buttonClass} onClick={()=>setOpened(opened===key?null:key)}>{opened===key?'إخفاء':'عرض الأصناف'}</button><button type="button" className={buttonClass} onClick={()=>void exportPart(rows)}>تحميل Excel</button></div>
        </div>
        <DailyCountPartUpload key={key} rows={rows}/>
        {opened===key?<div className="space-y-1">{rows.map(r=><div key={r.code} className="flex justify-between gap-2 text-sm"><span>{r.name}</span><span dir="ltr">{r.code}</span></div>)}</div>:null}
      </div>)}
    </>}
  </Panel>;
}

function PlanWeek({ branch, onCreated }: { branch: string; onCreated: (id: string) => void }) {
  const queryClient = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [parsed, setParsed] = useState<ParsedWeeklyCountFile | null>(null);
  const [fileName, setFileName] = useState('');
  const [weekStart, setWeekStart] = useState(today());
  const [dueDate, setDueDate] = useState(addDays(today(), 3));

  const create = useMutation({
    mutationFn: () => createWeeklyCount({ branch, weekStart, dueDate, items: parsed?.items || [] }),
    onSuccess: (result) => {
      toast.success(`اتسجل جرد الأسبوع: ${result.items} صنف`);
      setParsed(null);
      setFileName('');
      if (fileRef.current) fileRef.current.value = '';
      queryClient.invalidateQueries({ queryKey: ['weekly-inventory-sessions'] });
      onCreated(result.session_id);
    },
    onError: (error) => toast.error(weeklyCountErrorMessage(error)),
  });

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const result = await readWeeklyCountFile(file);
      setParsed(result);
      setFileName(file.name);
      if (!result.columns.name || !result.columns.balance) toast.error('مش لاقي عمود «اسم الصنف» أو «الرصيد» في الملف');
    } catch {
      toast.error('تعذّر قراءة ملف الإكسيل');
    }
  };

  return (
    <Panel className="p-5">
      <SectionTitle
        icon={<FileSpreadsheet className="h-5 w-5" />}
        title={`جرد أسبوع جديد · ${branch}`}
        subtitle="ارفع ملف الإكسيل اللي طالع من برنامج الصيدلية: كود الصنف، اسم الصنف، الرصيد (والسعر لو موجود)"
      />
      <div className="flex flex-wrap items-end gap-3">
        <label className="space-y-1 text-xs font-bold">
          <span className="block">ملف الأصناف</span>
          <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" className={inputClass} onChange={(e) => onFile(e.target.files?.[0])} />
        </label>
        <label className="space-y-1 text-xs font-bold">
          <span className="block">بداية الأسبوع</span>
          <input type="date" className={inputClass} value={weekStart} onChange={(e) => setWeekStart(e.target.value)} />
        </label>
        <label className="space-y-1 text-xs font-bold">
          <span className="block">آخر ميعاد للتسليم</span>
          <input type="date" className={inputClass} value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
        </label>
        <button type="button" className={buttonClass} disabled={!parsed?.items.length || create.isPending} onClick={() => create.mutate()}>
          {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          سجّل جرد الأسبوع
        </button>
      </div>
      {parsed ? (
        <div className="dawaa-caption mt-3 space-y-1 text-xs font-bold">
          <p>
            {fileName}: {parsed.items.length} صنف جاهز
            {parsed.skipped ? ` · ${parsed.skipped} سطر اتساب (من غير اسم أو رصيد)` : ''}
            {parsed.duplicates ? ` · ${parsed.duplicates} صنف متكرر اتشال` : ''}
          </p>
          <p>
            الأعمدة: الكود «{parsed.columns.code || 'مش موجود'}» · الاسم «{parsed.columns.name || 'مش موجود'}» · الرصيد «
            {parsed.columns.balance || 'مش موجود'}» · السعر «{parsed.columns.price || 'مش موجود'}»
          </p>
        </div>
      ) : null}
    </Panel>
  );
}

function SessionDetail({ session, canManage }: { session: WeeklyCountSession; canManage: boolean }) {
  const queryClient = useQueryClient();
  const items = useQuery({ queryKey: ['weekly-inventory-items', session.id], queryFn: () => listWeeklyCountItems(session.id) });
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [reviews, setReviews] = useState<Record<string, ReviewDraft>>({});
  const open = session.status === 'planned' || session.status === 'counting';
  const reviewing = session.status === 'submitted' && canManage;
  const closed = session.status === 'closed';

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['weekly-inventory-items', session.id] });
    queryClient.invalidateQueries({ queryKey: ['weekly-inventory-sessions'] });
  };
  const fail = (error: unknown) => toast.error(weeklyCountErrorMessage(error));
  const pendingCounts = () =>
    Object.entries(counts)
      .filter(([, value]) => value.trim() !== '')
      .map(([item_id, actual_qty]) => ({ item_id, actual_qty: actual_qty.trim() }));

  const save = useMutation({
    mutationFn: () => saveCountedQuantities(session.id, pendingCounts()),
    onSuccess: (n) => {
      toast.success(`اتحفظ ${n} صنف`);
      setCounts({});
      refresh();
    },
    onError: fail,
  });
  // The counted file (the program sheet with the counted column filled) fills every matched item at once.
  const uploadCounted = useMutation({
    mutationFn: async (file: File) => {
      const match = await readCountedFile(file, items.data || []);
      if (!match.countedColumn) throw new Error('counted_column_missing');
      const saved = match.counts.length ? await saveCountedQuantities(session.id, match.counts) : 0;
      return { ...match, saved };
    },
    onSuccess: (result) => {
      toast.success(
        `اتسجل ${result.saved} صنف من الملف` +
          (result.missing ? ` · ${result.missing} صنف لسه من غير كمية` : '') +
          (result.unmatched.length ? ` · ${result.unmatched.length} سطر مش من أصناف الأسبوع` : '')
      );
      setCounts({});
      refresh();
    },
    onError: (error) =>
      error instanceof Error && error.message === 'counted_column_missing'
        ? toast.error('مش لاقي عمود الكمية الفعلية في الملف (اكتب عنوانه «الفعلي» أو «الكمية الفعلية»)')
        : fail(error),
  });
  const submit = useMutation({
    mutationFn: async () => {
      const unsaved = pendingCounts();
      if (unsaved.length) await saveCountedQuantities(session.id, unsaved);
      await submitWeeklyCount(session.id);
    },
    onSuccess: () => {
      toast.success('الجرد اتسلم لمدير الفرع');
      setCounts({});
      refresh();
    },
    onError: (error) => {
      fail(error);
      refresh();
    },
  });
  const decide = useMutation({
    mutationFn: (decision: 'approve' | 'return') =>
      reviewWeeklyCount(
        session.id,
        Object.entries(reviews).map(([item_id, r]) => ({
          item_id,
          review_result: r.result,
          reviewed_qty: r.result === 'corrected' && r.qty.trim() ? r.qty.trim() : null,
          reason: r.reason.trim() || null,
        })),
        decision
      ),
    onSuccess: (_, decision) => {
      toast.success(decision === 'approve' ? 'الجرد اتعتمد' : 'الجرد رجع للمساعدين');
      setReviews({});
      refresh();
    },
    onError: fail,
  });

  const summary = useMemo(() => {
    const rows = items.data || [];
    const counted = rows.filter((row) => row.actual_qty !== null);
    const differences = counted.filter((row) => Number(row.difference) !== 0);
    const value = differences.reduce((s, row) => s + Number(row.difference) * (Number(row.unit_price) || 0), 0);
    return { total: rows.length, counted: counted.length, differences: differences.length, value };
  }, [items.data]);

  if (items.isLoading) {
    return (
      <div className="p-3">
        <Loader2 className="mx-auto h-5 w-5 animate-spin" />
      </div>
    );
  }
  if (items.isError) {
    return (
      <div className="p-3">
        <EmptyState label="" error onRetry={() => items.refetch()} />
      </div>
    );
  }

  return (
    <div className="space-y-3 border-t border-[var(--dawaa-theme-border)] p-3">
      <p className="dawaa-caption text-xs font-bold">
        اتجرد {summary.counted} من {summary.total} صنف · {summary.differences} صنف فيه فرق
        {summary.value ? ` · قيمة الفروقات ${fmt(Math.round(summary.value))} ج` : ''}
        {session.reviewer_staff_name ? ` · راجعه ${session.reviewer_staff_name}` : ''}
      </p>
      <div className="max-h-[60vh] overflow-auto">
        <table className="w-full text-right text-xs">
          <thead className="sticky top-0 bg-[var(--dawaa-theme-surface)] font-black">
            <tr>
              <th className="p-2">الصنف</th>
              <th className="p-2">رصيد البرنامج</th>
              <th className="p-2">الفعلي</th>
              <th className="p-2">الفرق</th>
              {reviewing || closed ? <th className="p-2">المراجعة</th> : null}
            </tr>
          </thead>
          <tbody>
            {(items.data || []).map((item) => (
              <ItemRow
                key={item.id}
                item={item}
                open={open}
                reviewing={reviewing}
                closed={closed}
                count={counts[item.id]}
                onCount={(value) => setCounts((prev) => ({ ...prev, [item.id]: value }))}
                review={reviews[item.id]}
                onReview={(value) => setReviews((prev) => ({ ...prev, [item.id]: value }))}
              />
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap gap-2">
        {open ? (
          <>
            <label className={`${buttonClass} cursor-pointer`}>
              {uploadCounted.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSpreadsheet className="h-4 w-4" />}
              رفع ملف الجرد بعد ما يخلص
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                disabled={uploadCounted.isPending}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) uploadCounted.mutate(file);
                }}
              />
            </label>
            <button type="button" className={buttonClass} disabled={save.isPending || !pendingCounts().length} onClick={() => save.mutate()}>
              حفظ الكميات
            </button>
            <button type="button" className={buttonClass} disabled={submit.isPending} onClick={() => submit.mutate()}>
              تسليم الجرد للمدير
            </button>
          </>
        ) : null}
        {reviewing ? (
          <>
            <button type="button" className={buttonClass} disabled={decide.isPending} onClick={() => decide.mutate('approve')}>
              اعتماد الجرد
            </button>
            <button type="button" className={buttonClass} disabled={decide.isPending} onClick={() => decide.mutate('return')}>
              رجّعه للمساعدين
            </button>
          </>
        ) : null}
        {session.status === 'submitted' && !canManage ? (
          <span className="dawaa-caption text-xs font-bold">الجرد عند مدير الفرع للمراجعة</span>
        ) : null}
      </div>
    </div>
  );
}

function ItemRow({
  item,
  open,
  reviewing,
  closed,
  count,
  onCount,
  review,
  onReview,
}: {
  item: WeeklyCountItem;
  open: boolean;
  reviewing: boolean;
  closed: boolean;
  count: string | undefined;
  onCount: (value: string) => void;
  review: ReviewDraft | undefined;
  onReview: (value: ReviewDraft) => void;
}) {
  const difference = Number(item.difference) || 0;
  const flagged = item.actual_qty !== null && difference !== 0;
  const current: ReviewDraft = review || { result: 'confirmed', qty: '', reason: '' };
  return (
    <tr className={`border-t border-[var(--dawaa-theme-border)] ${flagged ? 'bg-[var(--dawaa-status-warning-bg)]' : ''}`}>
      <td className="p-2 font-bold">
        {item.item_name}
        {item.product_code ? <span className="dawaa-caption block">{item.product_code}</span> : null}
      </td>
      <td className="p-2">{fmt(item.expected_qty)}</td>
      <td className="p-2">
        {open ? (
          <input
            inputMode="decimal"
            className={`${inputClass} w-20`}
            value={count ?? (item.actual_qty === null ? '' : String(item.actual_qty))}
            onChange={(e) => onCount(e.target.value)}
            aria-label={`الكمية الفعلية ${item.item_name || ''}`}
          />
        ) : (
          fmt(item.actual_qty)
        )}
      </td>
      <td className="p-2 font-black">{item.actual_qty === null ? '—' : difference > 0 ? `+${fmt(difference)}` : fmt(difference)}</td>
      {reviewing ? (
        <td className="p-2">
          {flagged ? (
            <div className="flex flex-wrap gap-1">
              <select className={inputClass} value={current.result} onChange={(e) => onReview({ ...current, result: e.target.value as ReviewResult })}>
                {(Object.keys(REVIEW_RESULT_LABELS) as ReviewResult[]).map((key) => (
                  <option key={key} value={key}>
                    {REVIEW_RESULT_LABELS[key]}
                  </option>
                ))}
              </select>
              {current.result === 'corrected' ? (
                <input
                  inputMode="decimal"
                  placeholder="الكمية بعد المراجعة"
                  className={`${inputClass} w-28`}
                  value={current.qty}
                  onChange={(e) => onReview({ ...current, qty: e.target.value })}
                />
              ) : null}
              <input placeholder="السبب" className={`${inputClass} w-36`} value={current.reason} onChange={(e) => onReview({ ...current, reason: e.target.value })} />
            </div>
          ) : (
            '—'
          )}
        </td>
      ) : closed ? (
        <td className="p-2">
          {item.review_result ? REVIEW_RESULT_LABELS[item.review_result as ReviewResult] || item.review_result : '—'}
          {item.reviewed_qty !== null ? ` · ${fmt(item.reviewed_qty)}` : ''}
          {item.reason ? <span className="dawaa-caption block">{item.reason}</span> : null}
        </td>
      ) : null}
    </tr>
  );
}
