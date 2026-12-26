import { loadCustomerFile, type CustomerFile } from '@/lib/customerServiceTasks/customerFile';
import { useAuth } from '@/hooks/useAuth';
import { searchCustomers as searchDirectory, type CustomerHit } from '@/lib/customerServiceTasks/routing';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Archive, Download, Loader2, Plus, Search, Upload } from 'lucide-react';
import { toast } from 'sonner';
import {
  BRANCHES,
  archiveList,
  downloadCustomersExcel,
  guessBranch,
  importList,
  loadDue,
  loadExport,
  loadList,
  loadLists,
  loadTags,
  readLeadSheetFile,
  searchCustomers,
  type CustomerCard,
  type DueCustomer,
  type LeadList,
  type LeadListDetail,
  type ListMember,
  type ParsedSheet,
  type TagCount,
} from '@/lib/customerServiceTasks/leadWorkspace';
import { exactCustomerRows, groupLeadList, listReviewCodes } from '@/lib/customerServiceTasks/customerPriority';
import { cleanCustomerName } from '@/lib/customerServiceTasks/tasks';
import LeadCustomerItem, { LeadCustomerActions } from '@/components/customerService/LeadCustomerItem';

const CustomerFileDrawer = lazy(() => import('@/components/customerService/CustomerFileDrawer'));
const LeadCustomersCard = lazy(() => import('@/components/customerService/LeadCustomersCard'));

// «العملاء» عند مسئولة خدمة العملاء: مكان واحد لكل شغلها مع العملاء (صاحب الصيدلية 2026-12-10 «خليها أبسط»).
// فوق: خانة بحث واحدة (كود أو اسم أو رقم). تحتها سطر اختيارات: المهمين، مواعيد جت، كل قايمة، كل تاج.
// اللي تختاره بيتعرض تحت بنفس شكل العميل وزراير التسجيل.

const n = (x: number) => x.toLocaleString('ar-EG');
const short = (branch: string) => branch.replace('فرع ', '');

function directoryQuery(input: string) {
  const q = input.trim().replace(/[٠-٩۰-۹]/g, d => String(d.charCodeAt(0) % 16));
  if (!/^[+()\s\d-]+$/.test(q)) return q;
  return q.replace(/\D/g, '').replace(/^(?:00)?20(?=1\d{9}$)/, '0');
}

function mergeDirectory(
  cards: CustomerCard[], hits: CustomerHit[], q: string, preferred: string
): CustomerCard[] {
  const rows = [...cards];
  for (const h of hits) {
    const code = h.code?.trim();
    if (!code) continue;
    const branch = BRANCHES.find(b => b === h.branch) ?? 'غير محدد';
    const match = rows.findIndex(c => c.code === code && (c.branch === branch || c.branches?.includes(branch)));
    if (match >= 0) {
      const c = rows[match];
      rows[match] = { ...c, phone: c.phone || h.phone, name: c.name || h.name };
      continue;
    }
    if (branch === 'غير محدد' && rows.some(c => c.code === code)) continue;
    rows.push({
      branch, code, name: h.name, profile_name: h.name, phone: h.phone,
      last_day: branch === preferred ? h.last_visit : null,
      tags: [], lists: [], branches: [branch], lead_last: null, team_last: null,
      visits_365: null, spend_365: null, spend_30: null, avg_month_prev: null,
      med_gap: null, expected_next: null, stage: null, tier: null,
    });
  }
  const exact = rows.filter(c => c.code === q);
  const visible = exact.length ? exact : rows;
  return visible.map(c => visible.some(other => other.code === c.code && other.branch !== c.branch)
    ? { ...c, identity_review: true } : c);
}

