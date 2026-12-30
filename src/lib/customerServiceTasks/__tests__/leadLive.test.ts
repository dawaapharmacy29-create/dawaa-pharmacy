import { describe, expect, it, vi } from 'vitest';
vi.mock('@/supabaseClient', () => ({ supabase: {} }));
import { leadCommands, whatsappNumber, type LeadSave } from '../leadLive';

const setup = () => {
  const sent: LeadSave[] = [];
  return {
    sent,
    act: leadCommands((s) => {
      sent.push(s);
      return null;
    }),
  };
};

describe('أوامر الحفظ', () => {
  it('الشكوى تتقفل بس لو العميل راضي', () => {
    const { sent, act } = setup();
    act.closeComplaint('a', 'اتبدّل', true);
    act.closeComplaint('a', 'اتبدّل', false);
    expect(sent.map((s) => s.action)).toEqual(['complaint_close', 'complaint_try']);
  });

  it('مكالمة الـVIP بتتبعت بالفرع والكود والميعاد', () => {
    const { sent, act } = setup();
    act.logVip('فرع شكري:77', 'answered', 'عايز صنف', 'لبن', 'بعد أسبوعين');
    act.logVip('فرع شكري:77', 'whatsapp', '', '', null);
    expect(sent[0].data).toEqual({
      branch: 'فرع شكري',
      code: '77',
      reach: 'answered',
      outcome: 'want_item',
      text: 'لبن',
      days: 14,
    });
    expect(sent[1].data).toMatchObject({ outcome: null, days: null });
  });

  it('كل اختيار في الصفحة ليه مقابل في السيرفر', () => {
    const { sent, act } = setup();
    for (const k of ['شكر', 'اقتراح', 'شكوى']) act.addOpinion('1', k, 'x');
    for (const r of ['للفريق', 'هتابعها أنا', 'مش محتاجة']) act.routeGroup('g', r, '1');
    expect(sent.map((s) => s.data.kind ?? s.data.route)).toEqual([
      'thanks',
      'note',
      'complaint',
      'team',
      'self',
      'skip',
    ]);
  });

  it('رقم الواتساب بكود مصر مرة واحدة', () => {
    expect(whatsappNumber('0100 000 9001')).toBe('201000009001');
    expect(whatsappNumber('+201000009001')).toBe('201000009001');
    expect(whatsappNumber('00201000009001')).toBe('201000009001');
  });
});
