import { cairoDayOf } from '../time/cairoDateBoundary';
import { addDays } from '../shiftHandoverLedger';
import { SHIFT_TYPES } from '../shiftHandoverCoverage';
import type { AccountantTransaction } from '../accountantReport';
import { normalizeBranchName } from '../branch';
import {
  VAULT_BRANCH,
  receiptKind,
  handoverAmounts,
  handedCash,
  type HandoverShift,
} from '../shiftLedgerComparison';
import type { PurchaseBranch } from './ePlusReport';
import {
  monthSummary,
  supplierBalances,
  treasuryPayments,
  type PurchaseReviewData,
  type SupplierBalance,
  type SupplierBill,
} from './ledger';

type Range = { from: string; to: string };
type Sale = { saleDate: string; branch: string | null; netTotal: number; invoicesCount: number };
type Outcome = 'linked' | 'pending' | 'ignored' | 'conflict' | 'before';
export type Disbursement = {
  tx: AccountantTransaction;
  branch: PurchaseBranch;
  status: Outcome;
  conflictReason?: string;
  supplier?: string;
  name?: string;
  applies: { bill: SupplierBill; amount: number }[];
  outside: number;
  possibleManual: boolean;
};
const cents = (n: number) => Math.round(n * 100);
const total = <T>(rows: T[], get: (row: T) => number) =>
  rows.reduce((v, r) => v + cents(get(r)), 0) / 100;
const within = (d: string, r: Range) => d >= r.from && d <= r.to;
const manualKey = (code: string, branch: string, day: string, amount: number) =>
  JSON.stringify([code, branch, day, cents(amount)]);

/** Source reads must agree by transaction identity and financial fields. Never post by name. */
export function reconcileSupplierPayments(
  data: PurchaseReviewData,
  balances: SupplierBalance[],
  transactions: AccountantTransaction[],
  branches: PurchaseBranch[],
  range: Range
) {
  if (!Array.isArray(data.treasury) || !Array.isArray(data.links) || data.from > range.from)
    throw new Error('بيانات الربط غير مكتملة للفترة المطلوبة');
  const sources = data.treasury.filter((t) => branches.includes(t.branch) && within(t.day, range));
  const raw = new Map(sources.map((t) => [t.id, t]));
  const links = new Map(data.links.map((l) => [l.category, l]));
  const suppliers = new Map(data.suppliers.map((t) => [t.code, t]));
  const payments = new Map(treasuryPayments(data).map((p) => [p.id, p]));
  if (raw.size !== sources.length || links.size !== data.links.length)
    throw new Error('رقم الحركة أو تعريف البند مكرر. راجع المصدر.');
  const manual = new Set(
    data.payments
      .filter((p) => p.amount > 0)
      .map((p) => manualKey(p.supplier_code, p.branch, p.paid_on, p.amount))
  );
  const uses = new Map<string, Disbursement['applies']>();
  for (const balance of balances)
    for (const bill of balance.bills)
      for (const part of bill.settlements ?? []) {
        if (part.payment.source !== 'treasury') continue;
        const list = uses.get(part.payment.id) ?? [];
        list.push({ bill, amount: part.amount });
        uses.set(part.payment.id, list);
      }
  const result: Disbursement[] = [];
  const visited = new Set<string>();
  for (const tx of transactions) {
    const branch = VAULT_BRANCH[tx.vault_code];
    if (
      !branches.includes(branch) ||
      !within(tx.date, range) ||
      tx.direction !== 'out' ||
      tx.is_offset_pair ||
      !['شركات', 'مخازن'].includes(tx.classification)
    )
      continue;
    if (!tx.id || visited.has(tx.id)) throw new Error('حركة صرف بدون رقم فريد. راجع المصدر.');
    visited.add(tx.id);
    const source = raw.get(tx.id),
      category = tx.category_name?.trim() ?? '';
    const link = links.get(category),
      payment = payments.get(`treasury:${tx.id}`);
    const supplier = payment && suppliers.get(payment.supplier_code);
    const differences = source && [
      source.branch !== branch && 'الفرع',
      source.day !== tx.date && 'التاريخ',
      cents(source.amount) !== cents(tx.amount) && 'المبلغ',
      source.category !== category && 'البند',
    ].filter(Boolean);
    let status: Outcome = 'conflict';
    let conflictReason: string | undefined;
    if (!source) conflictReason = 'رقم حركة الخزنة غير موجود في بيانات المشتريات.';
    else if (differences?.length) conflictReason = 'اختلاف بين الخزنة والمشتريات في ' + differences.join(' و') + '.';
    else if (link?.ignored) status = 'ignored';
    else if (data.track_from && tx.date < data.track_from) status = 'before';
    else if (!link) status = 'pending';
    else if (supplier && !supplier.excluded) status = 'linked';
    else conflictReason = 'البند مربوط لكن حساب المورد غير متاح أو مستبعد من المتابعة.';
    const match = status === 'linked' ? payment : undefined;
    const applies = match ? (uses.get(match.id) ?? []) : [];
    result.push({
      tx,
      branch,
      status,
      ...(conflictReason ? { conflictReason } : {}),
      supplier: match?.supplier_code,
      name: match ? supplier?.name : undefined,
      applies,
      outside: match ? (cents(tx.amount) - cents(total(applies, (x) => x.amount))) / 100 : 0,
      possibleManual:
        !!match && manual.has(manualKey(match.supplier_code, branch, tx.date, tx.amount)),
    });
  }
  return { rows: result, missing: sources.filter((t) => !visited.has(t.id)) };
}

