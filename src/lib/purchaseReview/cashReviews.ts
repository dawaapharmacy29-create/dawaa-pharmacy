import type { AccountantTransaction } from '../accountantReport';
import { asCents, type CashAuditDay, type describeAuditDay } from './cashAuditPresentation';
import { methodOf, methods } from './reconciliation';

const channels = ['wallet', 'insta', 'card', 'cash', 'other'] as const;
export const reviewNames = {
  wallet: methods[0],
  insta: methods[1],
  card: methods[2],
  cash: methods[3],
  other: methods[4],
  invoices: 'الفواتير ومبيعات الشيفتات',
  drawer: 'صافي الشيفت والتسليم',
  check: 'متابعة البيانات',
};
export type Kind = keyof typeof reviewNames;
export type Subject = { date: string; kind: Kind; gap: number; basis: string };
export function receipt(t: AccountantTransaction) {
  return {
    id: t.id,
    vault: t.vault_code,
    date: t.date,
    direction: t.direction,
    cents: Math.round(t.amount * 100),
    classification: t.classification,
    category: t.category_name ?? null,
    description: t.description ?? null,
  };
}
export type Review = {
  id: string;
  vault: string;
  subject: Subject;
  peer: Subject | null;
  entry: ReturnType<typeof receipt> | null;
  cents: number;
  note: string;
  actor: string;
  created: string;
  voided: string | null;
  voidedBy: string | null;
  valid: boolean;
};
export type Action =
  | { op: 'void'; vault: string; id: string }
  | {
      op: 'add';
      id: string;
      vault: string;
      subject: Subject;
      seen: string[];
      peer: Subject | null;
      peerSeen: string[];
      entry: Review['entry'];
      cents: number;
      note: string;
    };
