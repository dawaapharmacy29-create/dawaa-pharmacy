import { describe, expect, it } from 'vitest';
import { plainReply, readReply } from '../../src/lib/youssefRichText';

describe('تنسيق رد يوسف', () => {
  it('يفرق بين الخلاصة والنقط والتنبيه والمصدر', () => {
    const { blocks, source } = readReply(
      'الشامي نزل شوية.\n• المبيعات **120,000**\n- الفواتير 600\n\n1. ابدأ بالمتابعات\n2. راجع النواقص\n\n⚠️ راجع الأرقام دي: 5000\n\nالمصدر: المبيعات 2026-12-22'
    );
    expect(blocks.map((b) => b.kind)).toEqual(['text', 'list', 'list', 'warn']);
    expect(blocks[1]).toMatchObject({
      ordered: false,
      items: [
        [
          { text: 'المبيعات ', bold: false },
          { text: '120,000', bold: true },
        ],
        [{ text: 'الفواتير 600', bold: false }],
      ],
    });
    expect(blocks[2]).toMatchObject({ ordered: true, start: 1 });
    expect(source).toBe('المبيعات 2026-12-22');
  });
  it('مايبوظش الأرقام العادية والسالبة', () => {
    for (const s of ['1.5 مليون جنيه', '-20% عن الأسبوع اللي فات', '26-12 بداية الدورة', '3 * 4'])
      expect(readReply(s).blocks[0]).toEqual({ kind: 'text', pieces: [{ text: s, bold: false }] });
  });
  it('أي HTML يفضل نص، والنسخ من غير علامات', () => {
    expect(readReply('<img src=x>').blocks[0]).toMatchObject({ pieces: [{ text: '<img src=x>' }] });
    expect(plainReply('## عنوان\n**120** جنيه')).toBe('عنوان\n120 جنيه');
  });
});
