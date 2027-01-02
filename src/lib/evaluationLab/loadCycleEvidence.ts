import { supabase } from '@/lib/supabase';
import { fetchAllOrderedPages, type PageQuery } from '@/lib/fetchAllOrderedPages';
import { OFFICIAL_REVIEW_COLUMNS, conversationReviewScore100, selectOfficialConversationReviews } from '@/lib/evaluations/officialConversationReview';
import { staffIdentityKey } from '@/lib/staff/staffIdentityKey';
import { canonicalStaffRole } from '@/lib/staff/staffRoleCapabilities';
import { cairoDateBoundaryIso } from '@/lib/time/cairoDateBoundary';
import type { BrainRequest, LabEvidence } from './buildCycleScores';
import { selectInvoiceCycleWindow } from '@/lib/readModels/invoiceRecordReadModel';
import { INCENTIVE_3000_FROM, invoiceShiftOf, isInternalCustomerCode } from './catalog';
import { EARNED_RULES } from './earnedIncentive';
import { cairoWallMs } from './hourlyTarget';
import { expectedInventoryWeeks, type InventoryItemEvidence, type InventorySessionEvidence } from './inventoryAccuracy';
import { FULFILLMENT_WINDOW_DAYS, matchRequestFulfillment, type FulfillmentItem, type FulfillmentResult } from './requestFulfillment';
import type { ViolationCategory } from './complianceFactor';

// Read-only, bounded evidence for one 26→25 cycle. Every read is filtered by the cycle and
// capped; a failed read throws (the lab shows the outage instead of scoring zeros).

type Row = Record<string, unknown>;
const text = (value: unknown) => String(value ?? '').trim();
const num = (value: unknown) => (Number.isFinite(Number(value)) ? Number(value) : 0);

async function pages(build: () => PageQuery, maxRows: number, label: string): Promise<Row[]> {
  const { data, error } = await fetchAllOrderedPages<Row>(build, { orderColumn: 'id', maxRows, limitError: `${label}_limit_reached` });
  if (error) throw new Error(`${label}: ${error.message || 'تعذر التحميل'}`);
  return data || [];
}

type CountedQuery = PromiseLike<{ count: number | null; error: { message?: string } | null }>;
type RangedQuery = { order: (column: string, options: { ascending: boolean }) => RangedQuery; range: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message?: string } | null }> };

const PAGE = 1000;
const CONCURRENCY = 6;

/**
 * Closed-cycle rows fetched page-parallel: one exact count, then every page at once (bounded
 * concurrency) instead of 1000-row pages one after another. A closed cycle does not change, so
 * the pages are consistent; rows are de-duplicated by id and the total must match the count.
 */
async function parallelPages(
  select: (columns: string, options?: { count: 'exact'; head: true }) => unknown,
  columns: string,
  maxRows: number,
  label: string,
  /** Deterministic order matching an index, so each page is an index range, not a table scan. */
  orderColumns: string[] = ['id'],
): Promise<Row[]> {
  const counted = await (select('id', { count: 'exact', head: true }) as CountedQuery);
  if (counted.error) throw new Error(`${label}: ${counted.error.message || 'تعذر العدّ'}`);
  const total = counted.count ?? 0;
  if (total > maxRows) throw new Error(`${label}_limit_reached`);
  const offsets = Array.from({ length: Math.ceil(total / PAGE) }, (_, i) => i * PAGE);
  const chunks: Row[][] = new Array(offsets.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, offsets.length) }, async () => {
    while (next < offsets.length) {
      const index = next++;
      const ordered = orderColumns.reduce((query, column) => query.order(column, { ascending: true }), select(columns) as RangedQuery);
      const { data, error } = await ordered.range(offsets[index], offsets[index] + PAGE - 1);
      if (error) throw new Error(`${label}: ${error.message || 'تعذر التحميل'}`);
      chunks[index] = (data || []) as Row[];
    }
  }));
  const rows = [...new Map(chunks.flat().map((row) => [text(row.id), row])).values()];
  if (rows.length !== total) throw new Error(`${label}: عدد الصفوف تغيّر أثناء التحميل (${rows.length}/${total})`);
  return rows;
}

/** Shift of the invoice's real timestamp (invoice_date is often a date at midnight). */
function cairoShift(value: unknown): string | null {
  const wall = cairoWallMs(text(value));
  return wall === null ? null : invoiceShiftOf(new Date(wall).getUTCHours());
}

/**
 * Cycle invoices read one Cairo day at a time (bounded concurrency) instead of deep offset pages:
 * each day is a short index range, so columns outside the covering index (invoice_datetime,
 * line_items_count) never force the database to walk every earlier row. A day larger than one
 * page continues with offset pages inside that day only. The total must match one exact count.
 */
