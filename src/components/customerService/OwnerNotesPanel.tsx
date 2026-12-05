import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Eye,
  FileText,
  Loader2,
  MessageSquareText,
  RotateCcw,
  Send,
} from 'lucide-react';
import { toast } from 'sonner';
import { Panel } from '@/components/dashboard/DashboardPrimitives';
import {
  addOwnerNote,
  loadDailyReport,
  loadOwnerNotes,
  updateOwnerNote,
  type DailyReport,
  type OwnerNote,
  type OwnerNotesData,
  type OwnerNoteStatus,
} from '@/lib/customerServiceTasks/ownerNotes';

// ملاحظات صاحب الصيدلية لمسئولة خدمة العملاء، وتقرير امبارح المحفوظ (نفس اللي انستينكت بيقراه).

const muted = 'text-[var(--dawaa-theme-muted)]';
const when = (iso: string) =>
  new Intl.DateTimeFormat('ar-EG', {
    day: 'numeric',
    month: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Africa/Cairo',
  }).format(new Date(iso));
const STATUS: Record<OwnerNoteStatus, { label: string; cls: string }> = {
  open: {
    label: 'لسه ماتشافتش',
    cls: 'bg-[var(--dawaa-status-danger-bg)] text-[var(--dawaa-status-danger-text)]',
  },
  seen: {
    label: 'اتشافت',
    cls: 'bg-[var(--dawaa-status-warning-bg)] text-[var(--dawaa-status-warning-text)]',
  },
  done: {
    label: 'اتعملت',
    cls: 'bg-[var(--dawaa-status-success-bg)] text-[var(--dawaa-status-success-text)]',
  },
};

