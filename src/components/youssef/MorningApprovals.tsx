import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { cairoToday } from '@/lib/youssefConversation';
import { sectionNames, type FullReview } from '@/lib/youssefFullReview';
import {
  date, findingKey, items as itemsText, label, number as n, other, outcome, short, stockProposals, stockSummary,
  tooOld, validLine, type Proposal,
} from '@/lib/youssefMorning';
import {
  loadMorning, markMorning, undoMorning, type MorningChoice, type MorningData,
} from '@/lib/youssefWorkspaceStore';
import {DecisionMemory, DecisionPlan, type Track} from './DecisionMemory';
import {trackWeek} from '@/lib/youssefWorkspaceStore';
import { button } from './ReplyTools';

const panel='dawaa-card space-y-3 rounded-2xl p-3 text-sm';
const caption='dawaa-caption text-xs leading-5';
const active=button+' yw-btn--on';
const input='dawaa-input max-w-full rounded-xl px-2 py-2 text-sm';
type Action=MorningChoice['decision'];
type Save=(key:string,action:Action,title:string,details:string,lines:{code:string;qty:number|null}[])=>void;
function StockCard({p,save,busy,stale}:{p:Proposal;save:Save;busy:boolean;stale:boolean}) {
  const [off,setOff]=useState<string[]>([]);
  const [qty,setQty]=useState<Record<string,string>>({});
  const [note,setNote]=useState('');
  const [open,setOpen]=useState(false);
  const selected=p.lines.filter(l=>!off.includes(l.code)).map(l=>({
    ...l,qty:l.qty===null?null:Number(qty[l.code]??l.qty),
  }));
  const invalid=!selected.length||!selected.every(validLine);
  const move=p.group==='move';
  const title=label(p,selected.length || p.lines.length);
  return (
    <article className={panel}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong className="dawaa-title">{title}</strong>
        <button type="button" className={button} onClick={()=>setOpen(!open)} aria-expanded={open}>
          {open?'إخفاء التفاصيل':'الأصناف والسبب'}
        </button>
      </div>
      <p className={caption}>{move
        ? 'الحد الأقصى يحافظ على مبيعات ٣٠ يوم للفرع التاني. راجع الرصيد والصلاحية على الرف.'
        : 'مفيش فائض مؤكّد للتحويل. راجع التوفر والسعر فقط. مفيش طلب شراء.'}</p>
      {p.total>p.lines.length&&<p>ظاهر أول ٢٠ من {n(p.total)}. الباقي هيظهر بعد المراجعة.</p>}
      {open&&<>
        <ul className="space-y-2">
          {p.lines.map(l=>{
            const r=l.row;
            const checked=!off.includes(l.code);
            const value=qty[l.code]??String(l.qty??'');
            const bad=checked&&move&&!validLine({...l,qty:Number(value)});
            return <li key={l.code} className="space-y-1 rounded-xl border p-3">
              <label className="flex items-start gap-2">
                <input className="mt-1 h-5 w-5 shrink-0" type="checkbox" disabled={busy} checked={checked}
                  onChange={()=>setOff(s=>checked?[...s,l.code]:s.filter(c=>c!==l.code))}/>
                <span className="min-w-0 break-words"><strong><bdi>{r.name}</bdi></strong> · كود <bdi>{r.code}</bdi></span>
              </label>
              <p>{short(r.branch)} · الرصيد {n(r.branch_qty)} · باع {n(r.qty)} في {n(r.days)} أيام بيع · آخر بيع {date(r.last_sale)}</p>
              <p>{other(r.branch)} · الرصيد {n(r.other_qty)} · باع {n(r.other_sold)} خلال ٣٠ يوم</p>
              {move?<div className="flex flex-wrap items-center gap-2">
                <label>كمية التحويل <input className={input+' w-20 text-center'} type="number" min={1} max={r.cap}
                  step={1} value={value} aria-invalid={bad} disabled={!checked||busy||stale}
                  onChange={e=>setQty({...qty,[l.code]:e.target.value})}/></label>
                <span className={caption}>الحد {n(r.cap)}
                  {checked&&!bad&&' · هيتبقى في '+other(r.branch)+' '+n(r.other_qty-Number(value))}</span>
                {bad&&<span role="alert">اكتب عدد صحيح من ١ لحد {n(r.cap)}.</span>}
              </div>:<p className={caption}>{r.other_qty<=0?'الرصيد غير متوفر في الفرعين.':'مفيش وحدة كاملة مؤكدة فوق احتياج الفرع التاني.'}</p>}
            </li>;
          })}
        </ul>
        <label className="block">ملاحظتي الخاصة
          <textarea className={input+' block w-full'} disabled={busy} rows={2} value={note}
            maxLength={800} onChange={e=>setNote(e.target.value)}/>
        </label>
        <p className={caption}>محدّد {n(selected.length)} من {n(p.lines.length)}. أي صنف تشيل علامته هيفضل في القائمة.</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={active} disabled={busy||invalid||stale}
            onClick={()=>save(p.key,'mine',title,note,selected)}>احفظ قراري عندي</button>
          <button type="button" className={button} disabled={busy||invalid||stale}
            onClick={()=>save(p.key,'skip',title,note,selected)}>أجّل المحدد أسبوع</button>
        </div>
      </>}
    </article>
  );
}

