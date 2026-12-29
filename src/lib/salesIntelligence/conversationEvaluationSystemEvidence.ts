import { supabase } from '@/lib/supabase';
import { readInvoiceRecordsByIdentityWindow } from '@/lib/readModels/invoiceRecordReadModel';
import type { CaseIntelligenceView } from './types';

export interface CustomerRequestSystemRow {
  id: string;
  customer_id: string | null;
  customer_code: string | null;
  customer_phone: string | null;
  branch: string | null;
  medicine_name: string | null;
  quantity: number | null;
  doctor_id: string | null;
  doctor_name: string | null;
  source_recorded_staff_id: string | null;
  created_by: string | null;
  created_by_name: string | null;
  requested_at: string | null;
  created_at: string | null;
  due_date: string | null;
  next_action_at: string | null;
  status: string | null;
}

/** A request the branch posted in its customer-requests WhatsApp group, as exported to the app. */
export interface GroupRequestSystemRow {
  fingerprint: string;
  staff_id: string | null;
  branch: string | null;
  sent_at: string | null;
  customer_id: string | null;
  customer_code: string | null;
  customer_phone: string | null;
  items: unknown;
}

export interface ExceptionalFollowupSystemRow {
  id: string;
  customer_id: string | null;
  customer_code: string | null;
  customer_phone: string | null;
  branch: string | null;
  request_type: string | null;
  followup_type: string | null;
  request_source: string | null;
  followup_reason: string | null;
  request_details: string | null;
  followup_summary: string | null;
  requested_by_staff_id: string | null;
  staff_id: string | null;
  created_by: string | null;
  created_by_name: string | null;
  created_at: string | null;
}

export interface PurchaseHistoryInvoiceRow {
  id: string;
  invoice_number: string | null;
  customer_id: string | null;
  customer_code: string | null;
  customer_phone: string | null;
  invoice_datetime: string | null;
  branch_name: string | null;
  net_total: number | null;
}

export interface MatchedSystemRow<T> {
  row: T;
  identityMatched: boolean;
  staffMatched: boolean | null;
  minutesFromInteractionEnd: number | null;
}

export interface ConversationEvaluationSystemEvidenceSnapshot {
  version: 'conversation-evaluation-system-evidence-v1';
  caseId: string;
  customerRequests: MatchedSystemRow<CustomerRequestSystemRow>[];
  /** Requests of this customer in the branch group, from the interaction start until a day after it. */
  groupRequests: MatchedSystemRow<GroupRequestSystemRow>[];
  /**
   * True only when the uploaded group export runs past that day. Before that, a missing request may
   * simply not be exported yet, so it is never a deduction.
   */
  groupLogCoversInteraction: boolean;
  /** The customer already had a request in the group in the month before: the chat may be about that one. */
  earlierGroupRequest: boolean;
  exceptionalFollowups: MatchedSystemRow<ExceptionalFollowupSystemRow>[];
  purchaseHistory: {
    invoices: PurchaseHistoryInvoiceRow[];
    priorInvoiceCount: number;
    lastPurchaseAt: string | null;
  };
}

/** Doctors post to the group by the end of the shift, so a request counts for a day after the chat. */
export const GROUP_REQUEST_WINDOW_MINUTES = 24 * 60;
const GROUP_REQUEST_LOOKBACK_MS = 30 * 24 * 60 * 60_000;

function clean(value: unknown): string {
  return String(value ?? '').trim();
}

function normalizePhone(value: unknown): string {
  // The group writes 010…, an export may write +20 10….
  return clean(value).replace(/\D/g, '').replace(/^(?:00)?20(?=1\d{9}$)/, '0');
}

function toMs(value: string | null | undefined): number | null {
  const ms = Date.parse(String(value ?? ''));
  return Number.isFinite(ms) ? ms : null;
}

function staffIds(view: CaseIntelligenceView): Set<string> {
  return new Set(
    view.staff.participants
      .map((participant) => clean(participant.staffId))
      .filter(Boolean)
  );
}

