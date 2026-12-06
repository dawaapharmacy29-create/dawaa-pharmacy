// Exact four-field CRLF format from the user's successful e-Plus 13.0.92 trial.
// The last three tokens deliberately are not quantities or dates; new balance remains blank.
// Do not change these tokens without testing on an unsaved B-Connect document.
export function buildBConnectList(codes:readonly string[]): string {
  if(!codes.length || codes.length>250) throw new Error('قائمة الأصناف غير صالحة');
  const seen=new Set<string>();
  return codes.map(code=>{
    if(!/^[\x21-\x7e]+$/.test(code)||/[,"]/.test(code)||seen.has(code)) throw new Error('كود غير صالح أو مكرر: '+code);
    seen.add(code);
    return code+',TESTINVALIDQTY,TESTINVALIDDATE,TESTINVALIDFIELD';
  }).join('\r\n')+'\r\n';
}
export function downloadBConnectList(codes:readonly string[],filename:string){
  const data=buildBConnectList(codes);
  const url=URL.createObjectURL(new Blob([data],{type:'text/plain;charset=us-ascii'}));
  const link=document.createElement('a');link.href=url;link.download=filename.replace(/[\\/:*?"<>|]/g,'-')+'.txt';
  document.body.appendChild(link);link.click();link.remove();
  window.setTimeout(()=>URL.revokeObjectURL(url),1000);
}

// Separate TXT per assistant; never combine different people's assignments into one count file.
export async function downloadBConnectBatch(groups:readonly {codes:readonly string[];filename:string}[],batchName:string){
  if(!groups.length)throw new Error('لا توجد قوائم للتحميل');
  if(groups.length===1){downloadBConnectList(groups[0].codes,groups[0].filename);return;}
  const {zipSync,strToU8}=await import('fflate');
  const files:Record<string,Uint8Array>=Object.create(null);
  groups.forEach((g,i)=>{const name=(i+1)+'-'+g.filename.replace(/[\\/:*?"<>|]/g,'-')+'.txt';files[name]=strToU8(buildBConnectList(g.codes));});
  const bytes=zipSync(files,{level:0});
  const url=URL.createObjectURL(new Blob([new Uint8Array(bytes).buffer],{type:'application/zip'}));
  const link=document.createElement('a');link.href=url;link.download=batchName.replace(/[\\/:*?"<>|]/g,'-')+'.zip';
  document.body.appendChild(link);link.click();link.remove();
  window.setTimeout(()=>URL.revokeObjectURL(url),1000);
}
