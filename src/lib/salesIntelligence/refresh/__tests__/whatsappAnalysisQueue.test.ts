import { describe, expect, it, vi } from 'vitest';
import {
  drainWhatsAppAnalysisQueue,
  parseEnqueueSourceIds,
  queueOutcomeOf,
} from '../../../../../server/whatsapp-analysis-queue';
import { enqueueCanonicalSalesIntelligenceRefresh } from '../refreshClient';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const ok = { ok: true, outcome: 'saved', error: null };

function fakeService(jobs: Array<string | null>, claimError: unknown = null) {
  const finished: any[] = [];
  const rpc = vi.fn(async (name: string, args: any) => {
    if (name === 'claim_whatsapp_analysis_job_v1') {
      return claimError ? { data: null, error: claimError } : { data: jobs.shift() ?? null, error: null };
    }
    finished.push(args);
    return { data: 'done', error: null };
  });
  return { rpc, finished };
}

describe('whatsapp analysis queue worker', () => {
  it('analyses jobs strictly one after another until the queue is empty', async () => {
    const service = fakeService([A, B]);
    let running = 0;
    let peak = 0;
    const analyse = vi.fn(async () => {
      peak = Math.max(peak, ++running);
      await Promise.resolve();
      running -= 1;
      return ok;
    });
    const result = await drainWhatsAppAnalysisQueue(service, 't', { analyse });
    expect(result).toEqual({ authorized: true, processed: 2, failed: 0 });
    expect(peak).toBe(1);
    expect(service.finished.map((row) => row.p_source_id)).toEqual([A, B]);
  });

  it('records a failure for retry and stops pushing the database', async () => {
    const service = fakeService([A, B]);
    const analyse = vi.fn().mockRejectedValue({ message: 'canceling statement due to statement timeout' });
    const result = await drainWhatsAppAnalysisQueue(service, 't', { analyse });
    expect(result).toEqual({ authorized: true, processed: 1, failed: 1 });
    expect(service.finished[0]).toMatchObject({ p_ok: false, p_error: 'canceling statement due to statement timeout' });
  });

  it('starts no new job after its time budget', async () => {
    const service = fakeService([A, B]);
    let clock = 0;
    const analyse = vi.fn(async () => { clock += 60_000; return ok; });
    expect((await drainWhatsAppAnalysisQueue(service, 't', { analyse, now: () => clock })).processed).toBe(1);
  });

  it('refuses an invalid worker token without analysing anything', async () => {
    const analyse = vi.fn();
    const result = await drainWhatsAppAnalysisQueue(fakeService([], { code: '42501' }), 'bad', { analyse });
    expect(result.authorized).toBe(false);
    expect(analyse).not.toHaveBeenCalled();
  });

  it('never reports a lost evaluation as done', () => {
    expect(queueOutcomeOf({ status: 'ok', conversationEvaluations: [{ status: 'failed', error: 'x' }] }).ok).toBe(false);
    expect(queueOutcomeOf({ status: 'persistence_partial_failure' }).ok).toBe(false);
    expect(queueOutcomeOf({ status: 'ok', conversationEvaluations: [{ status: 'skipped_no_staff' }] }))
      .toEqual({ ok: true, outcome: 'skipped_no_staff', error: null });
  });

  it('accepts only a bounded list of real ids', () => {
    expect(parseEnqueueSourceIds([A, A, B])).toEqual([A, B]);
    expect(parseEnqueueSourceIds([])).toBeNull();
    expect(parseEnqueueSourceIds(['x'])).toBeNull();
    expect(parseEnqueueSourceIds(Array(201).fill(A))).toBeNull();
  });
});

describe('enqueue client', () => {
  it('sends one request for many conversations and marks them queued', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ queuedSourceIds: [A] }) });
    const result = await enqueueCanonicalSalesIntelligenceRefresh({ sourceIds: [A, B], accessToken: 't', fetchImpl: fetchImpl as any });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(result.bySource[A].status).toBe('queued');
    expect(result.bySource[B].status).toBe('failed');
  });

  it('keeps the file retryable when the queue refuses it', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: false, status: 401, json: async () => ({ error: 'missing_user_token' }) });
    const result = await enqueueCanonicalSalesIntelligenceRefresh({ sourceIds: [A], accessToken: 't', fetchImpl: fetchImpl as any });
    expect(result.authInvalid).toBe(true);
    expect(result.errors).toHaveLength(1);
  });
});
