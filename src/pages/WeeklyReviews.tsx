import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Camera, CheckCircle2, MessageCircle, RefreshCw, Search, Target } from 'lucide-react';
import {
  INVOICE_CLOCK, INVOICE_CRITERIA, MIX_PICKS_PER_DOCTOR, MIX_START, addReviewSample, cairoToday, cameraMix, cycleStartOf, excludeReviewSample, generateDueBatches, isOwnerSample, invoiceReviewScore,
  listCycleTargets, listReviewSamples, nextCycleStart, saveCycleTarget, saveInvoiceReview, searchReviewCandidates, suggestCycleTargets, swapReviewSample,
  type CycleTargetRow, type InvoiceCriteria, type ReviewCandidate, type ReviewKind, type ReviewSample, type SampleOrigin, type SampleStatus,
} from '@/lib/evaluationLab/reviewSamples';
import { useAuth } from '@/hooks/useAuth';

// v7.1 weekly random reviews (owner 2026-11-17): cash invoices checked on the cameras (they keep 5 days) and
// delivery conversations the capture folder brought into the Master Brain. The database draws the samples; opening the page
// draws whatever batch is due.

const surface = { background: 'var(--dawaa-theme-surface)', borderColor: 'var(--dawaa-theme-border)' };
const surfaceSoft = { background: 'var(--dawaa-theme-bg-soft)', borderColor: 'var(--dawaa-theme-border)' };
const BRANCHES = ['شكري', 'الشامي'];

const STATUS: Record<SampleStatus, { label: string; tone: string }> = {
  pending: { label: 'مستنية مراجعتك', tone: 'dawaa-status-warning-text dawaa-status-warning-bg' },
  reviewed: { label: 'اتراجعت', tone: 'dawaa-status-success-text dawaa-status-success-bg' },
  skipped: { label: 'اتشالت (مش باينة)', tone: 'text-slate-500 bg-slate-100' },
  expired: { label: 'الكاميرا مسحتها', tone: 'dawaa-status-danger-text dawaa-status-danger-bg' },
  to_review: { label: 'جاهزة · قيّمها', tone: 'dawaa-status-warning-text dawaa-status-warning-bg' },
  not_captured: { label: 'المحادثة اتشالت من العقل المدبر (مش محسوبة)', tone: 'text-slate-500 bg-slate-100' },
};
const STRATUM = { small: 'فاتورة صغيرة', medium: 'فاتورة متوسطة', big: 'فاتورة كبيرة' } as const;
const RATINGS: Array<{ value: 0 | 1 | 2 | null; label: string }> = [
  { value: 2, label: 'ممتاز' }, { value: 1, label: 'مقبول' }, { value: 0, label: 'ضعيف' }, { value: null, label: 'مش باينة' },
];

const egp = (n: number) => `${Math.round(n).toLocaleString('ar-EG')} ج`;
const when = (iso: string) => new Date(iso).toLocaleString('ar-EG', { timeZone: INVOICE_CLOCK, weekday: 'long', day: 'numeric', month: 'numeric', hour: 'numeric', minute: '2-digit' });
const dayLabel = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('ar-EG', { weekday: 'long', day: 'numeric', month: 'numeric' });

function StatusChip({ status }: { status: SampleStatus }) {
  const s = STATUS[status];
  return <span className={`rounded-full px-2.5 py-1 text-[11px] font-black ${s.tone}`}>{s.label}</span>;
}

const ORIGIN: Record<SampleOrigin, string | null> = { random: null, manual: 'اخترتها بنفسك', replacement: 'بديلة' };
function OriginChip({ origin }: { origin: SampleOrigin }) {
  const label = ORIGIN[origin];
  return label ? <span className="rounded-full border px-2 py-0.5 text-[10px] font-black text-teal-700" style={surfaceSoft}>{label}</span> : null;
}

/** A drawn sample being swapped: the search is locked to its doctor and the pick replaces it. */
interface Swap { sample: ReviewSample; reason: string }

