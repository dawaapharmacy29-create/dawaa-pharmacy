import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { branches, clean, type Branch } from '@/lib/youssefConversation';
import {
  followTabs,
  watchKey,
  type FollowTab,
  type WatchLine,
  type WatchReport,
} from '@/lib/youssefFollow';
import { loadFollow, type FollowResult } from '@/lib/youssefFollowLoad';
import {
  loadMorning,
  markMorning,
  undoMorning,
  type MorningData,
} from '@/lib/youssefWorkspaceStore';
import { number as n, short } from '@/lib/youssefMorning';
import { button } from './ReplyTools';

const caption = 'text-sm text-muted-foreground';
const every = 3 * 60 * 60 * 1000;
const style = (on: boolean) => button + (on ? ' yw-btn--on' : '');
type Saved = Pick<MorningData, 'history' | 'hidden'>;
type Change = (report: WatchReport, row: WatchLine, id?: string) => void;
type Scope = { tab: FollowTab; branch: Branch };

function Summary({
  report,
  tab,
  saved,
  query,
  change,
  disabled,
}: {
  report: WatchReport;
  tab: FollowTab;
  saved: Saved | null;
  query: string;
  change: Change;
  disabled: boolean;
}) {
  const [limit, more] = useState(5);
  const { branch, rows } = report;
  const key = (line: WatchLine) => watchKey(tab, branch, line);
  const hidden = new Set(saved?.hidden.map((h) => h.key));
  const active = new Map(
    saved?.history
      .filter(
        (h) =>
          h.decision === 'mine' && h.key.startsWith('review:follow-' + tab + ':' + branch + ':'),
      )
      .map((h) => [h.key, h]),
  );
  const observed = new Set(rows.map(key));
  const absent = [...active.values()].filter((h) => !observed.has(h.key));
  const ordered = rows
    .filter((r) => !r.older || hidden.has(key(r)))
    .sort(
      (a, b) =>
        Number(hidden.has(key(b))) - Number(hidden.has(key(a))) ||
        Number(b.attention) - Number(a.attention),
    );
  const filtered = query
    ? ordered.filter((r) => clean(r.title + ' ' + r.facts).includes(query))
    : ordered;
  const issues = ordered.filter((r) => r.attention).length;
  return (
    <section className="dawaa-card space-y-3 rounded-xl border p-3">
      <h3 className="font-bold">
        {branch} {issues > 0 && <span className="text-sm"> · للمراجعة {n(issues)}</span>}
      </h3>
      <p className={caption}>{report.label}</p>
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {report.totals.map(([title, value]) => (
          <div key={title} className="rounded-lg bg-muted p-2">
            <dt className={caption}>{title}</dt>
            <dd className="font-bold">{value}</dd>
          </div>
        ))}
      </dl>
      {report.notes.map((note) => (
        <p key={note} className={caption}>
          {note}
        </p>
      ))}
      {absent.map((h) => (
        <p key={h.id}>{h.title} · خارج الفترة أو البيانات مش متاحة. مقدرش أأكد النتيجة.</p>
      ))}
      {!filtered.length && (
        <p>{query ? 'مفيش نتيجة بالبحث ده.' : 'مفيش بنود ظاهرة للمراجعة في البيانات المتاحة.'}</p>
      )}
      {filtered.slice(0, limit).map((line) => {
        const h = active.get(key(line)),
          tracked = hidden.has(key(line)) || !!h;
        return (
          <details key={key(line)} className="space-y-2 rounded-xl border p-3 break-words">
            <summary className="cursor-pointer font-bold">
              {tracked ? 'عندي · ' : ''}
              {line.title}
              {line.attention && <span className={caption}> · راجع</span>}
            </summary>
            <p className="whitespace-pre-line">{line.facts}</p>
            {line.action && (
              <p>
                <strong>اقتراحي </strong>
                {line.action}
              </p>
            )}
            {h && (
              <div className="rounded-lg bg-muted p-2">
                <strong>
                  وقت الحفظ ·{' '}
                  {new Date(h.created_at).toLocaleDateString('ar-EG', { timeZone: 'Africa/Cairo' })}
                </strong>
                <p>{h.title}</p>
                <p className="whitespace-pre-line">{h.details}</p>
              </div>
            )}
            {tracked && !h && <p>محفوظ في نتائج قراراتي خارج آخر ١٠٠ قرار نشط.</p>}
            <div className="yw-row">
              {saved && (!tracked || h) && (
                <button
                  type="button"
                  className={button}
                  disabled={disabled}
                  onClick={() => change(report, line, h?.id)}
                >
                  {h ? 'تراجع عن الحفظ' : 'تابع عندي'}
                </button>
              )}
              {line.link && (
                <Link to={line.link} className={button}>
                  افتح المصدر
                </Link>
              )}
            </div>
          </details>
        );
      })}
      <div className="yw-row">
        {filtered.length > limit && (
          <button type="button" className={button} onClick={() => more((v) => v + 10)}>
            اعرض أكتر · باقي {n(filtered.length - limit)}
          </button>
        )}
        <Link className={button} to={report.link}>
          التقرير الكامل
        </Link>
      </div>
    </section>
  );
}