function History({data,busy,undo}:{data:MorningData;busy:boolean;undo:(id:string)=>void}) {
  return <details className={panel}>
    <summary className="cursor-pointer py-1 font-bold">قراراتي والمؤجّل ({n(data.history.length)})</summary>
    <p className={caption}>آخر ١٠٠ قرار نشط. المحفوظ بيختفي من الاقتراحات ١٤ يوم وبيفضل في «نتائج قراراتي». التأجيل أسبوع. بنقارن الرصيد مع ملف يوم أحدث، وده لوحده ما يثبتش سبب الزيادة.</p>
    {data.history.length===0&&<p>مفيش قرارات نشطة لسه.</p>}
    {data.history.map(d=><details key={d.id} className="space-y-2 rounded-xl border p-2">
      <summary className="cursor-pointer break-words">{d.decision==='skip'?'مؤجّل':'محفوظ'} · {d.title}</summary>
      <p className={caption}>حتى {new Date(d.expires_at).toLocaleDateString('ar-EG',{timeZone:'Africa/Cairo'})}
        {d.stock_day&&' · ملف القرار '+date(d.stock_day)}</p>
      {d.details&&<p className="whitespace-pre-line break-words">{d.details}</p>}
      {d.lines.map(l=><div key={l.code} className="rounded-lg border p-2">
        <bdi>{l.name}</bdi> · <bdi>{l.code.split('|')[1]}</bdi>
        <p className={caption}>وقت المراجعة · الرصيد {n(l.baseline)} · المبيعات {n(l.sales)} · الفرع التاني عنده {n(l.other_qty)} وباع {n(l.other_sold)}</p>
        {d.decision==='mine'&&<strong>{outcome(l)}</strong>}
      </div>)}
      <button type="button" className={button} disabled={busy} onClick={()=>undo(d.id)}>تراجع وأعد المراجعة</button>
    </details>)}
  </details>;
}