/** Drop a sample that has no review yet: the app picks another of the same doctor, or the reviewer picks one. */
function ExcludeBox({ sample, onDone, onSwap }: { sample: ReviewSample; onDone: (note: string) => void; onSwap: (swap: Swap) => void }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async () => {
    setBusy(true); setError('');
    try {
      const replacement = await excludeReviewSample(sample.id, true, reason);
      onDone(replacement ? `اتشالت واتحطت بدالها عينة تانية لـ ${sample.staffName}` : `اتشالت، ومفيش عينة تانية متاحة لـ ${sample.staffName} في نفس الفترة`);
    } catch (e) { setError(e instanceof Error ? e.message : 'تعذّر الاستبعاد'); }
    finally { setBusy(false); }
  };
  if (!open) return <button type="button" className="mt-2 text-[11px] font-bold text-slate-500 underline" onClick={() => setOpen(true)}>مش لاقيها؟ بدّلها</button>;
  return <div className="mt-2 space-y-2 rounded-xl border p-2" style={surfaceSoft}>
    <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="السبب: مثلًا الكاميرا مش جايبة الوقت ده" className="w-full rounded-lg border p-1 text-xs" style={surface} />
    <div className="flex flex-wrap gap-2">
      <button type="button" disabled={busy} onClick={() => void run()} className="btn-secondary text-xs">البرنامج يختار بديلة</button>
      <button type="button" disabled={busy || !reason.trim()} onClick={() => { onSwap({ sample, reason }); setOpen(false); }} className="btn-secondary text-xs disabled:opacity-50">أختار بيعة تانية لنفس الدكتور</button>
      <button type="button" disabled={busy} onClick={() => setOpen(false)} className="text-xs font-bold text-slate-500">رجوع</button>
    </div>
    {error ? <div className="text-xs font-bold text-red-600">{error}</div> : null}
  </div>;
}

