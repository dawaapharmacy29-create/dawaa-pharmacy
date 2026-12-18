import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ExternalLink, ListPlus, Loader2, MessageCircle, Phone, Tag, X } from 'lucide-react';
import { toast } from 'sonner';
import {
  OUTCOME_CHOICES,
  REACH_CHOICES,
  followupLabel,
  type LeadOutcome,
  type LeadReach,
} from '@/lib/customerServiceTasks/leadCustomers';
import {
  STAGE_LABEL,
  SUGGESTED_TAGS,
  addFollowup,
  setCustomerTag,
  setListMember,
  type CustomerCard,
  type LeadList,
  type ListMember,
} from '@/lib/customerServiceTasks/leadWorkspace';
import { cleanCustomerName, whatsappNumber } from '@/lib/customerServiceTasks/tasks';
import { daysAgo } from '@/lib/customerServiceTasks/customerFile';

// عميل واحد في «العملاء» (صاحب الصيدلية 2026-12-10 «من غير زحمة»): سطر واحد (اسمه وحالته وآخر شرا)
// وزرار اتصال وواتساب. الضغط عليه بيفتح ملفه كامل، وجوه الملف زراير: سجّلي متابعة، تاج، ضيفيه لقايمة، ٣٦٠.

const n = (x: number | null | undefined) => Math.round(x ?? 0).toLocaleString('ar-EG');

const NEXT_CHOICES: Array<{ label: string; days: number | null }> = [
  { label: 'من غير ميعاد', days: null },
  { label: 'بكره', days: 1 },
  { label: '٣ أيام', days: 3 },
  { label: 'أسبوع', days: 7 },
  { label: 'أسبوعين', days: 14 },
  { label: 'شهر', days: 30 },
];

function addDays(day: string, days: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function FollowupForm({
  c,
  today,
  listId,
  onSaved,
  onCancel,
}: {
  c: CustomerCard;
  today: string;
  listId: string | null;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const [reach, setReach] = useState<LeadReach | null>(null);
  const [outcome, setOutcome] = useState<LeadOutcome | null>(null);
  const [note, setNote] = useState('');
  const [nextOn, setNextOn] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const choice = OUTCOME_CHOICES.find((o) => o.key === outcome);
  const ready =
    !!reach && (reach !== 'answered' || !!outcome) && (!choice?.needsNote || note.trim().length > 0);

  const save = async () => {
    if (!reach) return;
    setSaving(true);
    try {
      await addFollowup({ branch: c.branch, code: c.code, reach, outcome, note, nextOn, listId });
      toast.success(nextOn ? `اتسجلت، وهيطلعلك تاني ${nextOn}` : 'اتسجلت');
      onSaved();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'تعذر الحفظ');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mt-2 space-y-2 rounded-xl bg-[var(--dawaa-theme-surface-2,rgba(0,0,0,0.03))] p-2">
      <div className="flex flex-wrap gap-1">
        {REACH_CHOICES.map((r) => (
          <button
            key={r.key}
            type="button"
            className={`${reach === r.key ? 'btn-primary' : 'btn-secondary'} px-3 py-1 text-xs`}
            onClick={() => {
              setReach(r.key);
              if (r.key !== 'answered') setOutcome(null);
            }}
          >
            {r.label}
          </button>
        ))}
      </div>
      {reach === 'answered' ? (
        <div className="flex flex-wrap gap-1">
          {OUTCOME_CHOICES.filter((o) => !o.complaintOnly).map((o) => (
            <button
              key={o.key}
              type="button"
              className={`${outcome === o.key ? 'btn-primary' : 'btn-secondary'} px-3 py-1 text-xs`}
              onClick={() => setOutcome(o.key)}
            >
              {o.label}
            </button>
          ))}
        </div>
      ) : null}
      {reach ? (
        <>
          <input
            className="input-field w-full text-sm"
            placeholder={choice?.needsNote ? 'اكتبي في سطر إيه اللي حصل' : 'ملاحظة (لو فيه)'}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <div className="flex flex-wrap items-center gap-1">
            <span className="text-xs font-black">أتابعه تاني:</span>
            {NEXT_CHOICES.map((x) => {
              const day = x.days === null ? null : addDays(today, x.days);
              return (
                <button
                  key={x.label}
                  type="button"
                  className={`${nextOn === day ? 'btn-primary' : 'btn-secondary'} px-2 py-0.5 text-xs`}
                  onClick={() => setNextOn(day)}
                >
                  {x.label}
                </button>
              );
            })}
            <input
              type="date"
              className="input-field px-2 py-0.5 text-xs"
              min={today}
              value={nextOn ?? ''}
              onChange={(e) => setNextOn(e.target.value || null)}
              aria-label="ميعاد المتابعة"
            />
          </div>
        </>
      ) : null}
      <div className="flex gap-2">
        <button
          type="button"
          className="btn-primary px-3 py-1 text-sm"
          disabled={!ready || saving}
          onClick={() => void save()}
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : 'سجّلي'}
        </button>
        <button type="button" className="btn-secondary px-3 py-1 text-sm" onClick={onCancel}>
          رجوع
        </button>
      </div>
    </div>
  );
}

function TagEditor({
  code,
  tags,
  onChange,
  onClose,
}: {
  code: string;
  tags: string[];
  onChange: (tags: string[]) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const toggle = async (tag: string, on: boolean) => {
    if (!tag.trim()) return;
    setBusy(true);
    try {
      onChange(await setCustomerTag(code, tag, on));
      setText('');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'تعذر الحفظ');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-2 space-y-2 rounded-xl bg-[var(--dawaa-theme-surface-2,rgba(0,0,0,0.03))] p-2">
      <div className="flex flex-wrap gap-1">
        {SUGGESTED_TAGS.filter((t) => !tags.includes(t)).map((t) => (
          <button
            key={t}
            type="button"
            className="btn-secondary px-2 py-0.5 text-xs"
            disabled={busy}
            onClick={() => void toggle(t, true)}
          >
            + {t}
          </button>
        ))}
      </div>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void toggle(text, true);
        }}
      >
        <input
          className="input-field flex-1 text-sm"
          placeholder="تاج جديد…"
          maxLength={40}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button type="submit" className="btn-primary px-3 py-1 text-sm" disabled={busy || !text.trim()}>
          ضيفي
        </button>
        <button type="button" className="btn-secondary px-3 py-1 text-sm" onClick={onClose}>
          تمام
        </button>
      </form>
    </div>
  );
}

