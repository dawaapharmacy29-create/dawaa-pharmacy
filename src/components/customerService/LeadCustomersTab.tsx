import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Archive, Loader2, RefreshCw, Search, Upload, Users } from 'lucide-react';
import { toast } from 'sonner';
import {
  BRANCHES,
  archiveList,
  guessBranch,
  importList,
  loadDue,
  loadList,
  loadLists,
  loadTags,
  readLeadSheetFile,
  searchCustomers,
  type CustomerCard,
  type DueCustomer,
  type LeadList,
  type LeadListDetail,
  type ParsedSheet,
  type TagCount,
} from '@/lib/customerServiceTasks/leadWorkspace';
import { cleanCustomerName } from '@/lib/customerServiceTasks/tasks';
import LeadCustomerItem from '@/components/customerService/LeadCustomerItem';

const CustomerFileDrawer = lazy(() => import('@/components/customerService/CustomerFileDrawer'));

// «عملائي» عند مسئولة خدمة العملاء: فوق مواعيد المتابعة اللي جت، وبعدها حاجتين:
//   * «دوّري»: بحث بالكود أو الاسم أو الرقم في الفرعين، أو بالتاج (كل العملاء اللي عليهم «علاج شهري» مثلًا).
//   * «قوايمي»: الشيتات اللي رفعتها (زي VIP الشامي) بمجموعاتها، وتسجّل على كل عميل وهي ماشية.

const n = (x: number) => x.toLocaleString('ar-EG');
const short = (branch: string) => branch.replace('فرع ', '');

