import '@/components/youssef/youssef.css';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowUp,
  ClipboardCheck,
  HeartHandshake,
  MessageCircleWarning,
  MessagesSquare,
  Pencil,
  Plus,
  Sparkles,
  Square,
  Users,
} from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useStaffDirectory } from '@/hooks/useStaffDirectory';
import ReplyTools, { button } from '@/components/youssef/ReplyTools';
import RichText from '@/components/youssef/RichText';
import Welcome, { type Starter } from '@/components/youssef/Welcome';
import { useSavedChat } from '@/components/youssef/useSavedChat';
import {
  fromSaved,
  listThreads,
  openThread,
  threadTitle,
  type ThreadSummary,
} from '@/lib/youssefWorkspaceStore';
import LiveReply from '@/components/youssef/LiveReply';
import { askClaude, savedTurns, turnText, type ClaudeTurn } from '@/lib/youssefClaude';
import {
  csHelp,
  csLocal,
  csLists,
  csLocked,
  planCs,
  readCsList,
  readCustomer,
  safeForClaude,
  shownNames,
  type CsReply,
} from '@/lib/youssefCs';
const SavedChats = lazy(() => import('@/components/youssef/SavedChats'));

type ChatLine = Partial<CsReply> & {
  id: number;
  role: 'owner' | 'youssef';
  text: string;
  busy?: boolean;
  /** كلام Claude وهو بيتكتب. مابيتحفظش. */
  partial?: string;
  /** رد من Claude، فممكن يتبعت معاه في السؤال اللي بعده. */
  ai?: boolean;
  suggestion?: string;
  followups?: string[];
  savedAt?: string;
};
const cards: Starter[] = [
  {
    title: csLists.my_day,
    detail: 'مرتب، والأهم الأول',
    ask: csLists.my_day,
    icon: ClipboardCheck,
  },
  {
    title: csLists.complaints,
    detail: 'مين ومن إمتى',
    ask: csLists.complaints,
    icon: MessageCircleWarning,
  },
  {
    title: 'شغل الفريق امبارح',
    detail: 'مين خلّص ومين لسه',
    ask: 'شغل الفريق امبارح',
    icon: Users,
  },
  {
    title: 'رد على عميل متضايق',
    detail: 'كلام جاهز تعدّلي فيه',
    ask: 'اكتبيلي رد على عميل متضايق من تأخير طلبه',
    icon: HeartHandshake,
  },
];
const hello = 'اسأليني عن العملاء والشكاوى والفريق بكلامك العادي، أو اكتبي كود عميل.';
const nothing = { entries: [] };
const allowedCommands: string[] = Object.values(csLists);

export default function YoussefCustomerService() {
  const { user } = useAuth();
  // حساب تاني على نفس الجهاز بيبدأ من الصفر.
  return <Chat key={user?.id || 'signed-out'} />;
}

