import { describe, expect, it, vi } from 'vitest';
import { createReportRequestGate, isDeferredReportRequest } from '../reportRequestGate';

const endpoint = 'https://example.supabase.co';
const rpc = (name: string) => endpoint + '/rest/v1/rpc/' + name;
const ok = () => new Response('{}', { status: 200 });

describe('report request gate', () => {
  it('only admits known reporting RPCs on the configured server', () => {
    expect(isDeferredReportRequest(rpc('get_gm_daily_review_v1'), { method: 'POST' }, endpoint)).toBe(true);
    expect(isDeferredReportRequest(rpc('get_app_data_health_v2'), { method: 'POST' }, endpoint)).toBe(true);
    expect(isDeferredReportRequest(rpc('approve_attendance'), { method: 'POST' }, endpoint)).toBe(false);
    expect(isDeferredReportRequest(endpoint + '/rest/v1/customer_requests', { method: 'POST' }, endpoint)).toBe(false);
    expect(isDeferredReportRequest(endpoint + '/auth/v1/token', { method: 'POST' }, endpoint)).toBe(false);
    expect(isDeferredReportRequest('https://other.example/rest/v1/rpc/get_gm_daily_review_v1', {}, endpoint)).toBe(false);
    expect(isDeferredReportRequest(rpc('get_gm_daily_review_v1'), { method: 'DELETE' }, endpoint)).toBe(false);
  });

  it('limits concurrent requests and rejects overflow', async () => {
    const gate = createReportRequestGate(1, 1, 1000);
    let release!: (value: Response) => void;
    const first = gate(() => new Promise(resolve => { release = resolve; }));
    const secondTask = vi.fn(async () => ok());
    const second = gate(secondTask);
    await expect(gate(async () => ok())).rejects.toThrow();
    expect(secondTask).not.toHaveBeenCalled();
    release(ok());
    await first;
    await second;
    expect(secondTask).toHaveBeenCalledTimes(1);
  });

  it('does not dispatch a cancelled waiting request', async () => {
    const gate = createReportRequestGate(1, 2, 1000);
    let release!: (value: Response) => void;
    const first = gate(() => new Promise(resolve => { release = resolve; }));
    const controller = new AbortController();
    const task = vi.fn(async () => ok());
    const second = gate(task, controller.signal);
    controller.abort();
    await expect(second).rejects.toMatchObject({ name: 'AbortError' });
    release(ok());
    await first;
    expect(task).not.toHaveBeenCalled();
  });

  it('defers further reports when the upstream reports overload', async () => {
    const gate = createReportRequestGate(1, 2, 1000);
    const first = gate(async () => new Response('', { status: 503 }));
    const task = vi.fn(async () => ok());
    const queued = gate(task);
    const rejected = expect(queued).rejects.toThrow();
    expect((await first).status).toBe(503);
    await rejected;
    await expect(gate(task)).rejects.toThrow();
    expect(task).not.toHaveBeenCalled();
  });

  it('recognizes RPC pool exhaustion and preserves the complete result', async () => {
    const gate = createReportRequestGate(1, 2, 1000);
    const result = { status: 0, data: null, error: { code: 'PGRST003', message: 'Pool exhausted' } };
    expect(await gate(async () => result)).toEqual(result);
    const task = vi.fn(async () => ok());
    await expect(gate(task)).rejects.toThrow();
    expect(task).not.toHaveBeenCalled();
  });

  it('does not leave timed-out requests waiting indefinitely', async () => {
    vi.useFakeTimers();
    try {
      const gate = createReportRequestGate(1, 2, 100);
      let release!: (value: Response) => void;
      const first = gate(() => new Promise(resolve => { release = resolve; }));
      const task = vi.fn(async () => ok());
      const second = gate(task);
      const rejected = expect(second).rejects.toThrow();
      await vi.advanceTimersByTimeAsync(101);
      await rejected;
      release(ok());
      await first;
      expect(task).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('bounds a simultaneous burst of 100 reports to two active and six queued', async () => {
    const gate = createReportRequestGate();
    let active = 0;
    let peak = 0;
    let dispatched = 0;
    const results = await Promise.allSettled(Array.from({ length: 100 }, () =>
      gate(async () => {
        dispatched++;
        active++;
        peak = Math.max(peak, active);
        await Promise.resolve();
        active--;
        return ok();
      })
    ));
    expect(peak).toBe(2);
    expect(dispatched).toBe(8);
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(8);
    expect(results.filter(result => result.status === 'rejected')).toHaveLength(92);
  });

  it('blocks a burst during overload and restores reports after cooldown', async () => {
    vi.useFakeTimers();
    try {
      const gate = createReportRequestGate();
      const task = vi.fn(async () => ok());
      await gate(async () => new Response('', { status: 503 }));
      const outcomes = await Promise.allSettled(Array.from({ length: 100 }, () => gate(task)));
      expect(outcomes.every(result => result.status === 'rejected')).toBe(true);
      expect(task).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(20001);
      expect((await gate(task)).status).toBe(200);
      expect(task).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