/** Period selects final due dates, not dates of purchase/payment. Today has not closed yet. */
export function duePerformance(
  balances: SupplierBalance[],
  branches: PurchaseBranch[],
  range: Range,
  today: string
) {
  const cohort = balances
    .filter((b) => branches.includes(b.branch))
    .flatMap((s) => s.bills.map((bill) => ({ name: s.name, bill })))
    .filter(({ bill: b }) => b.amount > 0 && b.last < today && within(b.last, range));
  const complete = cohort.filter(({ bill }) => !bill.partial);
  const rows = complete.map(({ name, bill }) => {
    const posted = (bill.settlements ?? []).filter((x) => x.payment.paid_on <= today);
    const early = total(
      posted.filter((x) => x.payment.paid_on <= bill.last),
      (x) => x.amount
    );
    const late = total(
      posted.filter((x) => x.payment.paid_on > bill.last),
      (x) => x.amount
    );
    return {
      name,
      bill,
      early,
      late,
      open: (cents(bill.amount) - cents(early) - cents(late)) / 100,
    };
  });
  const due = total(rows, (r) => r.bill.amount),
    onTime = total(rows, (r) => r.early);
  return {
    rows,
    due,
    onTime,
    late: total(rows, (r) => r.late),
    open: total(rows, (r) => r.open),
    partial: cohort.length - complete.length,
    percent: due > 0 ? (100 * onTime) / due : null,
  };
}

