// Run with Node 22.18+ or 24. Never uses real credentials, requests or staff rows.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import vm from 'node:vm';
const file=name=>readFileSync(new URL('../../supabase/functions/youssef-telegram/'+name,import.meta.url),'utf8');
const config={SUPABASE_URL:'https://jkjqeqkshllustwlzzbf.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'test-storage',SUPABASE_ANON_KEY:'test-anon',TELEGRAM_BOT_TOKEN:'12345:'+'a'.repeat(30),YOUSSEF_OPENAI_API_KEY:'test-advisor'};
let handler,paid=0,op='reserved',owner=true,fail='',usage=0;
const status={result:'ok',enabled:true,day:'2026-12-30',today:1,app:1,telegram:0,cost:450,held:0,yesterday:0,yCost:0,yHeld:0,monthly:450,mHeld:0,monthCalls:1,lastCost:450};
const seen=[];
const network=async(url,opts)=>{
  const p=new URL(url);
  const body=JSON.parse(opts.body||'{}');
  if(p.origin===config.SUPABASE_URL){
    if(p.pathname.endsWith('/youssef_ai_manager_v1')){
      assert.equal(opts.headers.apikey,'test-anon');
      return Response.json(owner);
    }
    if(p.pathname.endsWith('/youssef_ai_meter_v1')){
      seen.push(body.p_op);
      if(body.p_op==='reserve')return Response.json({result:op});
      if(body.p_op==='settle'){usage++;assert.equal(body.p_input,2000);assert.equal(body.p_output,500)}
      return Response.json(status);
    }
    if(p.pathname.endsWith('/youssef_period_v5')){
      const {p_from:from,p_to:to}=body;
      return Response.json({from,to,days:1,sales:[{branch:'فرع شكري',net:560,n:4,customer:'excluded',staff:'excluded'}]});
    }
  }
  assert.equal(url,'https://api.openai.com/v1/responses');
  assert.equal(opts.headers.Authorization,'Bearer test-advisor');
  assert.equal(body.model,'gpt-6-luna');assert.equal(body.store,false);
  assert.equal(body.max_output_tokens,800);assert.equal(body.tools,undefined);
  assert.doesNotMatch(opts.body,/excluded|حسام|test-storage|test-anon|test-advisor/);
  assert.doesNotMatch(body.input,/فرع شكري/);
  paid++;
  if(fail==='timeout')throw Error('network');
  return Response.json({status:'completed',usage:{input_tokens:2000,output_tokens:500},output:[{type:'message',role:'assistant',content:[{type:'output_text',text:fail==='invent'?'حققنا 999':'راجع عدد الفواتير مع متوسط الفاتورة.'}]}]});
};
const ctx={Deno:{env:{get:k=>config[k]},serve:fn=>{handler=fn}},fetch:network,crypto,TextEncoder,TextDecoder,Request,Response,URL,URLSearchParams,AbortSignal,Intl,atob,btoa,console};
const code=file('advisor.ts').replace(/^export /gm,'')+'\n'+'const teamReport=(()=>{'+file('team.ts').replace(/^export /gm,'')+';return teamReport})();'+'\n'+file('index.ts').replace(/^import .*(?:advisor|team|staff)\.ts";/gm,'');
vm.runInNewContext(stripTypeScriptTypes(code)+'\nObject.assign(globalThis,{ownerAdvice,expense,route,norm});',ctx);
const fromApp=(message,session='a'.repeat(40),origin='https://dawaa-pharmacy.vercel.app')=>handler(new Request(config.SUPABASE_URL+'/functions/v1/youssef-telegram/advisor',{method:'POST',headers:{origin,'content-type':'application/json','x-dawaa-session-token':session},body:JSON.stringify({message,nonce:crypto.randomUUID()})}));
const prompt='حلل مبيعات شكري امبارح';
assert.equal((await fromApp(prompt,'')).status,403);
assert.equal((await fromApp(prompt,undefined,'https://example.org')).status,403);
owner=false;assert.equal((await fromApp(prompt)).status,403);owner=true;
for(const cmd of ['مصاريف يوسف','وقف الذكاء','شغل الذكاء'])assert.equal((await fromApp(cmd)).status,200);
assert.deepEqual(seen,['status','pause','resume']);
assert.equal((await fromApp('سجل خصم للموظف')).status,422);
assert.equal(await ctx.ownerAdvice('مبيعات شكري امبارح','telegram','1',[]),null);
await fromApp('حلل رقم عميل 01012345678');assert.equal(paid,0);
config.YOUSSEF_OPENAI_API_KEY='';
assert.match((await (await fromApp(prompt)).json()).text,/مفتاح/);config.YOUSSEF_OPENAI_API_KEY='test-advisor';
for(op of ['duplicate','paused','limit']){await fromApp(prompt);assert.equal(paid,0)}
op='reserved';
const response=(await (await fromApp(prompt+' حسام')).json()).text;
assert.match(response,/راجع عدد الفواتير/);assert.match(response,/560/);assert.match(response,/0\.00045/);
assert.equal(paid,1);assert.equal(usage,1);
fail='timeout';await ctx.ownerAdvice('اقترح خطه للتسويق','telegram','2',[]);assert.equal(paid,2);assert.equal(usage,1);
fail='invent';const unsafe=await ctx.ownerAdvice('اقترح خطه للتسويق','telegram','3',[]);assert.doesNotMatch(unsafe,/999/);assert.equal(usage,2);
const history=[{topic:'sales',period:{from:'2026-12-01',to:'2026-12-30'},branch:'sh'}];
assert.equal(ctx.route('ايه اللي اختلف الشهر ده عن اللي فات','2026-12-30',history).base.from,'2026-11-01');
assert.match(ctx.expense(status,true,true),/أمس/);
console.log('PASS owner session, budget, retries, redaction, advice, status and comparison');