export function OwnerNotesPanel() {
  const [data, setData] = useState<OwnerNotesData | null>(null);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setError('');
      setData(await loadOwnerNotes());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const add = async () => {
    setBusy(true);
    try {
      await addOwnerNote(draft.trim(), null);
      setDraft('');
      toast.success('الملاحظة وصلت');
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  if (error)
    return (
      <Panel>
        <div className="text-sm font-bold text-[var(--dawaa-status-danger-text)]">{error}</div>
      </Panel>
    );
  if (!data)
    return (
      <Panel>
        <Loader2 className="animate-spin" size={18} />
      </Panel>
    );
  // Nothing to show her and nothing she can write: stay out of the way.
  if (!data.can_write && data.notes.length === 0) return null;

  const active = data.notes.filter((n) => n.status !== 'done');
  const closed = data.notes.filter((n) => n.status === 'done');
  return (
    <Panel>
      <div className="flex items-center gap-2">
        <MessageSquareText size={18} className="text-[var(--dawaa-theme-primary)]" />
        <h3 className="text-base font-black">ملاحظات صاحب الصيدلية</h3>
        {active.length > 0 && (
          <span className={`text-xs font-bold ${muted}`}>{active.length} مفتوحة</span>
        )}
      </div>
      {data.can_write && (
        <div className="mt-2 flex gap-2">
          <textarea
            className="input min-h-[64px] flex-1 text-sm"
            placeholder="اكتب ملاحظتك لمسئولة خدمة العملاء…"
            value={draft}
            maxLength={1500}
            onChange={(e) => setDraft(e.target.value)}
          />
          <button
            className="btn-primary self-end"
            disabled={busy || draft.trim().length < 2}
            onClick={() => void add()}
          >
            {busy ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
            ابعت
          </button>
        </div>
      )}
      <div className="mt-3 space-y-2">
        {active.length === 0 && (
          <div className={`text-sm font-bold ${muted}`}>مفيش ملاحظات مفتوحة.</div>
        )}
        {active.map((n) => (
          <NoteCard key={n.id} note={n} owner={data.can_write} onChanged={load} />
        ))}
        {closed.length > 0 && (
          <details>
            <summary className={`cursor-pointer text-xs font-bold ${muted}`}>
              اللي اتعملت آخر ٣٠ يوم ({closed.length})
            </summary>
            <div className="mt-2 space-y-2">
              {closed.map((n) => (
                <NoteCard key={n.id} note={n} owner={data.can_write} onChanged={load} />
              ))}
            </div>
          </details>
        )}
      </div>
    </Panel>
  );
}

function NoteCard({
  note,
  owner,
  onChanged,
}: {
  note: OwnerNote;
  owner: boolean;
  onChanged: () => Promise<void>;
}) {
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const set = async (status: OwnerNoteStatus) => {
    setBusy(true);
    try {
      await updateOwnerNote(note.id, status, reply.trim() || null);
      setReply('');
      await onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const s = STATUS[note.status];
  return (
    <div className="rounded-2xl border border-[var(--dawaa-theme-border)] bg-[var(--dawaa-theme-surface-2)] p-3">
      <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
        <span className={`rounded-full px-2 py-0.5 font-black ${s.cls}`}>{s.label}</span>
        <span className={muted}>
          {note.author_name ?? 'صاحب الصيدلية'} · {when(note.created_at)}
        </span>
      </div>
      <div className="mt-1 whitespace-pre-wrap text-sm font-bold">{note.note}</div>
      {note.reply && (
        <div className="mt-2 rounded-xl bg-[var(--dawaa-theme-surface)] p-2 text-sm">
          <span className={`text-[11px] font-black ${muted}`}>
            رد {note.replied_by_name ?? ''}:{' '}
          </span>
          <span className="whitespace-pre-wrap">{note.reply}</span>
        </div>
      )}
      {note.status !== 'done' && (
        <div className="mt-2 flex flex-wrap gap-2">
          <input
            className="input h-9 min-w-[12rem] flex-1 text-xs"
            placeholder={owner ? 'تعليق (اختياري)' : 'ردك (اختياري)'}
            value={reply}
            maxLength={1500}
            onChange={(e) => setReply(e.target.value)}
          />
          {note.status === 'open' && !owner && (
            <button
              className="btn-secondary h-9 text-xs"
              disabled={busy}
              onClick={() => void set('seen')}
            >
              <Eye size={14} /> شفتها
            </button>
          )}
          <button
            className="btn-primary h-9 text-xs"
            disabled={busy}
            onClick={() => void set('done')}
          >
            <Check size={14} /> اتعملت
          </button>
        </div>
      )}
      {note.status === 'done' && owner && (
        <button
          className="btn-secondary mt-2 h-8 text-xs"
          disabled={busy}
          onClick={() => void set('open')}
        >
          <RotateCcw size={14} /> افتحها تاني
        </button>
      )}
    </div>
  );
}

export function DailyReportPanel() {
  const [report, setReport] = useState<DailyReport | undefined>(undefined);
  const [error, setError] = useState('');
  useEffect(() => {
    loadDailyReport()
      .then(setReport)
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, []);
  const copy = async () => {
    if (!report) return;
    try {
      await navigator.clipboard.writeText(report.report_text);
      toast.success('التقرير اتنسخ');
    } catch {
      toast.error('مقدرتش أنسخ، حدّدي النص وانسخيه');
    }
  };
  return (
    <Panel>
      <details>
        <summary className="flex cursor-pointer list-none items-center gap-2 [&::-webkit-details-marker]:hidden">
          <FileText size={18} className="text-[var(--dawaa-theme-primary)]" />
          <h3 className="text-base font-black">
            تقرير آخر يوم شغل
            {report ? ` (${report.day.slice(5).split('-').reverse().join('/')})` : ''}
          </h3>
          <span className={`text-xs font-bold ${muted}`}>
            {report
              ? `اتحدّث ${when(report.updated_at)}`
              : error || (report === null ? 'لسه مااتعملش' : '')}
          </span>
        </summary>
        {report && (
          <>
            <button className="btn-secondary mt-2 h-8 text-xs" onClick={() => void copy()}>
              <Copy size={14} /> انسخ التقرير
            </button>
            <pre className="mt-2 whitespace-pre-wrap rounded-2xl bg-[var(--dawaa-theme-surface-2)] p-3 font-[inherit] text-xs leading-6">
              {report.report_text}
            </pre>
          </>
        )}
      </details>
    </Panel>
  );
}