/** The owner picks a specific cash invoice (still on the cameras) or a delivery order whose chat reached the Master Brain. */
function PickPanel({ kind, open, setOpen, swap, onAdded }: { kind: ReviewKind; open: boolean; setOpen: (v: boolean) => void; swap: Swap | null; onAdded: (note: string) => void }) {
  const [query, setQuery] = useState('');
  const [branch, setBranch] = useState('');
  const [day, setDay] = useState('');
  const [time, setTime] = useState('');
  const swapStaffId = swap?.sample.staffId;
  const [rows, setRows] = useState<ReviewCandidate[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [searched, setSearched] = useState(false);
  const search = useCallback(async (filters: { query?: string; branch?: string; day?: string; time?: string }) => {
    setBusy(true); setError('');
    try { setRows(await searchReviewCandidates(kind, { ...filters, staffId: swapStaffId })); setSearched(true); }
    catch (e) { setError(e instanceof Error ? e.message : 'تعذّر البحث'); }
    finally { setBusy(false); }
  }, [kind, swapStaffId]);
  useEffect(() => { if (open) void search({}); }, [open, search]);
  const add = async (row: ReviewCandidate) => {
    setBusy(true); setError('');
    try {
      if (swap) { await swapReviewSample(swap.sample.id, row.invoiceId, swap.reason); setOpen(false); onAdded(`اتبدلت بفاتورة تانية لـ ${row.staffName}`); return; }
      await addReviewSample(kind, row.invoiceId); setOpen(false); onAdded(`اتضافت ${kind === 'invoice' ? 'فاتورة' : 'محادثة'} ${row.staffName} للمراجعة`); }
    catch (e) { setError(e instanceof Error ? e.message : 'تعذّر الإضافة'); }
    finally { setBusy(false); }
  };
  const label = swap ? `اختار بديلة لـ ${swap.sample.staffName}` : kind === 'invoice' ? 'سجّل بيعة شفتها على الكاميرا' : 'اختار محادثة بنفسك';
  if (!open) return <button type="button" onClick={() => setOpen(true)} className="btn-secondary text-xs"><Search className="ml-1 inline h-4 w-4" />{label}</button>;
  return <div className="space-y-2 rounded-2xl border p-3" style={surface}>
    <div className="flex items-center justify-between gap-2">
      <div className="text-sm font-black">{label}</div>
      <button type="button" onClick={() => setOpen(false)} className="text-xs font-bold text-slate-500">اقفل</button>
    </div>
    <p className="text-[11px] font-bold text-slate-500">{kind === 'invoice'
      ? 'اختار الفرع واليوم والساعة اللي شفتها على الكاميرا، والأقرب يطلع الأول. فواتير النهارده بتظهر بعد ما المبيعات تترفع.'
      : 'أوردرات التوصيل من آخر ٣ أسابيع. بتتضاف بس لو المحادثة وصلت للعقل المدبر من فولدر الالتقاط.'}</p>
    <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); void search({ query, branch, day, time }); }}>
      <select aria-label="الفرع" value={branch} onChange={(e) => setBranch(e.target.value)} className="rounded-lg border p-2 text-xs" style={surfaceSoft}>
        <option value="">الفرعين</option>{BRANCHES.map((b) => <option key={b} value={b}>{b}</option>)}
      </select>
      <input type="date" aria-label="اليوم" value={day} onChange={(e) => setDay(e.target.value)} className="rounded-lg border p-2 text-xs" style={surfaceSoft} />
      <input type="time" aria-label="الساعة" value={time} onChange={(e) => setTime(e.target.value)} className="rounded-lg border p-2 text-xs" style={surfaceSoft} />
      <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="رقم الفاتورة / العميل / التليفون / الدكتور" className="min-w-40 flex-1 rounded-lg border p-2 text-xs" style={surfaceSoft} />
      <button type="submit" disabled={busy} className="btn-primary text-xs disabled:opacity-50">دوّر</button>
    </form>
    {error ? <div className="text-xs font-bold text-red-600">{error}</div> : null}
    {busy && !rows.length ? <div className="text-xs font-bold text-slate-500">بيدوّر…</div> : null}
    {searched && !rows.length && !busy ? <div className="text-xs font-bold text-slate-500">مفيش نتايج</div> : null}
    <div className="max-h-96 space-y-1 overflow-y-auto">
      {rows.map((row) => {
        const blocked = row.sampled ? 'متضافة' : kind === 'conversation' && !row.hasChat ? 'المحادثة مش في العقل المدبر' : '';
        return <div key={row.invoiceId} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-2" style={surfaceSoft}>
          <div className="text-xs font-bold">
            <div className="font-black">{row.staffName} <span className="text-slate-500">· {row.branch}</span></div>
            <div className="text-slate-600">{when(row.invoiceAt)} · فاتورة {row.invoiceNumber || '—'} · {egp(row.net)} · {row.items ?? '—'} صنف · {STRATUM[row.stratum]}</div>
            {row.customerName || row.customerPhone ? <div className="text-slate-600">{row.customerName || ''}{row.customerPhone ? ` · ${row.customerPhone}` : ''}</div> : null}
          </div>
          {blocked ? <span className="text-[11px] font-bold text-slate-500">{blocked}</span>
            : <button type="button" disabled={busy} onClick={() => void add(row)} className="btn-primary text-xs disabled:opacity-50">{swap ? 'بدّل بيها' : 'ضيفها للمراجعة'}</button>}
        </div>;
      })}
    </div>
  </div>;
}

