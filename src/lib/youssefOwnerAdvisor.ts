import { clean } from './youssefConversation';

export function ownerCommand(text: string) {
  const s = clean(text);
  return /^(?:مصاريف (?:يوسف|الذكاء|الذكاء الاصطناعي)|تكلفه (?:يوسف|الذكاء)|استهلاك يوسف|رصيد الذكاء|حاله الذكاء|\/cost|(?:وقف|اوقف|ايقاف|عطل|شغل|تشغيل|فعل|استئناف) (?:الذكاء|ذكاء يوسف|الذكاء الاصطناعي))$/.test(
    s
  );
}
