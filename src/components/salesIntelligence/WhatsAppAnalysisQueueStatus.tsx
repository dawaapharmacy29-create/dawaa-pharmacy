import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Loader2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';

type QueueStatus = { pending: number; running: number; retrying: number; failed: number; done_today: number };

const POLL_MS = 20_000;

/** How many saved conversations still wait for the server. Polls only while work is waiting. */
export default function WhatsAppAnalysisQueueStatus({ refreshKey }: { refreshKey: string }) {
  const [status, setStatus] = useState<QueueStatus | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('get_whatsapp_analysis_queue_status_v1');
    if (!error && data) setStatus(data as QueueStatus);
  }, []);

  useEffect(() => { void load(); }, [load, refreshKey]);

  const waiting = (status?.pending || 0) + (status?.running || 0);
  const isWaiting = waiting > 0;
  useEffect(() => {
    if (!isWaiting) return;
    const timer = window.setInterval(() => { if (!document.hidden) void load(); }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [isWaiting, load]);

  if (!status || (!isWaiting && !status.failed && !status.done_today)) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-slate-800 px-4 py-3 text-xs font-bold text-slate-200" aria-live="polite" data-testid="whatsapp-analysis-queue">
      {isWaiting ? (
        <span className="inline-flex items-center gap-2 text-cyan-200"><Loader2 size={15} className="animate-spin" /> جاري التحليل: فاضل {waiting} محادثة</span>
      ) : (
        <span className="inline-flex items-center gap-2 text-emerald-300"><CheckCircle2 size={15} /> مفيش محادثات مستنية التحليل</span>
      )}
      <span>خلص النهارده: {status.done_today}</span>
      {status.retrying ? <span className="text-amber-200">بيتعاد تلقائي: {status.retrying}</span> : null}
      {status.failed ? <span className="text-rose-200">محتاج مراجعة: {status.failed}</span> : null}
      {isWaiting ? <span className="text-slate-400">بعد ما رفع الملفات يخلص تقدر تقفل الصفحة، والتحليل هيكمل لوحده.</span> : null}
    </div>
  );
}
