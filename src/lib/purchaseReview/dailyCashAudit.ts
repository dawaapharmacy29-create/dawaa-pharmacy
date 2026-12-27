import type { AccountantReport, AccountantTransaction } from '../accountantReport';
import { normalizeBranchName } from '../branch';
import { addDays } from '../shiftHandoverLedger';
import { SHIFT_TYPES } from '../shiftHandoverCoverage';
import { VAULT_BRANCH, type HandoverShift } from '../shiftLedgerComparison';
import { methodOf, traceCollections } from './reconciliation';

export type DailySale = {
  saleDate: string;
  branch: string | null;
  netTotal: number;
  invoicesCount: number;
};
export type AuditMonth = {
  report: AccountantReport;
  shifts: HandoverShift[];
  sales: DailySale[] | null;
};
const cents = (n: number) => {
  if (!Number.isFinite(n)) throw new Error('مبلغ غير صالح في المصدر');
  return Math.round(n * 100);
};
const sum = <T>(rows: T[], get: (x: T) => number) => rows.reduce((n, r) => n + get(r), 0);
export const auditMonths = (from: string, to: string) => {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(from) || !/^\d{4}-(0[1-9]|1[0-2])$/.test(to) || from > to)
    throw new Error('اختار فترة شهرية صحيحة');
  const result: string[] = [];
  for (let m = from; m <= to; ) {
    if (result.length === 12) throw new Error('اختار ١٢ شهر أو أقل');
    result.push(m);
    m = addDays(m + '-28', 4).slice(0, 7);
  }
  return result;
};

type Trace = ReturnType<typeof traceCollections>;
type Allocation = {
  receipt: AccountantTransaction;
  shift: Trace['rows'][number]['s'];
  amount: number;
};
/** An optimistic, chronological scenario, never a bank-confirmed allocation. Amounts in cents. */
export function estimateCardSettlement(trace: Trace, cutoff: string) {
  const cards = trace.rows.filter((r) => r.parts[2] !== 0);
  const receipts = trace.channels[2].entries.filter((t) => t.date <= cutoff);
  if (cards.some((r) => r.parts[2] < 0) || receipts.some((t) => t.amount < 0)) return null; // refunds need explicit bank evidence
  const lots = cards
    .filter((r) => r.closed && r.closed <= cutoff)
    .map((r) => ({ ...r, remaining: cents(r.parts[2]) }))
    .sort((a, b) => a.closed!.localeCompare(b.closed!) || a.s.id.localeCompare(b.s.id));
  const allocations: Allocation[] = [];
  const unassigned: { receipt: AccountantTransaction; amount: number }[] = [];
  let cursor = 0;
  for (const receipt of [...receipts].sort(
    (a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id)
  )) {
    let left = cents(receipt.amount);
    while (left > 0 && cursor < lots.length && addDays(lots[cursor].closed!, 2) <= receipt.date) {
      const lot = lots[cursor];
      const amount = Math.min(left, lot.remaining);
      if (amount > 0) allocations.push({ receipt, shift: lot.s, amount });
      left -= amount;
      lot.remaining -= amount;
      if (lot.remaining === 0) cursor++;
    }
    if (left > 0) unassigned.push({ receipt, amount: left });
  }
  const overdue = lots.filter((r) => addDays(r.closed!, 3) <= cutoff && r.remaining > 0);
  return {
    allocations,
    unassigned,
    overdue,
    older: sum(overdue, (r) => r.remaining),
    pending: sum(
      lots.filter((r) => addDays(r.closed!, 3) > cutoff),
      (r) => r.remaining
    ),
    unknown: sum(
      cards.filter((r) => !r.closed || r.closed > cutoff),
      (r) => cents(r.parts[2])
    ),
  };
}