async function dailyInvoiceWindows(cycle: LabCycle, columns: string, maxRows: number): Promise<Row[]> {
  const startAt = cairoDateBoundaryIso(cycle.start);
  const endAt = cairoDateBoundaryIso(cycle.endExclusive);
  const counted = await (selectInvoiceCycleWindow('id', { count: 'exact', head: true }, startAt, endAt) as unknown as CountedQuery);
  if (counted.error) throw new Error(`sales_invoices: ${counted.error.message || 'تعذر العدّ'}`);
  const total = counted.count ?? 0;
  if (total > maxRows) throw new Error('sales_invoices_limit_reached');
  const days: string[] = [];
  for (let at = Date.parse(`${cycle.start}T00:00:00Z`); at < Date.parse(`${cycle.endExclusive}T00:00:00Z`); at += 864e5) {
    days.push(new Date(at).toISOString().slice(0, 10));
  }
  const nextDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 864e5).toISOString().slice(0, 10);
  const chunks: Row[][] = new Array(days.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, days.length) }, async () => {
    while (next < days.length) {
      const index = next++;
      const from = cairoDateBoundaryIso(days[index]);
      const to = cairoDateBoundaryIso(nextDay(days[index]));
      const rows: Row[] = [];
      for (let offset = 0; ; offset += PAGE) {
        const { data, error } = await (selectInvoiceCycleWindow(columns, undefined, from, to) as unknown as RangedQuery)
          .order('invoice_date', { ascending: true }).order('id', { ascending: true }).range(offset, offset + PAGE - 1);
        if (error) throw new Error(`sales_invoices: ${error.message || 'تعذر التحميل'}`);
        const page = (data || []) as Row[];
        rows.push(...page);
        if (page.length < PAGE) break;
      }
      chunks[index] = rows;
    }
  }));
  const rows = [...new Map(chunks.flat().map((row) => [text(row.id), row])).values()];
  if (rows.length !== total) throw new Error(`sales_invoices: عدد الصفوف تغيّر أثناء التحميل (${rows.length}/${total})`);
  return rows;
}

/** Column order of get_evaluation_lab_invoices_v1 rows (one array per invoice). */
export const EVALUATION_LAB_INVOICE_COLUMNS = ['id', 'staff_id', 'net_amount', 'total_amount', 'customer_code', 'branch',
  'delivery_staff', 'sale_date', 'invoice_datetime', 'line_items_count', 'discount_amount'] as const;

/** Rows of get_evaluation_lab_invoices_v1 as objects keyed like the table's columns. */
export function invoiceRowsFromRpc(data: unknown): Row[] {
  if (!Array.isArray(data)) throw new Error('sales_invoices: شكل غير متوقع');
  return data.map((values) => {
    const list = Array.isArray(values) ? values : [];
    return Object.fromEntries(EVALUATION_LAB_INVOICE_COLUMNS.map((column, index) => [column, list[index] ?? null]));
  });
}

/**
 * The cycle's invoices in one server call (2026-11-18: ~55 day requests per cycle made the lab take
 * minutes). Falls back to the day-by-day read when the function is missing or refuses this session.
 */
async function cycleInvoices(cycle: LabCycle, columns: string, maxRows: number): Promise<Row[]> {
  const { data, error } = await supabase.rpc('get_evaluation_lab_invoices_v1', { p_start: cycle.start, p_end_exclusive: cycle.endExclusive });
  if (error) return dailyInvoiceWindows(cycle, columns, maxRows);
  const rows = invoiceRowsFromRpc(data);
  if (rows.length > maxRows) throw new Error('sales_invoices_limit_reached');
  return rows;
}

/**
 * The cycle's canonical conversation reviews in one server call; the paged read of the view is the
 * fallback (its row policies can hit the statement timeout on a busy database).
 */
async function cycleReviews(startAt: string, endAt: string, cycle: LabCycle): Promise<Row[]> {
  const { data, error } = await supabase.rpc('get_evaluation_lab_reviews_v1', { p_start: cycle.start, p_end_exclusive: cycle.endExclusive });
  if (!error && Array.isArray(data)) return data as Row[];
  return pages(() => supabase.from('conversation_sales_reviews_canonical_v2')
    .select(['id', 'staff_id', 'doctor_id', ...OFFICIAL_REVIEW_COLUMNS].join(','))
    .gte('conversation_date', startAt).lt('conversation_date', endAt) as unknown as PageQuery, 10000, 'reviews');
}

/**
 * Customer requests the Master Brain proposed from WhatsApp conversations that started in the
 * cycle. Read-only and bounded; null when this session cannot read the sources (the axis then
 * reports "not measurable" instead of failing the cycle).
 */
