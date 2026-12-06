import { useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ClipboardList, FileSpreadsheet, Loader2, LayoutDashboard, ListChecks, Upload, Users, Archive, Layers, ArrowUpLeft, Download, ChevronDown, CalendarDays } from 'lucide-react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import {downloadBConnectList} from '@/lib/inventory/bconnectList';
import NativeCountReview from '@/components/inventory/NativeCountReview';
import InventoryManagerReport from '@/components/inventory/InventoryManagerReport';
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

type WorkspaceView = 'today' | 'plan' | 'review' | 'reports' | 'archive';

export default function InventoryCounts() {
  const { user, checkPermission } = useAuth();
  const allBranches = canSeeAllBranches(user?.role);
  const ownBranch = BRANCHES.find(b => normalizeBranchName(b) === normalizeBranchName(user?.branch || '')) || null;
  const [pickedBranch,setPickedBranch]=useState<string>(BRANCHES.find(b=>normalizeBranchName(b)===normalizeBranchName('فرع شكري'))||BRANCHES[0]);
  const branch=allBranches?pickedBranch:ownBranch;
  const canManage=checkPermission('manage_inventory')||isBranchManagerRole(user?.role)||allBranches;
  const actor=String(user?.id||'');
  const retail=!!branch&&['فرع شكري','فرع الشامي'].some(b=>normalizeBranchName(b)===normalizeBranchName(branch));
  const manager=!!actor&&canManage&&retail;
  const [view,setView]=useState<WorkspaceView>('today');
  const [openId,setOpenId]=useState<string|null>(null);
  const activeView:WorkspaceView=manager?view:view==='archive'?'archive':'today';
  const sessions=useQuery({queryKey:['weekly-inventory-sessions',actor,branch],queryFn:()=>listWeeklyCountSessions(branch),enabled:!!branch&&activeView==='archive'});
  const nav=manager?[
    {key:'today' as const,label:'نظرة اليوم',icon:LayoutDashboard},
    {key:'plan' as const,label:'التكليفات والجرد',icon:ListChecks},
    {key:'review' as const,label:'النتائج والاعتماد',icon:Upload},
    {key:'reports' as const,label:'الفريق والتقارير',icon:Users},
  ]:[{key:'today' as const,label:'مهامي اليوم',icon:ListChecks}];
  return <div dir="rtl" className="mx-auto max-w-[1440px] space-y-4 p-3 md:p-6">
    <Panel className="overflow-hidden p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3"><div className="dawaa-icon-tile p-3"><ClipboardList className="h-7 w-7"/></div><div><p className="dawaa-caption text-xs font-bold">صيدليات دواء / إدارة المخزون</p><h1 className="dawaa-title text-2xl md:text-3xl">{manager?'مركز الجرد والرص':'مهامي في الجرد والرص'}</h1><p className="dawaa-caption mt-1 text-sm">{manager?'خطط، وزّع، راجع النتائج، واتخذ القرار.':'نفّذ تكليفك في B-Connect وراجع العدد قبل التسليم.'}</p></div></div>
        <div className="flex flex-wrap items-center gap-2"><span className="inline-flex items-center gap-1 text-xs dawaa-caption"><CalendarDays className="h-4 w-4"/>{today()}</span>{allBranches?<select aria-label="اختيار الفرع" className={inputClass} value={pickedBranch} onChange={e=>{setPickedBranch(e.target.value);setOpenId(null);setView('today');}}>{BRANCHES.map(b=><option key={b} value={b}>{b}</option>)}</select>:branch?<span className="dawaa-badge dawaa-badge--info">{branch}</span>:null}</div>
      </div>
      <nav aria-label="أقسام الجرد" className="mt-5 flex flex-wrap gap-2 border-t border-[var(--dawaa-theme-border)] pt-3">
        {nav.map(({key,label,icon:Icon})=><button type="button" aria-current={activeView===key?'page':undefined} key={key} onClick={()=>setView(key)} className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-bold transition-colors ${activeView===key?'border-[var(--dawaa-theme-accent-border)] bg-[var(--dawaa-theme-soft)] text-[var(--dawaa-theme-heading)]':'border-transparent text-[var(--dawaa-theme-muted)] hover:bg-[var(--dawaa-theme-soft)]'}`}><Icon className="h-4 w-4"/>{label}</button>)}
        <Link to={canManage?'/shelf-organization':'/pharmacy-zone-tasks'} className={buttonClass}><Layers className="h-4 w-4"/>الرص والأرفف<ArrowUpLeft className="h-3 w-3"/></Link>
        {branch?<button type="button" aria-current={activeView==='archive'?'page':undefined} onClick={()=>setView('archive')} className={buttonClass}><Archive className="h-4 w-4"/>الجرد الأسبوعي السابق</button>:null}
      </nav>
    </Panel>
    {manager&&branch?<div key={actor+branch} className="space-y-4">
      {activeView==='today'?<InventoryManagerReport branch={branch} actor={actor} mode="today" onNavigate={setView}/>:null}
      <div hidden={activeView!=='plan'} className="space-y-4">
        <DailyInventoryProposal branch={branch} actor={actor}/>
        <DailyAssignedTasks branch={branch} actor={actor}/>
      </div>
      <div hidden={activeView!=='review'}><NativeCountReview branch={branch} actor={actor}/></div>
      {activeView==='reports'?<InventoryManagerReport branch={branch} actor={actor} mode="reports"/>:null}
    </div>:actor&&activeView==='today'?<DailyAssignedTasks key={actor} actor={actor}/>:null}
    {activeView==='archive'&&branch?<div className="space-y-4">
      {canManage?<details className="rounded-xl border border-[var(--dawaa-theme-border)] p-3"><summary className="cursor-pointer text-sm font-bold">إنشاء جرد أسبوعي بالطريقة السابقة</summary><PlanWeek branch={branch} onCreated={setOpenId}/></details>:null}
      {canManage&&!retail?<CountersList/>:null}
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

    </div>:null}
  </div>;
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


// Human-readable workbook, separate from the native B-Connect result format.
function inventoryListSheet(XLSX:typeof import('xlsx'), rows:{code:string;name:string;zone:string;reasons?:string[];position?:number}[],meta:{staff:string;branch:string;day:string;draft?:boolean}){
 const data:(string|number)[][]=[['صيدليات دواء · '+(meta.draft?'مقترح الجرد — غير موزع':'قائمة الجرد اليومية')],[meta.staff+' | '+meta.branch+' | '+meta.day],['عدد الأصناف: '+rows.length+' | التسجيل الفعلي على B-Connect فقط']];
 const mergeRows=[0,1,2];
 let previous=0;
 rows.forEach((r,i)=>{const pos=r.position??i+1,part=Math.ceil(pos/10);
 if(part!==previous){mergeRows.push(data.length);data.push(['الجزء '+part+' · '+r.zone]);data.push(['م','كود الصنف','اسم الصنف','تنبيه']);previous=part;}
 data.push([pos,r.code,r.name,r.reasons?.some(x=>x.includes('سريع الحركة'))?'سريع الحركة':'']);
 });
 const sheet=XLSX.utils.aoa_to_sheet(data);
 sheet['!cols']=[{wch:8},{wch:17},{wch:65},{wch:20}];
 sheet['!merges']=mergeRows.map(r=>({s:{r,c:0},e:{r,c:3}}));
 sheet['!rows']=data.map((_,r)=>({hpt:mergeRows.includes(r)?25:21}));
 return sheet;
}

type DailyProposalRow = { slot: number; code: string; name: string; zone: string; location: string | null; route_verified: boolean; reasons: string[] };
type DailyProposal = { source_upload_id?:string; total_codes?:number; never_counted?:number; counted_60d?:number; recently_assigned?:number; plan_day: string; snapshot_day: string | null; branch?: string; carried?: boolean; unmapped_count?: number; rows: DailyProposalRow[] };

/** Read-only proposal: no stock adjustments or employee completion until B-Connect evidence is imported. */
function DailyInventoryProposal({ branch,actor }: { branch: string;actor:string }) {
  const queryClient = useQueryClient();
  const [requestedCounterCount, setCounterCount] = useState(normalizeBranchName(branch) === normalizeBranchName('فرع شكري') ? 5 : 3);
  const [itemsPerCounter,setItemsPerCounter]=useState(normalizeBranchName(branch) === normalizeBranchName('فرع شكري') ? 30 : 50);
  const maxCounters = normalizeBranchName(branch) === normalizeBranchName('فرع شكري') ? 5 : 3;
  const [selected, setSelected] = useState<Record<number, string>>({});
  const [plan, setPlan] = useState<DailyProposal | null>(null);
  const [expanded, setExpanded] = useState<number | null>(null);
  const counters = useQuery({ queryKey: ['inventory-counters',actor], queryFn: listInventoryCounters, staleTime:0, refetchOnMount:'always' });
  const eligible = (counters.data || []).filter(c => c.active && c.can_login &&
    c.branch_scope !== 'ALL' && normalizeBranchName(COUNTER_SCOPE_LABELS[c.branch_scope]) === normalizeBranchName(branch));
  const availableCount=Math.min(maxCounters,eligible.length);
  const counterCount=Math.min(requestedCounterCount,availableCount);
  const generate = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc('dawaa_daily_inventory_proposal_v3', { p_branch: branch, p_counters: counterCount,p_items_per_counter:itemsPerCounter });
      if (error) throw error;
      return data as DailyProposal;
    },
    onSuccess: data => { setPlan(data); setSelected({}); setExpanded(null); },
    onError: error => toast.error(weeklyCountErrorMessage(error)),
  });
  const slots = [...new Set((plan?.rows || []).map(r => r.slot))];
  const saved = useQuery({ queryKey: ['daily-inventory-tasks',actor,branch], queryFn: ()=>fetchDailyTasks(branch), staleTime: 0 });
  const publish = useMutation({
    mutationFn: async () => {
      if (!plan || !plan.source_upload_id || slots.length!==counterCount || slots.some(s=>!selected[s]||!eligible.some(c=>c.staff_account_id===selected[s]))) throw new Error('اختار مسؤول لكل مجموعة');
      const { error } = await supabase.rpc('dawaa_save_daily_inventory_plan_v3', { p_branch:branch,p_assignees:slots.map(s=>selected[s]),p_preview_codes:plan.rows.map(r=>r.code),p_items_per_counter:itemsPerCounter,p_snapshot_day:plan.snapshot_day,p_source_upload_id:plan.source_upload_id,p_plan_day:plan.plan_day });
      if (error) throw error;
    },
    onSuccess:()=>{ setPlan(null); setSelected({}); toast.success('تم توزيع جرد اليوم'); void queryClient.invalidateQueries({queryKey:['daily-inventory-tasks']}); void queryClient.invalidateQueries({queryKey:['inventory-manager-report',actor,branch]}); },
    onError:(e)=>toast.error(weeklyCountErrorMessage(e)),
  });
  const exportSlot = async (slot: number) => {
    if (!plan || !selected[slot]) return;
    const staff = eligible.find(c => c.staff_account_id === selected[slot]);
    if (!staff) return;
    const rows = plan.rows.filter(r => r.slot === slot);
    try {
      const XLSX = await import('xlsx');
      const sheet=inventoryListSheet(XLSX,rows,{staff:staff.name||'',branch,day:plan.plan_day,draft:true});
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, sheet, 'قائمة الجرد');
      XLSX.writeFile(wb, 'جرد-' + plan.plan_day + '-' + branch + '-' + slot + '.xlsx');
    } catch { toast.error('تعذر تصدير قائمة الجرد'); }
  };
  const exportPreviewTxt=(slot:number,part?:number)=>{
    if(!plan||!selected[slot])return;
    const staff=eligible.find(x=>x.staff_account_id===selected[slot]);
    if(!staff)return;
    const all=plan.rows.filter(r=>r.slot===slot);
    const rows=part?all.slice((part-1)*10,part*10):all;
    try{downloadBConnectList(rows.map(r=>r.code),'BConnect-مقترح-'+plan.plan_day+'-'+branch+'-'+staff.name+(part?'-جزء-'+part:'-كامل'));}catch(e){toast.error(e instanceof Error?e.message:'تعذر تصدير TXT');}
  };
  if (!['فرع شكري','فرع الشامي'].some(b => normalizeBranchName(b) === normalizeBranchName(branch))) return null;
  if (saved.isLoading) return <Panel className="p-3"><Loader2 className="h-5 w-5 animate-spin" /></Panel>;
  if (saved.isError) return <Panel className="p-3"><EmptyState label="تعذر التحقق من خطة اليوم" error onRetry={()=>saved.refetch()} /></Panel>;
  if (saved.data?.length) return null;
  return (
    <Panel className="p-5">
      <SectionTitle title="جرد اليوم الذكي · B-Connect" subtitle="١. اختر الحاضرين · ٢. اقترح القوائم · ٣. راجع ووزّع" />
      {counters.isLoading?<p className="dawaa-caption">جاري تحميل مسؤولي الجرد...</p>:counters.isError?<p role="alert">تعذر تحميل قائمة مسؤولي الجرد.</p>:<p className="dawaa-caption text-sm">{availableCount} حساب جرد نشط ومسموح بالدخول (اختار الحاضرين فعليًا، النشاط لا يعني الحضور).</p>}
      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-[var(--dawaa-theme-border)] p-3">
        <label className="space-y-1 text-xs font-bold">
          <span className="block">عدد المساعدين المتاحين</span>
          <select className={inputClass} value={counterCount} onChange={e => { setCounterCount(Number(e.target.value)); setPlan(null); setSelected({}); }} disabled={generate.isPending||publish.isPending||availableCount===0}>
            {Array.from({length:availableCount}, (_,i)=>i+1).map(n => <option key={n} value={n}>{n} · حتى {n*itemsPerCounter} صنف</option>)}
          </select>
        </label>
        <label className="space-y-1 text-xs font-bold"><span className="block">عدد الأصناف لكل مساعد</span><select className={inputClass} value={itemsPerCounter} disabled={generate.isPending||publish.isPending||availableCount===0} onChange={e=>{setItemsPerCounter(Number(e.target.value));setPlan(null);setSelected({});}}><option value={30}>30 صنفًا</option><option value={50}>50 صنفًا</option></select></label>
        <button type="button" className={buttonClass} onClick={() => generate.mutate()} disabled={generate.isPending||publish.isPending||availableCount===0}>
          {generate.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null} اقتراح قوائم اليوم
        </button>
      </div>
      {plan ? <div className="mt-4 space-y-3">
        <p className="dawaa-caption text-sm">مصدر الرصيد: {plan.snapshot_day || 'غير متاح'} · يوم الخطة: {plan.plan_day} · {plan.rows.length} صنف</p>
        {plan.total_codes!==undefined?<div className="grid grid-cols-2 gap-2 text-sm"><p>إجمالي أصناف الرصيد: {plan.total_codes}</p><p>بدون جرد معتمد في السجل الحالي: {plan.never_counted}</p><p>جرد معتمد بالنظام السابق آخر 60 يومًا: {plan.counted_60d}</p><p>تكليف آخر 7 أيام (ليس إنجازًا): {plan.recently_assigned}</p></div>:null}
        {plan.carried ? <p className="text-sm font-bold">تنبيه: الرصيد من يوم سابق؛ القائمة للتخطيط فقط وليست إثباتًا للكمية الحالية.</p> : null}
        {plan.unmapped_count ? <p className="text-xs font-bold">{plan.unmapped_count.toLocaleString('ar-EG')} صنف لم يتحدد نوعه تلقائيًا: يدخل ضمن مجموعة الأصناف الأخرى ولا يُستبعد من الجرد.</p> : null}
        {!plan.rows.length ? <EmptyState label="لا يوجد رصيد جاهز للتخطيط لهذا الفرع" /> : null}
        <p className="dawaa-caption text-xs">التقسيم حسب نوع الصنف المستنتج وترتيب الاسم. لا يلزم تسجيل مكان أو رقم رف. يمكن تنزيل TXT لاختبار الاستيراد قبل التوزيع دون حفظ مستند في B-Connect. للتشغيل الفعلي وزّع خطة اليوم أولًا حتى تطابق النتائج التكليفات. لا يحتسب إنجاز إلا بدليل الجرد.</p>
        {slots.map(slot => {
          const rows = plan.rows.filter(r => r.slot === slot);
          return <div key={slot} className="space-y-2 rounded-xl border border-[var(--dawaa-theme-border)] p-3">
            <div className="flex flex-wrap items-center gap-2">
              <strong>مجموعة {slot} · {rows.length} صنف</strong>
              <span className="dawaa-caption">{rows[0]?.zone} · {rows[0]?.name} — {rows[rows.length-1]?.name}</span>
            </div>
            <div className="flex flex-wrap gap-2">
              <select aria-label={'المساعد للمجموعة '+slot} className={inputClass} value={selected[slot] || ''} onChange={e => setSelected(prev => ({...prev,[slot]:e.target.value}))}>
                <option value="">اختر المساعد المتاح</option>
                {eligible.map(c => <option key={c.staff_account_id} value={c.staff_account_id} disabled={Object.entries(selected).some(([s,id]) => Number(s)!==slot && id===c.staff_account_id)}>{c.name}</option>)}
              </select>
              <button type="button" className={buttonClass} disabled={!selected[slot]||!eligible.some(c=>c.staff_account_id===selected[slot])} onClick={() => void exportSlot(slot)}>Excel للمراجعة</button>
              <button type="button" className={buttonClass} disabled={!selected[slot]||!eligible.some(c=>c.staff_account_id===selected[slot])} onClick={()=>exportPreviewTxt(slot)}>TXT كامل (مقترح)</button>
              {Array.from({length:Math.ceil(rows.length/10)},(_,i)=>i+1).map(part=><button key={part} type="button" className={buttonClass} disabled={!selected[slot]} onClick={()=>exportPreviewTxt(slot,part)}>TXT جزء {part}</button>)}
              <button type="button" className={buttonClass} onClick={() => setExpanded(expanded===slot?null:slot)}>{expanded===slot?'إخفاء الأصناف':'عرض الأصناف'}</button>
            </div>
            {expanded===slot ? <div className="max-h-72 overflow-auto"><table className="w-full text-right text-xs"><thead><tr><th>الكود</th><th>الصنف</th><th>سبب الاختيار</th></tr></thead><tbody>{rows.map(r => <tr key={r.code}><td className="p-1">{r.code}</td><td className="p-1">{r.name}</td><td className="p-1">{r.reasons.join('، ')}</td></tr>)}</tbody></table></div> : null}
          </div>;
        })}
        {slots.length ? <button type="button" className={buttonClass} disabled={publish.isPending || generate.isPending || slots.some(s=>!selected[s]||!eligible.some(c=>c.staff_account_id===selected[s]))||!plan.source_upload_id} onClick={()=>publish.mutate()}>توزيع جرد اليوم</button> : null}
      </div> : null}
    </Panel>
  );
}

type DailyTask = { reasons?:string[]; plan_id:string; branch:string; plan_day:string; snapshot_day:string; staff_account_id:string; staff_name:string; slot:number; position:number; code:string; name:string; zone:string; location:string|null; uploaded_at?:string|null; upload_name?:string|null };
async function fetchDailyTasks(branch?:string): Promise<DailyTask[]> {
  const {data,error}=await supabase.rpc('dawaa_daily_inventory_tasks_v3',{p_branch:branch||null});
  if(error) throw error;
  return (data||[]) as DailyTask[];
}

function DailyAssignedTasks({branch,actor}:{branch?:string;actor:string}) {
  const tasks=useQuery({queryKey:['daily-inventory-tasks',actor,branch||'mine'],queryFn:()=>fetchDailyTasks(branch),staleTime:0,refetchOnMount:'always'});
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
  const staffGroups=useMemo(()=>{const groups=new Map<string,DailyTask[]>();for(const r of tasks.data||[]){const k=r.plan_id+':'+r.slot;if(!groups.has(k))groups.set(k,[]);groups.get(k)!.push(r);}return [...groups.values()];},[tasks.data]);
  const exportTxt=(rows:DailyTask[],part?:number)=>{if(!rows.length)return;try{const sorted=[...rows].sort((a,b)=>a.position-b.position);downloadBConnectList(sorted.map(r=>r.code),'BConnect-'+rows[0].plan_day+'-'+rows[0].branch+'-'+rows[0].staff_name+(part?'-جزء-'+part:'-كامل'));}catch(e){toast.error(e instanceof Error?e.message:'تعذر تحميل TXT');}};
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
        const sheet=inventoryListSheet(XLSX,[...g].sort((a,b)=>a.position-b.position),{staff:g[0].staff_name,branch:g[0].branch,day:g[0].plan_day});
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
      const sheet=inventoryListSheet(XLSX,[...rows].sort((a,b)=>a.position-b.position),{staff:rows[0].staff_name,branch:rows[0].branch,day:rows[0].plan_day});
      XLSX.utils.book_append_sheet(wb,sheet,'الأصناف المطلوبة');
      XLSX.writeFile(wb,'جرد-'+rows[0].plan_day+'-'+rows[0].staff_name+'-جزء-'+Math.ceil(rows[0].position/10)+'.xlsx');
    } catch {toast.error('تعذر تحميل القائمة');}
  };
  return <Panel className="p-5 space-y-3">
    <SectionTitle title={branch?'قوائم جرد اليوم':'جردي اليوم'} subtitle="جرد الأصناف على B-Connect. كل جزء حتى 10 أصناف من نفس النوع مرتبة بالاسم. القائمة تكليف فقط. حمّل TXT ثم استورده من PDA في مستند جرد جديد. راجع عدد الأكواد المستوردة وخانة الرصيد الجديد قبل الجرد." />
    {tasks.isLoading?<Loader2 className="h-5 w-5 animate-spin"/>:tasks.isError?<EmptyState label="تعذر تحميل مهام الجرد" error onRetry={()=>tasks.refetch()}/>:!tasks.data?.length?<EmptyState label="لا توجد قائمة جرد مسندة اليوم"/>:<>
      <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-bold">{tasks.data.length} صنف مطلوب · {grouped.length} جزء</p><button type="button" className={buttonClass} onClick={()=>void exportDay()}>{branch?'تحميل جميع قوائم الفرع Excel':'تحميل قائمة اليوم كاملة Excel'}</button></div>
      <p className="dawaa-caption text-xs">استورد TXT في مستند جديد، وتأكد من ظهور جميع الأكواد وأن الرصيد الجديد فارغ. لو فيه كود ناقص راجعه قبل إغلاق المستند.</p>
      <div className="grid gap-3 xl:grid-cols-2">{staffGroups.map(g=>{
        const first=g[0],key=first.plan_id+':'+first.slot,parts=grouped.filter(([k])=>k.startsWith(key+':'));
        return <div key={key} className="min-w-0 rounded-2xl border border-[var(--dawaa-theme-border)] p-4 space-y-3">
          <div className="flex items-start justify-between gap-2"><div><h3 className="text-lg font-black">{first.staff_name}</h3><p className="dawaa-caption text-xs">{first.branch} · {first.zone}</p></div><span className="dawaa-badge dawaa-badge--info">{g.length} صنف</span></div>
          <button type="button" className={buttonClass+' w-full justify-center bg-[var(--dawaa-theme-soft)]'} onClick={()=>exportTxt(g)}><Download className="h-4 w-4"/>تحميل TXT كامل — {g.length} صنف</button>
          <details><summary className="flex cursor-pointer items-center justify-between text-sm font-bold">التحميل بالأجزاء ({parts.length})<ChevronDown className="h-4 w-4"/></summary>
          <div className="mt-3 space-y-2">{parts.map(([partKey,rows])=><div key={partKey} className="rounded-lg border border-[var(--dawaa-theme-border)] p-2">
            <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-sm font-bold">الجزء {Math.ceil(rows[0].position/10)} · {rows.length}</span><div className="flex flex-wrap gap-1"><button type="button" className={buttonClass} onClick={()=>exportTxt(rows,Math.ceil(rows[0].position/10))}>TXT</button><button type="button" className={buttonClass} onClick={()=>void exportPart(rows)}>Excel</button><button type="button" className={buttonClass} onClick={()=>setOpened(opened===partKey?null:partKey)}>{opened===partKey?'إخفاء':'عرض'}</button></div></div>
            {opened===partKey?<div className="mt-2 space-y-1">{rows.map(r=><div key={r.code} className="flex justify-between gap-2 text-sm"><span>{r.name}</span><span dir="ltr">{r.code}</span></div>)}</div>:null}
          </div>)}</div></details>
        </div>;
      })}</div>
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