export function systemIdentityMatches(
  view: CaseIntelligenceView,
  row: { customer_id?: string | null; customer_code?: string | null; customer_phone?: string | null }
): boolean {
  const viewId = clean(view.customer.customerId);
  const rowId = clean(row.customer_id);
  if (viewId && rowId) return viewId === rowId;

  const viewCode = clean(view.customer.customerCode);
  const rowCode = clean(row.customer_code);
  if (viewCode && rowCode) return viewCode === rowCode;

  const viewPhone = normalizePhone(view.customer.customerPhone);
  const rowPhone = normalizePhone(row.customer_phone);
  return Boolean(viewPhone && rowPhone && viewPhone === rowPhone);
}

export function systemStaffMatches(
  view: CaseIntelligenceView,
  rowStaffIds: Array<string | null | undefined>
): boolean | null {
  const expected = staffIds(view);
  if (!expected.size) return null;
  const candidates = rowStaffIds.map(clean).filter(Boolean);
  if (!candidates.length) return null;
  return candidates.some((id) => expected.has(id));
}

export function minutesFromInteractionEnd(
  view: CaseIntelligenceView,
  timestamp: string | null | undefined
): number | null {
  const end = toMs(view.interaction.endedAt || view.interaction.startedAt);
  const at = toMs(timestamp);
  if (end == null || at == null) return null;
  return Math.round((at - end) / 60000);
}

export function buildConversationEvaluationSystemEvidenceSnapshot(
  view: CaseIntelligenceView,
  input: {
    customerRequests?: CustomerRequestSystemRow[];
    groupRequests?: GroupRequestSystemRow[];
    /** Latest message time of the uploaded group export for this branch. */
    groupLogUntil?: string | null;
    exceptionalFollowups?: ExceptionalFollowupSystemRow[];
    purchaseHistory?: PurchaseHistoryInvoiceRow[];
  }
): ConversationEvaluationSystemEvidenceSnapshot {
  const customerRequests = (input.customerRequests ?? [])
    .filter((row) => systemIdentityMatches(view, row))
    .map((row) => ({
      row,
      identityMatched: true,
      staffMatched: systemStaffMatches(view, [row.doctor_id, row.source_recorded_staff_id]),
      minutesFromInteractionEnd: minutesFromInteractionEnd(view, row.requested_at || row.created_at),
    }))
    .filter((match) => match.minutesFromInteractionEnd == null || (match.minutesFromInteractionEnd >= -15 && match.minutesFromInteractionEnd <= 120));

  const interactionStart = toMs(view.interaction.startedAt);
  const interactionEnd = toMs(view.interaction.endedAt || view.interaction.startedAt);
  const groupRequests = (input.groupRequests ?? [])
    .filter((row) => systemIdentityMatches(view, row))
    .map((row) => ({
      row,
      identityMatched: true,
      staffMatched: systemStaffMatches(view, [row.staff_id]),
      minutesFromInteractionEnd: minutesFromInteractionEnd(view, row.sent_at),
    }))
    .filter((match) => {
      const at = toMs(match.row.sent_at);
      return at != null && interactionStart != null && at >= interactionStart - 15 * 60_000 &&
        match.minutesFromInteractionEnd != null && match.minutesFromInteractionEnd <= GROUP_REQUEST_WINDOW_MINUTES;
    });
  const earlierGroupRequest = (input.groupRequests ?? []).some((row) => {
    const at = toMs(row.sent_at);
    return systemIdentityMatches(view, row) && at != null && interactionStart != null &&
      at < interactionStart - 15 * 60_000 && at >= interactionStart - GROUP_REQUEST_LOOKBACK_MS;
  });
  const groupUntil = toMs(input.groupLogUntil);
  const groupLogCoversInteraction =
    groupUntil != null && interactionEnd != null && groupUntil >= interactionEnd + GROUP_REQUEST_WINDOW_MINUTES * 60_000;

  const exceptionalFollowups = (input.exceptionalFollowups ?? [])
    .filter((row) => systemIdentityMatches(view, row))
    .filter((row) =>
      clean(row.request_type).toLowerCase() === 'exceptional_followup' ||
      clean(row.followup_type).toLowerCase().includes('exceptional') ||
      clean(row.request_source).toLowerCase().includes('exceptional')
    )
    .map((row) => ({
      row,
      identityMatched: true,
      staffMatched: systemStaffMatches(view, [row.requested_by_staff_id, row.staff_id]),
      minutesFromInteractionEnd: minutesFromInteractionEnd(view, row.created_at),
    }))
    .filter((match) => match.minutesFromInteractionEnd == null || (match.minutesFromInteractionEnd >= -15 && match.minutesFromInteractionEnd <= 120));

  const startMs = toMs(view.interaction.startedAt);
  const invoices = (input.purchaseHistory ?? [])
    .filter((row) => systemIdentityMatches(view, row))
    .filter((row) => {
      const invoiceMs = toMs(row.invoice_datetime);
      return startMs != null && invoiceMs != null && invoiceMs < startMs;
    })
    .sort((a, b) => (toMs(b.invoice_datetime) ?? 0) - (toMs(a.invoice_datetime) ?? 0));

  return {
    version: 'conversation-evaluation-system-evidence-v1',
    caseId: view.caseId,
    customerRequests,
    groupRequests,
    groupLogCoversInteraction,
    earlierGroupRequest,
    exceptionalFollowups,
    purchaseHistory: {
      invoices,
      priorInvoiceCount: invoices.length,
      lastPurchaseAt: invoices[0]?.invoice_datetime ?? null,
    },
  };
}