function DueCard({ due, today, onPick }: { due: DueCustomer[]; today: string; onPick: (code: string) => void }) {
  if (!due.length) return null;
  return (
    <div className="dawaa-card border-[var(--dawaa-status-danger-border)] p-3">
      <div className="mb-2 text-base font-black">
        مواعيد متابعة جت ({n(due.length)})
      </div>
      <ul className="space-y-1">
        {due.slice(0, 30).map((d) => (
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

function UploadPanel({ onDone }: { onDone: (id: string) => void }) {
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
      setFile(null);
      setParsed(null);
      onDone(r.id);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'تعذر الرفع');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2">
      <input
        ref={input}
        type="file"
        accept=".xlsx,.xls,.csv"
        className="hidden"
        onChange={(e) => void pick(e.target.files?.[0])}
      />
      {!parsed ? (
        <button
          type="button"
          className="btn-secondary inline-flex items-center gap-2 text-sm"
          disabled={busy}
          onClick={() => input.current?.click()}
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
          ارفعي شيت عملاء
        </button>
      ) : (
        <div className="dawaa-card space-y-2 p-3">
          <div className="text-sm font-black">
            {file?.name}: {n(parsed.rows.length)} عميل في {n(parsed.groups.length)} مجموعة
          </div>
          {parsed.groups.length ? (
            <div className="text-[11px] font-bold text-[var(--dawaa-theme-muted)]">{parsed.groups.join(' · ')}</div>
          ) : null}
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
          <div className="text-[11px] font-bold text-[var(--dawaa-theme-muted)]">
            لو فيه قايمة بنفس الاسم في نفس الفرع، عملاءها هيتبدلوا بالشيت ده، ومتابعاتك عليهم بتفضل.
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
            <button
              type="button"
              className="btn-secondary text-sm"
              onClick={() => {
                setFile(null);
                setParsed(null);
              }}
            >
              إلغاء
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function LeadCustomersTab({ today }: { today: string }) {
  const [view, setView] = useState<'search' | 'lists'>('search');
  const [due, setDue] = useState<DueCustomer[]>([]);
  const [tags, setTags] = useState<TagCount[]>([]);
  const [lists, setLists] = useState<LeadList[]>([]);
  const [query, setQuery] = useState('');
  const [tag, setTag] = useState<string | null>(null);
  const [results, setResults] = useState<CustomerCard[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [listId, setListId] = useState<string | null>(null);
  const [list, setList] = useState<LeadListDetail | null>(null);
  const [listLoading, setListLoading] = useState(false);
  const [group, setGroup] = useState('');
  const [onlyNew, setOnlyNew] = useState(false);
  const [filter, setFilter] = useState('');
  const [file, setFile] = useState<CustomerCard | null>(null);

  const loadSide = useCallback(async () => {
    const [d, t, l] = await Promise.allSettled([loadDue(), loadTags(), loadLists()]);
    if (d.status === 'fulfilled') setDue(d.value);
    if (t.status === 'fulfilled') setTags(t.value);
    if (l.status === 'fulfilled') setLists(l.value);
    if (d.status === 'rejected') toast.error(d.reason instanceof Error ? d.reason.message : 'تعذر التحميل');
  }, []);
  useEffect(() => {
    void loadSide();
  }, [loadSide]);

  const runSearch = useCallback(async (q: string, t: string | null) => {
    if (!q.trim() && !t) {
      setResults(null);
      return;
    }
    setSearching(true);
    try {
      setResults(await searchCustomers(q, t));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'تعذر البحث');
    } finally {
      setSearching(false);
    }
  }, []);

  const openList = useCallback(async (id: string) => {
    setListId(id);
    setListLoading(true);
    try {
      setList(await loadList(id));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'تعذر تحميل القايمة');
    } finally {
      setListLoading(false);
    }
  }, []);

  useEffect(() => {
    if (view === 'lists' && !listId && lists.length) void openList(lists[0].id);
  }, [view, listId, lists, openList]);

  const refresh = () => {
    void loadSide();
    if (view === 'search') void runSearch(query, tag);
    else if (listId) void openList(listId);
  };

  const pickTag = (t: string) => {
    setView('search');
    setQuery('');
    setTag(t);
    void runSearch('', t);
  };
  const pickCode = (code: string) => {
    setView('search');
    setTag(null);
    setQuery(code);
    void runSearch(code, null);
  };

  const groups = useMemo(() => {
    const g: string[] = [];
    for (const m of list?.members ?? []) if (m.group_name && !g.includes(m.group_name)) g.push(m.group_name);
    return g;
  }, [list]);
  const members = useMemo(() => {
    const f = filter.trim();
    return (list?.members ?? []).filter(
      (m) =>
        (!group || m.group_name === group) &&
        (!onlyNew || !m.lead_last) &&
        (!f || m.code.includes(f) || m.codes.some((c) => c === f) || (m.name ?? '').includes(f))
    );
  }, [list, group, onlyNew, filter]);
  const groupPlan = group ? list?.members.find((m) => m.group_name === group)?.group_plan : null;
  const contacted = (list?.members ?? []).filter((m) => m.lead_last).length;

  return (
    <div className="space-y-3" dir="rtl">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-black">عملائي</h2>
        <div className="flex gap-1">
          <button
            type="button"
            className={`${view === 'search' ? 'btn-primary' : 'btn-secondary'} rounded-full px-4 py-1 text-sm`}
            onClick={() => setView('search')}
          >
            دوّري
          </button>
          <button
            type="button"
            className={`${view === 'lists' ? 'btn-primary' : 'btn-secondary'} rounded-full px-4 py-1 text-sm`}
            onClick={() => setView('lists')}
          >
            قوايمي{lists.length ? ` (${n(lists.length)})` : ''}
          </button>
        </div>
        <Link to="/customers" className="btn-secondary inline-flex items-center gap-1 text-sm">
          <Users className="h-4 w-4" /> قاعدة العملاء
        </Link>
        <button type="button" className="btn-secondary mr-auto" onClick={refresh} aria-label="تحديث">
          <RefreshCw className="h-4 w-4" />
        </button>
      </div>

      <DueCard due={due} today={today} onPick={pickCode} />

      {view === 'search' ? (
        <div className="space-y-3">
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              setTag(null);
              void runSearch(query, null);
            }}
          >
            <input
              className="input-field flex-1"
              placeholder="كود العميل أو اسمه أو رقمه"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <button type="submit" className="btn-primary inline-flex items-center gap-1" disabled={searching}>
              {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
              دوّري
            </button>
          </form>

          {tags.length ? (
            <div className="flex flex-wrap items-center gap-1">
              <span className="text-xs font-black">التاجات:</span>
              {tags.map((t) => (
                <button
                  key={t.tag}
                  type="button"
                  className={`${tag === t.tag ? 'btn-primary' : 'btn-secondary'} rounded-full px-3 py-0.5 text-xs`}
                  onClick={() => pickTag(t.tag)}
                >
                  {t.tag} ({n(t.customers)})
                </button>
              ))}
            </div>
          ) : (
            <div className="text-xs font-bold text-[var(--dawaa-theme-muted)]">
              لسه مفيش تاجات. دوّري على عميل واضغطي «تاج» عشان تحطي عليه «مهتم بالعروض» أو «علاج شهري» وهكذا، وبعدين
              تقدري تجيبي كل العملاء اللي عليهم التاج ده من هنا.
            </div>
          )}

          {results ? (
            <div className="dawaa-card p-3">
              <div className="mb-1 text-sm font-black">
                {tag ? `كل العملاء اللي عليهم «${tag}»` : 'النتايج'}: {n(results.length)}
              </div>
              {results.length ? (
                <ul>
                  {results.map((c) => (
                    <LeadCustomerItem
                      key={`${c.branch}|${c.code}`}
                      c={c}
                      today={today}
                      lists={lists}
                      onOpenFile={setFile}
                      onTag={pickTag}
                      onChanged={() => {
                        void loadSide();
                        void runSearch(query, tag);
                      }}
                    />
                  ))}
                </ul>
              ) : (
                <div className="py-4 text-center text-sm font-bold">مفيش عميل بالبحث ده</div>
              )}
            </div>
          ) : null}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-1">
            {lists.map((l) => (
              <button
                key={l.id}
                type="button"
                className={`${listId === l.id ? 'btn-primary' : 'btn-secondary'} rounded-full px-3 py-1 text-xs`}
                onClick={() => {
                  setGroup('');
                  void openList(l.id);
                }}
              >
                {l.name} · {short(l.branch)} ({n(l.customers)})
              </button>
            ))}
          </div>
          <UploadPanel
            onDone={(id) => {
              void loadSide();
              void openList(id);
            }}
          />

          {listLoading ? (
            <div className="flex justify-center p-6">
              <Loader2 className="animate-spin" />
            </div>
          ) : list ? (
            <div className="dawaa-card p-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="text-base font-black">
                  {list.name} · {short(list.branch)}
                </div>
                <span className="text-xs font-bold">
                  اتكلمتي مع {n(contacted)} من {n(list.members.length)}
                </span>
                <button
                  type="button"
                  className="btn-secondary mr-auto inline-flex items-center gap-1 px-2 py-0.5 text-xs"
                  onClick={async () => {
                    if (!window.confirm(`تشيلي قايمة «${list.name}»؟ المتابعات اللي عليها بتفضل في التقرير.`)) return;
                    try {
                      await archiveList(list.id);
                      setList(null);
                      setListId(null);
                      void loadSide();
                    } catch (e) {
                      toast.error(e instanceof Error ? e.message : 'تعذر الحفظ');
                    }
                  }}
                >
                  <Archive className="h-3 w-3" /> شيليها
                </button>
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                <select className="input-field text-sm" value={group} onChange={(e) => setGroup(e.target.value)}>
                  <option value="">كل المجموعات</option>
                  {groups.map((g) => (
                    <option key={g} value={g}>
                      {g} ({n(list.members.filter((m) => m.group_name === g).length)})
                    </option>
                  ))}
                </select>
                <label className="inline-flex items-center gap-1 text-xs font-bold">
                  <input type="checkbox" checked={onlyNew} onChange={(e) => setOnlyNew(e.target.checked)} />
                  لسه متكلمتش معاهم
                </label>
                <input
                  className="input-field flex-1 text-sm"
                  placeholder="دوّري في القايمة"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                />
              </div>
              {groupPlan ? (
                <div className="mt-2 rounded-lg bg-[var(--dawaa-status-success-bg)] px-2 py-1 text-xs font-black text-[var(--dawaa-status-success-text)]">
                  الخطة: {groupPlan}
                </div>
              ) : null}
              <ul className="mt-1">
                {members.map((m) => (
                  <LeadCustomerItem
                    key={m.code}
                    c={m}
                    today={today}
                    lists={lists}
                    listId={list.id}
                    onOpenFile={setFile}
                    onTag={pickTag}
                    onChanged={() => {
                      void loadSide();
                      void openList(list.id);
                    }}
                  />
                ))}
              </ul>
              {!members.length ? <div className="py-4 text-center text-sm font-bold">مفيش عملاء هنا</div> : null}
            </div>
          ) : !lists.length ? (
            <div className="text-sm font-bold text-[var(--dawaa-theme-muted)]">
              لسه مفيش قوايم. ارفعي شيت فيه عمود «كود العميل» (زي شيت VIP)، والمجموعات اللي في الشيت هتتقرا لوحدها.
            </div>
          ) : null}
        </div>
      )}

      {file ? (
        <Suspense fallback={null}>
          <CustomerFileDrawer branch={file.branch} code={file.code} onClose={() => setFile(null)} />
        </Suspense>
      ) : null}
    </div>
  );
}
