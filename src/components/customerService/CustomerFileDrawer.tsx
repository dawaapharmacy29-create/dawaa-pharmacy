import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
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
  invoicesWithItems,
  loadCustomerFile,
  loadCustomerHistory,
  summarizeItems,
  type CustomerFile,
  type CustomerHistory,
  type CustomerVoice,
  type VoiceKind,
} from '@/lib/customerServiceTasks/customerFile';
import { cairoToday } from '@/lib/evaluationLab/reviewSamples';
import { cleanCustomerName } from '@/lib/customerServiceTasks/tasks';
import { STAGE_LABEL } from '@/lib/customerServiceTasks/leadWorkspace';

// ملف العميل: صفحة واحدة فيها كل حاجة عنه. فوق: حالته وأرقامه. تحت ٣ أقسام (صاحب الصيدلية 2026-12-10):
// المتابعات (كل اللي اتقال واتعمل معاه بالتاريخ)، الفواتير (كل فاتورة وأصنافها)، والأصناف (كل صنف اشتراه كام مرة).
// الفواتير والأصناف من الفرعين لأن الكود واحد فيهم.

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

type Tab = 'followups' | 'invoices' | 'items';

type TimelineRow = { day: string; who: string; what: string; note: string | null; lead?: boolean };

function Timeline({ rows }: { rows: TimelineRow[] }) {
  if (!rows.length) return <p className="text-xs opacity-70">لسه محدش اتكلم معاه.</p>;
  return (
    <ul>
      {rows.map((r, i) => (
        <li key={`${r.day}-${i}`} className="flex gap-3 border-t border-[var(--dawaa-theme-border)] py-2 text-sm first:border-t-0">
          <span className="w-20 shrink-0 text-xs font-black opacity-70">{r.day}</span>
          <div className="min-w-0">
            <div className="font-bold">
              {r.what}
              <span className={`mr-2 text-xs ${r.lead ? 'font-black' : 'opacity-70'}`}>{r.who}</span>
            </div>
            {r.note ? <div className="text-xs leading-5 opacity-80">{r.note}</div> : null}
          </div>
        </li>
      ))}
    </ul>
  );
}