function identityOrFilter(view: CaseIntelligenceView): string | null {
  const parts: string[] = [];
  if (view.customer.customerId) parts.push(`customer_id.eq.${view.customer.customerId}`);
  if (view.customer.customerCode) parts.push(`customer_code.eq.${view.customer.customerCode}`);
  if (view.customer.customerPhone) parts.push(`customer_phone.eq.${view.customer.customerPhone}`);
  return parts.length ? parts.join(',') : null;
}

/**
 * The group log is readable by the server only. In a browser the read is refused, and the criterion
 * then says the evidence is missing instead of deducting.
 */
async function loadGroupRequests(
  client: any,
  view: CaseIntelligenceView,
  identityFilter: string,
  startMs: number,
  endMs: number
): Promise<{ rows: GroupRequestSystemRow[]; until: string | null }> {
  const branch = clean(view.branch.branchNameRaw);
  if (!branch) return { rows: [], until: null };
  const [rows, latest] = await Promise.all([
    client
      .from('customer_request_group_log_v1')
      .select('fingerprint,staff_id,branch,sent_at,customer_id,customer_code,customer_phone,items')
      .or(identityFilter)
      .gte('sent_at', new Date(startMs - GROUP_REQUEST_LOOKBACK_MS).toISOString())
      .lte('sent_at', new Date(endMs + GROUP_REQUEST_WINDOW_MINUTES * 60_000).toISOString())
      .order('sent_at', { ascending: false })
      .limit(50),
    client
      .from('customer_request_group_log_v1')
      .select('sent_at')
      .eq('branch', branch)
      .order('sent_at', { ascending: false })
      .limit(1),
  ]);
  if (rows.error || latest.error) return { rows: [], until: null };
  return {
    rows: (rows.data ?? []) as GroupRequestSystemRow[],
    until: clean(latest.data?.[0]?.sent_at) || null,
  };
}

/**
 * Read-only I/O boundary for conversation evaluation.
 * The canonical Sales Intelligence pipeline stays pure; evaluation can enrich itself from operational
 * truth without writing back into customer requests, followups, invoices, or the sales case.
 */
