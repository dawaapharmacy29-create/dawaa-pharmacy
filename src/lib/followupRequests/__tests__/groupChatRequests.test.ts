import { describe, expect, it } from 'vitest';
import { parseGroupChat } from '../groupChatRequests';

const header = '[11/8/26, 12:02:07 AM]';

describe('parseGroupChat', () => {
  it('counts an image with follow-up wording as a request', () => {
    expect(parseGroupChat(`${header} Dr Donia: <تم حذف الصورة> بنتها تعبانه نتطمن عليها`)[0]).toMatchObject({
      sender: 'Dr Donia', verdict: 'request', hasImage: true, sentAtLocal: '2026-11-08T00:02:07', body: 'بنتها تعبانه نتطمن عليها',
    });
  });
  it('keeps a multi-line message as one request', () => {
    const parsed = parseGroupChat(`${header} Dr Donia: <تم حذف الصورة> كانت طلبت تسعير\nنبقى نتابع معاها`);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].verdict).toBe('request');
  });
  it('sends follow-up wording with no image to review', () => {
    expect(parseGroupChat(`${header} Dr A: محتاجين نتابع النواقص`)[0].verdict).toBe('review');
  });
  it('sends an image with no follow-up wording to review', () => {
    expect(parseGroupChat(`${header} Dr A: <تم حذف الصورة> تمام`)[0].verdict).toBe('review');
  });
  it('ignores side talk', () => {
    expect(parseGroupChat(`${header} Dr A: صباح الخير يا شباب`)[0].verdict).toBe('ignored');
  });
  it('drops WhatsApp notices and deleted messages', () => {
    expect(parseGroupChat(`[11/8/26, 1:00:00 AM] Ali added Omar\n[11/8/26, 1:01:00 AM] Dr A: تم حذف هذه الرسالة`)).toEqual([]);
  });
  it('reads an afternoon time', () => {
    expect(parseGroupChat('[11/8/26, 3:15:00 PM] Dr A: نتابع')[0].sentAtLocal).toBe('2026-11-08T15:15:00');
  });
  it('reads day-first files when a day is above 12', () => {
    expect(parseGroupChat('[25/10/26, 9:00:00 AM] Dr A: نتابع')[0].sentAtLocal).toBe('2026-10-25T09:00:00');
  });
  it('reads an export written in Arabic digits', () => {
    const chat = '٢٦‏/١‏/٢٠٢٦، ١٢:٣٨ - ‏نظام: أنشأ مجموعة\n٢٨‏/١٠‏/٢٠٢٦، ١٩:٠٦ - Dr Donia: <تم حذف الصورة> ١٠٢٤٠ نتطمن عليها';
    const [message] = parseGroupChat(chat).slice(-1);
    expect(message).toMatchObject({ sender: 'Dr Donia', sentAtLocal: '2026-10-28T19:06:00', body: '10240 نتطمن عليها', verdict: 'request' });
  });
  it('reads the Android export format', () => {
    expect(parseGroupChat('11/8/26, 9:05 PM - Dr A: <Media omitted> نتابع')[0]).toMatchObject({ verdict: 'request', sentAtLocal: '2026-11-08T21:05:00' });
  });
  it('strips the invisible marks WhatsApp adds', () => {
    expect(parseGroupChat('‎[11/8/26, 12:02:07 AM] Dr A: ‎<تم حذف الصورة> نتابع')[0].verdict).toBe('request');
  });
});

describe('parseGroupChat case descriptions and repeats', () => {
  const line = (time: string, text: string, sender = 'Dr S') => `[11/5/26, 9:${time} AM] ${sender}: <تم حذف الصورة> ${text}`;
  const verdicts = (...lines: string[]) => parseGroupChat(lines.join(String.fromCharCode(10))).map((message) => message.verdict);

  it('counts a case described under an invoice photo', () => {
    expect(verdicts(line('08:12', 'طلبت حاجه للديدان'))).toEqual(['request']);
  });
  it.each(['الحاله توفت', 'بتسأل عالكاش باك', 'بيسأل عالبوينتس', 'المندوب يروحلها بدري'])('keeps %s for review', (text) => {
    expect(verdicts(line('08:12', text))).toEqual(['review']);
  });
  it.each(['كاشفة علي ابنها', 'كاشف عند د دينا'])('counts %s: a doctor visit, not the cash back', (text) => {
    expect(verdicts(line('08:12', text))).toEqual(['request']);
  });
  it('does not read متوفر as a death', () => {
    expect(verdicts(line('08:12', 'محتاج علبه اول ما تتوفر'))).toEqual(['request']);
  });
  it('counts a batch sent twice once, even seconds apart', () => {
    expect(verdicts(line('08:10', 'مسكن للاسنان'), line('08:15', 'مسكن للاسنان'))).toEqual(['request', 'repeat']);
  });
  it('counts a third send once as well', () => {
    expect(verdicts(line('08:10', 'مسكن للاسنان'), line('08:40', 'مسكن للاسنان'), line('09:10', 'مسكن للاسنان'))).toEqual(['request', 'repeat', 'repeat']);
  });
  it('keeps the same text sent later as a new request', () => {
    expect(verdicts(line('08:10', 'مسكن للاسنان'), line('12:10', 'مسكن للاسنان'))).toEqual(['request', 'request']);
  });
  it('does not merge two doctors', () => {
    expect(verdicts(line('08:10', 'مسكن للاسنان'), line('08:15', 'مسكن للاسنان', 'Dr O'))).toEqual(['request', 'request']);
  });
  it('keeps bare labels seconds apart as different customers, and removes their resend', () => {
    expect(verdicts(line('08:15', 'عميل جديد'), line('08:19', 'عميل جديد'), line('08:21', 'عميل جديد'), line('08:45', 'عميل جديد'), line('08:49', 'عميل جديد')))
      .toEqual(['request', 'request', 'request', 'repeat', 'repeat']);
  });
});

describe('parseGroupChat text-only follow-up wording', () => {
  it.each(['عميل محترم واخد سينترم لبنته، نتواصل معاه', 'عميله جديده كودتها نهتم بيها', 'عميل جديد نكوده', 'عميل اول مره نسجله'])('sends %s to review', (text) => {
    expect(parseGroupChat(`[11/5/26, 9:08:12 AM] Dr H: ${text}`)[0].verdict).toBe('review');
  });
});

describe('parseGroupChat long typed descriptions', () => {
  const verdict = (text: string) => parseGroupChat(`[11/5/26, 9:08:12 AM] Dr H: ${text}`)[0].verdict;
  it('sends a long description of a customer to review', () => {
    expect(verdict('عميل جديد طياري كان مستغلى سعر الباكت وان المقاس اللى قبله كان ارخص')).toBe('review');
  });
  it('still ignores short side talk', () => {
    expect(verdict('الفلوس ف الدرج هي والروشته')).toBe('ignored');
  });
  it('still ignores a long death notice', () => {
    expect(verdict('الحالة اللي تبع الاستاذ اللي كان بيجي كل يوم توفت امبارح بالليل')).toBe('ignored');
  });
});
