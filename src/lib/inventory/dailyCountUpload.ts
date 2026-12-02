// Conservative draft adapter: explicitly named physical-quantity column, exact assigned code.
// No filename or generic "quantity" is treated as proof of a count. Validate real export before release.
export type CountUploadRow={code:string;unit:string;expiry:string|null;qty:number};
export type CountUploadPreview={rows:CountUploadRow[];missing:string[];errors:string[]};
const clean=(v:unknown)=>String(v??'').trim().replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-0x660)).replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)-0x6f0));
const header=(v:unknown)=>clean(v).toLowerCase().replace(/[_\s]+/g,' ');
const aliases={
  code:['كود الصنف','الكود','product code','item code','code'],
  qty:['الكمية الفعلية','الفعلي','الجرد الفعلي','actual qty','actual quantity','counted qty'],
  expiry:['تاريخ الصلاحية','الصلاحية','expiry date','expiry'],
  unit:['الوحدة','وحدة الصنف','unit','unit name'],
};
function expiryMonth(v:unknown):string|null {
  if(v instanceof Date && Number.isFinite(v.getTime())) return v.toISOString().slice(0,7);
  const s=clean(v);
  if(!s)return null;
  const iso=s.match(/^(\d{4})-(\d{1,2})(?:-\d{2})?$/);
  const month=s.match(/^(\d{1,2})[/-](\d{4})$/);
  const date=s.match(/^\d{1,2}[/-](\d{1,2})[/-](\d{4})$/);
  const y=iso?.[1]||month?.[2]||date?.[2],m=Number(iso?.[2]||month?.[1]||date?.[1]);
  return y&&m>=1&&m<=12?y+'-'+String(m).padStart(2,'0'):null;
}
export function previewCountRows(raw:Record<string,unknown>[],assignedCodes:string[]):CountUploadPreview {
  const assigned=new Set(assignedCodes),errors:string[]=[],rows:CountUploadRow[]=[];
  const headers=Object.keys(raw[0]||{});
  const key=(k:keyof typeof aliases)=>{
    const matches=headers.filter(h=>aliases[k].includes(header(h)));
    if(matches.length!==1)errors.push('عمود '+aliases[k][0]+' غير موجود أو مكرر');
    return matches[0];
  };
  const codeKey=key('code'),qtyKey=key('qty'),expiryKey=key('expiry'),unitKey=key('unit');
  if(errors.length)return {rows,missing:[...assigned],errors};
  const seen=new Set<string>(),units=new Map<string,string>();
  raw.forEach((r,i)=>{
    if(Object.values(r).every(v=>!clean(v)))return;
    const code=clean(r[codeKey]),unit=clean(r[unitKey]),qtyText=clean(r[qtyKey]).replace('٫','.');
    const qty=Number(qtyText),expiry=expiryMonth(r[expiryKey]);
    const fail=(msg:string)=>errors.push('سطر '+(i+2)+': '+msg);
    if(!assigned.has(code)){fail('الكود غير مسند في هذا الجزء: '+code);return;}
    if(!unit||!/^\d+(\.\d{1,6})?$/.test(qtyText)||!Number.isFinite(qty)||qty<0||qty>1e8){fail('الكمية الفعلية أو الوحدة غير صالحة');return;}
    if((qty>0||clean(r[expiryKey]))&&!expiry){fail('تاريخ الصلاحية غير صالح أو ناقص');return;}
    if(units.has(code)&&units.get(code)!==unit){fail('وحدات مختلفة لنفس الكود');return;}
    const id=JSON.stringify([code,expiry]);
    if(seen.has(id)){fail('تكرار الكود ونفس الصلاحية؛ راجع المصدر ولا تجمع تلقائيًا');return;}
    units.set(code,unit);seen.add(id);rows.push({code,unit,expiry,qty});
  });
  const found=new Set(rows.map(r=>r.code));
  return {rows,missing:[...assigned].filter(c=>!found.has(c)),errors};
}
export async function readCountUpload(file:File,codes:string[]){
  if(file.size>5*1024*1024)throw new Error('الملف أكبر من 5 ميجا');
  const XLSX=await import('xlsx');
  const bytes=await file.arrayBuffer();
  const wb=XLSX.read(bytes,{type:'array',cellDates:true});
  if(wb.SheetNames.length!==1)throw new Error('الملف لازم يحتوي على ورقة نتائج واحدة فقط');
  const raw=XLSX.utils.sheet_to_json<Record<string,unknown>>(wb.Sheets[wb.SheetNames[0]],{defval:''});
  if(raw.length>1000)throw new Error('عدد الصفوف أكبر من الحد المسموح');
  const sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(b=>b.toString(16).padStart(2,'0')).join('');
  return {...previewCountRows(raw,codes),sha,fileName:file.name};
}
