// Queue side of the canonical Sales Intelligence refresh: staff enqueue, one worker drains.
// The database hands out one job at a time, so uploads of any size never analyse in parallel.
import {
  CANONICAL_REFRESH_SOURCE_COLUMNS,
  runCanonicalSalesIntelligenceRefresh,
} from '../src/lib/salesIntelligence/refresh/canonicalRefreshService';
import { refreshCustomerStoryProjectionsForSources } from '../src/lib/salesIntelligence/refresh/storyProjectionRefresh';

/** No new job starts after this; a started job is allowed to finish. */
const WORKER_BUDGET_MS = 40_000;
export const MAX_ENQUEUE_SOURCES = 200;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function parseEnqueueSourceIds(value: unknown): string[] | null {
  if (!Array.isArray(value) || !value.length || value.length > MAX_ENQUEUE_SOURCES) return null;
  const ids = Array.from(new Set(value.map((id) => String(id || '').trim())));
  return ids.every((id) => UUID.test(id)) ? ids : null;
}

const message = (error: unknown) =>
  error && typeof error === 'object' && 'message' in error
    ? String((error as { message: unknown }).message)
    : String(error);

type QueueOutcome = { ok: boolean; outcome: string; error: string | null };

/** A refresh is finished only when publication, operational work and the evaluation all landed. */
export function queueOutcomeOf(refresh: any): QueueOutcome {
  if (
    refresh.status === 'persistence_partial_failure' ||
    refresh.status === 'case_set_reconciliation_failure' ||
    refresh.status === 'proof_bridge_transport_failure'
  ) {
    return {
      ok: false,
      outcome: refresh.status,
      error: JSON.stringify(refresh.persistenceFailures ?? null),
    };
  }
  const evaluations: any[] = refresh.conversationEvaluations || [];
  const failed = evaluations.find((row) => row?.status === 'failed');
  if (failed) {
    return { ok: false, outcome: 'evaluation_failed', error: String(failed.error || 'unknown') };
  }
  // A conversation without a branch or customer name cannot create a follow-up; retrying the same
  // data changes nothing.
  const missingData = (error: string) =>
    error.endsWith('canonical_followup_projection_metadata_incomplete');
  const projectionErrors: string[] = refresh.operationalProjection?.errors || [];
  if (projectionErrors.some((error) => !missingData(error))) {
    return {
      ok: false,
      outcome: 'operational_projection_failure',
      error: projectionErrors.join('; '),
    };
  }
  const blocked = refresh.blockedSources?.[0];
  if (blocked) {
    return {
      ok: true,
      outcome: `blocked:${blocked.reason || blocked.error || 'unknown'}`,
      error: null,
    };
  }
  return {
    ok: true,
    outcome: [
      Array.from(new Set(evaluations.map((row) => String(row?.status)))).join(',') || 'refreshed',
      ...(projectionErrors.length ? ['followup_missing_branch_or_name'] : []),
    ].join(' | '),
    error: null,
  };
}

async function analyseSource(service: any, sourceId: string): Promise<QueueOutcome> {
  const { data, error } = await service
    .from('whatsapp_review_sources')
    .select(CANONICAL_REFRESH_SOURCE_COLUMNS)
    .eq('id', sourceId)
    .is('deleted_at', null)
    .maybeSingle();
  if (error) throw error;
  if (!String(data?.raw_text || '').trim()) {
    return { ok: true, outcome: 'source_empty', error: null };
  }

  const refresh = await runCanonicalSalesIntelligenceRefresh(service, {
    sources: [data],
    dryRun: false,
  });
  const story = await refreshCustomerStoryProjectionsForSources(
    service,
    refresh.admittedSourceIds || []
  );
  if (story.errors.length) {
    console.warn('[whatsapp-analysis-queue] story projection incomplete', {
      sourceId,
      errors: story.errors,
    });
  }
  return queueOutcomeOf(refresh);
}

export async function drainWhatsAppAnalysisQueue(
  service: any,
  token: string,
  deps: { analyse?: typeof analyseSource; now?: () => number } = {}
): Promise<{ authorized: boolean; processed: number; failed: number }> {
  const analyse = deps.analyse ?? analyseSource;
  const now = deps.now ?? Date.now;
  const startedAt = now();
  const result = { authorized: true, processed: 0, failed: 0 };

  do {
    const { data: sourceId, error } = await service.rpc('claim_whatsapp_analysis_job_v1', {
      p_token: token,
    });
    if (error) {
      if (error.code === '42501') return { ...result, authorized: result.processed > 0 };
      throw error;
    }
    if (!sourceId) break;

    let outcome: QueueOutcome;
    try {
      outcome = await analyse(service, String(sourceId));
    } catch (analysisError) {
      outcome = { ok: false, outcome: 'refresh_failed', error: message(analysisError) };
    }
    const { error: finishError } = await service.rpc('finish_whatsapp_analysis_job_v1', {
      p_token: token,
      p_source_id: sourceId,
      p_ok: outcome.ok,
      p_outcome: outcome.outcome,
      p_error: outcome.error,
    });
    result.processed += 1;
    if (!outcome.ok) result.failed += 1;
    // The lease returns the job to the queue; stop instead of pushing a struggling database.
    if (finishError || !outcome.ok) break;
  } while (now() - startedAt < WORKER_BUDGET_MS);
  return result;
}