export async function loadConversationEvaluationSystemEvidenceWithClient(
  client: any,
  view: CaseIntelligenceView
): Promise<ConversationEvaluationSystemEvidenceSnapshot> {
  const identityFilter = identityOrFilter(view);
  if (!identityFilter) return buildConversationEvaluationSystemEvidenceSnapshot(view, {});

  const startMs = toMs(view.interaction.startedAt) ?? Date.now();
  const endMs = toMs(view.interaction.endedAt || view.interaction.startedAt) ?? startMs;
  const from = new Date(startMs - 15 * 60_000).toISOString();
  const to = new Date(endMs + 120 * 60_000).toISOString();

  const [requestResult, followupResult, historyResult, group] = await Promise.all([
    client
      .from('customer_requests')
      .select('id,customer_id,customer_code,customer_phone,branch,medicine_name,quantity,doctor_id,doctor_name,source_recorded_staff_id,created_by,created_by_name,requested_at,created_at,due_date,next_action_at,status')
      .or(identityFilter)
      .gte('created_at', from)
      .lte('created_at', to)
      .limit(100),
    client
      .from('daily_followups')
      .select('id,customer_id,customer_code,customer_phone,branch,request_type,followup_type,request_source,followup_reason,request_details,followup_summary,requested_by_staff_id,staff_id,created_by,created_by_name,created_at')
      .or(identityFilter)
      .gte('created_at', from)
      .lte('created_at', to)
      .limit(100),
    (async () => {
      const beforeInteraction = new Date(Math.max(0, startMs - 1)).toISOString();
      const identities = [
        { column: 'customer_id' as const, value: clean(view.customer.customerId) },
        { column: 'customer_code' as const, value: clean(view.customer.customerCode) },
        { column: 'customer_phone' as const, value: clean(view.customer.customerPhone) },
      ].filter((identity) => Boolean(identity.value));

      const batches = await Promise.all(
        identities.map((identity) =>
          readInvoiceRecordsByIdentityWindow({
            column: identity.column,
            value: identity.value,
            windowStartIso: '1970-01-01T00:00:00.000Z',
            windowEndIso: beforeInteraction,
            limit: 30,
            client,
          })
        )
      );

      const byId = new Map<string, PurchaseHistoryInvoiceRow>();
      for (const row of batches.flat()) {
        const id = clean(row.id);
        if (!id) continue;
        const rawTotal = row.net_total;
        const parsedTotal = rawTotal == null ? null : Number(rawTotal);
        byId.set(id, {
          id,
          invoice_number: clean(row.invoice_number) || null,
          customer_id: clean(row.customer_id) || null,
          customer_code: clean(row.customer_code) || null,
          customer_phone: clean(row.customer_phone) || null,
          invoice_datetime: clean(row.invoice_datetime) || null,
          branch_name: clean(row.branch_name) || null,
          net_total: parsedTotal != null && Number.isFinite(parsedTotal) ? parsedTotal : null,
        });
      }

      return [...byId.values()]
        .sort((a, b) => (toMs(b.invoice_datetime) ?? 0) - (toMs(a.invoice_datetime) ?? 0))
        .slice(0, 30);
    })(),
    loadGroupRequests(client, view, identityFilter, startMs, endMs),
  ]);

  if (requestResult.error) throw new Error(`customer_requests: ${requestResult.error.message}`);
  if (followupResult.error) throw new Error(`daily_followups: ${followupResult.error.message}`);
  return buildConversationEvaluationSystemEvidenceSnapshot(view, {
    groupRequests: group.rows,
    groupLogUntil: group.until,
    customerRequests: (requestResult.data ?? []) as CustomerRequestSystemRow[],
    exceptionalFollowups: (followupResult.data ?? []) as ExceptionalFollowupSystemRow[],
    purchaseHistory: historyResult,
  });
}

/**
 * Browser/default client wrapper. Server-side canonical refresh uses the injected-client variant
 * above so the exact same read-only evidence rules run under the already-authenticated service
 * client instead of rebuilding evidence through a second transport.
 */
export async function loadConversationEvaluationSystemEvidence(
  view: CaseIntelligenceView
): Promise<ConversationEvaluationSystemEvidenceSnapshot> {
  return loadConversationEvaluationSystemEvidenceWithClient(supabase, view);
}