/** Her buttons inside the customer file: follow-up with a next date, tags, add to a list, Customer 360. */
export function LeadCustomerActions({
  c,
  today,
  lists,
  listId = null,
  onChanged,
}: {
  c: CustomerCard | ListMember;
  today: string;
  lists: LeadList[];
  listId?: string | null;
  onChanged: () => void;
}) {
  const [mode, setMode] = useState<'none' | 'followup' | 'tags' | 'list'>('none');
  const [tags, setTags] = useState<string[]>(c.tags ?? []);
  const [busy, setBusy] = useState(false);
  const member = 'group_name' in c ? c : null;
  const branchLists = lists.filter((l) => (c.branches ?? [c.branch]).includes(l.branch));
  const inLists = new Set((c.lists ?? []).map((l) => l.id));
  const lead = c.lead_last;

  const addToList = async (id: string) => {
    setBusy(true);
    try {
      await setListMember(id, c.code, null, true);
      toast.success('اتضاف للقايمة');
      setMode('none');
      onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'تعذر الحفظ');
    } finally {
      setBusy(false);
    }
  };
  const removeTag = async (tag: string) => {
    try {
      setTags(await setCustomerTag(c.code, tag, false));
      onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'تعذر الحفظ');
    }
  };

  return (
    <div className="space-y-2 rounded-2xl border border-[var(--dawaa-theme-border)] p-3">
      {member?.group_name || member?.sheet_note ? (
        <div className="text-xs font-bold">
          {member.group_name ? `مجموعته: ${member.group_name}` : ''}
          {member.sheet_note ? <span className="block opacity-80">{member.sheet_note}</span> : null}
        </div>
      ) : null}
      {lead?.next_on ? <div className="text-xs font-black">ميعاد متابعته الجاية: {lead.next_on}</div> : null}
      {tags.length ? (
        <div className="flex flex-wrap gap-1">
          {tags.map((t) => (
            <span
              key={t}
              className="inline-flex items-center gap-1 rounded-full bg-[var(--dawaa-status-info-bg,rgba(59,130,246,0.12))] px-2 py-0.5 text-[11px] font-black"
            >
              {t}
              {mode === 'tags' ? (
                <button type="button" aria-label={`شيلي ${t}`} onClick={() => void removeTag(t)}>
                  <X className="h-3 w-3" />
                </button>
              ) : null}
            </span>
          ))}
        </div>
      ) : null}
      <div className="flex flex-wrap gap-1">
        <button
          type="button"
          className={`${mode === 'followup' ? 'btn-primary' : 'btn-secondary'} px-3 py-1 text-xs`}
          onClick={() => setMode(mode === 'followup' ? 'none' : 'followup')}
        >
          سجّلي متابعة
        </button>
        <button
          type="button"
          className={`${mode === 'tags' ? 'btn-primary' : 'btn-secondary'} inline-flex items-center gap-1 px-3 py-1 text-xs`}
          disabled={c.identity_review === true}
          title={c.identity_review ? 'راجعي الهوية قبل تعديل تاج عام للكود' : undefined}
          onClick={() => setMode(mode === 'tags' ? 'none' : 'tags')}
        >
          <Tag className="h-3 w-3" /> تاج
        </button>
        {!member && branchLists.length ? (
          <button
            type="button"
            className={`${mode === 'list' ? 'btn-primary' : 'btn-secondary'} inline-flex items-center gap-1 px-3 py-1 text-xs`}
            onClick={() => setMode(mode === 'list' ? 'none' : 'list')}
          >
            <ListPlus className="h-3 w-3" /> ضيفيه لقايمة
          </button>
        ) : null}
        {!c.identity_review ? (
          <Link
            className="btn-secondary inline-flex items-center gap-1 px-3 py-1 text-xs"
            to={`/customer-360?${new URLSearchParams({ code: c.code }).toString()}`}
          >
            <ExternalLink className="h-3 w-3" /> ٣٦٠
          </Link>
        ) : null}
      </div>
      {mode === 'followup' ? (
        <FollowupForm
          c={c}
          today={today}
          listId={listId}
          onSaved={() => {
            setMode('none');
            onChanged();
          }}
          onCancel={() => setMode('none')}
        />
      ) : null}
      {mode === 'tags' ? (
        <TagEditor
          code={c.code}
          tags={tags}
          onChange={(t) => {
            setTags(t);
            onChanged();
          }}
          onClose={() => setMode('none')}
        />
      ) : null}
      {mode === 'list' ? (
        <div className="flex flex-wrap gap-1">
          {branchLists.map((l) => (
            <button
              key={l.id}
              type="button"
              className="btn-secondary px-3 py-1 text-xs"
              disabled={busy || inLists.has(l.id)}
              onClick={() => void addToList(l.id)}
            >
              {inLists.has(l.id) ? `موجود في ${l.name}` : l.name}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** One short row; tapping it opens the full customer file. */
export default function LeadCustomerItem({
  c,
  today,
  onOpen,
}: {
  c: CustomerCard | ListMember;
  today: string;
  onOpen: (c: CustomerCard | ListMember) => void;
}) {
  const wa = whatsappNumber(c.phone);
  const name = c.name || c.profile_name;
  const lead = c.lead_last;
  const due = !!lead?.next_on && lead.next_on <= today;
  const badge = due
    ? { text: 'ميعاد متابعته جه', cls: 'bg-[var(--dawaa-status-danger-bg)] text-[var(--dawaa-status-danger-text)]' }
    : c.stage && c.stage !== 'active'
      ? { text: STAGE_LABEL[c.stage] ?? c.stage, cls: 'bg-[var(--dawaa-status-warning-bg)] text-[var(--dawaa-status-warning-text)]' }
      : null;

  return (
    <li className="flex items-center gap-2 border-t border-[var(--dawaa-theme-border)] py-2 first:border-t-0">
      <button type="button" className="flex min-w-0 flex-1 items-center gap-2 text-right" onClick={() => onOpen(c)}>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="truncate text-sm font-black">{name ? cleanCustomerName(name, c.code) : `عميل ${c.code}`}</span>
            {badge ? <span className={`rounded-full px-2 py-0.5 text-[10px] font-black ${badge.cls}`}>{badge.text}</span> : null}
            {c.identity_review ? <span className="text-[10px] font-bold text-[var(--dawaa-status-warning-text)]">مراجعة هوية · {c.branch.replace('فرع ', '')}</span> : null}
          </div>
          <div className="truncate text-[11px] font-bold text-[var(--dawaa-theme-muted)]">
            كود {c.code} · آخر شرا {daysAgo(c.last_day, today)} · السنة {c.spend_365 == null ? '—' : `${n(c.spend_365)} ج`}
            {c.med_gap != null ? ` · كل ${c.med_gap.toLocaleString('ar-EG')} يوم تقريبًا` : ''}
            {c.branches && c.branches.length > 1 ? ' · الفرعين' : ''}
            {lead ? ` · كلمتيه ${daysAgo(lead.at, today)} (${followupLabel(lead)})` : ''}
          </div>
        </div>
        <ChevronLeft className="h-4 w-4 shrink-0 opacity-50" />
      </button>
      {c.phone ? (
        <a className="btn-secondary p-2" href={`tel:${c.phone}`} aria-label="اتصلي">
          <Phone className="h-4 w-4" />
        </a>
      ) : null}
      {wa ? (
        <a className="btn-secondary p-2" href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer" aria-label="واتساب">
          <MessageCircle className="h-4 w-4" />
        </a>
      ) : null}
    </li>
  );
}