async function loadBrainRequests(startAt: string, endAt: string): Promise<BrainRequest[] | null> {
  try {
    const sources = await pages(() => supabase.from('whatsapp_review_sources')
      .select('id,conversation_started_at,conversation_ended_at')
      .gte('conversation_started_at', startAt).lt('conversation_started_at', endAt) as unknown as PageQuery, 20000, 'brain_sources');
    const bySource = new Map(sources.map((row) => [text(row.id), row]));
    const ids = [...bySource.keys()];
    const out: BrainRequest[] = [];
    for (let i = 0; i < ids.length; i += 200) {
      const chunk = ids.slice(i, i + 200);
      const actions = await pages(() => supabase.from('whatsapp_conversation_actions')
        .select('id,source_id,staff_id,customer_id,customer_code,customer_phone,product_code,product_name,status,target_table,target_id,payload')
        .eq('action_type', 'customer_request').in('source_id', chunk) as unknown as PageQuery, 20000, 'brain_requests');
      for (const row of actions) {
        const source = bySource.get(text(row.source_id));
        if (!source || !text(source.conversation_started_at)) continue;
        out.push({
          id: text(row.id),
          staffId: text(row.staff_id) || null,
          customerId: text(row.customer_id) || null,
          customerCode: text(row.customer_code) || null,
          customerPhone: text(row.customer_phone) || null,
          productCode: text(row.product_code) || null,
          productName: text(row.product_name) || null,
          status: text(row.status) || null,
          targetId: text(row.target_table) === 'customer_requests' ? text(row.target_id) || null : null,
          conversationStartedAt: text(source.conversation_started_at),
          conversationEndedAt: text(source.conversation_ended_at) || null,
          // Stored by the projector since identity-pending persistence; older rows fall back to the conversation window.
          requestedAt: text((row.payload as Record<string, unknown> | null)?.requestedAt) || null,
        });
      }
    }
    return out;
  } catch {
    return null;
  }
}

/**
 * Customer requests of the cycle matched to the invoice items of the same customers, from the
 * request time up to 14 days after the cycle end (read-only, bounded, chunked by customer code).
 * null when this session cannot read the items or the catalog.
 */
async function loadFulfillment(requestRows: Row[], startAt: string, endAt: string): Promise<FulfillmentResult[] | null> {
  try {
    const codes = [...new Set(requestRows.map((row) => text(row.customer_code)).filter((code) => code && !/^[0\s.-]*$/.test(code)))];
    const until = new Date(Math.min(Date.now(), Date.parse(endAt) + FULFILLMENT_WINDOW_DAYS * 864e5)).toISOString();
    const items: FulfillmentItem[] = [];
    // Chunks of customer codes read side by side (each one walks the same date range).
    const chunks = Array.from({ length: Math.ceil(codes.length / 100) }, (_, i) => codes.slice(i * 100, i * 100 + 100));
    const results: Row[][] = new Array(chunks.length);
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(3, chunks.length) }, async () => {
      while (next < chunks.length) {
        const index = next++;
        results[index] = await pages(() => supabase.from('sales_invoice_items_v21')
          .select('id,invoice_id,invoice_date,customer_code,product_id,product_code,product_name,quantity')
          .in('customer_code', chunks[index]).gte('invoice_date', new Date(Date.parse(startAt) - 36e5).toISOString()).lt('invoice_date', until) as unknown as PageQuery,
          20000, 'request_fulfillment_items');
      }
    }));
    for (const rows of results) {
      for (const row of rows) {
        items.push({
          customerCode: text(row.customer_code) || null,
          invoiceAt: text(row.invoice_date),
          invoiceId: text(row.invoice_id) || null,
          productId: text(row.product_id) || null,
          productCode: text(row.product_code) || null,
          productName: text(row.product_name) || null,
          quantity: row.quantity == null ? null : num(row.quantity),
        });
      }
    }
    return matchRequestFulfillment(requestRows.map((row) => ({
      id: text(row.id),
      customerCode: text(row.customer_code) || null,
      medicineName: text(row.medicine_name) || null,
      productCode: text(row.product_code) || null,
      quantity: row.quantity == null ? null : num(row.quantity),
      createdAt: text(row.created_at),
      status: text(row.status) || null,
    })), items);
  } catch {
    return null;
  }
}

/**
 * The cycle before this one: per branch valid invoices and net (growth), and its dated invoices
 * (v6.6 sales curve by hour). null when unreadable.
 */
