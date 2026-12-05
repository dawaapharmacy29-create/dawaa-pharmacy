import { useCallback, useEffect, useState } from 'react';
import { PackageX } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import {
  LOSS_BRANCHES,
  listBranchCycleLosses,
  lossErrorMessage,
  parseAmount,
  recentCycleStarts,
  setBranchCycleLoss,
  type BranchCycleLoss,
  type LossBranchKey,
} from '@/lib/branchCycleLosses';

const cairoToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
const money = (n: number) => `${n.toLocaleString('ar-EG', { maximumFractionDigits: 2 })} ج`;
const cycleName = (start: string) => {
  const [y, m] = start.split('-').map(Number);
  const end = new Date(Date.UTC(y, m, 25));
  return `٢٦/${m.toLocaleString('ar-EG')} ← ٢٥/${(end.getUTCMonth() + 1).toLocaleString('ar-EG')}`;
};
const inputClass =
  'mt-1 w-full rounded-xl border border-[var(--dawaa-theme-border)] bg-[var(--dawaa-theme-input)] px-2 py-1.5 text-sm';

type Draft = { shortage: string; expired: string; note: string };
type ShortagePreview = { branch_key: LossBranchKey; confirmed_value: number; confirmed_cases: number; pending_cases: number; existing_manual_value: number | null };

type TraceCase = {id:string; product_code:string; item_name:string; counted_at:string; shortage_qty:number; status:string};
type PriorCount = {recorded_at:string; recorded_by:string|null; physical_counted_at:string|null; physical_counter:string|null; reviewed_by:string|null; actual_qty:number|null; expected_qty:number|null};
type Trace = {
  previous_count:PriorCount|null; window_start:string; window_end:string; fallback_30_days:boolean;
  sellers:{seller:string;staff_id:string|null;invoices:number;gross_recorded_qty:number;last_at:string|null}[];
  invoice_lines:{invoice_id:string;invoice_number:string;seller:string;event_at:string|null;item_date:string|null;quantity:number;kind:string;time_quality:string;return_raw:string|null}[];
  movements:{movement_date:string;movement_type:string;quantity:number;source:string;source_ref:string}[];
  invoice_line_count:number;date_only_count:number;detail_limit:number;
};
const traceTime=(s:string|null|undefined)=>s?new Date(s).toLocaleString('ar-EG',{timeZone:'Africa/Cairo'}):'غير موثق';
const traceKind:Record<string,string>={saved_invoice:'فاتورة محفوظة',return:'مرتجع',transfer:'تحويل',cancelled:'ملغاة',unclassified:'تحتاج مراجعة'};
function InventoryShortageTrace({cycle,branch}:{cycle:string;branch:LossBranchKey}) {
  const [cases,setCases]=useState<TraceCase[]|null>(null);
  const [detail,setDetail]=useState<Trace|null>(null);
  const [selected,setSelected]=useState('');
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState('');
  const loadCases=async()=>{
    setLoading(true);setError('');
    try{
      const {data,error}=await supabase.rpc('list_inventory_shortage_trace_cases_v1',{p_cycle_start:cycle,p_branch:branch});
      if(error)throw error;
      setCases((data||[]) as TraceCase[]);
    }catch{setError('تعذر تحميل حالات العجز');}finally{setLoading(false);}
  };
  const loadTrace=async(id:string)=>{
    setSelected(id);setDetail(null);setLoading(true);setError('');
    try{
      const {data,error}=await supabase.rpc('inventory_shortage_trace_v1',{p_case_id:id});
      if(error)throw error;
      setDetail(data as Trace);
    }catch{setError('تعذر تحميل تفاصيل الحالة');}finally{setLoading(false);}
  };
  return <div className="mt-2 space-y-2 text-xs">
    <button type="button" className="btn-secondary !py-1.5" disabled={loading} onClick={()=>{if(cases===null)void loadCases();else {setCases(null);setDetail(null);setSelected('');setError('');}}}>{cases===null?'تفاصيل أصناف العجز':'إخفاء التفاصيل'}</button>
    {loading?<p>جاري التحميل…</p>:null}{error?<p role="alert">{error}</p>:null}
    {cases!==null?<>{!cases.length?<p>لا توجد حالات مسجلة في سجل العجز لهذه الدورة.</p>:<label className="block">اختر الصنف
      <select className={inputClass} value={selected} disabled={loading} onChange={e=>{if(e.target.value)void loadTrace(e.target.value);else{setSelected('');setDetail(null);}}}>
        <option value="">اختر حالة العجز</option>
        {cases.map(x=><option key={x.id} value={x.id}>{x.item_name} · {x.product_code} · عجز {x.shortage_qty} · {traceTime(x.counted_at)}</option>)}
      </select></label>}</>:null}
    {detail?<div className="space-y-2 rounded-xl border border-[var(--dawaa-theme-border)] p-2">
      <p className="font-bold">آخر جرد سابق مسجل</p>
      {detail.previous_count?<div>
        <p>تاريخ الجرد: {traceTime(detail.previous_count.physical_counted_at)}</p>
        <p>منفذ الجرد: {detail.previous_count.physical_counter||'غير موثق'}</p>
        <p>مسجل النتيجة: {detail.previous_count.recorded_by||'غير معروف'} · {traceTime(detail.previous_count.recorded_at)}</p>
        <p>المراجع: {detail.previous_count.reviewed_by||'غير معروف'}</p>
        <p>الرصيد الفعلي السابق: {detail.previous_count.actual_qty??'—'}</p>
        {!detail.previous_count.physical_counted_at?<p>بداية الفترة هي توقيت تسجيل النتيجة لا توقيت الجرد الفعلي.</p>:null}
      </div>:<p>لا يوجد جرد سابق موثق لهذا الكود في الفرع. المعروض سياق آخر 30 يومًا فقط، وليس الفترة منذ آخر جرد.</p>}
      <p className="dawaa-caption">من {traceTime(detail.window_start)} إلى {traceTime(detail.window_end)}</p>
      <p className="font-bold">مسجلو فواتير الصنف في الفترة</p>
      {!detail.sellers.length?<p>لا توجد فواتير بيع محفوظة بتوقيت محدد في البيانات المتاحة.</p>:detail.sellers.map((s,i)=><div className="flex flex-wrap justify-between gap-1" key={s.staff_id||s.seller+'-'+i}><span>{s.seller}</span><span>{s.invoices} فاتورة · {s.gross_recorded_qty} كمية مسجلة قبل المرتجعات</span></div>)}
      <p className="dawaa-caption">الأسماء دليل تعامل مسجل فقط وليست إثبات مسؤولية عن العجز.</p>
      <details><summary className="cursor-pointer font-bold">الفواتير والمرتجعات والتحويلات ({detail.invoice_line_count})</summary>
      {detail.date_only_count>0?<p>{detail.date_only_count} سطر بتاريخ فقط؛ توقيت التعامل داخل الفترة غير مؤكد.</p>:null}
      {detail.invoice_line_count>detail.detail_limit?<p>يعرض أحدث {detail.detail_limit} سطر فقط.</p>:null}
      <div className="max-h-64 overflow-auto">{detail.invoice_lines.map((r,i)=><div key={r.invoice_id+'-'+i} className="border-b border-[var(--dawaa-theme-border)] py-1"><p>{r.invoice_number} · {r.seller} · {traceKind[r.kind]||r.kind} · كمية {r.quantity}</p><p className="dawaa-caption">{r.event_at?traceTime(r.event_at):'تاريخ فقط: '+(r.item_date||'غير معروف')}{r.return_raw!==null?' · مرتجع مسجل '+r.return_raw:''}</p></div>)}</div></details>
      <details><summary className="cursor-pointer font-bold">حركات المخزون المتاحة ({detail.movements.length})</summary><p className="dawaa-caption">التاريخ باليوم فقط. عدم وجود حركة لا يثبت اكتمال المصدر.</p>{detail.movements.map((m,i)=><p key={i}>{m.movement_date} · {m.movement_type} · {m.quantity} · {m.source}</p>)}</details>
    </div>:null}
  </div>;
}

