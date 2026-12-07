// Only explicitly reviewed diagnostic/report RPCs use this gate.
const REPORT_RPC = new Set([
  'get_app_data_health_v2',
  'get_app_performance_health_v2',
  'get_gm_daily_review_v1',
]);

export function isDeferredReportRequest(input: RequestInfo | URL, init: RequestInit | undefined, endpoint: string): boolean {
  try {
    const url = new URL(input instanceof Request ? input.url : String(input), endpoint);
    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
    const match = /^\/rest\/v1\/rpc\/([^/]+)$/.exec(url.pathname);
    return url.origin === new URL(endpoint).origin && (method === 'POST' || method === 'GET' || method === 'HEAD') &&
      !!match && REPORT_RPC.has(match[1]);
  } catch {
    return false;
  }
}

type Pending = { start: () => void; reject: (reason: Error) => void };

export function createReportRequestGate(maxActive = 2, maxWaiting = 6, maxWaitMs = 4000) {
  let active = 0;
  let cooldownUntil = 0;
  const pending: Pending[] = [];

  function busy() {
    return new Error('التقارير مؤجلة مؤقتًا بسبب الضغط. أعد المحاولة بعد قليل.');
  }

  function drain() {
    if (Date.now() < cooldownUntil) {
      for (const entry of pending.splice(0)) entry.reject(busy());
      return;
    }
    while (active < maxActive && pending.length) pending.shift()?.start();
  }

  return function run<T extends { status: number }>(task: () => PromiseLike<T>, signal?: AbortSignal | null): Promise<T> {
    if (signal?.aborted) return Promise.reject(new DOMException('Aborted', 'AbortError'));
    if (Date.now() < cooldownUntil || (active >= maxActive && pending.length >= maxWaiting)) {
      return Promise.reject(busy());
    }
    return new Promise<T>((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      let entry: Pending;
      const cleanup = () => {
        if (timer !== undefined) clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
      };
      const fail = (error: Error) => {
        const index = pending.indexOf(entry);
        if (index !== -1) pending.splice(index, 1);
        cleanup();
        reject(error);
      };
      const abort = () => fail(new DOMException('Aborted', 'AbortError'));
      entry = {
        reject: fail,
        start: () => {
          cleanup();
          if (signal?.aborted) {
            reject(new DOMException('Aborted', 'AbortError'));
            return;
          }
          active++;
          Promise.resolve().then(task).then((response) => {
            const error = (response as { error?: { code?: string } | null } | null)?.error;
            if ([429, 503, 504].includes(response?.status) || error?.code === 'PGRST003' || error?.code === '57014') {
              cooldownUntil = Math.max(cooldownUntil, Date.now() + 15000 + Math.random() * 5000);
            }
            resolve(response);
          }, reject).finally(() => {
            active--;
            drain();
          });
        },
      };
      if (active < maxActive) entry.start();
      else {
        pending.push(entry);
        signal?.addEventListener('abort', abort, { once: true });
        timer = setTimeout(() => fail(busy()), maxWaitMs);
      }
    });
  };
}

// Shared only by browser report services, never by the server transport.
const sharedGate = createReportRequestGate();

function sessionMarker(): string | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage.getItem('dawaa_staff_session_token_v1');
  } catch {
    return null;
  }
}

export type ReportRpcResult = {
  status: number;
  data: unknown;
  error: { message: string; code?: string } | null;
};

export function runReportRequest(task: () => PromiseLike<ReportRpcResult>): Promise<ReportRpcResult> {
  const session = sessionMarker();
  return sharedGate<ReportRpcResult>(() => {
    if (session !== sessionMarker()) {
      return Promise.reject(new DOMException('Aborted', 'AbortError'));
    }
    return task();
  });
}