function Chat() {
  const { data: staff = [], isLoading: staffLoading, isError: staffError } = useStaffDirectory();
  const [lines, setLines] = useState<ChatLine[]>([{ id: 1, role: 'youssef', text: hello }]);
  const [draft, setDraft] = useState('');
  const [waiting, setWaiting] = useState(false);
  const [view, setView] = useState<'chat' | 'saved'>('chat');
  const [recent, setRecent] = useState<ThreadSummary[]>([]);
  const nextId = useRef(2);
  const request = useRef<AbortController | null>(null);
  const timer = useRef(0);
  const turns = useRef<ClaudeTurn[]>([]);
  /** محادثة محفوظة اتفتحت: كلامها بيترجع وقت السؤال، بعد ما قايمة الأسماء تتحمّل. */
  const restore = useRef<ChatLine[] | null>(null);
  const known = useRef(new Set<string>());
  const transcript = useRef<HTMLDivElement>(null);
  const chat = useSavedChat(lines, nothing);

  useEffect(() => {
    let active = true;
    void listThreads('', false)
      .then((rows) => {
        if (active) setRecent(rows.slice(0, 12));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  const savedId = chat.storedId() || '';
  // المحادثة الجديدة بتتضاف هنا على طول، من غير قراءة القايمة تاني بعد كل رسالة.
  useEffect(() => {
    if (!savedId) return;
    const at = new Date().toISOString();
    setRecent((rows) =>
      rows.some((t) => t.id === savedId)
        ? rows
        : [
            {
              id: savedId,
              title: threadTitle(lines),
              archived: false,
              created_at: at,
              updated_at: at,
              messages: lines.length,
              preview: null,
            },
            ...rows,
          ].slice(0, 12)
    );
    // الرسالة الجديدة في نفس المحادثة مش سبب للتحديث.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedId]);
  useEffect(
    () => () => {
      request.current?.abort();
      window.clearTimeout(timer.current);
      window.speechSynthesis?.cancel();
    },
    []
  );
  useEffect(() => {
    const box = transcript.current;
    const rows = box?.querySelectorAll<HTMLElement>('[data-line]');
    if (!box) return;
    if (!rows?.length) {
      box.scrollTop = 0;
      return;
    }
    const last = rows[rows.length - 1];
    const now = lines[lines.length - 1];
    // وهو بيكتب، اللي طلعت تقرا فوق مابتترجعش لتحت.
    if (now.partial && box.scrollHeight - box.scrollTop - box.clientHeight > 160) return;
    if (!now.busy && last.offsetHeight > box.clientHeight - 40)
      box.scrollTop += last.getBoundingClientRect().top - box.getBoundingClientRect().top - 12;
    else box.scrollTop = box.scrollHeight;
  }, [lines]);

  function stop(text = 'وقفت الطلب. تقدري تعدّليه وتجرّبي تاني.') {
    request.current?.abort();
    request.current = null;
    window.clearTimeout(timer.current);
    setWaiting(false);
    setLines((rows) =>
      rows.map((r) => (r.busy ? { ...r, text, busy: false, partial: undefined } : r))
    );
  }
  function reset(next: ChatLine[], saved?: Parameters<typeof chat.begin>) {
    stop();
    turns.current = [];
    restore.current = null;
    known.current = new Set();
    window.speechSynthesis?.cancel();
    chat.begin(...(saved || []));
    setDraft('');
    setView('chat');
    setLines(next);
  }
  const startNew = () => reset([{ id: nextId.current++, role: 'youssef', text: hello }]);
  async function openSaved(id: string) {
    if (request.current) return;
    const saved = await openThread(id);
    const first = nextId.current;
    nextId.current += saved.messages.length + 1;
    const loaded = fromSaved(saved.messages, first) as ChatLine[];
    reset(loaded, [
      { id: saved.id, stored: true },
      saved.messages.map((m, i) => ({ line: first + i, id: m.id })),
    ]);
    for (const l of loaded) shownNames(l.table).forEach((n) => known.current.add(n));
    restore.current = loaded;
  }

  async function send(value: string) {
    const text = value.trim();
    if (!text || request.current) return;
    const mine: ChatLine = { id: nextId.current++, role: 'owner', text };
    const id = nextId.current++;
    setDraft('');
    const plan = planCs(text);
    const say = (reply: Partial<ChatLine> & { text: string }) =>
      setLines((rows) => [...rows, mine, { ...reply, id, role: 'youssef' }]);
    if (plan.kind === 'help') return say({ text: csHelp });
    if (plan.kind === 'locked') return say({ text: csLocked });
    let question = '';
    if (plan.kind === 'think') {
      if (staffLoading || staffError)
        return say({
          text: 'لسه بحمّل قايمة الأسماء عشان أشيلها قبل السؤال ما يخرج. جرّبي بعد لحظة. القوايم الجاهزة شغالة.',
        });
      const safe = safeForClaude(text, staff, known.current);
      if (safe === null)
        return say({
          text: 'السؤال فيه اسم أو رقم أو حاجة خاصة، فمابعتوش برّه التطبيق.\n• لو عن عميل، اكتبي كوده أو اسمه لوحده.\n• لو عن حد من الفريق، اكتبي «شغل الفريق».\n• لو عايزة رأي، اسألي من غير أسماء.',
        });
      question = safe;
      if (restore.current) {
        turns.current = savedTurns(
          restore.current,
          (q) => safeForClaude(q, staff, known.current),
          csLocal
        );
        restore.current = null;
      }
    }
    setLines((rows) => [
      ...rows,
      mine,
      { id, role: 'youssef', busy: true, text: question ? 'ثواني، بفكر…' : 'بفتح البيانات…' },
    ]);
    const controller = new AbortController();
    request.current = controller;
    setWaiting(true);
    const finish = (reply: Partial<ChatLine> & { text: string }) => {
      if (request.current !== controller) return;
      window.clearTimeout(timer.current);
      request.current = null;
      setWaiting(false);
      setLines((rows) =>
        rows.map((r) => (r.id === id ? { ...r, ...reply, busy: false, partial: undefined } : r))
      );
    };
    timer.current = window.setTimeout(
      () => {
        finish({ text: 'الرد أخد وقت طويل. جرّبي مرة تانية.' });
        controller.abort();
      },
      question ? 75000 : 45000
    );
    try {
      if (plan.kind === 'think') {
        const r = await askClaude(
          question,
          turns.current,
          controller.signal,
          (c) => (typeof c === 'string' && allowedCommands.includes(c) ? c : undefined),
          csLocal,
          ({ partial, step }) => {
            if (request.current !== controller) return;
            setLines((rows) =>
              rows.map((r) => (r.id === id ? { ...r, partial, text: step || r.text } : r))
            );
          }
        );
        if (controller.signal.aborted) return;
        const said = turnText(r.text, csLocal);
        if (said)
          turns.current = [
            ...turns.current,
            { role: 'user' as const, text: question },
            { role: 'assistant' as const, text: said },
          ].slice(-6);
        finish({ ...r, ai: true });
      } else if (plan.kind === 'customer') {
        const { names, ...reply } = await readCustomer(plan.query);
        if (controller.signal.aborted) return;
        names.forEach((n) => known.current.add(n));
        finish(reply);
      } else {
        const reply = await readCsList(plan.list, text);
        if (controller.signal.aborted) return;
        shownNames(reply.table).forEach((n) => known.current.add(n));
        finish(reply);
      }
    } catch {
      finish({
        text: question
          ? 'مش قادر أفكر في السؤال دلوقتي. القوايم الجاهزة شغالة، وجرّبي السؤال بعد شوية.'
          : 'البيانات ماتحمّلتش. جرّبي تاني، أو افتحي الصفحة نفسها.',
      });
    }
  }

  const intro = lines[0].role === 'youssef' && !lines[0].savedAt;
  const fresh = intro && lines.length === 1;
  const last = lines[lines.length - 1];
  const chips = last.followups?.length
    ? last.followups
    : [csLists.my_day, csLists.complaints, csLists.due, csLists.groups].filter(
        (x) => x !== [...lines].reverse().find((l) => l.role === 'owner')?.text
      );
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit' }).format()
  );

  return (
    <div className="yw" dir="rtl">
      <aside className="yw-rail" aria-label="آخر المحادثات">
        <button type="button" className="yw-new" onClick={startNew}>
          <Plus size={17} aria-hidden />
          محادثة جديدة
        </button>
        <h3>آخر المحادثات</h3>
        <nav>
          {recent.map((t) => (
            <button
              key={t.id}
              type="button"
              title={t.title}
              disabled={waiting}
              aria-current={t.id === savedId ? 'true' : undefined}
              onClick={() => void openSaved(t.id).catch(() => setView('saved'))}
            >
              {t.title}
            </button>
          ))}
          {!recent.length && <p className="yw-muted">أي سؤال هتسأليه هيتحفظ هنا.</p>}
        </nav>
        {recent.length > 0 && (
          <button type="button" className="yw-all" onClick={() => setView('saved')}>
            كل المحادثات والبحث
          </button>
        )}
      </aside>
      <section className="yw-main">
        <header className="yw-top">
          <div className="yw-who">
            <span className="yw-avatar yw-avatar--mid" aria-hidden>
              <Sparkles size={19} />
            </span>
            <div>
              <h1>يوسف</h1>
              <p>مساعدك في خدمة العملاء</p>
            </div>
          </div>
          <div role="tablist" aria-label="أقسام يوسف" className="yw-tabs">
            {(
              [
                ['chat', 'المحادثة', Sparkles],
                ['saved', 'المحفوظات', MessagesSquare],
              ] as const
            ).map(([k, label, Icon]) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={view === k}
                onClick={() => setView(k)}
              >
                <Icon size={17} aria-hidden />
                <span>{label}</span>
              </button>
            ))}
          </div>
          <button
            type="button"
            className="yw-icon yw-new-small"
            aria-label="محادثة جديدة"
            title="محادثة جديدة"
            onClick={startNew}
          >
            <Plus size={19} aria-hidden />
          </button>
        </header>
        {view === 'saved' && (
          <div className="yw-scroll">
            <div className="yw-column">
              <Suspense fallback={<p className="p-4">لحظة…</p>}>
                <SavedChats
                  open={openSaved}
                  disabled={waiting}
                  canErase={false}
                  removed={() => {}}
                />
              </Suspense>
            </div>
          </div>
        )}
        <div className={view === 'chat' ? 'yw-chat' : 'hidden'}>
          {chat.state === 'failed' && (
            <div role="alert" className="yw-alert">
              الرسايل دي لسه ماتحفظتش.
              <button type="button" className="underline" onClick={chat.retry}>
                جرّبي تاني
              </button>
            </div>
          )}
          <div ref={transcript} className="yw-scroll" aria-live="polite" aria-busy={waiting}>
            <div className="yw-column">
              {fresh ? (
                <Welcome
                  title={(hour < 12 ? 'صباح الخير' : 'مساء الخير') + ' يا دكتورة'}
                  note={lines[0].text}
                  due={0}
                  resume={recent[0]?.title}
                  disabled={waiting}
                  ask={(t) => void send(t)}
                  openWork={() => {}}
                  openResume={() => void openSaved(recent[0].id).catch(() => setView('saved'))}
                  list={cards}
                />
              ) : (
                lines.slice(intro ? 1 : 0).map((line) => (
                  <article
                    key={line.id}
                    data-line
                    className={'yw-msg ' + (line.role === 'owner' ? 'yw-msg--me' : 'yw-msg--him')}
                  >
                    {line.role === 'youssef' && (
                      <span className="yw-avatar" aria-hidden>
                        <Sparkles size={16} />
                      </span>
                    )}
                    <div className="yw-bubble-wrap">
                      <div className="yw-bubble">
                        {line.busy ? (
                          <LiveReply text={line.text} partial={line.partial} />
                        ) : line.role === 'owner' ? (
                          <p className="whitespace-pre-line break-words">{line.text}</p>
                        ) : (
                          <RichText text={line.text} />
                        )}
                        {line.suggestion && (
                          <button
                            type="button"
                            disabled={waiting}
                            className={button + ' yw-btn--on mt-3'}
                            onClick={() => void send(line.suggestion!)}
                          >
                            افتحي · {line.suggestion}
                          </button>
                        )}
                        {line.href && (
                          <Link className={button + ' yw-btn--on mt-3'} to={line.href}>
                            {line.linkLabel || 'افتحي الصفحة'}
                            <ArrowLeft size={14} aria-hidden />
                          </Link>
                        )}
                        {line.role === 'youssef' && !line.busy && <ReplyTools line={line} />}
                      </div>
                      {line.role === 'owner' && (
                        <div className="yw-mine-tools">
                          <button
                            className="yw-tool"
                            type="button"
                            disabled={waiting}
                            onClick={() => {
                              setDraft(line.text);
                              document.getElementById('youssef-command')?.focus();
                            }}
                          >
                            <Pencil size={13} aria-hidden />
                            تعديل
                          </button>
                        </div>
                      )}
                      {line.savedAt && (
                        <small className="yw-muted">
                          {line.role === 'youssef' ? 'رد محفوظ من ' : ''}
                          {new Date(line.savedAt).toLocaleString('ar-EG', {
                            timeZone: 'Africa/Cairo',
                            dateStyle: 'medium',
                            timeStyle: 'short',
                          })}
                        </small>
                      )}
                    </div>
                  </article>
                ))
              )}
            </div>
          </div>
          <form
            className="yw-composer"
            onSubmit={(e) => {
              e.preventDefault();
              void send(draft);
            }}
          >
            <div className="yw-column">
              {!fresh && !waiting && (
                <div className="yw-chips">
                  {chips.map((x) => (
                    <button type="button" key={x} onClick={() => void send(x)}>
                      {x}
                    </button>
                  ))}
                </div>
              )}
              <div className="yw-box">
                <label className="sr-only" htmlFor="youssef-command">
                  اكتبي سؤالك ليوسف
                </label>
                <textarea
                  id="youssef-command"
                  rows={1}
                  value={draft}
                  maxLength={500}
                  placeholder={waiting ? 'بجهّز الرد…' : 'اسألي يوسف، أو اكتبي كود عميل…'}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      void send(draft);
                    }
                  }}
                />
                <div className="yw-box-tools">
                  {waiting ? (
                    <button
                      type="button"
                      className="yw-send"
                      aria-label="إيقاف الرد"
                      onClick={() => stop()}
                    >
                      <Square size={15} fill="currentColor" aria-hidden />
                    </button>
                  ) : (
                    <button
                      type="submit"
                      className="yw-send"
                      disabled={!draft.trim()}
                      aria-label="إرسال الرسالة"
                    >
                      <ArrowUp size={19} aria-hidden />
                    </button>
                  )}
                </div>
              </div>
              <p className="yw-foot">
                الإدارة تقدر تراجع المحادثات دي. ويوسف ممكن يغلط، فراجعي المهم من صفحته.
              </p>
            </div>
          </form>
        </div>
      </section>
    </div>
  );
}
