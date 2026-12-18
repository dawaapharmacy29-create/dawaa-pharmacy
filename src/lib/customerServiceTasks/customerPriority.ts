import type { CustomerCard, ListMember } from './leadWorkspace';

// Prioritization is presentation of the canonical projected stage, not a second purchase classifier.
// No invoice reads, cross-code identity matching, or writes to the imported list.
const PRIORITIES = {
  due_followup: { rank: 0, group: 'متابعات مستحقة الآن', plan: 'راجعي آخر متابعة واتصلي حسب الموعد المسجل.' },
  review: { rank: 1, group: 'بيانات تحتاج مراجعة', plan: 'تأكدي من الكود والهوية أو توفر البيانات قبل اتخاذ قرار.' },
  at_risk: { rank: 2, group: 'مشتريات بتقل / تأخر عن المعتاد', plan: 'مكالمة لمعرفة السبب وحل أي مشكلة.' },
  lapsed: { rank: 3, group: 'غائب من ٢ إلى ٤ شهور', plan: 'مكالمة شخصية لاسترجاع العميل.' },
  lost: { rank: 4, group: 'منقطع أكثر من ٤ شهور', plan: 'تواصلي لمعرفة سبب الانقطاع، دون افتراض أنه تركنا.' },
  due: { rank: 5, group: 'ميعاد الشراء المتوقع جه', plan: 'اطمئني عليه واسألي عن احتياجه.' },
  scheduled: { rank: 6, group: 'متابعة مجدولة لاحقًا', plan: 'التزمي بموعد المتابعة المسجل.' },
  recent: { rank: 7, group: 'متابعة مسجلة خلال أسبوع', plan: 'راجعي النتيجة قبل إعادة التواصل.' },
  active: { rank: 8, group: 'نشط / غير متأخر حاليًا', plan: 'حافظي على الخدمة وتواصلي عند الحاجة.' },
  new: { rank: 9, group: 'عملاء جدد', plan: 'اطمئني على تجربتهم وخدمتهم.' },
  one_time: { rank: 10, group: 'شراء غير دوري', plan: 'متابعة مناسبة للحاجة دون افتراض دورة شراء ثابتة.' },
} as const;

type PriorityKey = keyof typeof PRIORITIES;
type PriorityInput = Pick<ListMember, 'identity_review' | 'code' | 'codes' | 'last_day' | 'stage' | 'lead_last'>;

export function listPriority(m: PriorityInput, today: string): PriorityKey {
  if (m.identity_review || listReviewCodes(m).length !== 1 || !m.last_day || !m.stage) return 'review';
  const next = m.lead_last?.next_on;
  if (next) return next <= today ? 'due_followup' : 'scheduled';
  if (m.lead_last?.at) {
    const instant = new Date(m.lead_last.at);
    const contactDay = Number.isFinite(instant.getTime())
      ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(instant)
      : '';
    const days = (Date.parse(today + 'T00:00:00Z') - Date.parse(contactDay + 'T00:00:00Z')) / 86400000;
    if (days >= 0 && days < 7) return 'recent';
  }
  switch (m.stage) {
    case 'active': case 'due': case 'at_risk': case 'lapsed': case 'lost': case 'new': case 'one_time':
      return m.stage;
    default: return 'review';
  }
}

export type PriorityGroup = { group: string; plan: string | null; members: ListMember[]; contacted: number; total: number; rank: number };

export function groupLeadList(members: ListMember[], today: string, onlyNew: boolean, original: boolean): PriorityGroup[] {
  const out = new Map<string, PriorityGroup>();
  for (const m of members) {
    const p = PRIORITIES[listPriority(m, today)];
    const group = original ? m.group_name ?? 'من غير مجموعة' : p.group;
    let row = out.get(group);
    if (!row) {
      row = { group, plan: original ? m.group_plan : p.plan, members: [], contacted: 0, total: 0, rank: original ? out.size : p.rank };
      out.set(group, row);
    }
    row.total += 1;
    if (m.lead_last) row.contacted += 1;
    if (!onlyNew || !m.lead_last) row.members.push(m);
  }
  const groups = [...out.values()].sort((a,b) => a.rank-b.rank);
  if (!original) for (const g of groups) {
    g.members.sort((a,b) =>
      // Unverified groups have no trustworthy combined spend: keep original sheet order.
      g.rank === PRIORITIES.review.rank
        ? (a.position ?? Infinity) - (b.position ?? Infinity) || a.code.localeCompare(b.code)
        // First service the oldest due appointment, then higher annual purchases in the same priority.
      : (a.lead_last?.next_on ?? '9999').localeCompare(b.lead_last?.next_on ?? '9999') ||
      (b.spend_365 ?? -Infinity) - (a.spend_365 ?? -Infinity) ||
      a.code.localeCompare(b.code));
  }
  return groups;
}

/** A sheet can contain several independent business codes. Never present the combined card as one person. */
export function listReviewCodes(member: Pick<ListMember, 'code' | 'codes'>): string[] {
  return [...new Set([member.code, ...member.codes].map(code => code.trim()).filter(Boolean))];
}

/** Keep only the exact requested code while retaining distinct branch identities returned by the canonical search. */
export function exactCustomerRows<T extends Pick<CustomerCard, 'code'>>(rows: T[], code: string): T[] {
  return rows.filter(row => row.code.trim() === code.trim());
}