export default function MorningApprovals({review,close,initial,allowCodes=false}:{
  initial?:{branch:string|null;history:boolean};allowCodes?:boolean;
  review:(signal:AbortSignal)=>Promise<FullReview>; close:()=>void;
}) {
  const [data,setData]=useState<MorningData|null>(null);
  const [full,setFull]=useState<FullReview|'failed'|null>(null);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [busy,setBusy]=useState(false);
  const [branch,setBranch]=useState(initial?.branch??'');
  const [archive,showArchive]=useState(!!initial?.history);
  const [generation,reload]=useState(0);
  const current=useRef(0);
  const locked=useRef(false);
  const read=useRef(review);
  read.current=review;
  useEffect(()=>{
    const id=++current.current;
    const stop=new AbortController();
    setError('');setData(null);setFull(null);
    if(archive)return;
    void loadMorning().then(r=>{if(id===current.current)setData(r)})
      .catch(()=>{if(id===current.current)setError('تعذّرت قراءة النواقص والقرارات. حدّث القائمة.')});
    void read.current(stop.signal).then(r=>{if(id===current.current)setFull(r)})
      .catch(()=>{if(id===current.current)setFull('failed')});
    return ()=>{current.current++;stop.abort()};
  },[generation,archive]);

  async function update(call:()=>Promise<unknown>,message:string) {
    if(locked.current||!data)return;
    locked.current=true;setBusy(true);setError('');setNotice('');
    const id=current.current;
    try {
      await call();
      if(id!==current.current)return;
      setNotice(message);
      try {
        const next=await loadMorning();
        if(id===current.current)setData(next);
      } catch {
        if(id===current.current){setData(null);setError('اتسجل القرار، لكن تعذّر عرض التحديث. حدّث القائمة.');}
      }
    } catch(e){
      if(id===current.current)setError(e instanceof Error?e.message:'اتأكد من السجل قبل المحاولة تاني.');
    } finally {
      locked.current=false;
      if(id===current.current)setBusy(false);
    }
  }
  const save:Save=(key,action,title,details,lines)=>void update(
    ()=>markMorning(key,action,title.slice(0,300),details.slice(0,1800),data?.upload_id??null,lines),
    (action==='mine'?'اتحفظ عندك بس · ':'اتأجّل أسبوع · ')+title);
  const track:Track=(plan,metric,title,details)=>void update(
    ()=>trackWeek(plan,metric,title,details),'اتحفظ قرارك. هتلاقي القياس في «نتائج قراراتي».');
  const plans=full&&full!=='failed'?(full.plans??[]).filter(p=>!branch||p.branch===branch):[];
  const cards=data?stockProposals(data).filter(c=>!branch||c.branch===branch):[];
  const stats=data?stockSummary(data.rows.filter(r=>!branch||r.branch===branch)):null;
  const stale=tooOld(data?.stock_day??null,cairoToday());
  const sections=full&&full!=='failed'?full.sections:[];
  const findings=full&&full!=='failed'?full.findings:[];
  const hidden=new Set(data?.hidden.map(h=>h.key));
  const selected=findings.filter(f=>!branch||!f.branch||branch===f.branch);
  return <section className="space-y-3" aria-label="اعتماد الصبح">
    <div className={panel}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong className="dawaa-title text-base">{archive?'ذاكرة يوسف الإدارية':'اعتماد الصبح'}</strong>
        <div className="flex gap-2">
          <button type="button" className={button} disabled={busy} onClick={()=>{setNotice('');setError('');reload(x=>x+1)}}>تحديث</button>
          <button type="button" className={button} onClick={close}>رجوع ليوسف</button>
        </div>
      </div>
      <p>المراجعة والقرارات ليك بس. مفيش إرسال لموظف أو تنفيذ تحويل أو شراء.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={archive?active:button} aria-pressed={archive} disabled={busy}
          onClick={()=>{setNotice('');showArchive(!archive)}}>{archive?'ارجع للاقتراحات':'نتائج قراراتي'}</button>
        {['','فرع شكري','فرع الشامي'].map(b=><button key={b} type="button" className={branch===b?active:button}
          aria-pressed={b===branch} onClick={()=>setBranch(b)}>{b||'الفرعين'}</button>)}
      </div>
      {!archive&&data?.stock_day&&stats&&<>
        <strong className="block">للمراجعة · {n(stats.total)} حالة نقص في {itemsText(stats.distinct)}</strong>
        <div className="grid grid-cols-2 gap-2 text-center">
          <span className="rounded-xl border p-2">تحويل مقترح · {n(stats.move)}</span>
          <span className="rounded-xl border p-2">مراجعة شراء · {n(stats.buy)}</span>
        </div>
        <p className={caption}>ملف الرصيد {date(data.stock_day)} · آخر بيع مسجّل لكل فرع
          {['فرع شكري','فرع الشامي'].map(b=><span key={b}> · {short(b)} {data.sales_to[b]?date(data.sales_to[b]):'غير متاح'}</span>)}</p>
        {stale&&<p role="alert">تاريخ الرصيد قديم أو غير صالح. ارفع ملف حديث قبل حفظ اقتراحات المخزون.</p>}
        {['فرع شكري','فرع الشامي'].some(b=>!data.sales_to[b]||data.sales_to[b]<(data.stock_day??''))&&
           <p role="alert">بيانات البيع لسه مش واصلة لتاريخ الرصيد في أحد الفرعين. راجع الرفع قبل الاعتماد.</p>}
        <details className={caption}><summary className="cursor-pointer">يوسف حسبها إزاي؟</summary>
          <p>أصناف باعت في ٥ أيام أو أكتر خلال ٣٠ يوم حتى تاريخ الرصيد، ومفيش رصيد موجب لها في الرئيسي ومخزن الدكتور. بنستبعد الملغي واللي ظهر له توريد من يوم الملف أو بيع بعده. كل فرع بيتحسب لوحده. الحد هو أصغر كمية بين احتياج شهر والفائض الصحيح عند الفرع التاني.</p>
          {data.made_at&&<p>آخر حساب {new Date(data.made_at).toLocaleString('ar-EG',{timeZone:'Africa/Cairo'})} بتوقيت القاهرة. النتائج بتتجدد خلال نص ساعة أو مع ملف أحدث.</p>}
        </details>
      </>}
      {!archive&&data&&!data.stock_day&&<p role="alert">مفيش ملف رصيد جاهز لحساب النواقص.</p>}
      {!archive&&!data&&!error&&<p role="status">بحسب النواقص…</p>}
    </div>
    {archive?<DecisionMemory key={branch+'|'+generation} branch={branch} allowCodes={allowCodes}/>:<>
    {busy&&<p role="status">بحفظ قرارك…</p>}
    {notice&&<p className={panel} role="status">{notice}</p>}
    {error&&<p className="dawaa-alert dawaa-alert--danger p-3" role="alert">{error}</p>}
    {data&&<History data={data} busy={busy} undo={id=>void update(()=>undoMorning(id),'تم التراجع عن القرار.')}/>}
    {plans.length>0&&<div className="space-y-2">
      <strong className="dawaa-title">إيه اللي اتغيّر ونبدأ بإيه؟</strong>
      {plans.map(p=><DecisionPlan key={p.branch+p.day} plan={p} data={data} busy={busy} save={track}
        history={()=>{setBranch(p.branch);showArchive(true)}} allowCodes={allowCodes}/>)}
    </div>}
    {full&&full!=='failed'&&plans.length<(branch?1:2)&&<p className={caption}>أي فرع ناقصه بيانات الأسبوعين أو تأكيد الرفع هيتأجل تحليله. راجع قسم المبيعات.</p>}
    {cards.map(p=><StockCard p={p} key={p.key+data?.upload_id+JSON.stringify(p.lines.map(l=>[l.code,l.qty]))}
      save={save} busy={busy} stale={stale}/>)}
    <div className={panel}>
      <strong className="dawaa-title">تفاصيل مراجعة الأقسام</strong>
      <p className={caption}>الحفظ هنا للتذكّر فقط. للقياس التلقائي اختار مؤشر من اقتراح الفرع فوق أو احفظ أصناف النواقص.</p>
      <p className={caption}>ملخص الأقسام للفرعين. اختيار الفرع بيصفّي الملاحظات، وبيفضل ظاهر أي بند مشترك.</p>
      {!full&&<p>براجع الأقسام…</p>}
      {full==='failed'&&<p role="alert">تعذّر تحميل مراجعة الأقسام. ده مش معناه إنها سليمة. اضغط تحديث.</p>}
      {sections.map(s=>{
        const all=selected.filter(f=>f.section===s.section);
        const rows=all.filter(f=>!hidden.has(findingKey(f)));
        return <details className="space-y-2 rounded-xl border p-3" key={s.section}>
          <summary className="cursor-pointer font-bold">{sectionNames[s.section]} · {s.state==='missing'?'بيانات ناقصة':s.state==='ok'?'مفيش تنبيه':n(rows.length)+' للمراجعة'}</summary>
          <p className={caption}>{s.text}</p>
          {all.length>rows.length&&<p className={caption}>فيه بنود محفوظة أو مؤجّلة في سجلّك.</p>}
          {rows.map((f,i)=><div key={i} className="space-y-1 border-t pt-2">
            <strong>{f.title}</strong><p className="whitespace-pre-line break-words">{f.detail}</p>
            {f.todo&&<p>المقترح · {f.todo}</p>}
            <div className="flex flex-wrap gap-2">
              {f.href&&<Link to={f.href} className={button}>افتح التقرير</Link>}
              {data&&(['mine','skip'] as const).map(a=><button type="button" key={a} className={button} disabled={busy}
                onClick={()=>save(findingKey(f),a,f.title,[f.detail,f.todo].filter(Boolean).join('\n'),[])}>
                {a==='mine'?'احفظ كملاحظة':'أجّل أسبوع'}</button>)}
            </div>
          </div>)}
        </details>;
      })}
    </div>
    </>}
  </section>;
}