export function dailyCashAudit(months: AuditMonth[], vaultCodes: string[]) {
  const ordered = [...months].sort((a, b) => a.report.month.localeCompare(b.report.month));
  const seen = new Set<string>();
  for (const month of ordered) {
    for (const row of month.report.transactions) {
      if (!row.id || seen.has('t:' + row.id) || row.date.slice(0, 7) !== month.report.month)
        throw new Error('تكرار أو تاريخ قيد خارج الشهر؛ أعد التحميل');
      seen.add('t:' + row.id);
    }
    for (const row of month.shifts) {
      if (!row.id || seen.has('s:' + row.id) || row.shift_date.slice(0, 7) !== month.report.month)
        throw new Error('تكرار أو تاريخ شيفت خارج الشهر؛ أعد التحميل');
      seen.add('s:' + row.id);
    }
  }
  return vaultCodes
    .filter((v) => VAULT_BRANCH[v])
    .map((vaultCode) => {
      const branch = VAULT_BRANCH[vaultCode];
      let running = 0;
      const days = ordered.flatMap(({ report, shifts, sales }) => {
        const vault = report.vaults.find((v) => v.code === vaultCode);
        const month = report.month;
        const tx = report.transactions.filter((t) => t.vault_code === vaultCode);
        const work = shifts.filter((s) => s.branch === branch && !s.is_archived);
        const end = report.today;
        const result = [];
        for (
          let date = month + '-01';
          date.slice(0, 7) === month && date <= end;
          date = addDays(date, 1)
        ) {
          const rows = work.filter((s) => s.shift_date === date);
          const ledger = tx.filter((t) => t.date === date);
          const covered =
            !!vault?.opening_date &&
            !!vault.last_date &&
            date >= vault.opening_date &&
            date <= vault.last_date;
          const trace = traceCollections(ledger, rows, date);
          const handover = rows.length ? sum(trace.rows, (r) => sum(r.parts, cents)) : null;
          const shiftSales = rows.length ? sum(trace.rows, (r) => cents(r.m.sales)) : null;
          const drawer = sum(trace.rows, (r) => cents(r.m.cashExpenses));
          const incoming = sum(
            ledger.filter((t) => methodOf(t) >= 0),
            (t) => cents(t.amount)
          );
          const gap = covered && handover !== null ? handover - incoming : null;
          if (covered) running += (handover ?? 0) - incoming;
          const invoice = sales?.filter(
            (s) => s.saleDate === date && normalizeBranchName(s.branch) === branch
          );
          const invoiceTotal = invoice?.length ? sum(invoice, (s) => cents(s.netTotal)) : null;
          const missing = SHIFT_TYPES.filter((type) => !rows.some((s) => s.shift_type === type));
          const repeated = SHIFT_TYPES.filter(
            (type) => rows.filter((s) => s.shift_type === type).length > 1
          );
          const suppliers = ledger.filter(
            (t) =>
              t.direction === 'out' &&
              !t.is_offset_pair &&
              ['شركات', 'مخازن'].includes(t.classification)
          );
          const equalCash = trace.channels[3].entries.filter((t, i, a) =>
            a.some((x, j) => i !== j && cents(x.amount) === cents(t.amount))
          );
          const reasons = [];
          if (!covered) reasons.push('خارج تغطية الخزنة');
          if (missing.length) reasons.push('إقفال غير ظاهر: ' + missing.join('، '));
          if (repeated.length) reasons.push('إقفال مكرر بالاسم');
          if (invoiceTotal !== null && shiftSales !== null && invoiceTotal !== shiftSales)
            reasons.push('فرق بين الفواتير والإقفالات');
          if (drawer) reasons.push('مصروف درج مسجل');
          if (shiftSales !== null && handover !== null && shiftSales - drawer !== handover)
            reasons.push('اختلاف تقسيم أو تسليم الكاش');
          if (covered && rows.length && incoming === 0) reasons.push('لا توريد بيع في نفس اليوم');
          if (equalCash.length) reasons.push('قيود كاش متساوية تحتاج مراجعة');
          if (rows.some((s) => s.cash_handover == null)) reasons.push('جزء من التسليم تقديري');
          if (trace.channels[4].submitted) reasons.push('تحويلات بلا بند مستقل');
          if ((trace.channels[1].gap ?? 0) > 0)
            reasons.push('فرق إنستا؛ راجع توقيت أو حساب التحويل');
          if ((trace.channels[2].gap ?? 0) > 0) reasons.push('فرق فيزا؛ راجع الإقفال والتسوية');
          if ((trace.channels[0].gap ?? 0) > 0) reasons.push('فرق محفظة؛ مصدر الصرف يحتاج مرجع');
          if ((trace.channels[3].gap ?? 0) < 0)
            reasons.push('زيادة وارد كاش؛ تاريخ التوريد أو المصدر غير محدد');
          if (!reasons.length && gap !== null && gap !== 0) reasons.push('فرق تحصيل يحتاج مرجع');
          result.push({
            date,
            branch,
            covered,
            trace,
            ledger,
            handover,
            shiftSales,
            drawer,
            incoming,
            gap,
            invoiceTotal,
            missing,
            repeated,
            suppliers,
            equalCash,
            reasons,
            running: covered ? running : null,
          });
        }
        return result;
      });
      const covered = days.filter((d) => d.covered);
      const cutoff = covered.at(-1)?.date ?? null;
      const tx = covered.flatMap((d) => d.ledger);
      const shifts = covered.flatMap((d) => d.trace.rows.map((r) => r.s));
      const trace = traceCollections(tx, shifts, cutoff ?? '');
      const comparable = days.filter((d) => d.gap !== null);
      // Period aggregates include all recorded receipts inside treasury coverage; days with no handovers are flagged separately.
      const monthly = ordered.map(({ report }) => {
        const rows = days.filter((d) => d.date.startsWith(report.month) && d.covered);
        const paired = rows.filter((d) => d.gap !== null);
        return {
          month: report.month,
          days: rows.length,
          paired: paired.length,
          sales: paired.length ? sum(paired, (d) => d.shiftSales ?? 0) : null,
          invoiceDays: rows.filter((d) => d.invoiceTotal !== null).length,
          invoice: rows.some((d) => d.invoiceTotal !== null)
            ? sum(rows, (d) => d.invoiceTotal ?? 0)
            : null,
          handover: paired.length ? sum(paired, (d) => d.handover ?? 0) : null,
          incoming: rows.length ? sum(rows, (d) => d.incoming) : null,
          gap: paired.length
            ? sum(paired, (d) => d.handover ?? 0) - sum(rows, (d) => d.incoming)
            : null,
          missing: sum(rows, (d) => d.missing.length),
          unmatchedDayReceipts: sum(
            rows.filter((d) => d.gap === null),
            (d) => d.incoming
          ),
          issued: sum(
            rows.flatMap((d) => d.suppliers),
            (t) => cents(t.amount)
          ),
          stale: !!report.last_error,
        };
      });
      return {
        vaultCode,
        branch,
        days,
        monthly,
        cutoff,
        trace,
        comparable: comparable.length,
        card:
          cutoff && covered.length && shifts.length ? estimateCardSettlement(trace, cutoff) : null,
        gap: comparable.length
          ? sum(comparable, (d) => d.handover ?? 0) - sum(covered, (d) => d.incoming)
          : null,
        incomingWithoutShifts: sum(
          covered.filter((d) => d.gap === null),
          (d) => d.incoming
        ),
      };
    });
}
