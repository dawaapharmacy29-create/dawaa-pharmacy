import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, MessageCircle, Phone, X } from 'lucide-react';
import { toast } from 'sonner';
import {
  followupLabel,
  type LeadOutcome,
  type LeadReach,
} from '@/lib/customerServiceTasks/leadCustomers';
import {
  GROUP_KIND_LABELS,
  STATE_LABELS,
  VOICE_LABELS,
  addCustomerVoice,
  closeCustomerVoice,
  daysAgo,
  loadCustomerFile,
  type CustomerFile,
  type CustomerVoice,
  type VoiceKind,
} from '@/lib/customerServiceTasks/customerFile';
import { cairoToday } from '@/lib/evaluationLab/reviewSamples';

// ملف العميل: صفحة واحدة فيها كل حاجة عنه. أهم حاجة فوق (حالته وليه)، والتاريخ الطويل مقفول تحت.

const money = (n: number | null | undefined) =>
  n == null ? '—' : `${Math.round(n).toLocaleString('ar-EG')} ج`;

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-[var(--dawaa-theme-surface)] p-2 text-center">
      <div className="text-[11px] font-bold opacity-70">{label}</div>
      <div className="text-sm font-black">{value}</div>
    </div>
  );
}

function VoiceRow({
  v,
  today,
  onChanged,
}: {
  v: CustomerVoice;
  today: string;
  onChanged: () => void;
}) {
  const [closing, setClosing] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const open = v.kind === 'complaint' && v.status === 'open';
  const close = async () => {
    setBusy(true);
    try {
      await closeCustomerVoice(v.id, note);
      toast.success('الشكوى اتقفلت');
      onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className="border-t border-[var(--dawaa-theme-border)] py-2 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span
          className={`rounded-full px-2 py-0.5 text-[11px] font-black ${
            open
              ? 'bg-[var(--dawaa-status-danger-bg)] text-[var(--dawaa-status-danger-text)]'
              : v.kind === 'thanks'
                ? 'bg-[var(--dawaa-status-success-bg)] text-[var(--dawaa-status-success-text)]'
                : 'bg-[var(--dawaa-theme-surface)]'
          }`}
        >
          {VOICE_LABELS[v.kind]}
          {open ? ' · مفتوحة' : ''}
        </span>
        <span className="text-xs opacity-70">
          {daysAgo(v.created_at, today)} · {v.staff_name ?? '—'}
        </span>
      </div>
      {v.body ? <p className="mt-1 leading-6">{v.body}</p> : null}
      {v.close_note ? (
        <p className="mt-1 text-xs opacity-70">
          اتحلّت: {v.close_note} ({v.closed_by_name})
        </p>
      ) : null}
      {open && !closing ? (
        <button
          type="button"
          className="btn-secondary mt-1 py-1 text-xs"
          onClick={() => setClosing(true)}
        >
          اتحلّت
        </button>
      ) : null}
      {closing ? (
        <div className="mt-1 flex gap-2">
          <input
            className="input-field flex-1 py-1 text-sm"
            placeholder="اتحلّت إزاي؟"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <button
            type="button"
            className="btn-primary py-1 text-xs"
            disabled={busy}
            onClick={() => void close()}
          >
            اقفلها
          </button>
        </div>
      ) : null}
    </li>
  );
}

export default function CustomerFileDrawer({
  branch,
  code,
  onClose,
}: {
  branch: string;
  code: string;
  onClose: () => void;
}) {
  const today = cairoToday();
  const [file, setFile] = useState<CustomerFile | null>(null);
  const [err, setErr] = useState('');
  const [kind, setKind] = useState<VoiceKind>('thanks');
  const [body, setBody] = useState('');
  const [saving, setSaving] = useState(false);
  const [adding, setAdding] = useState(false);

  const load = useCallback(() => {
    loadCustomerFile(branch, code)
      .then(setFile)
      .catch((e: unknown) => setErr(e instanceof Error ? e.message : String(e)));
  }, [branch, code]);
  useEffect(load, [load]);

  const add = async () => {
    setSaving(true);
    try {
      await addCustomerVoice(branch, code, kind, body);
      setBody('');
      setAdding(false);
      toast.success('اتسجلت في ملفه');
      load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const p = file?.profile;
  const phone = p?.phone ?? null;
  const wa = phone ? `https://wa.me/2${phone.replace(/\D/g, '').replace(/^2/, '')}` : null;

  // على body: الصفحة جواها عناصر بـ transform بتخلّي fixed يتحسب منها بدل الشاشة.
  return createPortal(
    <div
      className="fixed inset-0 z-[1000] flex justify-end bg-black/60"
      dir="rtl"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <aside
        className="h-full w-full max-w-xl overflow-y-auto bg-[var(--dawaa-theme-surface-raised)] p-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-lg font-black">{p?.name ?? `عميل ${code}`}</h2>
            <div className="text-xs font-bold opacity-70">
              كود {code} · {branch.replace('فرع ', '')}
              {phone ? ` · ${phone}` : ''}
            </div>
          </div>
          <div className="flex gap-1">
            {phone ? (
              <a className="btn-secondary p-2" href={`tel:${phone}`} aria-label="اتصل">
                <Phone size={16} />
              </a>
            ) : null}
            {wa ? (
              <a
                className="btn-secondary p-2"
                href={wa}
                target="_blank"
                rel="noreferrer"
                aria-label="واتساب"
              >
                <MessageCircle size={16} />
              </a>
            ) : null}
            <button type="button" className="btn-secondary p-2" onClick={onClose} aria-label="اقفل">
              <X size={16} />
            </button>
          </div>
        </div>

        {err ? <p className="mt-4 text-sm text-[var(--dawaa-status-danger-text)]">{err}</p> : null}
        {!file && !err ? (
          <div className="mt-6 flex justify-center">
            <Loader2 className="animate-spin" />
          </div>
        ) : null}

        {file ? (
          <div className="mt-3 space-y-4">
            {file.state ? (
              <div className="rounded-2xl border border-[var(--dawaa-theme-border)] p-3">
                <div className="text-sm font-black">
                  {STATE_LABELS[file.state.state]}
                  {file.state.vip ? ' · من أهم ٥٠ عميل' : ''}
                  {file.state.owner === 'lead' ? ' · مع المسئولة' : ''}
                </div>
                <div className="mt-1 text-sm">{file.state.reason}</div>
              </div>
            ) : (
              <div className="rounded-2xl border border-[var(--dawaa-theme-border)] p-3 text-sm font-bold">
                في معاده، مش محتاج حاجة دلوقتي.
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Fact label="آخر شرا" value={daysAgo(p?.last_day ?? null, today)} />
              <Fact label="بييجي كل" value={p?.med_gap ? `${p.med_gap} يوم` : '—'} />
              <Fact label="صرف السنة" value={money(p?.spend_365)} />
              <Fact label="رصيد الكاش باك" value={money(file.points?.balance)} />
            </div>

            <section>
              <h3 className="mb-1 text-sm font-black">بيشتري إيه</h3>
              {file.items.length ? (
                <div className="flex flex-wrap gap-1">
                  {file.items.map((i) => (
                    <span
                      key={i.name}
                      className="rounded-full bg-[var(--dawaa-theme-surface)] px-2 py-1 text-xs font-bold"
                    >
                      {i.name} ×{i.n}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-xs opacity-70">مفيش أصناف متسجلة ليه.</p>
              )}
              {file.doctors.length ? (
                <p className="mt-2 text-xs font-bold">
                  بيتعامل مع: {file.doctors.map((d) => `${d.name} (${d.n})`).join(' · ')}
                </p>
              ) : null}
            </section>

            <section>
              <h3 className="mb-1 text-sm font-black">صوت العميل</h3>
              {file.voice.length ? (
                <ul>
                  {file.voice.map((v) => (
                    <VoiceRow key={v.id} v={v} today={today} onChanged={load} />
                  ))}
                </ul>
              ) : (
                <p className="text-xs opacity-70">لسه مفيش شكوى ولا شكر متسجل.</p>
              )}
              {!adding ? (
                <button
                  type="button"
                  className="btn-secondary mt-2 py-1 text-xs"
                  onClick={() => setAdding(true)}
                >
                  + سجّلي شكر أو شكوى أو طلب
                </button>
              ) : (
                <div className="mt-2 flex flex-wrap gap-2">
                  <select
                    className="input-field w-auto py-1 text-sm"
                    value={kind}
                    onChange={(e) => setKind(e.target.value as VoiceKind)}
                    aria-label="النوع"
                  >
                    {(Object.keys(VOICE_LABELS) as VoiceKind[]).map((k) => (
                      <option key={k} value={k}>
                        {VOICE_LABELS[k]}
                      </option>
                    ))}
                  </select>
                  <input
                    className="input-field min-w-0 flex-1 py-1 text-sm"
                    placeholder="قال إيه بالظبط؟"
                    value={body}
                    onChange={(e) => setBody(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn-primary py-1 text-sm"
                    disabled={saving || !body.trim()}
                    onClick={() => void add()}
                  >
                    سجّل
                  </button>
                </div>
              )}
            </section>

            <details className="rounded-2xl border border-[var(--dawaa-theme-border)] p-3">
              <summary className="cursor-pointer text-sm font-black">
                اتكلمنا معاه {file.contacts_total} مرة
                {p?.last_contact_day ? ` · آخر مرة ${daysAgo(p.last_contact_day, today)}` : ''}
              </summary>
              <ul className="mt-2">
                {(file.lead_followups ?? []).map((f) => (
                  <li
                    key={f.created_at}
                    className="border-t border-[var(--dawaa-theme-border)] py-1 text-xs"
                  >
                    <span className="font-black">{f.created_at.slice(0, 10)}</span> ·{' '}
                    {followupLabel({
                      reach: f.reach as LeadReach,
                      outcome: f.outcome as LeadOutcome | null,
                    })}
                    {f.staff_name ? ` · ${f.staff_name} بنفسها` : ''}
                    {f.note ? <span className="block opacity-80">{f.note}</span> : null}
                  </li>
                ))}
                {file.contacts.map((c, i) => (
                  <li
                    key={`${c.queue_date}-${i}`}
                    className="border-t border-[var(--dawaa-theme-border)] py-1 text-xs"
                  >
                    <span className="font-black">{c.queue_date}</span> ·{' '}
                    {c.result_label ?? c.result}
                    {c.staff ? ` · ${c.staff}` : ''}
                    {c.note ? <span className="block opacity-80">{c.note}</span> : null}
                  </li>
                ))}
              </ul>
            </details>

            {file.groups.length ? (
              <details className="rounded-2xl border border-[var(--dawaa-theme-border)] p-3">
                <summary className="cursor-pointer text-sm font-black">
                  الدكاترة كتبوا عنه {file.groups.length} مرة
                </summary>
                <ul className="mt-2">
                  {file.groups.map((g, i) => (
                    <li
                      key={`${g.request_day}-${i}`}
                      className="border-t border-[var(--dawaa-theme-border)] py-1 text-xs"
                    >
                      <span className="font-black">{g.request_day}</span> · {g.doctor ?? '—'} ·{' '}
                      {GROUP_KIND_LABELS[g.kind ?? ''] ?? 'متابعة'}
                      {g.body ? <span className="block opacity-80">{g.body}</span> : null}
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
          </div>
        ) : null}
      </aside>
    </div>,
    document.body
  );
}