export function reconcilePeriod(
  data: PurchaseReviewData,
  txs: AccountantTransaction[],
  shifts: HandoverShift[],
  sales: Sale[] | null,
  branches: PurchaseBranch[],
  range: Range
) {
  const tx = txs.filter(
    (t) => within(t.date, range) && branches.includes(VAULT_BRANCH[t.vault_code])
  );
  if (
    tx.some((t) => !t.id || t.amount == null || !Number.isFinite(Number(t.amount))) ||
    new Set(tx.map((t) => t.id)).size !== tx.length
  )
    throw new Error('قيد خزنة ناقص أو مكرر. حدّث التقرير.');
  const balances = supplierBalances(data);
  const { rows, missing } = reconcileSupplierPayments(data, balances, tx, branches, range);
  const groups = new Map<
    string,
    {
      branch: PurchaseBranch;
      code: string;
      name: string;
      entries: Disbursement[];
      invoices: number;
      net: number;
    }
  >();
  const group = (code: string, name: string, branch: PurchaseBranch) => {
    const key = JSON.stringify([code, branch]);
    if (!groups.has(key)) groups.set(key, { branch, code, name, entries: [], invoices: 0, net: 0 });
    return groups.get(key)!;
  };
  for (const item of monthSummary(data, range).suppliers) {
    if (!branches.includes(item.branch)) continue;
    const g = group(item.code, item.name, item.branch);
    g.invoices = item.invoices;
    g.net = item.net;
  }
  for (const item of rows) {
    if (item.supplier && item.name) group(item.supplier, item.name, item.branch).entries.push(item);
  }
  const suppliers = [...groups.values()]
    .map((g) => ({ ...g, paid: total(g.entries, (x) => x.tx.amount) }))
    .sort((a, b) => b.paid - a.paid || b.net - a.net);
  const counts = (status: Outcome) =>
    total(
      rows.filter((r) => r.status === status),
      (r) => r.tx.amount
    );
  const linked = counts('linked'),
    pending = counts('pending'),
    review = counts('conflict') + counts('before');
  const issued = total(
    rows.filter((r) => r.status !== 'ignored'),
    (r) => r.tx.amount
  );
  const receipts = tx.filter((t) => receiptKind(t) !== null);
  const received = total(receipts, (t) => t.amount);
  const otherIn = total(
    tx.filter((t) => t.direction === 'in' && !receiptKind(t)),
    (t) => t.amount
  );
  const otherOut =
    total(
      tx.filter((t) => t.direction === 'out'),
      (t) => t.amount
    ) - issued;
  const dayRows = new Map<
    string,
    {
      date: string;
      branch: PurchaseBranch;
      net: number | null;
      count: number;
      shifts: HandoverShift[];
      receipts: AccountantTransaction[];
      payments: Disbursement[];
    }
  >();
  const get = (date: string, branch: PurchaseBranch) => {
    const key = date + ':' + branch;
    if (!dayRows.has(key))
      dayRows.set(key, {
        date,
        branch,
        net: null,
        count: 0,
        shifts: [],
        receipts: [],
        payments: [],
      });
    return dayRows.get(key)!;
  };
  for (const a of sales ?? []) {
    const b = normalizeBranchName(a.branch) as PurchaseBranch;
    if (!within(a.saleDate, range) || !branches.includes(b)) continue;
    const d = get(a.saleDate, b);
    d.net = (d.net ?? 0) + a.netTotal;
    d.count += a.invoicesCount;
  }
  for (const s of shifts)
    if (
      !s.is_archived &&
      within(s.shift_date, range) &&
      branches.includes(s.branch as PurchaseBranch)
    )
      get(s.shift_date, s.branch as PurchaseBranch).shifts.push(s);
  const byDay = new Map<string, AccountantTransaction[]>();
  for (const t of tx) {
    const d = get(t.date, VAULT_BRANCH[t.vault_code]);
    if (receiptKind(t)) d.receipts.push(t);
    const key = d.date + ':' + d.branch;
    const list = byDay.get(key) ?? [];
    list.push(t);
    byDay.set(key, list);
  }
  for (const r of rows) if (r.status !== 'ignored') get(r.tx.date, r.branch).payments.push(r);
  const days = [...dayRows.values()]
    .sort((a, b) => b.date.localeCompare(a.date) || a.branch.localeCompare(b.branch))
    .map((d) => {
      const amounts = d.shifts.map(handoverAmounts);
      const handed = total(d.shifts, handedCash);
      const transfers = total(amounts, (x) => x.transfers);
      const recordedCash = total(
        d.receipts.filter((t) => receiptKind(t) === 'cash'),
        (t) => t.amount
      );
      const received = total(d.receipts, (t) => t.amount);
      return {
        ...d,
        ledger: byDay.get(d.date + ':' + d.branch) ?? [],
        absent: SHIFT_TYPES.filter((k) => !d.shifts.some((s) => s.shift_type === k)),
        repeated: SHIFT_TYPES.filter((k) => d.shifts.filter((s) => s.shift_type === k).length > 1),
        shiftSales: total(amounts, (x) => x.sales),
        netShifts: (cents(handed) + cents(transfers)) / 100,
        received,
        cashExpenses: total(amounts, (x) => x.cashExpenses),
        expectedCash: total(amounts, (x) => x.toAccountant),
        estimatedCount: d.shifts.filter((s) => s.cash_handover == null).length,
        handed,
        transfers,
        recordedCash,
        recordedElectronic: (cents(received) - cents(recordedCash)) / 100,
        issued: total(d.payments, (x) => x.tx.amount),
      };
    });
  const scopedShifts = days.flatMap((d) => d.shifts);
  if (new Set(scopedShifts.map((s) => s.id)).size !== scopedShifts.length)
    throw new Error('نفس معرّف التسليم ظهر مرتين. حدّث بيانات الشيفتات.');
  return {
    trace: traceCollections(tx, scopedShifts, range.to),
    days,
    suppliers,
    rows,
    missing,
    received,
    issued,
    linked,
    pending,
    review,
    otherIn,
    otherOut,
    net: days.some((d) => d.net !== null) ? total(days, (d) => d.net ?? 0) : null,
    cashExpenses: total(days, (d) => d.cashExpenses),
    expectedCash: total(days, (d) => d.expectedCash),
    estimatedCount: days.reduce((n, d) => n + d.estimatedCount, 0),
    handed: total(days, (d) => d.handed),
    transfers: total(days, (d) => d.transfers),
    recordedCash: total(days, (d) => d.recordedCash),
    recordedElectronic: total(days, (d) => d.recordedElectronic),
    shiftSales: days.some((d) => d.shifts.length) ? total(days, (d) => d.shiftSales) : null,
    netShifts: days.some((d) => d.shifts.length) ? total(days, (d) => d.netShifts) : null,
    plan: duePerformance(balances, branches, range, data.today),
  };
}

