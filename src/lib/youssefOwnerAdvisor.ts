import { supabase } from '@/supabaseClient';
import { clean } from './youssefConversation';

// The gateway ignores user-id hints and verifies the active staff session with the DB.
export function ownerCommand(text:string) {
  const s=clean(text);
  return /^(?:مصاريف (?:يوسف|الذكاء|الذكاء الاصطناعي)|تكلفه (?:يوسف|الذكاء)|استهلاك يوسف|رصيد الذكاء|حاله الذكاء|\/cost|(?:وقف|اوقف|ايقاف|عطل|شغل|تشغيل|فعل|استئناف) (?:الذكاء|ذكاء يوسف|الذكاء الاصطناعي))$/.test(s);
}
export function analyticalRequest(text:string) {
  const s=clean(text);
  return /^(?:يا يوسف )?(?:حلل(?:لي|ي)?|تحليل ذكي|استشاره|فكر معايا|اقترح(?:لي)?|انصحني|ازاي (?:ازود|احسن|نحسن|اعلي|نزود|نقلل|اقلل)|ليه (?:ال)?(?:مبيعات|مشتريات|بيع|طلبات|العملا)|اعمل ايه عشان|ايه احسن طريقه)(?: |$)/.test(s)
    && !/موظف|دكتور|دكاتره|راتب|مرتب|مكافا|بصم|حضور|خصم|اجازه|روشت|جرعه|مريض|تسجيل|اعتمد|انشر|ابعت |المورد|اصناف|صنف|تارجت|تصميم|رسم/.test(s);
}
export async function askOwnerAdvisor(message:string,signal:AbortSignal):Promise<string>{
  if(message.length>450)return 'اختصر السؤال لحد ٤٥٠ حرف واطلب تقرير واحد.';
  const {data,error}=await supabase.functions.invoke('youssef-telegram/advisor',{
    body:{message,nonce:crypto.randomUUID()},signal
  });
  if(error||typeof data?.text!=='string'||!data.text.trim())throw Error('advisor unavailable');
  return data.text;
}