function InvoiceCard({ sample, onSaved, onExcluded, onSwap }: { sample: ReviewSample; onSaved: () => void; onExcluded: (note: string) => void; onSwap: (swap: Swap) => void }) {
  const [open, setOpen] = useState(false);
  const [criteria, setCriteria] = useState<InvoiceCriteria>(sample.criteria || {});
  const [notes, setNotes] = useState(sample.notes || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const preview = invoiceReviewScore(criteria);
  const editable = sample.status !== 'expired';

  const save = async (skip: boolean) => {
    setBusy(true); setError('');
    try { await saveInvoiceReview(sample.id, criteria, notes, skip); setOpen(false); onSaved(); }
    catch (e) { setError(e instanceof Error ? e.message : 'حصلت مشكلة في الحفظ'); }
    finally { setBusy(false); }
  };

  return <div className="rounded-2xl border p-3" style={surface}>
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div>
        <div className="text-sm font-black">{sample.staffName} <span className="text-xs font-bold text-slate-500">· {sample.branch}</span> <OriginChip origin={sample.origin} /></div>
        <div className="mt-1 text-xs font-bold text-slate-600">{when(sample.invoiceAt)} · فاتورة {sample.invoiceNumber || '—'}</div>
        <div className="mt-1 text-xs font-bold text-slate-600">{egp(sample.net)} · {sample.items ?? '—'} صنف · {STRATUM[sample.stratum]}{sample.customerName ? ` · ${sample.customerName}` : ''}</div>
      </div>
      <div className="flex flex-col items-end gap-1">
        <StatusChip status={sample.status} />
        {sample.score != null ? <span className="text-lg font-black text-teal-700">{Math.round(sample.score)}٪</span> : null}
        {sample.status === 'pending' ? <span className="text-[11px] font-bold text-slate-500">آخر يوم: {dayLabel(sample.deadline)}</span> : null}
      </div>
    </div>
    {editable ? <button type="button" className="btn-secondary mt-2 text-xs" onClick={() => setOpen(!open)}>{open ? 'اقفل' : sample.status === 'pending' ? 'راجعها على الكاميرا' : 'عدّل التقييم'}</button> : null}
    {sample.status === 'pending' && !open ? <div><ExcludeBox sample={sample} onDone={onExcluded} onSwap={onSwap} /></div> : null}
    {open ? <div className="mt-3 space-y-2">
      {INVOICE_CRITERIA.map((c) => <div key={c.key} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-2" style={surfaceSoft}>
        <span className="text-xs font-black">{c.label}</span>
        <div className="flex gap-1">
          {RATINGS.map((r) => {
            const active = c.key in criteria && criteria[c.key] === r.value;
            return <button key={r.label} type="button" onClick={() => setCriteria({ ...criteria, [c.key]: r.value })}
              className={`rounded-lg border px-2 py-1 text-[11px] font-black ${active ? 'bg-teal-700 text-white' : ''}`} style={active ? undefined : surface}>{r.label}</button>;
          })}
        </div>
      </div>)}
      <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} placeholder="ملاحظات (اختياري)" className="w-full rounded-xl border p-2 text-xs" style={surface} />
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={busy || preview == null} onClick={() => void save(false)} className="btn-primary text-xs disabled:opacity-50">احفظ {preview != null ? `(${Math.round(preview)}٪)` : '— قيّم ٣ بنود على الأقل'}</button>
        <button type="button" disabled={busy} onClick={() => void save(true)} className="btn-secondary text-xs">الفاتورة مش باينة في الكاميرا</button>
        {error ? <span className="text-xs font-bold text-red-600">{error}</span> : null}
      </div>
    </div> : null}
  </div>;
}

function ConversationCard({ sample, onExcluded, onSwap }: { sample: ReviewSample; onExcluded: (note: string) => void; onSwap: (swap: Swap) => void }) {
  return <div className="rounded-2xl border p-3" style={surface}>
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div>
        <div className="text-sm font-black">{sample.staffName} <span className="text-xs font-bold text-slate-500">· {sample.branch}</span> <OriginChip origin={sample.origin} /></div>
        <div className="mt-1 text-xs font-bold text-slate-600">{sample.customerName || 'عميل'} · {sample.customerPhone || sample.customerCode || '—'}</div>
        <div className="mt-1 text-xs font-bold text-slate-600">أوردر توصيل {when(sample.invoiceAt)} · {egp(sample.net)}</div>
      </div>
      <div className="flex flex-col items-end gap-1">
        <StatusChip status={sample.status} />
        {sample.score != null ? <span className="text-lg font-black text-teal-700">{Math.round(sample.score)}٪</span> : null}
        {sample.status === 'to_review' ? <span className="text-[11px] font-bold text-slate-500">قيّمها قبل: {dayLabel(sample.deadline)}</span> : null}
      </div>
    </div>
    {sample.status === 'to_review' ? <Link to="/reviews" className="btn-secondary mt-2 inline-block text-xs">افتح المحادثات وقيّمها</Link> : null}
    {sample.status === 'to_review' || sample.status === 'not_captured' ? <div><ExcludeBox sample={sample} onDone={onExcluded} onSwap={onSwap} /></div> : null}
  </div>;
}