export function parseCents(value: string) {
  const text = value
    .trim()
    .replace(/[٠-٩]/g, (n) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(n)))
    .replace('٫', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return null;
  const [whole, part = ''] = text.split('.');
  const n = Number(whole) * 100 + Number(part.padEnd(2, '0'));
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

type Row = ReturnType<typeof describeAuditDay>;
type AuditInput = { vault: string; row: Row };
const key = (v: string, d: string) => v + '/' + d;
const same = (a: Subject, b?: Subject) =>
  !!b && a.date === b.date && a.gap === b.gap && a.kind === b.kind && a.basis === b.basis;
const sort = (rows: unknown[][]) =>
  JSON.stringify(rows.sort((a, b) => (String(a[0]) < String(b[0]) ? -1 : 1)));
export function subjects(d: CashAuditDay) {
  const result: Subject[] = [];
  const add = (kind: Kind, gap: number, basis: string) =>
    result.push({ kind, date: d.date, gap, basis });
  if (d.gap !== null) {
    d.trace.channels.forEach((ch, i) => {
      const gap = asCents(i === 4 ? ch.submitted : ch.gap);
      if (!gap) return;
      // Changes to an unrelated channel or a running balance do not reopen this one.
      const shifts = sort(
        d.trace.rows.map((r) => [
          r.s.id,
          r.s.shift_type,
          r.closed,
          asCents(r.parts[i]),
          i === 3 && r.s.cash_handover == null,
        ])
      );
      const entries = sort(ch.entries.map((t) => [t.id, asCents(t.amount), t.is_offset_pair]));
      add(channels[i], gap, JSON.stringify([shifts, entries]));
    });
    const amounts = () =>
      sort(
        d.trace.rows.map((r) => [
          r.s.id,
          r.s.shift_type,
          asCents(r.m.sales),
          asCents(r.m.cashExpenses),
          ...r.parts.map(asCents),
        ])
      );
    if (d.shiftSales !== null && d.invoiceTotal !== null && d.invoiceTotal !== d.shiftSales)
      add('invoices', d.invoiceTotal - d.shiftSales, JSON.stringify([d.invoiceTotal, amounts()]));
    if (d.shiftSales !== null && d.handover !== null && d.shiftSales - d.drawer !== d.handover)
      add('drawer', d.shiftSales - d.drawer - d.handover, amounts());
  }
  return result;
}
export const collection = (kind: Kind) =>
  kind !== 'drawer' && kind !== 'invoices' && kind !== 'check';
export const side = (s: Subject) =>
  collection(s.kind)
    ? s.gap > 0
      ? 'التسليم أعلى'
      : 'التوريد أعلى'
    : s.kind === 'drawer'
      ? s.gap > 0
        ? 'الصافي أعلى'
        : 'التسليم أعلى'
      : s.gap > 0
        ? 'الفواتير أعلى'
        : 'الشيفتات أعلى';

export function indexReviews(input: AuditInput[], reviews: Review[]) {
  const source = new Map<string, Subject[]>(),
    history = new Map<string, Review[]>();
  const ledger = new Map<string, AccountantTransaction>(),
    used = new Map<string, number>();
  for (const {
    row: { day: d },
    vault,
  } of input) {
    source.set(key(vault, d.date), subjects(d));
    if (d.covered) for (const t of d.ledger) ledger.set(t.id, t);
  }
  const invalid = new Set<string>();
  for (const r of reviews) {
    for (const s of [r.subject, r.peer]) {
      if (!s) continue;
      const k = key(r.vault, s.date);
      const list = history.get(k) ?? [];
      list.push(r);
      history.set(k, list);
      const current = source.get(k);
      if (!r.voided && r.cents && (!r.valid || !current?.some((a) => same(s, a))))
        invalid.add(r.id);
    }
    if (!r.voided && r.entry) {
      used.set(r.entry.id, (used.get(r.entry.id) ?? 0) + r.cents);
      const t = ledger.get(r.entry.id);
      if (
        source.has(key(r.vault, r.entry.date)) &&
        (!t ||
          t.is_offset_pair ||
          Object.entries(receipt(t)).some(([field, value]) => r.entry[field] !== value))
      )
        invalid.add(r.id);
    }
  }
  const available = (t: AccountantTransaction) =>
    Math.max(0, Math.round(t.amount * 100) - (used.get(t.id) ?? 0));
  const cases = new Map<string, ReviewItem>();
  const rows = input.map(({ row, vault }) => {
    const d = row.day,
      k = key(vault, d.date),
      records = history.get(k) ?? [];
    const current = source.get(k)!;
    const stale = records.some((r) => invalid.has(r.id));
    const review = (s: Subject) => {
      const active = records.filter((r) => !r.voided && r.subject.kind === s.kind);
      const done = active.reduce((sum, r) => sum + (invalid.has(r.id) ? 0 : r.cents), 0);
      const item = {
        subject: s,
        done,
        left: Math.abs(s.gap) - done,
        seen: active.map((r) => r.id).sort(),
        blocked: active.some((r) => invalid.has(r.id)),
      };
      cases.set(k + '/' + s.kind, item);
      return item;
    };
    const items = current.map(review);
    const check = review({ kind: 'check', date: d.date, gap: 0, basis: 'note' });
    const remaining = items.filter((x) => x.left > 0).sort((a, b) => b.left - a.left);
    const missing = row.status === 'missing';
    const flags = d.repeated.length > 0 || d.equalCash.length > 0;
    const resolved = !!items.length && !remaining.length && !missing && !flags && !stale;
    const first = remaining[0],
      done = items.some((i) => i.done > 0);
    // Never hide an independent coverage or data-quality problem with a money allocation.
    const decision = stale
      ? {
          title: 'القيد أو بيانات الفرق محتاجة تأكيد',
          amount: first?.left ?? null,
          action: 'راجع الربط السابق. لو اليوم التاني خارج الفترة وسّعها الأول.',
        }
      : resolved
        ? { title: 'تم تفسير كل فروق اليوم', amount: null, action: '' }
        : done
          ? first
            ? {
                title: 'باقي في ' + reviewNames[first.subject.kind] + ' · ' + side(first.subject),
                amount: first.left,
                action: 'راجع الجزء المتبقي فقط.',
              }
            : {
                title: 'اتفسّرت المبالغ',
                amount: null,
                action: flags ? 'راجع التكرار المحتمل.' : 'راجع البيانات الناقصة.',
              }
          : undefined;
    const state = { vault, records, items, remaining, check, stale, resolved, decision };
    return { ...row, status: stale ? ('review' as const) : row.status, review: state };
  });
  return { rows, ledger, invalid, available, cases };
}
export type ReviewItem = {
  subject: Subject;
  left: number;
  done: number;
  seen: string[];
  blocked: boolean;
};
export type ReviewModel = ReturnType<typeof indexReviews>;
export type ReviewedDay = ReviewModel['rows'][number]['review'];

export function possiblePeer(model: ReviewModel, item: ReviewItem, t: AccountantTransaction) {
  const { date, kind, gap } = item.subject;
  if (gap <= 0 || t.date === date || channels[methodOf(t)] !== kind) return null;
  const peer = model.cases.get(key(t.vault_code, t.date) + '/' + kind);
  return peer && peer.subject.gap < 0 && peer.left > 0 && !peer.blocked ? peer : null;
}
export function eligible(item: ReviewItem, vault: string, t: AccountantTransaction) {
  if (t.vault_code !== vault || t.is_offset_pair || t.amount <= 0) return false;
  const { date, kind, gap } = item.subject;
  if (!collection(kind)) return true;
  const method = channels[methodOf(t)];
  // A receipt already included on this side cannot explain a shortfall again.
  if (gap > 0) return !(t.date === date && method === kind);
  return t.date === date && method === kind;
}
export function totals(days: ReviewedDay[]) {
  const out = {
    short: { done: 0, left: 0 },
    extra: { done: 0, left: 0 },
    other: { done: 0, left: 0 },
  };
  for (const d of days)
    for (const i of d.items) {
      const target = !collection(i.subject.kind)
        ? out.other
        : i.subject.gap > 0
          ? out.short
          : out.extra;
      target.done += i.done;
      target.left += i.left;
    }
  return out;
}
