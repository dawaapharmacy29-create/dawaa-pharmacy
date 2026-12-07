import {useEffect,useState} from 'react';
import {Link} from 'react-router-dom';
import {AlertTriangle,RefreshCw} from 'lucide-react';
import {supabase} from '@/supabaseClient';
type Current={branch:string;overdue_lines:number;overdue_cost:number;month_lines:number;month_cost:number};
type History=Current&{snapshot_day:string;expiry_store_cost:number;expiry_store_lines:number;unpriced_lines:number};
type Store={snapshot_day:string;branch:string;store:string;store_kind:string;overdue_lines:number;overdue_cost:number;month_lines:number;month_cost:number;expiry_store_lines:number;expiry_store_cost:number;unpriced_lines:number};
type Data={complete:true;day:string|null;today:string;month:string;stale:boolean;current:Current[];first_day:string|null;last_day:string|null;days:number;history:History[];stores:Store[]};
const num=(x:number)=>Number(x).toLocaleString('ar-EG',{maximumFractionDigits:2});
const money=(x:number)=>num(x)+' ج';
export default function InventoryExpiryHistory({dashboard=false,branch=''}:{dashboard?:boolean;branch?:string}){
 const [month,setMonth]=useState(''),[rev,setRev]=useState(0),[state,setState]=useState<{key:string;data?:Data;error?:string}>();
 const key=JSON.stringify([branch,month,rev]),current=state?.key===key?state:undefined,d=current?.data;
 useEffect(()=>{let active=true;void(async()=>{try{const {data,error}=await supabase.rpc('list_inventory_expiry_history_v1',{p_month:month?month+'-01':null,p_branch:branch||null});if(error)throw new Error(error.message);if(data?.complete!==true||!Array.isArray(data.current)||!Array.isArray(data.history)||!Array.isArray(data.stores))throw new Error('بيانات الإكسبير غير مكتملة');if(active)setState({key,data:data as Data});}catch(e){if(active)setState({key,error:e instanceof Error?e.message:String(e)});}})();return()=>{active=false;};},[key,month,branch]);
 if(!current)return dashboard?null:<p className="text-xs p-2">جاري قراءة تاريخ الإكسبير…</p>;
 if(current.error||!d)return <div className="rounded-xl border p-3 text-xs">تعذر التحقق من تاريخ وتنبيه الإكسبير <button type="button" className="btn-secondary" onClick={()=>setRev(v=>v+1)}><RefreshCw size={14}/> إعادة المحاولة</button></div>;
 const actionable=d.current.reduce((s,r)=>s+r.overdue_lines+r.month_lines,0);
 if(dashboard&&!d.stale&&d.day&&d.current.length===2&&actionable===0)return null;
 return <section className="rounded-xl border border-[var(--dawaa-theme-border)] p-3 space-y-2" dir="rtl">
  <div className="flex flex-wrap justify-between items-center gap-2"><div className="flex gap-2 items-center"><AlertTriangle size={18}/><b>{dashboard?'تنبيه الإكسبير الشهري':'تاريخ الإكسبير الشهري حسب الرصيد'}</b></div>{dashboard?<Link className="btn-secondary text-xs" to="/inventory-stock">فتح رصيد المخازن ومركز الإكسبير</Link>:<label className="text-xs">الشهر <input type="month" className="input-field !w-auto" max={d.today.slice(0,7)} value={month||d.month.slice(0,7)} onChange={e=>{if(e.target.value)setMonth(e.target.value);}}/></label>}</div>
  <p className="text-xs opacity-80">آخر رصيد تفصيلي: {d.day||'غير متاح'} · {d.stale?'الرصيد يحتاج تحديثًا؛ الأرقام ليست تأكيدًا حاليًا.':'حسب آخر ملف معتمد.'}</p>
  <div className="grid gap-2 sm:grid-cols-2">{d.current.map(r=><div key={r.branch} className="rounded-lg border p-2 text-xs"><b>{r.branch}</b><div>منتهي خارج مخزن الإكسبير: {num(r.overdue_lines)} سطر · {money(r.overdue_cost)}</div><div>ينتهي هذا الشهر خارج المخزن المخصص: {num(r.month_lines)} سطر · {money(r.month_cost)}</div></div>)}</div>
  {!dashboard&&<><p className="text-xs">الأيام المحفوظة بالشهر: {num(d.days)} · أول رصيد متاح {d.first_day||'—'} · آخر رصيد {d.last_day||'—'}. لا يمثل أول ملف متاح رصيد أول الشهر إذا لم يُرفع في أول يوم. تغير الرصيد لا يثبت نقلًا أو إرجاعًا أو استردادًا ماليًا.</p>
  <div className="overflow-x-auto"><table className="w-full text-xs"><thead><tr>{['التاريخ','الفرع','منتهي خارج المخزن','ينتهي بالشهر خارج المخزن','كل رصيد مخزن الإكسبير','سطور بلا تكلفة'].map(h=><th key={h} className="p-2 text-right">{h}</th>)}</tr></thead><tbody>{d.history.map(r=><tr key={r.snapshot_day+'|'+r.branch} className="border-t"><td className="p-2">{r.snapshot_day}</td><td className="p-2">{r.branch}</td><td className="p-2">{money(r.overdue_cost)} · {num(r.overdue_lines)} سطر</td><td className="p-2">{money(r.month_cost)} · {num(r.month_lines)} سطر</td><td className="p-2">{money(r.expiry_store_cost)}</td><td className="p-2">{num(r.unpriced_lines)}</td></tr>)}</tbody></table></div>
  <details><summary className="cursor-pointer text-xs font-bold">تفاصيل الأماكن لكل يوم ({d.stores.length})</summary>{d.stores.map(r=><div key={r.snapshot_day+'|'+r.branch+'|'+r.store} className="border-t py-2 text-xs">{r.snapshot_day} · {r.branch} · {r.store} · {r.store_kind==='expiry'?'كل رصيد الإكسبير '+money(r.expiry_store_cost):'منتهي '+money(r.overdue_cost)+' · شهر حالي '+money(r.month_cost)}</div>)}</details></>}
 </section>;
}
