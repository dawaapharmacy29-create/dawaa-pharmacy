// Shared owner-only adviser. The adapter accepts a finite business vocabulary and
// numeric projections only. Raw chat, archive, records, identifiers and credentials
// never become model input. A response is plain text and cannot dispatch a tool.
type Bag = Record<string,any>;
type Meter = (op:string,key?:string,input?:number,output?:number)=>Promise<Bag>;
type Report = { topic:string; branch:string; period:{from:string;to:string}; base:{from:string;to:string}|null };
type Adapter = {
  key:string; meter:Meter; read:(span:Report["period"],topic:string)=>Promise<Bag>;
  route:(s:string)=>Report|string; branches:(s:string)=>string[];
  day:string; requestKey:string;
};
const money=(n:number)=>"$"+(n/1000000).toFixed(6).replace(/0{1,4}$/,"");
const safeCounts=["today","app","telegram","cost","held","yesterday","yCost","yHeld","monthly","mHeld","monthCalls"];
function verify(m:Bag){
 if(m?.result!=="ok"||typeof m.enabled!=="boolean"||!safeCounts.every(k=>Number.isSafeInteger(m[k])&&m[k]>=0))throw Error("meter unavailable");
 return m;
}
const held=(n:number)=>n?" + محجوز "+money(n):"";
export function expense(m:Bag,ready:boolean,short=false){
 verify(m);
 const state=!m.enabled?"موقوف":ready?"جاهز":"بانتظار مفتاح يوسف";
 const prev="أمس "+money(m.yCost)+held(m.yHeld)+" ("+m.yesterday+" طلب)";
 const day="اليوم "+money(m.cost)+held(m.held)+" • "+m.today+"/20";
 const month="الشهر "+money(m.monthly)+held(m.mHeld)+" من $1";
 if(short)return "ذكاء يوسف • "+state+" • تقديري\n"+prev+" · "+day+"\n"+month;
 return ["مصاريف ذكاء يوسف • "+state+" • "+m.day+" بتوقيت القاهرة",
 day+" طلب • إدارة "+m.app+" وتليجرام "+m.telegram,
 "المتاح اليوم "+money(Math.max(0,Math.min(30000-m.cost-m.held,1000000-m.monthly-m.mHeld)))+" من $0.03",
 prev,month+" • "+m.monthCalls+" طلب",
 "تقدير من استهلاك النصوص. المحجوز لطلبات من غير تأكيد تكلفة. الفوترة النهائية عند OpenAI.",
 !ready?"محتاج مفتاح مخصص في إعدادات السيرفر. ما تبعتوش في المحادثة.":m.enabled?"للإيقاف اكتب «وقف الذكاء». جرّب «حلل مبيعات شكري امبارح».":"اكتب «شغل الذكاء» للاستئناف."].join("\n");
}
export function control(s:string){
 if(/^(?:مصاريف (?:يوسف|الذكاء|الذكاء الاصطناعي)|تكلفه (?:يوسف|الذكاء)|استهلاك يوسف|رصيد الذكاء|حاله الذكاء|\/cost)$/.test(s))return "status";
 if(/^(?:وقف|اوقف|ايقاف|عطل) (?:الذكاء|ذكاء يوسف|الذكاء الاصطناعي)$/.test(s))return "pause";
 if(/^(?:شغل|تشغيل|فعل|استئناف) (?:الذكاء|ذكاء يوسف|الذكاء الاصطناعي)$/.test(s))return "resume";
 return "";
}
export function wantsAI(s:string){
 return /^(?:يا يوسف )?(?:حلل(?:لي|ي)?|تحليل ذكي|استشاره|فكر معايا|اقترح(?:لي)?|انصحني|ازاي (?:ازود|احسن|نحسن|اعلي|نزود|نقلل|اقلل)|ليه (?:ال)?(?:مبيعات|مشتريات|بيع|طلبات|العملا)|اعمل ايه عشان|ايه احسن طريقه)(?: |$)/.test(s);
}
const terms=new Set(("حلل حللي حلللي تحليل ليه ازاي ايه لو علشان عشان اقدر ازود نزود اعلي احسن نحسن افضل طريقه لرفع تحسين زياده انخفاض سبب اسباب قلت زادت نزلت قل نزل زاد ضعيفه كويسه ضعيف اقل اعلي واقترح اقترح اقتراحات اقتراح اقترحلي خطه افكار فكره تجربه اختبار نتيجه التجربه الحمله اكتب نص رد رساله قصيره للعملا لخدمه خدمه خدمه العملاء العملا متابعه متابعات المتابعات الرد الردود السرعه سرعه المبيعات مبيعات الشراء شراء المشتريات مشتريات البيع بيع المخزون مخزون رواكد الرواكد نواقص النواقص الصلاحيه الاكسبير تسويق التسويق استوري استوريز ستوري عروض العروض عرض ترويج صفحات الصفحه اعلان اعلانات اعلاني الاستوريز نشر النشر التفاعل التوصيل توصيل دليفري الدليفري فرق الفرق قارن مقارنه متوسط المتوسط عدد الفواتير فاتوره الفاتوره معدل تحويل التحويل نصائح خطوات الشغل مشاكل المشكله مشكله الاداء تحسينات توصيه توصيات اداء الاولويه اولويات ترتيب يوميه اليوميه شهر اسبوع يوم فتره لمده عمليه للمبيعات للمشتريات للمخزون للعروض للتسويق للاصناف الاصناف صنف منتجات المنتج التكرار الطلبات طلبات خدمه بطء تاخير تجنب تقليل المصاريف تكلفه تكاليف بالمقارنه تحديد راس المال الارباح ارباح الربح هامش تقليل الميزانيه دوران حركه البطء العمل اعمل ابدا بايه في من مع علي او ولا بين و عن هل ع لو ل انا عندنا عندي محتاج عاوز عندنا ارجع ابيع يكون تعمل تساعدني السبب").split(" "));
function projection(s:string){
 return s.replace(/[^\u0621-\u064A ]/g," ").split(/\s+/).filter(x=>terms.has(x)).slice(0,48).join(" ");
}
const fields:Record<string,string[]>={
 customers:["buyers","bills","days","frequent"],sales:["net","n","days","delivery","credit","cash"],buy:["net","n","days"],
 cs:["done","n","attempted","waiting"],plan:["done","n","items"],
 dead:["dead","capital"],stock:["cost","items"],expiry:["overdue_lines","month_lines"],
 delivery:["delivery","delivery_n","days"]
};
export function figures(rows:Bag,topic:string,branches:string[]){
 const family=topic==="expiry"?"stock":topic==="delivery"?"sales":topic;
 return branches.map((branch,i)=>{
   const row=rows[family]?.find((r:Bag)=>r.branch===branch);
   const coverage=rows.coverage?.find((r:Bag)=>r.branch===branch);
   if(!row||topic==="customers"&&!row.days||row.carried_from||topic==="buy"&&!(coverage?.stores>=2&&coverage?.ready>=coverage?.stores))throw Error("coverage");
   const stats:Bag={branch:branch==="فرع شكري"?"A":"B"};
   for(const f of fields[topic])if(Number.isFinite(row[f]))stats[f]=row[f];
   if(stats[fields[topic][0]]==null)throw Error("missing value");
   if(typeof row.at_day==="string"&&/^\d{4}-\d\d-\d\d$/.test(row.at_day))stats.asOf=row.at_day;
   return stats;
 });
}
const instruction="أنت يوسف، مستشار إدارة صيدليات. جاوب بالمصري باختصار. استخدم بس ملخص الأرقام المتاح. اذكر الملاحظة ثم تفسير محتمل ثم خطوة محددة وقياس نجاحها. لو البيانات ناقصة وضح ده. مفيش بيانات خارج الملخص. بدون بيانات اطرح اقتراح عام فقط. ممنوع اختراع أرقام أو نسب أو أرباح أو الجزم بالسبب أو افتراض اكتمال اليوم. لا تكتب أي أرقام، هنعرض الأرقام من النظام. ممنوع وصف أدوية أو ذكر أشخاص أو ادعاء تنفيذ إجراء. A فرع شكري وB فرع الشامي. عدد المشترين حسب الفرع قد يتكرر بين الفرعين. n عدد الفواتير أو المهام حسب الموضوع، net صافي مش ربح. جاوب بنص فقط.";
const reject=/دكتور|طبيب|شخص|اسماء|تليفون|هاتف|موبايل|رقم عميل|عنوان|مرض|دواء|ادويه|جرعه|علاج|روشت|حاله صحيه|موظف|بصم|حضور|راتب|مرتب|مكافا|اعتمد|اخصم|تعديل|احذف|ابعت |انشر|شخصي|مرضي|كلمه السر|مفتاح|https?:|@|\d{5,}/;
export async function advise(s:string,a:Adapter):Promise<string|null>{
 const cmd=control(s);
 if(cmd)return expense(await a.meter(cmd),!!a.key);
 if(!wantsAI(s))return null;
 if(s.length>450||reject.test(s))return "التحليل الذكي متاح للشغل الإجمالي بس. احذف أي بيانات شخصية أو طلبات تنفيذ.";
 if(/ربح|ارباح|مكسب|كسبان|كسبت|هامش|خصم/.test(s))return "تحديد الربح بعد الخصم محتاج تكلفة بيع موثّقة لكل صنف. المبيعات وحدها ما تكفيش.";
 const question=projection(s.replace(/عملاء/g,"عملا"));
 if(!question.replace(/^(?:حلللي|حللي|حلل|تحليل|اقتراح|اقترح|اقترحلي|ليه)\s*/,""))return "حدّد الموضوع. مثلًا «حلل مبيعات شكري امبارح» أو «اقترح خطة للتسويق».";
 if(!a.key)return "الذكاء في انتظار مفتاح يوسف على السيرفر. التقارير العادية متاحة، جرّب «مبيعات شكري امبارح».";
 const plan=a.route(s);
 const input:Bag={question};
 let title="اقتراح عام", evidence="";
 const requiresData=/عملاء|بيع|مبيع|اشترينا|مشتري|مخزون|رواكد|اكسبير|دليفري|فواتير|متابع|ارقام|مقارنه|قارن|تحليل|حلل/.test(s);
 if(requiresData){
   if(typeof plan==="string"||!plan||!Object.hasOwn(fields,plan.topic)||!["sh","sa","all"].includes(plan.branch))
     return "حدّد تقرير للتحليل. جرّب «حلل مبيعات الشامي الشهر ده» أو «حلل مشتريات شكري امبارح».";
   const {topic,branch,period,base}=plan;
   if(/(?:ليه|سبب|قلت|قل |زادت|انخفاض)/.test(s)&&!base&&!/الفرعين|بين الفروع|الفروع/.test(s))return "محتاج فترتين عشان أفسّر الفرق. جرّب «حلل مبيعات شكري امبارح مقارنة بنفس اليوم الأسبوع اللي فات».";
   const bs=a.branches(branch);
   const window=async (span:Report["period"])=>{
     if(![span.from,span.to].every(x=>/^\d{4}-\d{2}-\d{2}$/.test(x))||span.from>span.to||span.to>a.day||
        !(Date.parse(span.to)-Date.parse(span.from)<=92*86400000))throw Error("date");
     const data=await a.read(span,topic);
     return {from:span.from,to:span.to,partialToday:span.to===a.day,rows:figures(data,topic,bs)};
   };
   try{
     input.topic=topic;
     [input.current,input.prior]=await Promise.all([window(period),base?window(base):null]);
     const label:Bag={customers:"عملاء اشتروا حسب الفرع، قد يظهر العميل في الفرعين",sales:"صافي البيع",buy:"صافي الشراء",stock:"تكلفة المخزون",delivery:"مبيعات التوصيل",cs:"المتابعات المكتملة",plan:"تأكيدات النشر",expiry:"سطور منتهية",dead:"قيمة الرواكد"};
     const stamp=(p:Report["period"])=>p.from+(p.to===p.from?"":" – "+p.to);
     title=label[topic]+" • "+stamp(period)+(base?" مقابل "+stamp(base):"")+(period.to===a.day?" • اليوم جزئي":"");
     evidence=bs.map((b,i)=>b+" • "+input.current.rows[i][fields[topic][0]]+(base?" مقابل "+input.prior.rows[i][fields[topic][0]]:"")).join("\n")+"\n";
   }catch{return "التغطية ناقصة أو التقرير مش متاح. راجع الفترة ورفع بيانات الفرع. ما استخدمتش رصيد."}
 }
 const body=JSON.stringify({model:"gpt-6-luna",service_tier:"default",store:false,reasoning:{effort:"none"},max_output_tokens:800,instructions:instruction,input:JSON.stringify(input)});
 // Byte bound leaves >5,000 input tokens for framing. No tools, cached thread, image or retry.
 if(new TextEncoder().encode(body).length>5800)return "الطلب طويل. اختار تقرير واحد وفترة أقصر.";
 const hold=await a.meter("reserve",a.requestKey);
 if(hold.result==="paused"||hold.result==="disabled")return "الذكاء متوقف. التقارير العادية شغالة.";
 if(hold.result==="limit")return "وصلنا لحد الاستخدام. اطلب «مصاريف يوسف» أو استخدم تقرير عادي.";
 if(hold.result!=="reserved")return "الطلب ده اتسجل قبل كده أو تعذّر حجز التكلفة. ما كررتش الطلب.";
 try{
   const res=await fetch("https://api.openai.com/v1/responses",{method:"POST",headers:{"Content-Type":"application/json","Authorization":"Bearer "+a.key},body,signal:AbortSignal.timeout(16000),redirect:"error"});
   if(!res.ok){
     const issue=res.status===401||res.status===403?"راجع صلاحية مفتاح يوسف.":res.status===429?"راجع الرصيد أو حد الاستخدام عند OpenAI.":"تعذّر الرد الخارجي.";
     return issue+" احتفظت بالحجز مؤقتًا لحد انتهاء الفترة، ومكررتش الطلب.";
   }
   const answer=await res.json();
   const {input_tokens:tin,output_tokens:tout}=answer.usage||{};
   if(!Number.isSafeInteger(tin)||tin<1||!Number.isSafeInteger(tout)||tout<0)throw Error("usage");
   const m=verify(await a.meter("settle",a.requestKey,tin,tout));
   const note="\n\nتقديري للطلب "+money(m.lastCost)+" • اليوم "+money(m.cost)+held(m.held)+" • "+m.today+"/20"+(m.today>=16||m.cost+m.held>=24000||m.monthly+m.mHeld>=800000?"\nقربنا من حد الاستخدام أو وصلنا له.":"");
   const reply=(answer.output||[]).filter((o:Bag)=>o.type==="message"&&o.role==="assistant").flatMap((o:Bag)=>o.content||[]).filter((p:Bag)=>p.type==="output_text").map((p:Bag)=>p.text).join("\n").trim();
   if(answer.status!=="completed"||!reply||reply.length>2700||/[0-9٠-٩۰-۹]|https?:|www\.|@|<|تم (?:تعديل|التنفيذ|تنفيذ|ارسال|إرسال|تسجيل|اعتماد)/i.test(reply))return "الاقتراح ماعدّاش المراجعة. استخدم التقرير المباشر."+note;
   return title+"\n"+evidence+"اقتراح يوسف للمراجعة\n"+reply+note;
 }catch{return "تعذّر تأكيد الرد أو حساب التكلفة. راجع «مصاريف يوسف». الطلب مش هيتكرر تلقائيًا."}
}
