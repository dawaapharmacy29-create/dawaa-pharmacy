// رسالة الصبح التانية: خدمة العملاء والمشتريات. نص بس، من غير أي قراءة أو إرسال هنا.
type Entry = Record<string, any>;
const BRANCHES = ['فرع شكري', 'فرع الشامي'];
// نفس شرائح مكافأة المشتريات في src/lib/purchaseReview/workspace.ts
const TIERS = [
  [1_400_000, 2_000],
  [1_500_000, 1_000],
] as const;
const num = (n: number) => Math.round(Number(n)).toLocaleString('en-US');
const money = (n: number) => num(n) + ' ج';
const day = (d: string) => d.split('-').reverse().join('/');
const label = (s: unknown) =>
  Array.from(String(s || ''), (c) => (c.charCodeAt(0) < 32 ? ' ' : c))
    .join('')
    .trim()
    .slice(0, 40);

export function teamReport(r: Entry | null, expectedDay: string): string {
  if (
    !r ||
    r.day !== expectedDay ||
    !Array.isArray(r.people) ||
    r.people.length !== BRANCHES.length
  )
    throw new Error('team_payload');
  const people = BRANCHES.map((b) => r.people.find((p: Entry) => p.branch === b));
  if (people.some((p) => !p)) throw new Error('team_payload');
  const out = ['👩‍💼 خدمة العملاء والمشتريات | ' + day(r.day)];
  for (const p of people) {
    const s = p.sheet,
      y = p.buying;
    out.push('', label(p.name || 'خدمة العملاء') + ' • ' + p.branch.replace('فرع ', ''));
    out.push('الحضور: ' + (p.first_in || 'مفيش بصمة'));
    out.push('الشيت: ' + (s ? s.done + ' من ' + s.total + '، ورد ' + s.answered : 'مفيش بيانات'));
    if (s?.requests) out.push('طلبات العملاء: ' + s.requests_done + ' من ' + s.requests);
    out.push(
      'فواتير اليوم ده اللي اتراجعت: ' +
        (y?.day_n ? y.day_checked + ' من ' + y.day_n : 'مفيش فواتير مسجلة')
    );
    if (y?.late_n) out.push('⚠️ فواتير ماتراجعتش في آخر 14 يوم: ' + y.late_n);
    if (p.problems) out.push('فواتير عليها مشكلة مفتوحة: ' + p.problems);
  }

  out.push('', '🛒 المشتريات (من غير التحويلات)');
  for (const p of people) {
    const y = p.buying;
    out.push(
      p.branch.replace('فرع ', '') +
        ': ' +
        (y?.day_n
          ? money(y.day_net) + ' في ' + y.day_n + ' فاتورة، منهم ' + y.day_small + ' أقل من 3 أصناف'
          : 'مفيش فواتير مسجلة')
    );
  }
  if (people.every((p) => p.buying?.month_net != null)) {
    const total = people.reduce((a, p) => a + Number(p.buying.month_net), 0);
    const tier = TIERS.find(([max]) => total <= max);
    out.push('إجمالي الشهر للفرعين: ' + money(total));
    out.push(
      tier
        ? 'الباقي على حد ' + num(tier[0]) + ': ' + money(tier[0] - total)
        : '⚠️ زيادة عن حد ' + num(TIERS[1][0]) + ' بـ ' + money(total - TIERS[1][0])
    );
  } else out.push('إجمالي الشهر للفرعين غير متاح.');
  if (r.big?.length) {
    out.push('فواتير 5,000 ج فأكتر:');
    for (const g of r.big)
      out.push(
        '• ' +
          label(g.supplier_name) +
          ' (' +
          g.branch.replace('فرع ', '') +
          ') رقم ' +
          label(g.serial) +
          ': ' +
          money(g.net) +
          '، أصناف ' +
          g.items
      );
  }
  if (r.late_files?.length)
    out.push(
      '⚠️ مفيهاش فواتير لليوم ده، اتأكد إن الملف كامل: ' +
        r.late_files.map((f: Entry) => label(f.store) + ' (آخرها ' + day(f.upto) + ')').join('، ')
    );
  const text = out.join('\n');
  if (text.length > 4000 || /undefined|NaN|null/.test(text)) throw new Error('team_text');
  return text;
}