async function loadPreviousCycle(cycle: LabCycle): Promise<{
  branchSales: Array<{ branch: string; invoices: number; net: number }>;
  /** branchSales covers only as many days as this cycle has so far (a running cycle). */
  branchSalesPartial: boolean;
  invoices: Array<{ staffId: string | null; branch: string | null; net: number; at: string | null }>;
} | null> {
  try {
    const shift = (day: string) => { const d = new Date(`${day}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 10); };
    const rows = (await cycleInvoices({ start: shift(cycle.start), endExclusive: cycle.start }, 'id,branch,net_amount,total_amount,staff_id,invoice_datetime,customer_code', 30000))
      .filter((row) => !isInternalCustomerCode(row.customer_code));
    // Growth compares like for like: the same number of days from the previous cycle's start, so a
    // running cycle is not measured against a whole month.
    const day = (value: string) => Date.parse(`${value}T00:00:00Z`);
    const length = Math.round((day(cycle.endExclusive) - day(cycle.start)) / 86_400_000);
    const likeEndAt = new Date(day(shift(cycle.start)) + length * 86_400_000).toISOString().slice(0, 10);
    const likeEnd = likeEndAt < cycle.start ? likeEndAt : cycle.start;
    // An unreadable date sorts after every day, so it stays out of the like-for-like days.
    const cairoDay = (at: unknown) => { const wall = cairoWallMs(String(at)); return wall === null ? 'unreadable' : new Date(wall).toISOString().slice(0, 10); };
    const byBranch = new Map<string, { branch: string; invoices: number; net: number }>();
    for (const row of rows) {
      const net = num(row.net_amount ?? row.total_amount);
      if (net <= 0) continue;
      if (likeEnd < cycle.start && row.invoice_datetime && cairoDay(row.invoice_datetime) >= likeEnd) continue;
      const branch = text(row.branch);
      const entry = byBranch.get(branch) || { branch, invoices: 0, net: 0 };
      entry.invoices += 1;
      entry.net += net;
      byBranch.set(branch, entry);
    }
    return {
      branchSales: [...byBranch.values()],
      branchSalesPartial: likeEnd < cycle.start,
      invoices: rows.map((row) => ({ staffId: text(row.staff_id) || null, branch: text(row.branch) || null, net: num(row.net_amount ?? row.total_amount), at: text(row.invoice_datetime) || null })),
    };
  } catch {
    return null;
  }
}

/** Monthly evaluation status per staff member for this cycle, from the official v5 RPC. */
async function loadTeamEvaluations(cycle: LabCycle, actorId: string | null, branches: string[]) {
  if (!actorId || !branches.length) return null;
  try {
    const month = `${cycle.endExclusive.slice(0, 7)}-01`;
    const rows: Array<{ staffId: string; branch: string | null; status: string | null; sentAt: string | null }> = [];
    for (const branch of branches) {
      const { data, error } = await supabase.rpc('list_staff_for_monthly_evaluation_v5', { p_actor_id: actorId, p_branch: branch, p_month: month });
      if (error) throw error;
      for (const row of (data || []) as Row[]) {
        if (text(row.staff_status) && !/^(active|نشط)$/i.test(text(row.staff_status))) continue;
        rows.push({ staffId: text(row.id), branch: text(row.branch) || branch, status: text(row.evaluation_status) || null, sentAt: text(row.sent_at) || null });
      }
    }
    return rows;
  } catch {
    return null;
  }
}

/** v6.9 follow-up requests per doctor and the branches' targets, through the scoped RPCs; null when unreadable. */
async function loadFollowupRequests(cycle: LabCycle): Promise<{ counts: LabEvidence['followupRequests']; targets: LabEvidence['followupTargets'] }> {
  const last = new Date(`${cycle.endExclusive}T12:00:00Z`);
  last.setUTCDate(last.getUTCDate() - 1);
  const [counts, targets] = await Promise.all([
    supabase.rpc('get_doctor_followup_request_counts_v1', { p_start: cycle.start, p_end: last.toISOString().slice(0, 10) })
      .then(({ data, error }) => (error ? null : ((data || []) as Row[]).map((row) => ({ staffId: text(row.staff_id), requests: num(row.requests), branch: row.branch == null ? null : text(row.branch) }))), () => null),
    supabase.rpc('get_doctor_followup_request_targets_v1')
      .then(({ data, error }) => (error ? null : ((data || []) as Row[]).map((row) => ({ branch: text(row.branch), target: num(row.target) }))), () => null),
  ]);
  return { counts, targets };
}

/** v7.1: the weekly random review results of the cycle and the monthly branch targets; null when unreadable. */
async function loadReviewSamples(cycle: LabCycle): Promise<{ scores: LabEvidence['reviewScores']; targets: LabEvidence['cycleTargets'] }> {
  const [scores, targets] = await Promise.all([
    supabase.rpc('get_evaluation_review_scores_v1', { p_cycle_start: cycle.start })
      .then(({ data, error }) => (error ? null : ((data || []) as Row[]).map((row) => ({
        staffId: text(row.staff_id),
        invoiceReviews: num(row.invoice_reviews),
        invoiceAvg: row.invoice_avg == null ? null : num(row.invoice_avg),
        conversationReviews: num(row.conversation_reviews),
        conversationMissing: num(row.conversation_missing),
        conversationAvg: row.conversation_avg == null ? null : num(row.conversation_avg),
      }))), () => null),
    supabase.rpc('list_evaluation_branch_cycle_targets_v1')
      .then(({ data, error }) => (error ? null : ((data || []) as Row[]).map((row) => ({
        branch: text(row.branch),
        cycleStart: text(row.cycle_start),
        followups: row.followups == null ? null : num(row.followups),
        requests: row.requests == null ? null : num(row.requests),
      }))), () => null),
  ]);
  return { scores, targets };
}

/** Every conversation each doctor handled himself in the cycle; undefined for cycles before the rule, null when unreadable. */
export async function loadOwnConversations(cycle: Pick<LabCycle, 'start'>): Promise<LabEvidence['ownConversations']> {
  if (cycle.start < EARNED_RULES.ownConversationsFrom) return undefined;
  return supabase.rpc('get_evaluation_own_conversation_scores_v1', { p_cycle_start: cycle.start })
    .then(({ data, error }) => {
      if (error || !Array.isArray(data)) return null;
      const rows = data as Row[];
      const nonnegative = (v: unknown) => v != null && v !== '' && Number.isSafeInteger(Number(v)) && Number(v) >= 0;
      if (rows.some(row => !text(row.staff_id) || !nonnegative(row.reviews) ||
          !nonnegative(row.human_reviews) || !nonnegative(row.awaiting) ||
          Number(row.human_reviews) > Number(row.reviews) ||
          (row.average != null && (!Number.isFinite(Number(row.average)) || Number(row.average) < 0 || Number(row.average) > 100))) ||
          new Set(rows.map(row => text(row.staff_id))).size !== rows.length) return null;
      return rows.map(row => ({
        staffId: text(row.staff_id),
        reviews: Number(row.reviews),
        human: Number(row.human_reviews),
        awaiting: Number(row.awaiting),
        average: row.average == null ? null : Number(row.average),
      }));
    }, () => null);
}

/** Customer requests posted in the branches' WhatsApp groups during the cycle; null when unreadable. */
async function loadGroupRequests(cycle: LabCycle): Promise<LabEvidence['groupRequests']> {
  const last = new Date(`${cycle.endExclusive}T12:00:00Z`);
  last.setUTCDate(last.getUTCDate() - 1);
  return supabase.rpc('get_customer_request_group_rows_v1', { p_start: cycle.start, p_end: last.toISOString().slice(0, 10) })
    .then(({ data, error }) => (error ? null : ((data || []) as Row[]).map((row) => ({
      staffId: text(row.staff_id) || null,
      branch: text(row.branch) || null,
      day: text(row.request_day),
      customerCode: text(row.customer_code) || null,
      customerPhone: text(row.customer_phone) || null,
    }))), () => null);
}

/** Compliance violations of the cycle (not withdrawn), through the scoped RPC; null when unreadable. */
async function loadViolations(cycle: LabCycle): Promise<LabEvidence['violations']> {
  try {
    const last = new Date(`${cycle.endExclusive}T12:00:00Z`);
    last.setUTCDate(last.getUTCDate() - 1);
    const { data, error } = await supabase.rpc('list_staff_violations_v1', { p_from: cycle.start, p_to: last.toISOString().slice(0, 10), p_branch: null });
    if (error) throw error;
    return ((data || []) as Row[])
      .filter((row) => !row.withdrawn)
      // The evaluation scores staff row ids; violations are recorded on the login account.
      .map((row) => ({ staffId: text(row.staff_id) || text(row.staff_account_id), category: text(row.category) as ViolationCategory, points: num(row.points) }));
  } catch {
    return null;
  }
}

const CAIRO_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' });

/** Weekly inventory counts of the cycle per branch, with the weeks expected since each branch started. */
async function loadInventoryCounts(cycle: LabCycle): Promise<LabEvidence['inventoryCounts']> {
  try {
    const { data: sessionRows, error } = await supabase
      .from('inventory_count_sessions')
      .select('id,branch,week_start,due_date,status,closed_at')
      .eq('count_type', 'weekly_items')
      .lt('week_start', cycle.endExclusive)
      .order('week_start', { ascending: true })
      .limit(2000);
    if (error) throw error;
    const all = (sessionRows || []) as Row[];
    const firstWeek = new Map<string, string>();
    for (const row of all) {
      const branch = text(row.branch);
      if (!firstWeek.has(branch)) firstWeek.set(branch, text(row.week_start));
    }
    const sessions: InventorySessionEvidence[] = all
      .filter((row) => text(row.week_start) >= cycle.start)
      .map((row) => ({
        id: text(row.id),
        branch: text(row.branch) || null,
        weekStart: text(row.week_start),
        dueDate: text(row.due_date) || null,
        status: text(row.status) || null,
        closedDay: text(row.closed_at) ? CAIRO_DAY.format(new Date(text(row.closed_at))) : null,
      }));
    const items: InventoryItemEvidence[] = [];
    const ids = sessions.map((s) => s.id);
    for (let i = 0; i < ids.length; i += 50) {
      const { data, error: itemError } = await supabase
        .from('inventory_count_items')
        .select('session_id,product_code,item_name,expected_qty,actual_qty,reviewed_qty,review_result,unit_price')
        .in('session_id', ids.slice(i, i + 50))
        .limit(20000);
      if (itemError) throw itemError;
      for (const row of (data || []) as Row[]) {
        const n = (value: unknown) => (value === null || value === undefined || value === '' ? null : Number(value));
        items.push({
          sessionId: text(row.session_id),
          productCode: text(row.product_code) || null,
          itemName: text(row.item_name) || null,
          expected: n(row.expected_qty),
          actual: n(row.actual_qty),
          reviewedQty: n(row.reviewed_qty),
          reviewResult: text(row.review_result) || null,
          unitPrice: n(row.unit_price),
        });
      }
    }
    const expectedWeeks = [...firstWeek.entries()].map(([branch, first]) => ({ branch, weeks: expectedInventoryWeeks(cycle, first) }));
    return { sessions, items, expectedWeeks };
  } catch {
    return null;
  }
}

/** Purchase invoices of the cycle (excluded ones left out). null when unreadable. */
async function loadPurchaseInvoices(cycle: LabCycle) {
  try {
    // One count, then the pages side by side (a closed cycle does not change).
    const rows = await parallelPages((columns, options) => supabase.from('purchase_invoices').select(columns, options)
      .gte('invoice_date', cycle.start).lt('invoice_date', cycle.endExclusive),
      'id,branch,entered_by_staff_id,reviewed_at,status,excluded_at', 20000, 'purchase_invoices');
    return rows.filter((row) => !text(row.excluded_at)).map((row) => ({
      branch: text(row.branch) || null,
      enteredByStaffId: text(row.entered_by_staff_id) || null,
      reviewed: Boolean(text(row.reviewed_at)) || !/بانتظار المراجعة|pending/i.test(text(row.status)),
    }));
  } catch {
    return null;
  }
}

export interface LabCycle {
  /** Inclusive start (the 26th). */
  start: string;
  /** Exclusive end (the next 26th). */
  endExclusive: string;
}

export function closedCycles(count: number, today = new Date()): LabCycle[] {
  const cairo = new Date(today.toLocaleString('en-US', { timeZone: 'Africa/Cairo' }));
  // The current cycle ends on the next 26th; the newest closed cycle ended on the latest 26th <= today.
  let endYear = cairo.getFullYear();
  let endMonth = cairo.getMonth() + (cairo.getDate() >= 26 ? 0 : -1);
  const cycles: LabCycle[] = [];
  for (let i = 0; i < count; i += 1) {
    const end = new Date(Date.UTC(endYear, endMonth, 26));
    const start = new Date(Date.UTC(endYear, endMonth - 1, 26));
    cycles.push({ start: start.toISOString().slice(0, 10), endExclusive: end.toISOString().slice(0, 10) });
    endMonth -= 1;
    if (endMonth < 0) { endMonth += 12; endYear -= 1; }
  }
  return cycles;
}

/** v8.0: the dated invoices of the cycle before the previous one, for the average invoice's two-cycle base. null when unreadable or not needed. */
async function loadEarlierInvoices(cycle: LabCycle): Promise<LabEvidence['earlierInvoices']> {
  if (cycle.start < INCENTIVE_3000_FROM) return null;
  try {
    const back = (months: number) => { const d = new Date(`${cycle.start}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - months); return d.toISOString().slice(0, 10); };
    return (await cycleInvoices({ start: back(2), endExclusive: back(1) }, 'id,branch,net_amount,total_amount,staff_id,invoice_datetime,customer_code', 30000))
      .filter((row) => !isInternalCustomerCode(row.customer_code))
      .map((row) => ({ staffId: text(row.staff_id) || null, branch: text(row.branch) || null, net: num(row.net_amount ?? row.total_amount), at: text(row.invoice_datetime) || null }));
  } catch {
    return null;
  }
}