// This projection only annotates already filtered rows. Never apply a wallet
// payment to a supplier or a staff account based on amount or name similarity.
export const methods = ['فودافون كاش', 'إنستا باي', 'فيزا', 'كاش', 'أخرى'] as const;
export function methodOf(t: AccountantTransaction) {
  const kind = receiptKind(t);
  if (kind === 'cash') return 3;
  if (kind === 'visaNote') return 2;
  if (kind !== 'electronic') return -1;
  return ['فودافون كاش', 'انستا', 'فيزا'].indexOf(t.category_name?.trim() ?? '');
}
export function traceCollections(
  tx: AccountantTransaction[],
  shifts: HandoverShift[],
  cutoff: string
) {
  const receipts = tx.filter((t) => receiptKind(t) !== null);
  const rows = shifts.map((s) => {
    const m = handoverAmounts(s);
    const closed = cairoDayOf(s.recorded_at);
    return { s, closed, m, parts: [m.vodafone, m.insta, m.visa, handedCash(s), m.other] };
  });
  const channels = methods.map((name, i) => {
    const entries = receipts.filter((t) => methodOf(t) === i);
    const recorded = i === 4 ? null : total(entries, (t) => t.amount);
    const submitted = rows.length ? total(rows, (r) => r.parts[i]) : null;
    return {
      name,
      entries,
      recorded,
      submitted,
      gap:
        recorded === null || submitted === null ? null : (cents(submitted) - cents(recorded)) / 100,
    };
  });
  const card = rows.filter((r) => r.m.visa !== 0);
  const aged = card.filter((r) => r.closed && addDays(r.closed, 3) <= cutoff);
  const window = card.filter((r) => r.closed && addDays(r.closed, 2) === cutoff);
  const recent = card.filter((r) => r.closed && addDays(r.closed, 2) > cutoff);
  const visaSum = (a: typeof rows) => (rows.length ? total(a, (r) => r.m.visa) : null);
  const visa = {
    aged: visaSum(aged),
    window: visaSum(window),
    recent: visaSum(recent),
    unknown: visaSum(card.filter((r) => !r.closed)),
    candidates: channels[2].entries.map((t) => {
      const eligible = card.filter(
        (r) =>
          r.s.branch === VAULT_BRANCH[t.vault_code] &&
          r.closed &&
          addDays(r.closed, 2) <= t.date &&
          addDays(r.closed, 3) >= t.date
      );
      return { t, eligible, amount: visaSum(eligible) };
    }),
  };
  const byRow = new Map<string, AccountantTransaction[]>();
  for (const t of tx) {
    const ref = t.source_details?.source_row;
    if (ref == null) continue;
    const key = JSON.stringify([
      t.vault_code,
      t.date,
      t.source_details?.source_sheet,
      t.source_details?.import_batch,
      ref,
    ]);
    const list = byRow.get(key) ?? [];
    list.push(t);
    byRow.set(key, list);
  }
  const pairs = [...byRow.values()]
    .filter(
      (v) =>
        v.length === 2 &&
        v[0].direction !== v[1].direction &&
        cents(v[0].amount) === cents(v[1].amount)
    )
    .map((v) => ({
      incoming: v.find((t) => t.direction === 'in')!,
      outgoing: v.find((t) => t.direction === 'out')!,
    }));
  const advances = tx.filter(
    (t) =>
      t.direction === 'out' &&
      /سلف(?:ة|ه|ات)?(?:\s|$)/.test(((t.category_name ?? '') + ' ' + (t.description ?? '')).trim())
  );
  const groups = new Map<string, AccountantTransaction[]>();
  for (const t of tx) {
    const key = (t.direction === 'in' ? 'وارد' : 'صادر') + ' · ' + (t.classification || 'غير مصنف');
    const list = groups.get(key) ?? [];
    list.push(t);
    groups.set(key, list);
  }
  return {
    channels,
    visa,
    pairs,
    rows,
    advances,
    advancesTotal: total(advances, (t) => t.amount),
    groups: [...groups].map(([name, entries]) => ({
      name,
      entries,
      amount: total(entries, (t) => t.amount),
    })),
    incoming: total(
      tx.filter((t) => t.direction === 'in'),
      (t) => t.amount
    ),
    outgoing: total(
      tx.filter((t) => t.direction === 'out'),
      (t) => t.amount
    ),
  };
}