function Invoices({ history }: { history: CustomerHistory }) {
  const list = useMemo(() => invoicesWithItems(history), [history]);
  if (!list.length) return <p className="text-xs opacity-70">مفيش فواتير في آخر سنة.</p>;
  const branches = new Set(list.map((i) => i.branch));
  return (
    <ul className="space-y-2">
      {list.map((inv) => (
        <li key={`${inv.branch}|${inv.number}|${inv.day}`} className="rounded-xl bg-[var(--dawaa-theme-surface)] p-2">
          <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
            <span className="font-black">{inv.day}</span>
            <span className="font-black">{money(inv.amount)}</span>
            <span className="text-xs opacity-70">
              {inv.seller ?? ''}
              {branches.size > 1 ? ` · ${inv.branch.replace('فرع ', '')}` : ''} · فاتورة {inv.number}
            </span>
          </div>
          {inv.items.length ? (
            <ul className="mt-1 space-y-0.5">
              {inv.items.map((it, i) => (
                <li key={i} className="flex justify-between gap-2 text-xs">
                  <span dir="auto" className="min-w-0 truncate">
                    {it.name}
                    {it.qty !== 1 ? <span className="opacity-70"> ×{it.qty}</span> : null}
                  </span>
                  <span className="shrink-0 opacity-70">{money(it.value)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <div className="mt-1 text-[11px] opacity-60">أصنافها مش متسجلة</div>
          )}
        </li>
      ))}
    </ul>
  );
}

function Items({ history }: { history: CustomerHistory }) {
  const items = useMemo(() => summarizeItems(history.lines), [history]);
  if (!items.length) return <p className="text-xs opacity-70">مفيش أصناف متسجلة ليه في آخر سنة.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead>
          <tr className="text-right opacity-70">
            <th className="py-1 font-bold">الصنف</th>
            <th className="px-2 py-1 font-bold">مرات</th>
            <th className="px-2 py-1 font-bold">قطع</th>
            <th className="px-2 py-1 font-bold">آخر مرة</th>
            <th className="py-1 font-bold">إجمالي</th>
          </tr>
        </thead>
        <tbody>
          {items.map((it) => (
            <tr key={it.name} className="border-t border-[var(--dawaa-theme-border)]">
              <td dir="auto" className="py-1.5 font-bold">{it.name}</td>
              <td className="px-2 py-1.5 text-center font-black">{it.times}</td>
              <td className="px-2 py-1.5 text-center">{it.qty}</td>
              <td className="whitespace-nowrap px-2 py-1.5">{it.last}</td>
              <td className="whitespace-nowrap py-1.5">{money(it.value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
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
  actions,
  directory,
  pending,
}: {
  pending?: Promise<CustomerFile>;
  directory?: { name: string | null; phone: string | null };
  branch: string;
  code: string;
  onClose: () => void;
  /** Buttons shown under the name (the lead's follow-up, tags and lists). */
  actions?: ReactNode;
}) {
  const today = cairoToday();
  const [file, setFile] = useState<CustomerFile | null>(null);
  const [err, setErr] = useState('');
  const [kind, setKind] = useState<VoiceKind>('thanks');
  const [body, setBody] = useState('');
  const [saving, setSaving] = useState(false);
  const [adding, setAdding] = useState(false);
  const [tab, setTab] = useState<Tab>('followups');
  const [history, setHistory] = useState<CustomerHistory | null>(null);
  const [historyErr, setHistoryErr] = useState('');

  const load = useCallback(() => {
    loadCustomerFile(branch, code)
      .then(setFile)
      .catch((e: unknown) => setErr(e instanceof Error ? e.message : String(e)));
  }, [branch, code]);
  useEffect(() => {
    if (!pending) return load();
    let active = true;
    void pending.then(data => { if (active) setFile(data); })
      .catch(() => { if (active) load(); });
    return () => { active = false; };
  }, [load, pending]);
  // History is heavier than the summary; fetch only when invoices or products are opened.
  useEffect(() => {
    let active = true;
    setHistory(null);
    setHistoryErr('');
    if (tab !== 'followups') {
      loadCustomerHistory(branch, code)
        .then((result) => { if (active) setHistory(result); })
        .catch((e: unknown) => { if (active) setHistoryErr(e instanceof Error ? e.message : String(e)); });
    }
    return () => { active = false; };
  }, [branch, code, tab]);

  // كل اللي اتعمل معاه في سطر واحد بالتاريخ: متابعات المسئولة (من الفرعين)، مكالمات الفريق، وكلام الدكاترة.
  const timeline = useMemo<TimelineRow[]>(() => {
    if (!file) return [];
    const lead = (file.lead_followups ?? []).map((f) => ({ ...f, at: f.created_at, staff: f.staff_name, next_on: f.next_on ?? null }));
    const rows: TimelineRow[] = [
      ...lead.map((f) => ({
        day: f.at.slice(0, 10),
        who: f.staff ? `${f.staff} (المسئولة)` : 'المسئولة',
        what: followupLabel({ reach: f.reach as LeadReach, outcome: f.outcome as LeadOutcome | null }),
        note: [f.note, f.next_on ? `المتابعة الجاية ${f.next_on}` : null].filter(Boolean).join(' · ') || null,
        lead: true,
      })),
      ...file.contacts.map((c) => ({
        day: c.queue_date,
        who: c.staff ?? 'الفريق',
        what: c.result_label ?? c.result,
        note: c.note,
      })),
      ...file.groups.map((g) => ({
        day: g.request_day,
        who: g.doctor ?? 'دكتور',
        what: `الجروب: ${GROUP_KIND_LABELS[g.kind ?? ''] ?? 'متابعة'}`,
        note: g.body,
      })),
    ];
    return rows.sort((a, b) => b.day.localeCompare(a.day));
  }, [file]);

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

  const analysis = file?.purchase_analysis;
  const invoiceGap = analysis && 'med_gap' in analysis && typeof analysis.med_gap === 'number'
    ? analysis.med_gap : null;
  const p = file?.profile ?? (file && directory ? {
    name: directory.name, phone: directory.phone, stage: null, med_gap: invoiceGap,
    last_day: analysis?.branch_breakdown?.find(b => b.branch === branch)?.last_day ?? null,
    spend_365: analysis?.spend_365 ?? null,
  } : null);
  const comparison = file?.followup_comparison;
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
            <h2 className="text-lg font-black">{p?.name ? cleanCustomerName(p.name, code) : `عميل ${code}`}</h2>
            <div className="text-xs font-bold opacity-70">
              كود {code} · {(file?.branches ?? [branch]).map((b) => b.replace('فرع ', '')).join(' + ')}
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
                {p?.stage ? STAGE_LABEL[p.stage] ?? p.stage : !file.profile && directory && analysis
                  ? 'بيانات العميل من قاعدة العملاء، والمشتريات من الفواتير.'
                  : 'لا توجد مؤشرات كافية للتقييم.'}
              </div>
            )}

            {file.identity_review ? (
              <div className="rounded-xl border border-[var(--dawaa-theme-border)] p-3 text-xs font-bold text-[var(--dawaa-status-warning-text)]">
                الكود موجود في الفرعين لكن الهوية تحتاج مراجعة. المعروض يخص {branch.replace('فرع ', '')} فقط.
              </div>
            ) : null}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Fact label="آخر شرا" value={daysAgo(p?.last_day ?? null, today)} />
              <Fact label="بييجي كل" value={p?.med_gap ? `${p.med_gap} يوم` : '—'} />
              <Fact label="صرف السنة" value={money(p?.spend_365)} />
              <Fact label={`كاش باك ${(file.points_branch ?? branch).replace('فرع ', '')}`} value={money(file.points?.balance)} />
            </div>
            {analysis ? (
              <section className="space-y-2 rounded-2xl border border-[var(--dawaa-theme-border)] p-3">
                <h3 className="text-sm font-black">أداء المشتريات · آخر ٣٠ يوم مقابل الـ٣٠ يوم السابقة</h3>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  <Fact label="آخر ٣٠ يوم" value={money(analysis.spend_30)} />
                  <Fact label="الـ٣٠ يوم السابقة" value={money(analysis.spend_prev_30)} />
                  <Fact label="تغير المشتريات" value={analysis.change_30_pct == null ? 'لا أساس للمقارنة' : `${analysis.change_30_pct > 0 ? '+' : ''}${analysis.change_30_pct.toLocaleString('ar-EG')}٪`} />
                  <Fact label="أيام شراء آخر ٣٠ يوم" value={analysis.visits_30.toLocaleString('ar-EG')} />
                  <Fact label="أيام شراء الفترة السابقة" value={analysis.visits_prev_30.toLocaleString('ar-EG')} />
                  <Fact label="ميعاد الشراء المتوقع" value={analysis.expected_next ?? 'غير كافٍ للتوقع'} />
                  <Fact label="صرف ٦٠ يوم" value={money(analysis.spend_60)} />
                  <Fact label="صرف ٩٠ يوم" value={money(analysis.spend_90)} />
                  <Fact label="متوسط الفاتورة" value={money(analysis.average_invoice)} />
                  <Fact label="عدد فواتير الشراء (سنة)" value={analysis.invoices_365.toLocaleString('ar-EG')} />
                  <Fact label="أيام الشراء (سنة)" value={analysis.visits_365.toLocaleString('ar-EG')} />
                </div>
                <p className="text-[11px] opacity-70">الحساب من الفواتير المحفوظة حتى {analysis.as_of}، وصافي المشتريات يراعي المرتجعات. يوم مرتجع فقط لا يُعتبر زيارة شراء.</p>
                {analysis.branch_breakdown.length > 1 ? (
                  <div className="space-y-1 border-t border-[var(--dawaa-theme-border)] pt-2">
                    <h4 className="text-xs font-black">تفاصيل كل فرع (من غير تكرار العميل)</h4>
                    {analysis.branch_breakdown.map((b) => (
                      <div key={b.branch} className="flex flex-wrap justify-between gap-1 text-xs">
                        <span className="font-bold">{b.branch.replace('فرع ', '')}</span>
                        <span>{money(b.spend_365)} · {b.invoices_365.toLocaleString('ar-EG')} فاتورة · آخر شرا {daysAgo(b.last_day, today)}</span>
                      </div>
                    ))}
                  </div>
                ) : null}
              </section>
            ) : null}
            {comparison ? (
              <section className="space-y-2 rounded-2xl border border-[var(--dawaa-theme-border)] p-3">
                <h3 className="text-sm font-black">أثر المتابعة · أول تسجيل بالدورة {comparison.contact_day}</h3>
                <p className="text-xs opacity-80">
                  {comparison.staff_name ? `${comparison.staff_name} · ` : ''}
                  {followupLabel({ reach: comparison.reach as LeadReach, outcome: comparison.outcome as LeadOutcome | null })}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <Fact label="شهر أسبق قبل المتابعة" value={money(comparison.prior_30)} />
                  <Fact label="آخر شهر قبل المتابعة" value={money(comparison.last_30)} />
                </div>
                {comparison.observed_days != null && comparison.observed_days > 0 ? (
                  <>
                    <p className="text-xs font-bold">مقارنة نفس عدد الأيام: {comparison.observed_days.toLocaleString('ar-EG')} يوم قبل وبعد</p>
                    <div className="grid grid-cols-2 gap-2">
                      <Fact label="قبل التواصل" value={money(comparison.matched_before)} />
                      <Fact label="بعد التواصل" value={money(comparison.after_net)} />
                      <Fact label="أيام شراء بعد التواصل" value={comparison.after_purchase_days?.toLocaleString('ar-EG') ?? '—'} />
                      <Fact label="التغير" value={comparison.change_pct == null ? 'لا أساس للمقارنة' : `${comparison.change_pct.toLocaleString('ar-EG')}٪`} />
                    </div>
                  </>
                ) : (
                  <p className="text-xs font-bold">لسه مفيش أيام فواتير لاحقة كفاية للتقييم.</p>
                )}
                <p className="text-[11px] opacity-75">شراء نفس يوم المتابعة: {money(comparison.same_day)} (غير محسوب بعد التواصل). آخر يوم بيانات ظاهر بالفرع/الفرعين: {comparison.cutoff ?? 'غير متاح'}. اكتمال مهلة الـ٦٠ يوم: {comparison.target_60_day}. الشراء اللاحق مش دليل لوحده إن المتابعة هي السبب.</p>
              </section>
            ) : null}
            {file.doctors.length ? (
              <p className="text-xs font-bold">
                بيتعامل مع: {file.doctors.map((d) => `${d.name} (${d.n})`).join(' · ')}
              </p>
            ) : null}

            {actions}

            <div className="flex gap-1 border-b border-[var(--dawaa-theme-border)]">
              {(
                [
                  ['followups', `المتابعات (${timeline.length})`],
                  ['invoices', `الفواتير${history ? ` (${history.invoices.length})` : ''}`],
                  ['items', 'الأصناف'],
                ] as Array<[Tab, string]>
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  className={`-mb-px border-b-2 px-3 py-2 text-sm font-black ${
                    tab === k ? 'border-[var(--dawaa-theme-primary,#14b8a6)]' : 'border-transparent opacity-60'
                  }`}
                  onClick={() => setTab(k)}
                >
                  {label}
                </button>
              ))}
            </div>

            {tab === 'followups' ? (
              <div className="space-y-4">
                <Timeline rows={timeline} />
              <section>
                <h3 className="mb-1 text-sm font-black">شكاوي وشكر وطلبات</h3>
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
              </div>
            ) : historyErr ? (
              <p className="text-sm text-[var(--dawaa-status-danger-text)]">{historyErr}</p>
            ) : !history ? (
              <div className="flex justify-center p-4">
                <Loader2 className="animate-spin" />
              </div>
            ) : tab === 'invoices' ? (
              <Invoices history={history} />
            ) : (
              <Items history={history} />
            )}
          </div>
        ) : null}
      </aside>
    </div>,
    document.body
  );
}