function staffSummary(samples: ReviewSample[]) {
  const map = new Map<string, { name: string; branch: string | null; done: number; total: number; sum: number }>();
  for (const s of samples) {
    const row = map.get(s.staffId) || { name: s.staffName, branch: s.branch, done: 0, total: 0, sum: 0 };
    row.total += 1;
    if (s.score != null) { row.done += 1; row.sum += s.score; }
    map.set(s.staffId, row);
  }
  return [...map.values()].sort((a, b) => (a.branch || '').localeCompare(b.branch || '') || a.name.localeCompare(b.name));
}

function Summary({ samples, title }: { samples: ReviewSample[]; title: string }) {
  const rows = staffSummary(samples);
  if (!rows.length) return null;
  return <div className="rounded-2xl border p-3" style={surfaceSoft}>
    <div className="mb-2 text-xs font-black">{title}</div>
    <div className="grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
      {rows.map((r) => <div key={r.name} className="flex justify-between rounded-lg border px-2 py-1 text-xs font-bold" style={surface}>
        <span>{r.name}</span><span>{r.done}/{r.total}{r.done ? ` · ${Math.round(r.sum / r.done)}٪` : ''}</span>
      </div>)}
    </div>
  </div>;
}

/** Her camera work this cycle: the app's half, her own half, and how her picks are spread. */
function MixPanel({ samples, cycle }: { samples: ReviewSample[]; cycle: string }) {
  const mix = useMemo(() => cameraMix(samples, cycle), [samples, cycle]);
  if (!mix.goal) return null;
  const n = (v: number) => v.toLocaleString('ar-EG');
  const halves = [['اختيار البرنامج', mix.program], ['اختيار الدكتورة', mix.picked]] as const;
  return <div className="space-y-3 rounded-2xl border p-3" style={surface}>
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <div className="text-sm font-black">مراجعات الكاميرا: {n(mix.program + mix.picked)} من {n(mix.goal * 2)}</div>
      {cycle < MIX_START ? <div className="text-[11px] font-bold text-slate-500">من {dayLabel(MIX_START)}، فالمطلوب أقل من شهر كامل</div> : null}
    </div>
    <div className="grid gap-3 sm:grid-cols-2">
      {halves.map(([label, done]) => <div key={label}>
        <div className="flex justify-between text-xs font-bold"><span>{label}</span><span>{n(done)} من {n(mix.goal)}</span></div>
        <div className="mt-1 h-2 overflow-hidden rounded-full" style={{ background: 'var(--dawaa-theme-border)' }}>
          <div className="h-full rounded-full bg-teal-700" style={{ width: `${Math.min(100, (done / mix.goal) * 100)}%` }} /></div>
      </div>)}
    </div>
    <div className="text-xs font-bold text-slate-600">اختيار الدكتورة: {BRANCHES.map((b) => `${b} ${n(Object.entries(mix.branches).reduce((s, [k, v]) => s + (k.includes(b) ? v : 0), 0))}`).join(' · ')} · صبح {n(mix.shifts.morning)} · مسا {n(mix.shifts.evening)} · ليل {n(mix.shifts.night)}</div>
    {mix.doctors.length ? <details>
      <summary className="cursor-pointer text-xs font-bold text-slate-600">كل دكتور (الأقل الأول)</summary>
      <div className="mt-2 grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
        {mix.doctors.map((d) => <div key={d.staffId} className="flex justify-between rounded-lg border px-2 py-1 text-xs font-bold" style={surfaceSoft}>
          <span>{d.name}</span><span>برنامج {n(d.program)} · اختيار {n(d.picked)} من {n(MIX_PICKS_PER_DOCTOR)}</span>
        </div>)}
      </div>
    </details> : null}
  </div>;
}