type View =
  | { kind: 'important' }
  | { kind: 'due' }
  | { kind: 'list'; id: string }
  | { kind: 'tag'; tag: string }
  | { kind: 'search'; query: string; reviewListId?: string; reviewListBranch?: string }
  | { kind: 'upload' };

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      className={`${active ? 'btn-primary' : 'btn-secondary'} shrink-0 whitespace-nowrap rounded-full px-3 py-1 text-xs`}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function UploadPanel({ onDone, onCancel }: { onDone: (id: string) => void; onCancel: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [parsed, setParsed] = useState<ParsedSheet | null>(null);
  const [name, setName] = useState('');
  const [branch, setBranch] = useState<string>('');
  const [busy, setBusy] = useState(false);

  const pick = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true);
    try {
      const p = await readLeadSheetFile(f);
      if (!p.rows.length) {
        toast.error('مالقيتش عمود «كود العميل» أو عملاء في الشيت');
        return;
      }
      setFile(f);
      setParsed(p);
      setName(f.name.replace(/\.[^.]+$/, '').replace(/\s*\(\d+\)\s*$/, '').trim());
      setBranch(guessBranch(f.name) ?? '');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'تعذر قراية الملف');
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };

  const save = async () => {
    if (!file || !parsed || !branch || !name.trim()) return;
    setBusy(true);
    try {
      const r = await importList(name.trim(), branch, file.name, parsed.rows);
      toast.success(
        `اترفعت: ${n(r.customers)} عميل${r.unknown ? `، و${n(r.unknown)} كود مش لاقيينه في ${branch}` : ''}`
      );
      onDone(r.id);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'تعذر الرفع');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="dawaa-card space-y-2 p-3">
      <div className="text-base font-black">قايمة جديدة من شيت إكسيل</div>
      <div className="text-xs font-bold text-[var(--dawaa-theme-muted)]">
        أي شيت فيه عمود «كود العميل». المجموعات والخطط والملاحظات اللي في الشيت بتتقرا لوحدها. لو رفعتي شيت بنفس اسم
        قايمة موجودة، عملاءها بيتبدلوا ومتابعاتك بتفضل.
      </div>
      <input
        ref={input}
        type="file"
        accept=".xlsx,.xls,.csv"
        className="hidden"
        onChange={(e) => void pick(e.target.files?.[0])}
      />
      {!parsed ? (
        <div className="flex gap-2">
          <button
            type="button"
            className="btn-primary inline-flex items-center gap-2 text-sm"
            disabled={busy}
            onClick={() => input.current?.click()}
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
            اختاري الشيت
          </button>
          <button type="button" className="btn-secondary text-sm" onClick={onCancel}>
            رجوع
          </button>
        </div>
      ) : (
        <>
          <div className="text-sm font-black">
            {file?.name}: {n(parsed.rows.length)} عميل في {n(parsed.groups.length)} مجموعة
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              className="input-field flex-1 text-sm"
              placeholder="اسم القايمة"
              value={name}
              maxLength={80}
              onChange={(e) => setName(e.target.value)}
            />
            <select className="input-field text-sm" value={branch} onChange={(e) => setBranch(e.target.value)}>
              <option value="">الفرع…</option>
              {BRANCHES.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              className="btn-primary text-sm"
              disabled={busy || !branch || !name.trim()}
              onClick={() => void save()}
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'ارفعي'}
            </button>
            <button type="button" className="btn-secondary text-sm" onClick={onCancel}>
              إلغاء
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/** «نزّلي إكسيل»: كل عملاء التاج أو القايمة ببياناتهم (الموبايل، الصرف، الأصناف، آخر متابعة). */
function ExportButton({
  tag = null,
  listId = null,
  title,
  today,
  primaryOnly = false,
}: {
  tag?: string | null;
  listId?: string | null;
  title: string;
  today: string;
  primaryOnly?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      const rows = await loadExport(tag, listId);
      if (!rows.length) {
        toast.error('مفيش عملاء');
        return;
      }
      await downloadCustomersExcel(rows, primaryOnly ? `${title} - الأكواد الأساسية` : title, today);
      toast.success(`اتنزّل ملف فيه ${n(rows.length)} عميل`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'تعذر التنزيل');
    } finally {
      setBusy(false);
    }
  };
  return (
    <button
      type="button"
      className="btn-secondary mr-auto inline-flex items-center gap-1 px-3 py-1 text-xs"
      disabled={busy}
      onClick={() => void run()}
    >
      {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Download className="h-3 w-3" />} {primaryOnly ? 'إكسيل الأكواد الأساسية' : 'نزّلي إكسيل'}
    </button>
  );
}

function DueList({ due, today, onPick }: { due: DueCustomer[]; today: string; onPick: (code: string) => void }) {
  if (!due.length) return <div className="py-4 text-center text-sm font-bold">مفيش مواعيد متابعة النهارده</div>;
  return (
    <div className="dawaa-card p-3">
      <div className="mb-1 text-xs font-bold text-[var(--dawaa-theme-muted)]">اضغطي على العميل عشان تسجّلي متابعته.</div>
      <ul className="space-y-2">
        {due.map((d) => (
          <li key={`${d.branch}|${d.code}`} className="flex flex-wrap items-center gap-2 text-sm font-bold">
            <button type="button" className="font-black underline-offset-2 hover:underline" onClick={() => onPick(d.code)}>
              {d.name ? cleanCustomerName(d.name, d.code) : `عميل ${d.code}`}
            </button>
            <span className="text-[11px] text-[var(--dawaa-theme-muted)]">
              {short(d.branch)} · كود {d.code}
              {d.list ? ` · ${d.list}` : ''} · {d.next_on === today ? 'النهارده' : `من ${d.next_on}`}
            </span>
            {d.note ? <span className="text-[11px]">«{d.note}»</span> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function LeadCustomersTab({ today, startOnDue = false }: { today: string; startOnDue?: boolean }) {
  const { user } = useAuth();
  const preferred = BRANCHES.find(b => b === user?.branch) ?? '';
  const directoryEnabled = Boolean(user && String(user.role).trim().toLowerCase() !== 'team_dawaa_alpha');
  const [view, setView] = useState<View>(startOnDue ? { kind: 'due' } : { kind: 'important' });
  const [query, setQuery] = useState('');
  const [due, setDue] = useState<DueCustomer[]>([]);
  const [tags, setTags] = useState<TagCount[]>([]);
  const [lists, setLists] = useState<LeadList[]>([]);
  const [results, setResults] = useState<CustomerCard[] | null>(null);
  const [list, setList] = useState<LeadListDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const requestId = useRef(0);
  const preview = useRef<{ code: string; branch: string; started: number; pending: Promise<CustomerFile> } | null>(null);
  const [onlyNew, setOnlyNew] = useState(false);
  const [originalGroups, setOriginalGroups] = useState(false);
  const [file, setFile] = useState<{ c: CustomerCard | ListMember; listId: string | null; pending?: Promise<CustomerFile> } | null>(null);

  const loadSide = useCallback(async () => {
    const [d, t, l] = await Promise.allSettled([loadDue(), loadTags(), loadLists()]);
    if (d.status === 'fulfilled') setDue(d.value);
    if (t.status === 'fulfilled') setTags(t.value);
    if (l.status === 'fulfilled') setLists(l.value);
  }, []);
  useEffect(() => {
    void loadSide();
  }, [loadSide]);

  // اللي متعرض تحت بيتحمّل لما الاختيار يتغير.
  const loadView = useCallback(async (v: View) => {
    const id = ++requestId.current;
    preview.current = null;
    if (v.kind !== 'search' && v.kind !== 'tag' && v.kind !== 'list') {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      if (v.kind === 'list') {
        const next = await loadList(v.id);
        if (id === requestId.current) setList(next);
      } else {
        const q = v.kind === 'search' ? directoryQuery(v.query) : '';
        const cards = await searchCustomers(q, v.kind === 'tag' ? v.tag : null);
        if (id !== requestId.current) return;
        let next = cards;
        if (directoryEnabled && !cards.some(c => c.code === q) && q.length >= 3 && !/[%_\\]/.test(q)) {
          try {
            const hits = await searchDirectory(preferred, q);
            next = mergeDirectory(cards, hits, q, preferred);
          } catch (err) {
            if (!cards.length) throw err;
            if (id === requestId.current) toast.error('ظهرت نتائج المتابعات فقط. تعذّر تحميل قاعدة العملاء.');
          }
        }
        if (id !== requestId.current) return;
        const visible = v.kind === 'search' && v.reviewListId ? exactCustomerRows(next, q) : next;
        setResults(visible);
        // Enrich only a unique directory code, never an entire name/phone result set.
        const row = visible[0];
        if (v.kind === 'search' && visible.length === 1 && row?.code === q && !cards.length &&
            BRANCHES.some(b => b === row.branch) && !row.identity_review) {
          const pending = loadCustomerFile(row.branch, row.code);
          preview.current = { code: row.code, branch: row.branch, started: Date.now(), pending };
          void pending.then(detail => {
            if (id !== requestId.current) return;
            const metrics = detail.purchase_analysis;
            if (!metrics) return;
            const gap = 'med_gap' in metrics && typeof metrics.med_gap === 'number' ? metrics.med_gap : null;
            setResults([{ ...row, spend_365: metrics.spend_365, visits_365: metrics.visits_365,
              last_day: metrics.branch_breakdown?.find(b => b.branch === row.branch)?.last_day ?? row.last_day,
              med_gap: gap, identity_review: detail.identity_review ?? row.identity_review }]);
          }).catch(() => {
            if (id === requestId.current) preview.current = null;
          });
        }
      }
    } catch (e) {
      if (id === requestId.current) toast.error(e instanceof Error ? e.message : 'تعذر التحميل');
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [preferred, directoryEnabled]);
  useEffect(() => {
    void loadView(view);
  }, [view, loadView]);

  const go = (v: View) => {
    ++requestId.current;
    if (v.kind !== 'search') setQuery('');
    else setQuery(v.query);
    setResults(null);
    if (v.kind !== 'list') setList(null);
    setView(v);
  };
  const changed = () => {
    void loadSide();
    void loadView(view);
  };

  // Live prioritization uses the already-loaded projected card; imported groups are preserved.
  const grouped = useMemo(
    () => groupLeadList(list?.members ?? [], today, onlyNew, originalGroups),
    [list, today, onlyNew, originalGroups]
  );

  const item = (c: CustomerCard | ListMember, listId: string | null = null) => {
    if (c.branch === 'غير محدد') {
      return (
        <li key={`directory|${c.code}`} className="space-y-1 border-t border-[var(--dawaa-theme-border)] py-3">
          <div className="text-sm font-black">{c.name ? cleanCustomerName(c.name, c.code) : 'عميل'} · كود {c.code}</div>
          {c.phone && <bdi dir="ltr" className="text-sm">{c.phone}</bdi>}
          <div className="text-xs font-bold text-[var(--dawaa-status-warning-text)]">
            الفرع غير محدد في قاعدة العملاء. حدّدي الفرع في سجل العميل قبل تسجيل متابعة.
          </div>
        </li>
      );
    }
    if ('codes' in c && listId && listReviewCodes(c).length > 1) {
      // The list response describes a sheet group, not a verified identity. Every code is opened via
      // the existing exact canonical search on demand; no combined spend, phone or follow-up action.
      return (
        <li key={`${c.branch}|${c.code}`} className="space-y-2 border-t border-[var(--dawaa-theme-border)] py-2 first:border-t-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-black">{c.name ? cleanCustomerName(c.name, c.code) : `سجل ${c.code}`}</span>
            <span className="rounded-full bg-[var(--dawaa-status-warning-bg)] px-2 py-0.5 text-[10px] font-black text-[var(--dawaa-status-warning-text)]">أكواد متعددة · الهوية غير مؤكدة</span>
          </div>
          <div className="text-xs font-bold text-[var(--dawaa-theme-muted)]">
            الاسم من الشيت الأصلي. افتحي الكود المطلوب لوحده قبل التواصل؛ الأرقام المجمعة مخفية.
          </div>
          <div className="flex flex-wrap gap-1">
            {listReviewCodes(c).map(code => (
              <button key={code} type="button" className="btn-secondary px-3 py-1 text-xs"
                onClick={() => go({ kind: 'search', query: code, reviewListId: listId, reviewListBranch: c.branch })}>
                فتح كود {code}
              </button>
            ))}
          </div>
        </li>
      );
    }
    return <LeadCustomerItem key={`${c.branch}|${c.code}`} c={c} today={today} onOpen={(x) => {
      const cached = preview.current;
      const pending = cached && cached.branch === x.branch && cached.code === x.code &&
        Date.now() - cached.started < 30000 ? cached.pending : undefined;
      setFile({ c: x, listId, pending });
    }} />;
  };

  return (
    <div className="space-y-3" dir="rtl">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (query.trim()) go({ kind: 'search', query: query.trim() });
        }}
      >
        <input
          className="input-field flex-1"
          placeholder="ابحثي في قاعدة العملاء بالكود أو الاسم أو الموبايل"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button type="submit" className="btn-primary inline-flex items-center gap-1" disabled={!query.trim()}>
          <Search className="h-4 w-4" /> دوّري
        </button>
      </form>

      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <Chip active={view.kind === 'important'} onClick={() => go({ kind: 'important' })}>
          المهمين
        </Chip>
        {due.length ? (
          <Chip active={view.kind === 'due'} onClick={() => go({ kind: 'due' })}>
            مواعيد جت ({n(due.length)})
          </Chip>
        ) : null}
        {lists.map((l) => (
          <Chip key={l.id} active={view.kind === 'list' && view.id === l.id} onClick={() => go({ kind: 'list', id: l.id })}>
            {l.name} ({n(l.customers)})
          </Chip>
        ))}
        <Chip active={view.kind === 'upload'} onClick={() => go({ kind: 'upload' })}>
          <span className="inline-flex items-center gap-1">
            <Plus className="h-3 w-3" /> قايمة
          </span>
        </Chip>
      </div>
      {tags.length ? (
        <div className="-mx-4 flex items-center gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <span className="shrink-0 text-xs font-black">التاجات:</span>
          {tags.map((t) => (
            <Chip key={t.tag} active={view.kind === 'tag' && view.tag === t.tag} onClick={() => go({ kind: 'tag', tag: t.tag })}>
              {t.tag} ({n(t.customers)})
            </Chip>
          ))}
        </div>
      ) : null}

      {view.kind === 'important' ? (
        <Suspense fallback={null}>
          <LeadCustomersCard today={today} />
        </Suspense>
      ) : view.kind === 'due' ? (
        <DueList due={due} today={today} onPick={(code) => go({ kind: 'search', query: code })} />
      ) : view.kind === 'upload' ? (
        <UploadPanel
          onCancel={() => go({ kind: 'important' })}
          onDone={(id) => {
            void loadSide();
            go({ kind: 'list', id });
          }}
        />
      ) : loading ? (
        <div className="flex justify-center p-6">
          <Loader2 className="animate-spin" />
        </div>
      ) : view.kind === 'list' && list ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="text-base font-black">
              {list.name} · {short(list.branch)}
            </div>
            <span className="text-xs font-bold">
              متابعة مسجلة لأي كود في {n(list.members.filter((m) => m.lead_last).length)} من {n(list.members.length)} سجل
            </span>
            <ExportButton listId={list.id} title={list.name} today={today} primaryOnly={list.members.some(m => listReviewCodes(m).length > 1)} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Chip active={!originalGroups} onClick={() => setOriginalGroups(false)}>الأولوية الحالية</Chip>
            <Chip active={originalGroups} onClick={() => setOriginalGroups(true)}>تقسيم الشيت الأصلي</Chip>
            <label className="inline-flex items-center gap-1 text-xs font-bold">
              <input type="checkbox" checked={onlyNew} onChange={(e) => setOnlyNew(e.target.checked)} />
              بدون متابعة مسجلة لأي كود
            </label>
            <button
              type="button"
              className="mr-auto inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold opacity-60 hover:opacity-100"
              onClick={async () => {
                if (!window.confirm(`تشيلي قايمة «${list.name}»؟ المتابعات اللي عليها بتفضل في التقرير.`)) return;
                try {
                  await archiveList(list.id);
                  void loadSide();
                  go({ kind: 'important' });
                } catch (e) {
                  toast.error(e instanceof Error ? e.message : 'تعذر الحفظ');
                }
              }}
            >
              <Archive className="h-3 w-3" /> شيلي القايمة
            </button>
          </div>
          <p className="text-xs font-bold text-[var(--dawaa-theme-muted)]">
            {originalGroups ? 'تقسيم الإكسيل وقت الرفع؛ الأكواد المتعددة تظهر منفصلة للمراجعة.' : 'الترتيب حسب حالة الشراء الحالية وموعد آخر متابعة مسجل. تصنيف الشيت الأصلي محفوظ.'}
          </p>
          {list.members.some(m => listReviewCodes(m).length > 1) ? (
            <p className="text-xs font-bold text-[var(--dawaa-theme-muted)]">سجلات الأكواد المتعددة ليست عملاء موحدين. إكسيل القائمة الحالي يعرض بيانات الكود الأساسي لكل سجل فقط؛ افتحي الأكواد الأخرى منفردة للتحقق.</p>
          ) : null}
          {grouped.map((g) =>
            g.members.length ? (
              <details key={g.group} className="dawaa-card p-3" open={grouped.length === 1 || (!originalGroups && g === grouped.find((x) => x.members.length > 0))}>
                <summary className="cursor-pointer select-none">
                  <span className="text-sm font-black">{g.group}</span>
                  <span className="mr-2 text-xs font-bold text-[var(--dawaa-theme-muted)]">
                    متابعة مسجلة لـ {n(g.contacted)} من {n(g.total)}
                  </span>
                  {g.plan ? (
                    <div className="mt-1 text-xs font-bold text-[var(--dawaa-status-success-text)]">الخطة: {g.plan}</div>
                  ) : null}
                </summary>
                <ul className="mt-1">{g.members.map((m) => item(m, list.id))}</ul>
              </details>
            ) : null
          )}
        </div>
      ) : results ? (
        <div className="dawaa-card p-3">
          <div className="mb-1 flex flex-wrap items-center gap-2">
            <span className="text-sm font-black">
              {view.kind === 'tag' ? `عملاء «${view.tag}»` : view.kind === 'search' && view.reviewListId ? `نتائج الكود ${view.query} فقط` : 'النتايج'}: {n(results.length)}
            </span>
            {view.kind === 'search' && view.reviewListId ? (
              <button type="button" className="btn-secondary text-xs" onClick={() => { if (view.reviewListId) go({ kind: 'list', id: view.reviewListId }); }}>رجوع للقائمة</button>
            ) : null}
            {view.kind === 'tag' ? <ExportButton tag={view.tag} title={`عملاء ${view.tag}`} today={today} /> : null}
          </div>
          {view.kind === 'search' && results.length >= 60 && (
            <p className="text-xs font-bold">النتائج محدودة. اكتبي الاسم بالكامل أو كود العميل لتحديد البحث.</p>
          )}
          {results.length ? (
            <ul>{results.map((c) => item(c, view.kind === 'search' && view.reviewListId && view.reviewListBranch &&
              (c.branch === view.reviewListBranch || c.branches?.includes(view.reviewListBranch)) ? view.reviewListId : null))}</ul>
          ) : (
            <div className="py-4 text-center text-sm font-bold">مفيش عميل بالبحث ده</div>
          )}
        </div>
      ) : null}

      {!tags.length && view.kind !== 'upload' ? (
        <div className="text-[11px] font-bold text-[var(--dawaa-theme-muted)]">
          التاجات: افتحي أي عميل واضغطي «تاج» (مهتم بالعروض، علاج شهري...)، وبعدها التاج بيظهر هنا وتقدري تجيبي كل عملاءه.
        </div>
      ) : null}

      {file ? (
        <Suspense fallback={null}>
          <CustomerFileDrawer
            key={`${file.c.branch}|${file.c.code}`}
            directory={file.c}
            pending={file.pending}
            branch={file.c.branch}
            code={file.c.code}
            onClose={() => setFile(null)}
            actions={<LeadCustomerActions c={file.c} today={today} lists={lists} listId={file.listId} onChanged={changed} />}
          />
        </Suspense>
      ) : null}
    </div>
  );
}