export async function loadCycleEvidence(cycle: LabCycle, options: { actorId?: string | null; doctorWeights?: Record<string, number> } = {}): Promise<LabEvidence> {
  // Cairo wall-clock boundaries (summer time aware) for timestamp columns.
  const startAt = cairoDateBoundaryIso(cycle.start);
  const endAt = cairoDateBoundaryIso(cycle.endExclusive);

  // Sources that need nothing from the cycle's first reads start at once, alongside them.
  const independent = Promise.all([
    loadBrainRequests(startAt, endAt),
    loadPreviousCycle(cycle),
    loadEarlierInvoices(cycle),
    loadPurchaseInvoices(cycle),
    loadInventoryCounts(cycle),
    loadViolations(cycle),
    loadFollowupRequests(cycle),
    loadGroupRequests(cycle),
    loadReviewSamples(cycle),
    loadOwnConversations(cycle),
  ]);
  // The invoice items behind fulfilment need only the requests, so they start as soon as those arrive.
  const requestsLoad = pages(() => supabase.from('customer_requests')
    .select('id,source_recorded_staff_id,branch,created_at,closed_at,status,customer_id,customer_code,customer_phone,medicine_name,product_code,quantity')
    .gte('created_at', startAt).lt('created_at', endAt) as unknown as PageQuery, 10000, 'customer_requests');
  const fulfillmentLoad = requestsLoad.then((rows) => loadFulfillment(rows, startAt, endAt));

  const [staffRows, aliasRows, invoiceRows, reviewRows, attendanceRows, requestRows, targetRows, followupProbe, checklistProbe, ratingProbe] = await Promise.all([
    pages(() => supabase.from('staff').select('id,name,role,branch,active,is_active') as unknown as PageQuery, 2000, 'staff'),
    pages(() => supabase.from('staff_identity_aliases').select('id,staff_id,normalized_alias,active').eq('active', true) as unknown as PageQuery, 5000, 'aliases'),
    // invoice_date (Cairo boundaries), verified identical to sale_date for this table (0 rows differ).
    cycleInvoices(cycle, 'id,staff_id,net_amount,total_amount,customer_code,branch,delivery_staff,sale_date,invoice_datetime,line_items_count,discount_amount', 30000),
    cycleReviews(startAt, endAt, cycle),
    parallelPages((columns, options) => supabase.from('attendance_daily_summary').select(columns, options)
      .gte('attendance_date', cycle.start).lt('attendance_date', cycle.endExclusive),
      'id,staff_id,attendance_date,status,resolution_status,first_in,last_out,late_minutes,scheduled_start_at,scheduled_end_at,total_hours,branch', 10000, 'attendance', ['staff_id', 'attendance_date']),
    requestsLoad,
    pages(() => supabase.from('branch_sales_targets').select('id,branch_name,target_amount,active').eq('active', true) as unknown as PageQuery, 100, 'targets'),
    supabase.from('daily_followups').select('id', { count: 'exact', head: true }).gte('created_at', startAt).lt('created_at', endAt),
    // Activity probes: a source with no rows in the cycle is dormant (its axis is not measurable, never 0).
    supabase.from('staff_daily_checklist_submissions').select('id', { count: 'exact', head: true }).gte('submission_date', cycle.start).lt('submission_date', cycle.endExclusive),
    supabase.from('ratings').select('id', { count: 'exact', head: true }).gte('created_at', startAt).lt('created_at', endAt),
  ]);
  for (const [label, probe] of [['followups', followupProbe], ['assistant_checklist', checklistProbe], ['delivery_ratings', ratingProbe]] as const) {
    if (probe.error) throw new Error(`${label}: ${probe.error.message}`);
  }

  const [fulfillment, teamEvaluations, [brainRequests, previous, earlierInvoices, purchaseInvoices, inventoryCounts, violations, followups, groupRequests, reviewSamples, ownConversations]] = await Promise.all([
    fulfillmentLoad,
    loadTeamEvaluations(cycle, options.actorId || null, [...new Set(targetRows.map((row) => text(row.branch_name)).filter(Boolean))]),
    independent,
  ]);

  // Inactive staff are kept (not scored): their days and sales still belong to the cycle's fair shares.
  const staff = staffRows
    .map((row) => ({ id: text(row.id), name: text(row.name), role: text(row.role), branch: text(row.branch) || null,
      active: row.active !== false && row.is_active !== false }));

  // Delivery labels carry a name, not an id: resolve only to a unique active courier.
  const couriers = staff.filter((person) => person.active && canonicalStaffRole(person.role) === 'delivery');
  const courierIds = new Set(couriers.map((c) => c.id));
  const ownersByKey = new Map<string, Set<string>>();
  const claim = (key: string, id: string) => { if (key) ownersByKey.set(key, (ownersByKey.get(key) || new Set()).add(id)); };
  for (const courier of couriers) claim(staffIdentityKey(courier.name), courier.id);
  for (const alias of aliasRows) if (courierIds.has(text(alias.staff_id))) claim(text(alias.normalized_alias), text(alias.staff_id));
  const courierFor = (label: unknown) => {
    const owners = ownersByKey.get(staffIdentityKey(String(label ?? '').replace(/\*+$/, '')));
    return owners && owners.size === 1 ? [...owners][0] : null;
  };

  // Internal codes are moved out before anything is scored (and their total is shown).
  const internalRows = invoiceRows.filter((row) => isInternalCustomerCode(row.customer_code));
  const saleRows = invoiceRows.filter((row) => !isInternalCustomerCode(row.customer_code));

  const official = selectOfficialConversationReviews(reviewRows, { startDay: cycle.start, endDayExclusive: cycle.endExclusive }).rows;

  return {
    staff,
    excludedInternal: { invoices: internalRows.length, net: internalRows.reduce((s, row) => s + num(row.net_amount ?? row.total_amount), 0) },
    invoices: saleRows.map((row) => ({
      staffId: text(row.staff_id) || null,
      net: num(row.net_amount ?? row.total_amount),
      date: text(row.sale_date).slice(0, 10),
      coded: text(row.customer_code) !== '',
      branch: text(row.branch) || null,
      deliveryStaffId: text(row.delivery_staff) ? courierFor(row.delivery_staff) : null,
      deliveryLabeled: text(row.delivery_staff) !== '',
      shift: cairoShift(row.invoice_datetime),
      items: row.line_items_count === null || row.line_items_count === undefined ? null : num(row.line_items_count),
      discount: row.discount_amount == null ? null : num(row.discount_amount),
      at: text(row.invoice_datetime) || null,
    })),
    reviews: official.flatMap((row) => {
      const score = conversationReviewScore100(row);
      const staffId = text(row.staff_id) || text(row.doctor_id);
      return score === null || !staffId ? [] : [{ staffId, score }];
    }),
    attendance: attendanceRows.map((row) => ({
      staffId: text(row.staff_id),
      date: text(row.attendance_date),
      status: text(row.resolution_status) || null,
      hasFirstIn: text(row.first_in) !== '',
      scheduled: text(row.scheduled_start_at) !== '',
      lateMinutes: num(row.late_minutes),
      firstInAt: text(row.first_in) || null,
      lastOutAt: text(row.last_out) || null,
      scheduledEndAt: text(row.scheduled_end_at) || null,
      branch: text(row.branch) || null,
      scheduledStartAt: text(row.scheduled_start_at) || null,
      approved: text(row.status) === 'approved',
    })),
    requests: requestRows.map((row) => ({
      // The recording employee; created_by is not a staff id.
      recordedStaffId: text(row.source_recorded_staff_id) || null,
      branch: text(row.branch) || null,
      createdAt: text(row.created_at),
      closedAt: text(row.closed_at) || null,
      status: text(row.status) || null,
      id: text(row.id),
      customerId: text(row.customer_id) || null,
      customerCode: text(row.customer_code) || null,
      customerPhone: text(row.customer_phone) || null,
      medicineName: text(row.medicine_name) || null,
      productCode: text(row.product_code) || null,
      quantity: row.quantity == null ? null : num(row.quantity),
    })),
    brainRequests,
    fulfillment,
    previousBranchSales: previous?.branchSales ?? null,
    previousBranchSalesPartial: previous?.branchSalesPartial ?? false,
    previousInvoices: previous?.invoices ?? null,
    earlierInvoices,
    cycle,
    doctorWeights: options.doctorWeights,
    teamEvaluations,
    purchaseInvoices,
    inventoryCounts,
    violations,
    followupRequests: followups.counts,
    followupTargets: followups.targets,
    groupRequests,
    reviewScores: reviewSamples.scores,
    ownConversations,
    cycleTargets: reviewSamples.targets,
    // Purchases come only from the ePlus upload (purchase_invoices). The old Base44 copy was retired 2026-12-09
    // and its read timed out on every lab load, so it is no longer a fallback.
    purchases: purchaseInvoices ? purchaseInvoices.map((row) => ({ enteredByStaffId: row.enteredByStaffId })) : null,
    targets: targetRows.map((row) => ({ branch: text(row.branch_name), targetAmount: num(row.target_amount) })),
    dormantSources: [
      ...((followupProbe.count ?? 0) === 0 ? ['followups'] : []),
      ...((checklistProbe.count ?? 0) === 0 ? ['assistant_checklist'] : []),
      ...((ratingProbe.count ?? 0) === 0 ? ['delivery_ratings'] : []),
    ],
  };
}
