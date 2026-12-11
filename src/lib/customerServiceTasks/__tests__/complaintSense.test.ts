import { describe, expect, it } from 'vitest';
import { complaintSense } from '../complaintSense';
import { understandFollowup } from '../followupUnderstanding';
import { followupCandidates, followupCode } from '../groups';

// كلام حقيقي من جروبات المتابعات (نوفمبر وديسمبر ٢٠٢٦)، من غير أسماء.
describe('complaintSense', () => {
  it.each([
    'سنانه فيها مشكلة',
    'عندها مشكلة دوار وعدم اتزان نبقى نتطمن عليها',
    'ايدها كانت وجعاها مشكله اعصاب',
    'بنته بتشتكي من جيوب انفيه ممكن نطمن عليها ونشوف رأيه في التوصيل',
    'بيشتكى من بلغم ومحتاج مذيب',
    'نبقا نسأله هل اتأخر عليه ولا لا',
    'الدورة اتأخرت عليها وعملت تحليل',
    'كانت مقلقه يكون مضروب ونعرفها إننا هنوفره',
    'نطمن عليه ان مفيش اي مشاكل',
    'بتزعل لو عرفت ان حاجة عليها اوفر ومقولنلهاش',
  ])('is not about us: %s', (text) => expect(complaintSense(text)).toBeNull());

  it.each([
    'وزعلانه موفرناش الصنف',
    'كانت مضايقة جدا جدا من الفاتورة من غير خصم',
    'بيشتكي م أنه منزلوش نقاط',
    'اشتكي من ان سعر العلبه غالي',
    'عندها مشكلة في الطلب',
    'حصل معاها خطأ تاني في البيع لان ده تاني خطأ فيه فلوس معاها',
    'بتطلبهم علي بعض وبنتأخر عليها كل مره',
    'اتأخرنا عليها ومرضتش تستلم الاوردر',
  ])('is a complaint: %s', (text) => expect(complaintSense(text)).toBe('complaint'));

  it.each([
    'اتأخرنا شويه عليها النهارده نبقى نفولو اب',
    'التمريض اتأخر عليها',
    'نعتذرلها ع التاخير ونفولو اب معاها',
    'طلع مضروب تقريبا متكلمتش في حاجه',
    'عميل بيشتكي من تأخر الاوردرات بس الوضع اتحسن معاه',
  ])('is ours to apologise for: %s', (text) => expect(complaintSense(text)).toBe('apology'));
});

describe('the follow-up around it', () => {
  it('opens with the apology even when the rest is about her health', () => {
    const u = understandFollowup('ممكن نعتذر ليها عن تاخير الاوردر ونتطمن علي بنتها', '2026-12-10');
    expect(u.kind).toBe('apology');
    expect(u.also).toContain('health');
    expect(u.action).toContain('واعتذري');
  });

  it('tells the service, a recommendation and a new customer from «general»', () => {
    const kind = (t: string) => understandFollowup(t, '2026-12-10').kind;
    expect(kind('مطلوب بالاسم هنحتاج نفولو على مستوى الخدمة')).toBe('service');
    expect(kind('ترشيح كريم الشعر نبقى نسأل عجبه ولا لا')).toBe('trial');
    expect(kind('عميل جديد')).toBe('register');
    expect(kind('كانت بتسأل على نوعين جاميز عايزين نتابع معاها')).toBe('interest');
    expect(kind('واخده اوردر كبير نتطمن عليها')).toBe('health');
  });

  it('takes the code of the first line, and never a price or the invoice', () => {
    expect(followupCode('45\nالاوردر اتاخر')).toBe('45');
    expect(followupCode('المهندس علي كود144\nمحتاجين نتطمن')).toBe('144');
    expect(followupCode('هياخد العلبة دي كل 15 يوم ب 8800')).toBeNull();
    expect(followupCode('فاتورة 84380 نتابع معاها')).toBeNull();
    expect(followupCode('مدام ولاء 6660 تعبانه')).toBe('6660');
  });

  it('keeps a complaint about points or the courier that used to be dropped', () => {
    const chat = (t: string) => `[12/13/26, 5:00:00 PM] د دنيا: ${t}`;
    expect(followupCandidates(chat('زعلانه من المندوب'), [])).toHaveLength(1);
    expect(followupCandidates(chat('المندوب وصل'), [])).toHaveLength(0);
  });
});