/** «عجز الأرصدة والإكسبير»: the cycle's total per branch, entered by hand by top management. */
export function BranchCycleLossesPanel() {
  const cycles = recentCycleStarts(cairoToday(), 4);
  const oldest = cycles[cycles.length - 1];
  const [cycle, setCycle] = useState(cycles[0]);
  const [rows, setRows] = useState<BranchCycleLoss[]>([]);
  const [preview, setPreview] = useState<ShortagePreview[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    setPreview(null);
    void (async () => {
      try {
        const {data,error}=await supabase.rpc('preview_inventory_cycle_shortages_v1',{p_cycle_start:cycle});
        if(!cancelled && !error) setPreview((data||[]) as ShortagePreview[]);
      } catch { /* Existing manual loss workflow remains available. */ }
    })();
    return ()=>{cancelled=true;};
  },[cycle]);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [saving, setSaving] = useState<LossBranchKey | null>(null);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      setRows(await listBranchCycleLosses(oldest));
    } catch (error) {
      setMessage({ tone: 'error', text: lossErrorMessage(error) });
    }
  }, [oldest]);
  useEffect(() => {
    void load();
  }, [load]);

  const saved = (branch: LossBranchKey) =>
    rows.find((row) => row.cycle_start === cycle && row.branch_key === branch);
  const draftOf = (branch: LossBranchKey): Draft => {
    const own = drafts[`${cycle}|${branch}`];
    if (own) return own;
    const row = saved(branch);
    return {
      shortage: row ? String(row.stock_shortage) : '',
      expired: row ? String(row.expired_value) : '',
      note: row?.note ?? '',
    };
  };
  const edit = (branch: LossBranchKey, patch: Partial<Draft>) =>
    setDrafts((all) => ({ ...all, [`${cycle}|${branch}`]: { ...draftOf(branch), ...patch } }));

  const save = async (branch: LossBranchKey) => {
    const draft = draftOf(branch);
    const shortage = parseAmount(draft.shortage);
    const expired = parseAmount(draft.expired);
    if (shortage == null || expired == null) {
      setMessage({ tone: 'error', text: 'المبلغ لازم يكون رقم، زي 1250 أو 1250.50' });
      return;
    }
    setSaving(branch);
    try {
      await setBranchCycleLoss(cycle, branch, shortage, expired, draft.note);
      setDrafts((all) => {
        const next = { ...all };
        delete next[`${cycle}|${branch}`];
        return next;
      });
      await load();
      setMessage({ tone: 'ok', text: 'اتحفظ' });
    } catch (error) {
      setMessage({ tone: 'error', text: lossErrorMessage(error) });
    } finally {
      setSaving(null);
    }
  };

  return (
    <section className="dawaa-card dawaa-surface rounded-3xl border border-[var(--dawaa-theme-border)] p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-base font-black text-[var(--dawaa-theme-heading)]">
          <PackageX size={18} /> عجز الأرصدة والإكسبير
        </h2>
        <select
          value={cycle}
          onChange={(event) => setCycle(event.target.value)}
          className="rounded-xl border border-[var(--dawaa-theme-border)] bg-[var(--dawaa-theme-input)] px-3 py-2 text-sm font-bold"
          aria-label="دورة العجز"
        >
          {cycles.map((start, index) => (
            <option key={start} value={start}>
              {cycleName(start)}
              {index === 0 ? ' (الحالية)' : ''}
            </option>
          ))}
        </select>
      </div>
      <p className="dawaa-theme-muted mt-1 text-xs font-bold leading-6">
        القيمة الإجمالية للفرع في الدورة، بتتدخل يدوي بعد الجرد. دي اللي بتتخصم من محفظة الخصومات (الحافز
        الشهري + تارجت المبيعات + حافز اللستة)، ومش من المرتب الأساسي.
      </p>
      <div className="mt-3 grid gap-3 md:grid-cols-2">
        {LOSS_BRANCHES.map(({ key, label }) => {
          const draft = draftOf(key);
          const row = saved(key);
          const imported = preview?.find(p=>p.branch_key===key);
          return (
            <div key={key} className="rounded-2xl border border-[var(--dawaa-theme-border)] p-3">
              <p className="text-sm font-black">{label}</p>
              <div className="mt-2 rounded-xl border border-[var(--dawaa-theme-border)] p-2 text-xs">
                <p className="font-bold">عجز الجرد الحقيقي · معاينة فقط</p>
                {imported ? <><p>المعتمد في سجل الجرد: {money(Number(imported.confirmed_value))} · {imported.confirmed_cases} حالة</p><p>بانتظار مراجعة العجز: {imported.pending_cases} حالة</p></> : <p>سجل الجرد غير متاح حتى الآن</p>}
                <p className="dawaa-caption">لا يشمل اختلاف الصلاحيات، ولا يضاف تلقائيًا للمبلغ اليدوي أو المرتبات.</p>
                <InventoryShortageTrace key={cycle+'-'+key} cycle={cycle} branch={key} />
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <label className="text-xs font-bold">
                  عجز الأرصدة (ج)
                  <input
                    inputMode="decimal"
                    value={draft.shortage}
                    onChange={(event) => edit(key, { shortage: event.target.value })}
                    className={inputClass}
                  />
                </label>
                <label className="text-xs font-bold">
                  أصناف منتهية (ج)
                  <input
                    inputMode="decimal"
                    value={draft.expired}
                    onChange={(event) => edit(key, { expired: event.target.value })}
                    className={inputClass}
                  />
                </label>
              </div>
              <input
                value={draft.note}
                onChange={(event) => edit(key, { note: event.target.value })}
                placeholder="ملاحظة (اختياري): الجرد بتاريخ كام، أصناف إيه"
                className={`${inputClass} !text-xs`}
              />
              <div className="mt-2 flex items-center justify-between gap-2">
                <span className="dawaa-caption text-[11px] font-bold">
                  {row
                    ? `المتسجل: ${money(row.stock_shortage + row.expired_value)}${row.entered_by_name ? ` · ${row.entered_by_name}` : ''}`
                    : 'لسه ما اتدخلش'}
                </span>
                <button
                  type="button"
                  className="btn-primary !py-1.5 text-xs"
                  disabled={saving === key}
                  onClick={() => void save(key)}
                >
                  {saving === key ? 'بيتحفظ…' : 'حفظ'}
                </button>
              </div>
            </div>
          );
        })}
      </div>
      {message ? (
        <p
          className={`mt-2 text-xs font-bold ${message.tone === 'ok' ? 'text-[var(--dawaa-status-success-text)]' : 'text-[var(--dawaa-status-danger-text)]'}`}
        >
          {message.text}
        </p>
      ) : null}
    </section>
  );
}