function Results({ tab, branch }: Scope) {
  const [result, set] = useState<FollowResult[] | null>(null),
    [saved, remember] = useState<Saved | null>(null);
  const [query, search] = useState(''),
    [message, say] = useState(''),
    [busy, wait] = useState(false);
  const [at, time] = useState(0);
  const lock = useRef(false),
    run = useRef(0);
  const refresh = useCallback(async () => {
    if (lock.current) return;
    const token = ++run.current;
    wait(true);
    const [reports, memory] = await Promise.all([
      loadFollow(tab, branch).catch(() => []),
      loadMorning().catch(() => null),
    ]);
    if (token !== run.current) return;
    set(reports);
    remember(memory ? { history: memory.history, hidden: memory.hidden } : null);
    time(Date.now());
    wait(false);
  }, [tab, branch]);
  useEffect(() => {
    void refresh();
    return () => {
      run.current++;
    };
  }, [refresh]);
  useEffect(() => {
    if (!at || busy) return;
    function check() {
      if (!document.hidden && Date.now() - at >= every) void refresh();
    }
    const id = window.setTimeout(check, Math.max(0, every + at - Date.now()));
    document.addEventListener('visibilitychange', check);
    return () => {
      window.clearTimeout(id);
      document.removeEventListener('visibilitychange', check);
    };
  }, [at, busy, refresh]);
  async function change(report: WatchReport, line: WatchLine, id?: string) {
    if (lock.current || busy || !saved) return;
    const token = run.current;
    lock.current = true;
    wait(true);
    say('');
    try {
      if (id) await undoMorning(id);
      else
        await markMorning(
          watchKey(tab, report.branch, line),
          'mine',
          (report.branch + ' · ' + line.title).slice(0, 300),
          [report.label, line.facts, line.action, ...report.notes]
            .filter(Boolean)
            .join('\n')
            .slice(0, 1800),
          null,
          [],
        );
      say(id ? 'اتلغى الحفظ.' : 'اتحفظ عندك للمقارنة. مفيش حاجة اتبعتت.');
    } catch {
      say('مقدرتش أأكد التغيير. راجع الحالة بعد التحديث.');
    } finally {
      lock.current = false;
    }
    if (token === run.current) await refresh();
  }
  const term = clean(query);
  return (
    <>
      <div className="yw-row">
        <input
          type="search"
          className="min-w-0 flex-1 rounded-lg border bg-background p-2"
          value={query}
          placeholder={
            tab === 'team'
              ? 'اسم الموظف'
              : tab === 'vendors'
                ? 'اسم المورد أو الكود أو المرجع'
                : 'ابحث في الأيام والفروق'
          }
          aria-label="ابحث في المتابعة"
          onChange={(e) => search(e.target.value)}
        />
        <button
          type="button"
          disabled={busy}
          className={button}
          onClick={() => {
            say('');
            void refresh();
          }}
        >
          تحديث
        </button>
      </div>
      <p role="status" className={caption}>
        {message}{' '}
        {busy
          ? 'براجع البيانات…'
          : at
            ? 'آخر قراءة ' + new Date(at).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo' })
            : ''}
      </p>
      {result && !saved && <p>سجل القرارات مش متاح حاليًا. الحفظ متوقف.</p>}
      {result && !result.length && <p role="alert">تعذّر قراءة القسم. جرّب التحديث.</p>}
      {result?.map(({ branch: b, report }) =>
        report ? (
          <Summary
            key={b + term}
            report={report}
            tab={tab}
            saved={saved}
            query={term}
            change={change}
            disabled={busy}
          />
        ) : (
          <p role="alert" key={b}>
            {b} · البيانات مش كافية أو تعذّر تحميلها. النتيجة مش معروفة.
          </p>
        ),
      )}
    </>
  );
}

export default function OwnerFollow({
  initial,
  finance,
  team,
  close,
  archive,
}: {
  initial: Scope;
  finance: boolean;
  team: boolean;
  close: () => void;
  archive: (branch: Branch) => void;
}) {
  const [tab, pick] = useState(initial.tab),
    [branch, choose] = useState(initial.branch);
  const tabs = (Object.keys(followTabs) as FollowTab[]).filter((k) =>
    k === 'team' ? team : finance,
  );
  if (!tabs.includes(tab)) return <p>القسم ده مش متاح لحسابك.</p>;
  return (
    <div className="space-y-3">
      <div className="yw-row">
        <h2 className="font-bold">متابعة الإدارة</h2>
        <button type="button" className={button} onClick={() => archive(branch)}>
          نتائج قراراتي
        </button>
        <button type="button" className={button} onClick={close}>
          رجوع للمحادثة
        </button>
      </div>
      <div className="yw-row" role="group" aria-label="نوع المتابعة">
        {tabs.map((k) => (
          <button
            type="button"
            key={k}
            className={style(k === tab)}
            aria-pressed={k === tab}
            onClick={() => pick(k)}
          >
            {followTabs[k]}
          </button>
        ))}
      </div>
      <div className="yw-row" role="group" aria-label="اختار الفرع">
        {[null, ...branches].map((b) => (
          <button
            type="button"
            key={b ?? 'both'}
            className={style(branch === b)}
            aria-pressed={branch === b}
            onClick={() => choose(b)}
          >
            {b ? short(b) : 'الفرعين'}
          </button>
        ))}
      </div>
      <p className={caption}>
        خاص بيك. بحدّث القسم عند فتحه وكل ٣ ساعات وهو ظاهر. «تابع عندي» بيحفظ الأرقام في السجل
        ويعرضها للمقارنة ١٤ يوم. من غير إرسال أو تنفيذ.
      </p>
      <Results key={tab + branch} tab={tab} branch={branch} />
    </div>
  );
}