function TargetsTab({ cycle }: { cycle: string }) {
  const [rows, setRows] = useState<CycleTargetRow[]>([]);
  const [draft, setDraft] = useState<Record<string, { followups: string; requests: string }>>({});
  const [msg, setMsg] = useState('');
  const next = nextCycleStart(cycle);

  const load = useCallback(async () => {
    try { setRows(await listCycleTargets()); } catch (e) { setMsg(e instanceof Error ? e.message : 'تعذّر التحميل'); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const find = (branch: string, start: string) => rows.find((r) => r.branch === branch && r.cycleStart === start);

  return <div className="space-y-3">
    <p className="text-xs font-bold text-slate-600">تارجت المتابعات والطلبات الكاملة لكل فرع. كل دكتور ياخد نصيبه حسب الزباين اللي بيعدّوا في ساعاته. الاقتراح: المتابعات + ٢٠٠ كل شهر لحد ١٠٠٠، والطلبات + ١٥٪. عدّل قبل ما تحفظ.</p>
    {BRANCHES.map((branch) => {
      const current = find(branch, cycle);
      const saved = find(branch, next);
      const suggestion = suggestCycleTargets({ followups: current?.followups ?? null, requests: current?.requests ?? null });
      const d = draft[branch] || { followups: String(saved?.followups ?? suggestion.followups), requests: String(saved?.requests ?? suggestion.requests ?? '') };
      return <div key={branch} className="rounded-2xl border p-3" style={surface}>
        <div className="text-sm font-black">فرع {branch}</div>
        <div className="mt-1 text-xs font-bold text-slate-600">الدورة الحالية ({dayLabel(cycle)}): متابعات {current?.followups ?? '—'} · طلبات كاملة {current?.requests ?? '—'}</div>
        <div className="mt-2 flex flex-wrap items-end gap-2">
          <label className="text-xs font-black">متابعات دورة {dayLabel(next)}
            <input type="number" value={d.followups} onChange={(e) => setDraft({ ...draft, [branch]: { ...d, followups: e.target.value } })} className="mt-1 block w-28 rounded-lg border p-1" style={surfaceSoft} /></label>
          <label className="text-xs font-black">طلبات كاملة
            <input type="number" value={d.requests} onChange={(e) => setDraft({ ...draft, [branch]: { ...d, requests: e.target.value } })} className="mt-1 block w-28 rounded-lg border p-1" style={surfaceSoft} /></label>
          <button type="button" className="btn-primary text-xs" onClick={async () => {
            try {
              await saveCycleTarget({ branch, cycleStart: next, followups: Number(d.followups), requests: Number(d.requests) });
              setMsg(`اتحفظ تارجت ${branch}`); await load();
            } catch (e) { setMsg(e instanceof Error ? e.message : 'تعذّر الحفظ'); }
          }}>{saved ? 'حدّث' : 'اعتمد'}</button>
          {saved ? <span className="text-[11px] font-bold text-teal-700"><CheckCircle2 className="inline h-3 w-3" /> معتمد</span> : null}
        </div>
      </div>;
    })}
    {msg ? <div className="text-xs font-bold">{msg}</div> : null}
  </div>;
}

export default function WeeklyReviews() {
  const today = cairoToday();
  const { user, checkPermission } = useAuth();
  // مسئولة خدمة العملاء بتراجع بمفتاح الكاميرا بس: التارجت للإدارة، وعيناتها هي مابتظهرلهاش (الداتابيز بترفضها كمان).
  const isOwner = checkPermission('manage_evaluation_rules');
  const myStaffId = user?.staffId || '';
  const [cycle, setCycle] = useState(cycleStartOf(today));
  const [tab, setTab] = useState<'invoice' | 'conversation' | 'targets'>('invoice');
  const [samples, setSamples] = useState<ReviewSample[]>([]);
  const [loading, setLoading] = useState(false);
  const [note, setNote] = useState('');
  // صاحب الصيدلية بيفتح على نصيبه هو؛ «الكل» فيها عينات د علياء كمان.
  const [mineOnly, setMineOnly] = useState(isOwner);
  const [picking, setPicking] = useState(false);
  const [swap, setSwap] = useState<Swap | null>(null);
  const openPicker = (open: boolean) => { setPicking(open); if (!open) setSwap(null); };
  const startSwap = (next: Swap) => { setSwap(next); setPicking(true); window.scrollTo({ top: 0, behavior: 'smooth' }); };

  const load = useCallback(async (draw: boolean) => {
    setLoading(true); setNote('');
    try {
      if (draw) {
        const added = await generateDueBatches(today);
        if (added) setNote(`اتسحبت ${added} عينة جديدة`);
      }
      const rows = await listReviewSamples(cycle);
      setSamples(isOwner || !myStaffId ? rows : rows.filter((s) => s.staffId !== myStaffId && !isOwnerSample(s)));
    } catch (e) { setNote(e instanceof Error ? e.message : 'تعذّر التحميل'); }
    finally { setLoading(false); }
  }, [cycle, today, isOwner, myStaffId]);
  useEffect(() => { void load(cycle === cycleStartOf(today)); }, [load, cycle, today]);

  const scoped = useMemo(() => (isOwner && mineOnly ? samples.filter(isOwnerSample) : samples), [samples, isOwner, mineOnly]);
  const invoices = useMemo(() => scoped.filter((s) => s.kind === 'invoice'), [scoped]);
  const conversations = useMemo(() => scoped.filter((s) => s.kind === 'conversation'), [scoped]);
  const pendingInvoices = invoices.filter((s) => s.status === 'pending').length;
  const shown = (tab === 'invoice' ? invoices : conversations).slice().sort((a, b) => {
    const rank = (s: ReviewSample) => (s.status === 'pending' || s.status === 'to_review' ? 0 : 1);
    return rank(a) - rank(b) || a.deadline.localeCompare(b.deadline);
  });
  const isCurrent = cycle === cycleStartOf(today);
  const changed = (message: string) => { void load(false).then(() => setNote(message)); };
  const prevCycle = cycleStartOf(new Date(Date.parse(`${cycle}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10));

  return <div className="space-y-4 pb-4" dir="rtl">
    <section className="rounded-3xl border p-5" style={{ background: 'linear-gradient(135deg, #1B2B4B 0%, #243558 100%)', borderColor: 'var(--dawaa-theme-border)' }}>
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-black text-white">المراجعات الأسبوعية العشوائية</h1>
        <button type="button" onClick={() => void load(cycle === cycleStartOf(today))} disabled={loading} className="rounded-full p-2 text-amber-300 disabled:opacity-50" style={{ background: 'rgba(0,0,0,0.2)' }} aria-label="تحديث">
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /></button>
      </div>
      {/* صاحب الصيدلية 2026-12-10 «من غير زحمة»: سطر واحد، والشرح الكامل مطوي. */}
      <p className="mt-2 text-xs font-bold text-slate-200">راجعي الأقدم الأول، قبل ما الكاميرا تمسح بعد ٥ أيام.</p>
      <details className="mt-1">
        <summary className="cursor-pointer text-[11px] font-bold text-slate-400">إزاي بيشتغل؟</summary>
        <p className="mt-1 text-xs font-bold text-slate-300">مراجعة الكاميرا نصين: التطبيق بيختار فواتير كاش عشوائية (صغيرة ومتوسطة وكبيرة) مرتين في الأسبوع، والنص التاني بيعات الدكتورة شافتها بنفسها على الكاميرا. السحب: يوم الأربع (من السبت للتلات) ويوم السبت (من الأربع للجمعة)، عشان تلحق تراجعها قبل ما الكاميرا تمسح بعد ٥ أيام. ومحادثات توصيل عشوائية كل سبت من المحادثات اللي فولدر العقل المدبر سحبها تلقائي، فالدكتور مابيختارش إيه اللي يتشاف. ومن دورة 26/11 درجة المحادثات بتتحسب من كل محادثات الدكتور نفسه، ومراجعتك لأي محادثة بتمشي بدل التقييم التلقائي. ولو العينة مش لاقيينها على الكاميرا، تتبدل ببيعة تانية لنفس الدكتور.</p>
      </details>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs font-bold text-white">
        <span>الدورة:</span>
        <button type="button" className="rounded-lg px-2 py-1" style={{ background: 'rgba(255,255,255,0.12)' }} onClick={() => setCycle(prevCycle)}>السابقة</button>
        <span>{dayLabel(cycle)}</span>
        {cycle !== cycleStartOf(today) ? <button type="button" className="rounded-lg px-2 py-1" style={{ background: 'rgba(255,255,255,0.12)' }} onClick={() => setCycle(cycleStartOf(today))}>الحالية</button> : null}
        {note ? <span className="text-amber-200">{note}</span> : null}
      </div>
    </section>

    {isOwner && tab !== 'targets' ? <div className="flex gap-2">
      {([[true, 'عيناتي أنا'], [false, 'كل العينات']] as const).map(([value, label]) =>
        <button key={label} type="button" aria-pressed={mineOnly === value} onClick={() => setMineOnly(value)} className={`rounded-full border px-3 py-1 text-[11px] font-black ${mineOnly === value ? 'bg-teal-700 text-white' : ''}`} style={mineOnly === value ? undefined : surface}>{label}</button>)}
    </div> : null}
    <div className="flex flex-wrap gap-2">
      {([['invoice', `مراجعة جودة البيع${pendingInvoices ? ` (${pendingInvoices})` : ''}`, Camera], ['conversation', 'المحادثات', MessageCircle], ['targets', 'التارجت الشهري', Target]] as const).filter(([key]) => isOwner || key !== 'targets').map(([key, label, Icon]) =>
        <button key={key} type="button" onClick={() => { setTab(key); openPicker(false); }} className={`rounded-xl border px-3 py-2 text-xs font-black ${tab === key ? 'bg-teal-700 text-white' : ''}`} style={tab === key ? undefined : surface}>
          <Icon className="ml-1 inline h-4 w-4" />{label}</button>)}
    </div>

    {tab === 'targets' && isOwner ? <TargetsTab cycle={cycleStartOf(today)} /> : <>
      {tab === 'invoice' && !(isOwner && mineOnly) ? <MixPanel samples={samples} cycle={cycle} /> : null}
      <Summary samples={tab === 'invoice' ? invoices : conversations} title={tab === 'invoice' ? 'جودة البيع لكل دكتور: اتراجع/المسحوب · المتوسط (الهدف ١٠ بيعات في الشهر)' : 'المحادثات لكل دكتور: اتقيّم/المسحوب · المتوسط'} />
      {tab === 'conversation' && !conversations.length && !loading ? <p className="text-xs font-bold text-slate-600">المحادثات بتتسحب بس من اللي وصل للعقل المدبر من <Link to="/whatsapp-smart-folder-watcher" className="underline">فولدر الالتقاط</Link>. لو مفيش عينات، اتأكد إن الجهاز شغال وبيصدّر المحادثات.</p> : null}
      {isCurrent ? <PickPanel key={`${tab}:${swap?.sample.id ?? ''}`} kind={tab === 'conversation' ? 'conversation' : 'invoice'} open={picking} setOpen={openPicker} swap={swap} onAdded={changed} /> : null}
      {shown.length ? <div className="grid gap-2 lg:grid-cols-2">
        {shown.map((s) => (s.kind === 'invoice'
          ? <InvoiceCard key={s.id} sample={s} onSaved={() => void load(false)} onExcluded={changed} onSwap={startSwap} />
          : <ConversationCard key={s.id} sample={s} onExcluded={changed} onSwap={startSwap} />))}
      </div> : <div className="rounded-2xl border p-4 text-center text-xs font-bold text-slate-500" style={surface}>{loading ? 'بيحمّل…' : 'مفيش عينات في الدورة دي لسه'}</div>}
    </>}
  </div>;
}
