import { useEffect, useRef } from 'react';
import { toast } from 'sonner';

const CHECK_INTERVAL_MS = 5 * 60 * 1000;
const MIN_CHECK_GAP_MS = 60 * 1000;
const CHECK_TIMEOUT_MS = 8000;
const JITTER_MS = 60 * 1000;
const MAIN_SCRIPT_PATTERN = /<script[^>]*type="module"[^>]*src="([^"]+)"/i;

function extractMainScriptSrc(html: string): string | null {
  const match = html.match(MAIN_SCRIPT_PATTERN);
  return match ? match[1] : null;
}

async function fetchLiveMainScriptSrc(signal: AbortSignal): Promise<string | null> {
  try {
    const response = await fetch('/', { cache: 'no-store', signal });
    if (!response.ok) return null;
    return extractMainScriptSrc(await response.text());
  } catch {
    return null;
  }
}

function reloadOnRequest() {
  const url = new URL(window.location.href);
  url.searchParams.set('_r', Date.now().toString());
  window.location.replace(url.toString());
}

/**
 * Check deployments only while visible and online. Spread checks between
 * devices, avoid overlapping requests, and never reload a hidden tab:
 * a hidden tab can still hold an unsaved form or pending mutation.
 */
export default function DeploymentWatcher() {
  const baselineRef = useRef<string | null>(null);
  const notifiedRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;
    let deadline: number | undefined;
    let controller: AbortController | null = null;
    let lastCheck = 0;
    let consecutiveFailures = 0;

    function canCheck() {
      return !cancelled && !notifiedRef.current &&
        document.visibilityState === 'visible' && navigator.onLine !== false;
    }

    function clearTimer() {
      if (timer !== undefined) window.clearTimeout(timer);
      timer = undefined;
    }

    function schedule(delay: number) {
      clearTimer();
      if (!canCheck() || controller) return;
      const minimumGap = Math.max(0, MIN_CHECK_GAP_MS - (Date.now() - lastCheck));
      timer = window.setTimeout(() => {
        timer = undefined;
        void checkForUpdate();
      }, Math.max(delay, minimumGap));
    }

    function onAvailabilityChange() {
      if (!canCheck()) {
        clearTimer();
        controller?.abort();
        return;
      }
      schedule(5000 + Math.random() * JITTER_MS);
    }

    async function checkForUpdate() {
      if (!canCheck() || controller) return;
      lastCheck = Date.now();
      const request = new AbortController();
      controller = request;
      deadline = window.setTimeout(() => request.abort(), CHECK_TIMEOUT_MS);
      try {
        const current = await fetchLiveMainScriptSrc(request.signal);
        if (!canCheck()) return;
        if (current && !request.signal.aborted) {
          consecutiveFailures = 0;
          if (!baselineRef.current) {
            baselineRef.current = current;
          } else if (current !== baselineRef.current) {
            notifiedRef.current = true;
            toast.info('في نسخة جديدة من التطبيق جاهزة', {
              description: 'احفظ أي تعديلات مفتوحة أولًا، ثم حدّث التطبيق عندما يناسبك.',
              duration: 60000,
              action: { label: 'تحديث الآن', onClick: reloadOnRequest },
            });
          }
        } else {
          consecutiveFailures = Math.min(consecutiveFailures + 1, 2);
        }
      } finally {
        if (deadline !== undefined) window.clearTimeout(deadline);
        deadline = undefined;
        controller = null;
        if (canCheck()) {
          schedule(CHECK_INTERVAL_MS * 2 ** consecutiveFailures + Math.random() * JITTER_MS);
        }
      }
    }

    onAvailabilityChange();
    document.addEventListener('visibilitychange', onAvailabilityChange);
    window.addEventListener('online', onAvailabilityChange);
    window.addEventListener('offline', onAvailabilityChange);

    return () => {
      cancelled = true;
      clearTimer();
      if (deadline !== undefined) window.clearTimeout(deadline);
      controller?.abort();
      document.removeEventListener('visibilitychange', onAvailabilityChange);
      window.removeEventListener('online', onAvailabilityChange);
      window.removeEventListener('offline', onAvailabilityChange);
    };
  }, []);

  return null;
}
