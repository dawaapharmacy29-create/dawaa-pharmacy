// Native B-Connect "الجرد الدورى المخازن" export, observed 2026-12-02.
// Row 1 title, row 2 header, rows after it detail. Branch is NOT present.
export const NATIVE_COUNT_HEADERS=['كود','إسم الصنف','الشركة','مستند','الحالة','كمية قبل','كمية بعد','الفرق','الوحدة','ت.صلاحية قبل','ت.صلاحية بعد','سعر بيع','تكلفة','الوقت','المستخدم'];
export type NativeCountRow={code:string;name:string;company:string;document:string;status:string;before:number;after:number;difference:number;unit:string;expiry_before:string|null;expiry_after:string|null;sale_price:number;cost:number;recorded_local:string;user_name:string};
const clean=(v:unknown)=>String(v??'').trim().replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-0x660));
const number=(v:unknown)=>{const s=clean(v);return /^-?\d+(?:\.\d+)?$/.test(s)&&Number.isFinite(Number(s))?Number(s):null;};
const dateSerial=(v:unknown,withTime=false):string|null=>{
  const n=number(v);
  if(n===null||n<61||n>100000)return null;
  const dt=new Date(Date.UTC(1899,11,30)+Math.round(n*86400000/1000)*1000);
  return dt.toISOString().slice(0,withTime?19:10);
};
export function parseNativeCountMatrix(matrix:unknown[][]){
  const errors:string[]=[], rows:NativeCountRow[]=[];
  const h=matrix.findIndex(r=>NATIVE_COUNT_HEADERS.every((x,i)=>clean(r[i])===x));
  if(h<0)return {rows,errors:['لم يتم العثور على أعمدة مستند الجرد الأصلية من B-Connect']};
  const seen=new Set<string>();
  for(let i=h+1;i<matrix.length;i++){
    const r=matrix[i];if(!r.some(v=>clean(v)))continue;
    const before=number(r[5]),after=number(r[6]),difference=number(r[7]),sale_price=number(r[11]),cost=number(r[12]);
    const expiry_before=dateSerial(r[9]),expiry_after=dateSerial(r[10]),recorded_local=dateSerial(r[13],true);
    const code=clean(r[0]),name=clean(r[1]),document=clean(r[3]),status=clean(r[4]),unit=clean(r[8]),user_name=clean(r[14]);
    if(!code||!name||!document||status!=='مغلق'||!unit||!user_name||!recorded_local||before===null||after===null||difference===null||sale_price===null||cost===null||before<0||after<0||sale_price<0||cost<0||Math.abs(after-before-difference)>1e-6||(clean(r[9])!==''&&!expiry_before)||(clean(r[10])!==''&&!expiry_after)){
      errors.push('سطر '+(i+1)+': مستند غير مغلق أو بيانات كمية/تاريخ/مستخدم غير مكتملة');continue;
    }
    const row={code,name,company:clean(r[2]),document,status,before,after,difference,unit,expiry_before,expiry_after,sale_price,cost,recorded_local,user_name};
    const key=JSON.stringify(row);
    if(seen.has(key)){errors.push('سطر '+(i+1)+': سطر مكرر يحتاج مراجعة');continue;}
    seen.add(key);rows.push(row);
  }
  if(!rows.length)errors.push('لا توجد نتائج جرد صالحة');
  return {rows,errors};
}
const round=(v:number)=>Math.round(v*1e6)/1e6;
export function summarizeNativeCount(rows:NativeCountRow[]){
  const groups=new Map<string,NativeCountRow[]>();
  for(const r of rows){const key=JSON.stringify([r.document,r.code]);const g=groups.get(key)||[];g.push(r);groups.set(key,g);}
  return [...groups.values()].map(g=>{
    const first=g[0],before=round(g.reduce((a,r)=>a+r.before,0)),after=round(g.reduce((a,r)=>a+r.after,0));
    const conflict=new Set(g.map(r=>r.unit)).size!==1||new Set(g.map(r=>r.recorded_local)).size!==1||new Set(g.map(r=>r.user_name)).size!==1;
    const batches=(side:'before'|'after')=>{const map=new Map<string,number>();for(const r of g){const date=(side==='before'?r.expiry_before:r.expiry_after)||'';map.set(date,round((map.get(date)||0)+r[side]));}return map;};
    const b=batches('before'),a=batches('after');
    const expiryMismatch=[...new Set([...b.keys(),...a.keys()])].some(k=>(b.get(k)||0)!==(a.get(k)||0));
    const shortage=conflict?null:Math.max(0,round(before-after));
    const cost=new Set(g.map(r=>r.cost)).size===1?first.cost:null;
    const sale=new Set(g.map(r=>r.sale_price)).size===1?first.sale_price:null;
    return {document:first.document,code:first.code,name:first.name,unit:first.unit,before,after,shortage,conflict,expiryMismatch,
      status:conflict?'needs_review':before>after?'shortage':after>before?'surplus':expiryMismatch?'expiry_only':'matched',
      costValue:shortage===null||cost===null?null:round(shortage*cost),saleValue:shortage===null||sale===null?null:round(shortage*sale)};
  });
}
export async function readNativeCount(file:File){
  if(file.size>10*1024*1024)throw Error('الملف أكبر من 10 ميجا');
  const XLSX=await import('xlsx');const bytes=await file.arrayBuffer();
  const wb=XLSX.read(bytes,{type:'array',cellDates:false});
  if(wb.SheetNames.length!==1||wb.Workbook?.WBProps?.date1904)throw Error('صيغة المستند أو نظام التاريخ غير مدعوم');
  const matrix=XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[0]],{header:1,defval:'',raw:true});
  if(matrix.length>10002)throw Error('عدد السطور أكبر من الحد المسموح');
  const p=parseNativeCountMatrix(matrix);
  const sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(b=>b.toString(16).padStart(2,'0')).join('');
  return {...p,summary:summarizeNativeCount(p.rows),sha,fileName:file.name};
}
