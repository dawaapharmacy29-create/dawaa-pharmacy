import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ExternalLink, FolderOpen, ListPlus, Loader2, MessageCircle, Phone, Tag, X } from 'lucide-react';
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

// عميل واحد في «عملائي» (البحث أو القايمة أو التاج): بياناته الحية، تاجاته، آخر متابعة ليها وللفريق،
// وزراير: اتصال، واتساب، ملف العميل، ٣٦٠، تاج، ضيفه لقايمة، وسجّلي متابعة بميعاد جاي.

const n = (x: number | null | undefined) => Math.round(x ?? 0).toLocaleString('ar-EG');
const short = (branch: string) => branch.replace('فرع ', '');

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

export default function LeadCustomerItem({
  c,
  today,
  lists,
  listId = null,
  onOpenFile,
  onTag,
  onChanged,
}: {
  c: CustomerCard | ListMember;
  today: string;
  /** Her lists of this customer's branch, to add him to one. */
  lists: LeadList[];
  /** The list she is working in (the follow-up is counted on it). */
  listId?: string | null;
  onOpenFile: (c: CustomerCard) => void;
  onTag?: (tag: string) => void;
  onChanged: () => void;
}) {
  const [mode, setMode] = useState<'none' | 'followup' | 'tags' | 'list'>('none');
  const [tags, setTags] = useState<string[]>(c.tags ?? []);
  const [busy, setBusy] = useState(false);
  const wa = whatsappNumber(c.phone);
  const name = c.name || c.profile_name;
  const member = 'group_name' in c ? c : null;
  const branchLists = lists.filter((l) => l.branch === c.branch);
  const inLists = new Set((c.lists ?? []).map((l) => l.id));
  const lead = c.lead_last;
  const team = c.team_last;
  const due = lead?.next_on && lead.next_on <= today;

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
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'تعذر الحفظ');
    }
  };

  return (
    <li className="border-t border-[var(--dawaa-theme-border)] py-3 first:border-t-0">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="text-base font-black underline-offset-2 hover:underline"
              onClick={() => onOpenFile(c)}
            >
              {name ? cleanCustomerName(name, c.code) : `عميل ${c.code}`}
            </button>
            <span className="text-[11px] font-bold text-[var(--dawaa-theme-muted)]">
              {short(c.branch)} · كود {member && member.codes.length > 1 ? member.codes.join(' / ') : c.code}
            </span>
            {c.stage ? (
              <span className="rounded-full bg-[var(--dawaa-status-warning-bg)] px-2 py-0.5 text-[11px] font-black text-[var(--dawaa-status-warning-text)]">
                {STAGE_LABEL[c.stage] ?? c.stage}
              </span>
            ) : null}
            {due ? (
              <span className="rounded-full bg-[var(--dawaa-status-danger-bg)] px-2 py-0.5 text-[11px] font-black text-[var(--dawaa-status-danger-text)]">
                ميعاد متابعته {lead?.next_on === today ? 'النهارده' : lead?.next_on}
              </span>
            ) : null}
          </div>
          <div className="mt-1 text-xs font-bold">
            آخر شراء {daysAgo(c.last_day, today)} · السنة {n(c.spend_365)} ج · آخر ٣٠ يوم {n(c.spend_30)} ج
            {c.med_gap ? ` · بيشتري كل ${n(c.med_gap)} يوم` : ''}
          </div>
          {member?.group_name ? (
            <div className="mt-0.5 text-[11px] font-bold text-[var(--dawaa-theme-muted)]">
              {member.group_name}
              {member.sheet_note ? ` · ${member.sheet_note}` : ''}
            </div>
          ) : null}
          {tags.length ? (
            <div className="mt-1 flex flex-wrap gap-1">
              {tags.map((t) => (
                <span
                  key={t}
                  className="inline-flex items-center gap-1 rounded-full bg-[var(--dawaa-status-info-bg,rgba(59,130,246,0.12))] px-2 py-0.5 text-[11px] font-black"
                >
                  <button type="button" onClick={() => onTag?.(t)} className="hover:underline">
                    {t}
                  </button>
                  {mode === 'tags' ? (
                    <button type="button" aria-label={`شيلي ${t}`} onClick={() => void removeTag(t)}>
                      <X className="h-3 w-3" />
                    </button>
                  ) : null}
                </span>
              ))}
            </div>
          ) : null}
          {lead ? (
            <div className="mt-1 text-[11px] font-bold">
              متابعتك: {followupLabel(lead)} {daysAgo(lead.at, today)}
              {lead.note ? ` · ${lead.note}` : ''}
            </div>
          ) : null}
          {team ? (
            <div className="mt-0.5 text-[11px] font-bold text-[var(--dawaa-theme-muted)]">
              الفريق: {team.staff ?? '—'} {daysAgo(team.day, today)} · {team.result ?? '—'}
            </div>
          ) : null}
        </div>
        <div className="flex shrink-0 flex-wrap justify-end gap-1">
          {c.phone ? (
            <a className="btn-secondary p-2" href={`tel:${c.phone}`} aria-label="اتصلي">
              <Phone className="h-4 w-4" />
            </a>
          ) : null}
          {wa ? (
            <a
              className="btn-secondary p-2"
              href={`https://wa.me/${wa}`}
              target="_blank"
              rel="noreferrer"
              aria-label="واتساب"
            >
              <MessageCircle className="h-4 w-4" />
            </a>
          ) : null}
          <button type="button" className="btn-secondary p-2" aria-label="ملف العميل" onClick={() => onOpenFile(c)}>
            <FolderOpen className="h-4 w-4" />
          </button>
          <Link
            className="btn-secondary p-2"
            to={`/customer-360?${new URLSearchParams({ code: c.code }).toString()}`}
            aria-label="العميل ٣٦٠ درجة"
            title="العميل ٣٦٠ درجة"
          >
            <ExternalLink className="h-4 w-4" />
          </Link>
        </div>
      </div>

      <div className="mt-2 flex flex-wrap gap-1">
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
        {(c.lists ?? []).map((l) => (
          <span key={l.id} className="rounded-full border px-2 py-0.5 text-[11px] font-bold">
            في {l.name}
          </span>
        ))}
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
        <TagEditor code={c.code} tags={tags} onChange={setTags} onClose={() => setMode('none')} />
      ) : null}
      {mode === 'list' ? (
        <div className="mt-2 flex flex-wrap gap-1">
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
    </li>
  );
}
