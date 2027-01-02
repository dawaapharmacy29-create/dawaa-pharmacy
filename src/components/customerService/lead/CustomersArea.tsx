import { useState } from 'react';
import { MessageCircle, Phone, X } from 'lucide-react';
import {
  complaintLate,
  daysAr,
  hoursAr,
  scoreTask,
  sortVips,
} from '@/lib/customerServiceTasks/leadPlan';
import type {
  Complaint,
  LeadActions,
  LeadRequest,
  LeadState,
  Vip,
  VipMove,
  VipState,
} from './model';
import { Bar, Box, Btn, Card, Chips, Empty, Head, Input, Tag, Title, n, short } from './ui';

export type CustomersTab = 'complaints' | 'requests' | 'vip' | 'points' | 'search';
type P = { s: LeadState; act: LeadActions };

const age = (h: number) => `من ${hoursAr(h)}`;
const left = (h: number) => `باقي ${h < 24 ? hoursAr(h) : daysAr(Math.ceil(h / 24))}`;

function Contact({ phone, act }: { phone: string | null; act: LeadActions }) {
  if (!phone) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        className="btn-secondary inline-flex items-center gap-1 px-3 py-1.5 text-sm"
        onClick={() => act.contact('call', phone)}
      >
        <Phone size={14} /> اتصلي
      </button>
      <button
        type="button"
        className="btn-secondary inline-flex items-center gap-1 px-3 py-1.5 text-sm"
        onClick={() => act.contact('whatsapp', phone)}
      >
        <MessageCircle size={14} /> واتساب
      </button>
      <span className="text-xs font-bold text-[var(--dawaa-theme-muted)]" dir="ltr">
        {phone}
      </span>
    </div>
  );
}

function ComplaintCard({ c, act }: { c: Complaint; act: LeadActions }) {
  const [mode, setMode] = useState<'' | 'link' | 'reply' | 'close'>('');
  const [text, setText] = useState('');
  const [happy, setHappy] = useState<boolean | null>(null);
  const [error, setError] = useState('');
  const go = (m: typeof mode) => {
    setMode(mode === m ? '' : m);
    setText('');
    setHappy(null);
    setError('');
  };
  const tag = c.old ? (
    <Tag tone="warning">قديمة · مش محسوبة عليكي</Tag>
  ) : complaintLate(c) ? (
    <Tag tone="danger">اتحسبت متأخرة</Tag>
  ) : !c.reply ? (
    <Tag tone={c.ageHours >= 18 ? 'danger' : 'warning'}>{`الرد: ${left(24 - c.ageHours)}`}</Tag>
  ) : (
    <Tag tone="warning">الحل: {left(72 - c.ageHours)}</Tag>
  );
  return (
    <Card>
      <Head
        title={c.name ?? 'شكوى من غير كود'}
        meta={`${short(c.branch)}${c.code ? ` · كود ${c.code}` : ' · من الجروب'} · ${age(c.ageHours)}`}
        tag={tag}
      />
      <p className="text-sm font-bold">{c.body}</p>
      {c.reply ? (
        <p className="text-xs font-bold text-[var(--dawaa-theme-muted)]">الرد: {c.reply}</p>
      ) : null}
      {c.fix ? (
        <p className="text-xs font-bold text-[var(--dawaa-status-danger-text)]">
          العميل لسه مش راضي بعد: {c.fix}
        </p>
      ) : null}
      <Contact phone={c.phone} act={act} />
      <div className="flex flex-wrap gap-2">
        {!c.code ? (
          <Btn on={mode === 'link'} onClick={() => go('link')}>
            اربطيها بعميل
          </Btn>
        ) : null}
        {!c.reply ? (
          <Btn on={mode === 'reply'} onClick={() => go('reply')}>
            اتردّ عليها
          </Btn>
        ) : null}
        <Btn on={mode === 'close'} onClick={() => go('close')}>
          اتحلّت
        </Btn>
      </div>
      {mode === 'link' ? (
        <Box>
          <Input value={text} onChange={setText} placeholder="كود العميل" />
          {error ? (
            <p className="text-xs font-bold text-[var(--dawaa-status-danger-text)]">{error}</p>
          ) : null}
          <Btn
            on
            disabled={!text.trim()}
            onClick={async () => {
              const e = await act.linkComplaint(c.id, text.trim());
              if (e) setError(e);
              else go('');
            }}
          >
            اربطي
          </Btn>
        </Box>
      ) : mode === 'reply' ? (
        <Box>
          <Input value={text} onChange={setText} placeholder="الرد كان إيه؟" />
          <Btn
            on
            disabled={!text.trim()}
            onClick={async () => {
              if (!(await act.replyComplaint(c.id, text.trim()))) go('');
            }}
          >
            سجّلي الرد
          </Btn>
        </Box>
      ) : mode === 'close' ? (
        <Box>
          <Input value={text} onChange={setText} placeholder="اتعمل إيه عشان تتحل؟" />
          <div className="flex items-center gap-2 text-sm font-black">
            العميل راضي؟
            <Btn on={happy === true} onClick={() => setHappy(true)}>
              أيوه
            </Btn>
            <Btn on={happy === false} onClick={() => setHappy(false)}>
              لسه
            </Btn>
          </div>
          <Btn
            on
            disabled={!text.trim() || happy === null}
            onClick={async () => {
              if (!(await act.closeComplaint(c.id, text.trim(), happy === true))) go('');
            }}
          >
            {happy === false ? 'سجّلي وسيبيها مفتوحة' : 'اقفلي الشكوى'}
          </Btn>
        </Box>
      ) : null}
    </Card>
  );
}

function Complaints({ s, act }: P) {
  const [adding, setAdding] = useState(false);
  const [code, setCode] = useState('');
  const [kind, setKind] = useState('شكر');
  const [body, setBody] = useState('');
  const [error, setError] = useState('');
  const open = s.complaints.filter((c) => !c.closed).sort((a, b) => b.ageHours - a.ageHours);
  return (
    <div className="space-y-3">
      <Title side="ردّي في ٢٤ ساعة، والحل في ٣ أيام">شكاوى مفتوحة ({n(open.length)})</Title>
      {open.length ? (
        <ul className="space-y-3">
          {open.map((c) => (
            <ComplaintCard key={c.id} c={c} act={act} />
          ))}
        </ul>
      ) : (
        <Empty>مفيش شكاوى مفتوحة ✓</Empty>
      )}
      <Title side={`${n(s.opinionsDone)} من ${n(s.opinionsTarget)} في الشهر`}>آراء العملاء</Title>
      <Bar
        share={s.opinionsDone / s.opinionsTarget}
        pace={s.elapsed ? s.opinionsDone / (s.opinionsTarget * s.elapsed) : 1}
      />
      <Box>
        <p className="text-sm font-bold">
          كل يوم شغل: رأي عميل واحد على الأقل. خديه من مكالمة VIP أو من رد على طلب.
        </p>
        <p className="text-sm font-bold">
          اسألي: «إيه أكتر حاجة عجبت حضرتك عندنا؟ وإيه الحاجة اللي نفسك تتحسن؟»
        </p>
        <p className="text-xs font-bold text-[var(--dawaa-theme-muted)]">
          اكتبي كلامه زي ما قاله. شكر أو اقتراح بيتحسب رأي، والشكوى بتنزل فوق عشان تتحل.
        </p>
      </Box>
      {adding ? (
        <Box>
          <Input value={code} onChange={setCode} placeholder="كود العميل" />
          <Chips
            value={kind}
            onChange={setKind}
            items={[
              ['شكر', 'شكر'],
              ['اقتراح', 'اقتراح'],
              ['شكوى', 'شكوى'],
            ]}
          />
          <Input value={body} onChange={setBody} placeholder="قال إيه بالظبط؟" />
          {error ? (
            <p className="text-xs font-bold text-[var(--dawaa-status-danger-text)]">{error}</p>
          ) : null}
          <div className="flex gap-2">
            <Btn
              on
              disabled={!code.trim() || !body.trim()}
              onClick={async () => {
                const e = await act.addOpinion(code.trim(), kind, body.trim());
                if (e) return setError(e);
                setAdding(false);
                setCode('');
                setBody('');
                setError('');
              }}
            >
              سجّلي
            </Btn>
            <Btn onClick={() => setAdding(false)}>رجوع</Btn>
          </div>
        </Box>
      ) : (
        <Btn on onClick={() => setAdding(true)}>
          + سجّلي رأي عميل
        </Btn>
      )}
      <OpinionsArchive s={s} />
    </div>
  );
}

function OpinionsArchive({ s }: { s: LeadState }) {
  const [kind, setKind] = useState('');
  const [q, setQ] = useState('');
  const [shown, setShown] = useState(5);
  const rows = s.opinions.filter(
    (o) =>
      (!kind || o.kind === kind) &&
      (!q.trim() || `${o.name} ${o.code ?? ''} ${o.body}`.includes(q.trim()))
  );
  const count = (k: string) => n(s.opinions.filter((o) => o.kind === k).length);
  return (
    <>
      <Title side="كل كلام العملاء محفوظ هنا">سجل الآراء ({n(s.opinions.length)})</Title>
      <Chips
        value={kind}
        onChange={setKind}
        items={[
          ['', 'الكل'],
          ['شكر', `شكر ${count('شكر')}`],
          ['اقتراح', `اقتراحات ${count('اقتراح')}`],
          ['شكوى', `شكاوى ${count('شكوى')}`],
        ]}
      />
      <Input value={q} onChange={setQ} placeholder="دوّري باسم العميل أو كلمة" />
      {rows.length ? (
        <ul className="space-y-2">
          {rows.slice(0, shown).map((o) => (
            <Card key={o.id}>
              <Head
                title={o.name}
                meta={[o.branch && short(o.branch), o.code && `كود ${o.code}`, o.day]
                  .filter(Boolean)
                  .join(' · ')}
                tag={
                  <Tag
                    tone={o.kind === 'شكوى' ? 'danger' : o.kind === 'شكر' ? 'success' : 'warning'}
                  >
                    {o.kind}
                  </Tag>
                }
              />
              <p className="whitespace-pre-line text-sm font-bold">{o.body}</p>
              {o.result ? (
                <p className="text-xs font-bold text-[var(--dawaa-theme-muted)]">
                  النتيجة: {o.result}
                </p>
              ) : null}
            </Card>
          ))}
        </ul>
      ) : (
        <p className="text-sm font-bold text-[var(--dawaa-theme-muted)]">مفيش آراء هنا لسه.</p>
      )}
      {rows.length > shown ? (
        <Btn onClick={() => setShown(shown + 20)}>عرض كمان ({n(rows.length - shown)})</Btn>
      ) : null}
    </>
  );
}

const ANSWERS = ['توفّر واتبلّغ', 'مش متوفر واتبلّغ', 'رشّحت بديل', 'الطلب اتلغى'];
const CANCELS = ['العميل لغاه', 'اشتراه من برّه', 'متسجل مرتين', 'الرقم غلط'];
function RequestCard({ r, act }: { r: LeadRequest; act: LeadActions }) {
  const [answer, setAnswer] = useState('');
  const [note, setNote] = useState('');
  const remaining = 72 - r.ageHours;
  const [reason, setReason] = useState('');
  const cancel = answer === 'الطلب اتلغى';
  const needs = answer === 'رشّحت بديل';
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  return (
    <Card>
      <Head
        title={r.name}
        meta={`${short(r.branch)} ${r.code ? ` · كود ${r.code}` : ''} · سجّله ${r.doctor} ${age(r.ageHours)}`}
        tag={
          r.old ? (
            <Tag tone="warning">قديم · مش محسوب عليكي</Tag>
          ) : remaining <= 0 ? (
            <Tag tone="danger">اتحسب متأخر</Tag>
          ) : (
            <Tag tone={remaining <= 24 ? 'danger' : 'warning'}>{left(remaining)}</Tag>
          )
        }
      />
      <p className="text-sm font-black">طلب: {r.items}</p>
      <p className="text-xs font-bold text-[var(--dawaa-theme-muted)]">
        {r.team ? `الفريق: ${r.team}` : 'الفريق لسه ماتواصلش'}
      </p>
      {!r.answer ? <Contact phone={r.phone} act={act} /> : null}
      {!r.answer && !r.code ? (
        <Box>
          <div className="text-xs font-black">
            الطلب من غير كود، فالبرنامج مش هيعرف لو العميل اشترى. اربطيه:
          </div>
          <div className="flex gap-2">
            <Input value={code} onChange={setCode} placeholder="كود العميل" />
            <Btn
              on
              disabled={!code.trim()}
              onClick={async () => setError((await act.linkRequest(r.id, code.trim())) ?? '')}
            >
              اربطي
            </Btn>
          </div>
          {error ? (
            <p className="text-xs font-bold text-[var(--dawaa-status-danger-text)]">{error}</p>
          ) : null}
        </Box>
      ) : null}
      {r.answer ? (
        <Tag tone="success">
          {r.answer}
          {r.note ? `: ${r.note}` : ''}
        </Tag>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {ANSWERS.map((a) => (
              <Btn
                key={a}
                on={answer === a}
                onClick={() => {
                  setAnswer(answer === a ? '' : a);
                  setReason('');
                }}
              >
                {a}
              </Btn>
            ))}
            <Btn disabled={r.reminded} onClick={() => act.remindRequest(r.id)}>
              {r.reminded ? 'فكّرتي الفريق ✓' : 'فكّري الفريق'}
            </Btn>
          </div>
          {answer ? (
            <Box>
              {cancel ? (
                <>
                  <div className="text-xs font-black">اتلغى ليه؟</div>
                  <Chips
                    value={reason}
                    onChange={setReason}
                    items={CANCELS.map((x): [string, string] => [x, x])}
                  />
                </>
              ) : null}
              <Input
                value={note}
                onChange={setNote}
                placeholder={needs ? 'رشّحتي إيه؟' : 'ملاحظة (لو فيه)'}
              />
              <Btn
                on
                disabled={(needs && !note.trim()) || (cancel && !reason)}
                onClick={() =>
                  act.answerRequest(r.id, answer, [reason, note.trim()].filter(Boolean).join(' · '))
                }
              >
                {cancel && !reason ? 'اختاري السبب الأول' : 'سجّلي الرد'}
              </Btn>
            </Box>
          ) : null}
        </>
      )}
    </Card>
  );
}

function Requests({ s, act }: P) {
  const [tab, setTab] = useState<'open' | 'soon' | 'late' | 'done'>('open');
  const open = s.requests.filter((r) => !r.answer);
  const groups = {
    open,
    soon: open.filter((r) => r.ageHours >= 48 && r.ageHours < 72),
    late: open.filter((r) => r.ageHours >= 72),
    done: s.requests.filter((r) => r.answer),
  };
  const part = s.tasks.find((t) => t.key === 'requests')?.parts[0];
  const rows = groups[tab].slice().sort((a, b) => b.ageHours - a.ageHours);
  return (
    <div className="space-y-3">
      <Chips<keyof typeof groups>
        value={tab}
        onChange={setTab}
        items={[
          ['open', `مستنيين ${n(groups.open.length)}`],
          ['soon', `قربوا يتأخروا ${n(groups.soon.length)}`],
          ['late', `اتأخروا ${n(groups.late.length)}`],
          ['done', `خلصوا ${n(groups.done.length)}`],
        ]}
      />
      {part?.kind === 'rate' ? (
        <div className="text-sm font-black">
          اترد في ٣ أيام: {part.of ? `${n((part.done / part.of) * 100)}٪` : 'لسه هيتحسب'} · المطلوب{' '}
          {n(part.target)}٪
        </div>
      ) : null}
      {rows.length ? (
        <ul className="space-y-3">
          {rows.map((r) => (
            <RequestCard key={r.id} r={r} act={act} />
          ))}
        </ul>
      ) : (
        <Empty>مفيش طلبات هنا ✓</Empty>
      )}
      <p className="text-xs font-bold text-[var(--dawaa-theme-muted)]">
        لو العميل اشترى الصنف، الطلب بيتقفل لوحده.
      </p>
      {s.looseRequests.length ? (
        <details className="dawaa-card p-3">
          <summary className="cursor-pointer text-sm font-black">
            رسايل من غير عميل ({n(s.looseRequests.length)}) · مش محسوبة عليكي
          </summary>
          <ul className="mt-2 space-y-2">
            {s.looseRequests.map((r) => (
              <li key={r.id} className="whitespace-pre-line text-sm font-bold">
                {short(r.branch)}: {r.body}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}

const OUTCOMES = ['تمام', 'هيشتري', 'عايز صنف', 'عنده مشكلة'];
const NEXT: Array<[string, string]> = [
  ['', 'من غير ميعاد'],
  ['بكرة', 'بكرة'],
  ['بعد ٣ أيام', '٣ أيام'],
  ['بعد أسبوع', 'أسبوع'],
  ['بعد أسبوعين', 'أسبوعين'],
];
function VipForm({ v, act, onDone }: { v: Vip; act: LeadActions; onDone: () => void }) {
  const [reach, setReach] = useState<'answered' | 'whatsapp' | 'no_answer' | ''>('');
  const [outcome, setOutcome] = useState('');
  const [note, setNote] = useState('');
  const [next, setNext] = useState('');
  const needs = outcome === 'عايز صنف' || outcome === 'عنده مشكلة';
  const ready = !!reach && (reach !== 'answered' || !!outcome) && (!needs || !!note.trim());
  return (
    <Box>
      <div className="flex flex-wrap gap-2">
        <Btn on={reach === 'answered'} onClick={() => setReach('answered')}>
          {v.state === 'waiting' ? 'جه رد' : 'اتكلمنا'}
        </Btn>
        <Btn on={reach === 'whatsapp'} onClick={() => setReach('whatsapp')}>
          واتساب اتبعت
        </Btn>
        <Btn on={reach === 'no_answer'} onClick={() => setReach('no_answer')}>
          مفيش رد
        </Btn>
      </div>
      {reach === 'answered' ? (
        <div className="flex flex-wrap gap-2">
          {OUTCOMES.map((o) => (
            <Btn key={o} on={outcome === o} onClick={() => setOutcome(o)}>
              {o}
            </Btn>
          ))}
        </div>
      ) : null}
      {reach ? (
        <Input
          value={note}
          onChange={setNote}
          placeholder={
            outcome === 'عايز صنف'
              ? 'عايز إيه؟'
              : outcome === 'عنده مشكلة'
                ? 'المشكلة إيه؟'
                : 'ملاحظة (لو فيه)'
          }
        />
      ) : null}
      {reach === 'no_answer' ? (
        <p className="text-xs font-bold text-[var(--dawaa-theme-muted)]">
          مش هتتحسب ضمن اللي اتكلموا، والعميل هيطلعلك تاني بكرة.
        </p>
      ) : reach ? (
        <div className="space-y-1">
          <div className="text-xs font-black">متابعة تانية:</div>
          <Chips value={next} onChange={setNext} items={NEXT} />
        </div>
      ) : null}
      {outcome === 'عنده مشكلة' ? (
        <p className="text-xs font-bold text-[var(--dawaa-theme-muted)]">
          هتنزل لوحدها في الشكاوى.
        </p>
      ) : outcome === 'عايز صنف' ? (
        <p className="text-xs font-bold text-[var(--dawaa-theme-muted)]">
          هتنزل لوحدها في الطلبات.
        </p>
      ) : null}
      <Btn
        on
        disabled={!ready}
        onClick={async () => {
          if (reach) {
            const e = await act.logVip(
              v.id,
              reach,
              reach === 'answered' ? outcome : '',
              note.trim(),
              reach === 'no_answer' ? 'بكرة' : next || null
            );
            if (!e) onDone();
          }
        }}
      >
        سجّلي
      </Btn>
    </Box>
  );
}

const V_TAG: Record<VipState, 'danger' | 'warning' | 'success'> = {
  todo: 'danger',
  retry: 'warning',
  waiting: 'warning',
  answered: 'success',
  bought: 'success',
};
function VipCard({
  v,
  act,
  complaint,
  onOpen,
}: {
  v: Vip;
  act: LeadActions;
  complaint?: string;
  onOpen: () => void;
}) {
  const [open, setOpen] = useState(false);
  const label =
    v.state === 'todo'
      ? v.tag
      : v.state === 'retry'
        ? 'هنجرّب تاني'
        : v.state === 'waiting'
          ? 'مستنيين رد'
          : v.state === 'answered'
            ? 'ردّ'
            : 'اشترى';
  return (
    <Card>
      <Head
        title={v.name}
        meta={`${short(v.branch)} · كود ${v.code} · صرف السنة ${n(v.spendYear)} ج`}
        tag={<Tag tone={V_TAG[v.state]}>{label}</Tag>}
        onOpen={onOpen}
      />
      {complaint ? (
        <p className="text-xs font-black text-[var(--dawaa-status-danger-text)]">
          عنده شكوى مفتوحة: {complaint}
        </p>
      ) : null}
      <p className="text-sm font-bold">{v.why}</p>
      {v.state === 'todo' ? (
        <p className="text-xs font-bold text-[var(--dawaa-theme-muted)]">فكرة للكلام: {v.say}</p>
      ) : v.history[0] ? (
        <p className="text-xs font-bold text-[var(--dawaa-theme-muted)]">
          {v.history[0].when}: {v.history[0].text}
        </p>
      ) : null}
      {v.next ? <p className="text-xs font-black">هيطلعلك تاني {v.next}</p> : null}
      <div className="flex flex-wrap gap-2">
        <Btn on={open} onClick={() => setOpen(!open)}>
          {v.state === 'waiting' ? 'جه رد؟ سجّلي' : 'سجّلي'}
        </Btn>
        <Btn onClick={onOpen}>الملف</Btn>
      </div>
      {open ? <VipForm v={v} act={act} onDone={() => setOpen(false)} /> : null}
    </Card>
  );
}

function VipFile({ v, act, onClose }: { v: Vip; act: LeadActions; onClose: () => void }) {
  const change = v.spendPrev ? Math.round(((v.spendMonth - v.spendPrev) / v.spendPrev) * 100) : 0;
  const facts = [
    ['آخر شرا', `من ${daysAr(v.lastDays)}`],
    ['بييجي كل', v.every ? daysAr(v.every) : 'مش معروف'],
    ['آخر ٣٠ يوم', `${n(v.spendMonth)} ج`],
    ['متوسط الشهر قبلهم', `${n(v.spendPrev)} ج`],
  ];
  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/60"
      role="dialog"
      aria-modal="true"
      aria-label={v.name}
      onClick={onClose}
    >
      <aside
        className="h-full w-full max-w-md space-y-3 overflow-y-auto bg-[var(--dawaa-theme-surface-raised)] p-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2">
          <Head title={v.name} meta={`كود ${v.code} · ${short(v.branch)} · ${v.phone}`} />
          <button type="button" className="btn-secondary p-2" onClick={onClose} aria-label="اقفلي">
            <X size={16} />
          </button>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {facts.map(([k, val]) => (
            <Box key={k}>
              <div className="text-xs font-bold text-[var(--dawaa-theme-muted)]">{k}</div>
              <div className="text-base font-black">{val}</div>
            </Box>
          ))}
        </div>
        <Tag tone={change < 0 ? 'danger' : 'success'}>
          {change < 0 ? `قلّ ${n(-change)}٪` : `زاد ${n(change)}٪`} عن المتوسط
        </Tag>
        <Box>
          <div className="text-sm font-black">{v.say ? 'سبب المكالمة' : 'وصلتوا لإيه'}</div>
          <p className="text-sm font-bold">{v.why}</p>
          {v.say ? <p className="text-sm font-bold">فكرة للكلام: {v.say}</p> : null}
        </Box>
        <Contact phone={v.phone} act={act} />
        <VipForm v={v} act={act} onDone={onClose} />
        {v.items.length ? (
          <>
            <Title>بيشتري إيه</Title>
            <p className="text-sm font-bold">{v.items.join('، ')}</p>
          </>
        ) : null}
        <Title>المتابعات ({n(v.history.length)})</Title>
        {v.history.length ? (
          v.history.map((h, i) => (
            <p key={i} className="text-sm font-bold">
              {h.when}: {h.text}
            </p>
          ))
        ) : (
          <p className="text-sm font-bold">لسه مفيش متابعات.</p>
        )}
      </aside>
    </div>
  );
}

const MOVES: Array<[VipMove, string, string]> = [
  ['more', 'زادوا', 'اشتروا أكتر من متوسط شهرهم بـ ٣٠٪ أو أكتر'],
  ['less', 'قلّوا', 'اشتروا أقل من متوسط شهرهم بـ ٣٠ لـ ٦٠٪'],
  ['fell', 'اتراجعوا', 'نزلوا أكتر من ٦٠٪ عن متوسط شهرهم'],
  ['gone', 'اختفوا', 'عدّى ضعف ميعادهم من غير شرا، و٤٥ يوم على الأقل'],
];
function VipMoves({ s, act }: P) {
  const [move, setMove] = useState<VipMove>('fell');
  const [branch, setBranch] = useState('');
  const [file, setFile] = useState<string | null>(null);
  const [shown, setShown] = useState(PAGE);
  const rows = s.moves.filter((v) => v.move === move && (!branch || v.branch === branch));
  const current = s.moves.find((v) => v.id === file);
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-4 gap-2">
        {MOVES.map(([k, label]) => (
          <button
            key={k}
            type="button"
            aria-pressed={move === k}
            className={`${move === k ? 'btn-primary' : 'btn-secondary'} !block rounded-xl !px-1 py-2 text-center`}
            onClick={() => {
              setMove(k);
              setShown(PAGE);
            }}
          >
            <span className="block text-lg font-black">{n(s.moveCounts[k])}</span>
            <span className="block text-xs font-black">{label}</span>
          </button>
        ))}
      </div>
      <p className="text-xs font-bold text-[var(--dawaa-theme-muted)]">
        {MOVES.find(([k]) => k === move)?.[2]}. المقارنة: آخر ٣٠ يوم قصاد متوسط شهره قبلهم.
        {s.moveCounts[move] > 40 ? ' ظاهر أهم ٤٠ عميل.' : ''}
      </p>
      <Chips value={branch} onChange={setBranch} items={BRANCHES} />
      {rows.length ? (
        <ul className="space-y-3">
          {rows.slice(0, shown).map((v) => {
            const change = v.spendPrev ? ((v.spendMonth - v.spendPrev) / v.spendPrev) * 100 : 0;
            return (
              <Card key={v.id}>
                <Head
                  title={v.name}
                  meta={`${short(v.branch)} · كود ${v.code} · آخر شرا من ${daysAr(v.lastDays)}`}
                  tag={
                    <Tag tone={move === 'more' ? 'success' : 'danger'}>
                      {change >= 0 ? 'زاد' : 'قلّ'} {n(Math.abs(change))}٪
                    </Tag>
                  }
                  onOpen={() => setFile(v.id)}
                />
                <div className="grid grid-cols-3 gap-2 text-center">
                  {[
                    ['آخر ٣٠ يوم', v.spendMonth],
                    ['متوسط شهره', v.spendPrev],
                    ['صرف السنة', v.spendYear],
                  ].map(([k, x]) => (
                    <div key={k as string}>
                      <div className="text-xs font-bold text-[var(--dawaa-theme-muted)]">{k}</div>
                      <div className="text-sm font-black">{n(x as number)} ج</div>
                    </div>
                  ))}
                </div>
                {v.history[0] ? (
                  <p className="text-xs font-bold text-[var(--dawaa-theme-muted)]">
                    آخر متابعة {v.history[0].when}: {v.history[0].text}
                  </p>
                ) : (
                  <p className="text-xs font-bold text-[var(--dawaa-theme-muted)]">
                    فكرة للكلام: {v.say}
                  </p>
                )}
                <Btn on onClick={() => setFile(v.id)}>
                  افتحي الملف وكلّميه
                </Btn>
              </Card>
            );
          })}
        </ul>
      ) : (
        <Empty>مفيش حد هنا ✓</Empty>
      )}
      {rows.length > shown ? (
        <Btn onClick={() => setShown(shown + PAGE)}>عرض كمان ({n(rows.length - shown)})</Btn>
      ) : null}
      {current ? <VipFile v={current} act={act} onClose={() => setFile(null)} /> : null}
    </div>
  );
}

function FreshList({ s, act }: P) {
  const [tab, setTab] = useState('todo');
  const [file, setFile] = useState<string | null>(null);
  const groupOf = (v: Vip) =>
    v.state === 'bought' ? 'bought' : v.state === 'todo' || v.state === 'retry' ? 'todo' : 'called';
  const rows = s.fresh.filter((v) => groupOf(v) === tab);
  const count = (k: string) => n(s.fresh.filter((v) => groupOf(v) === k).length);
  const current = s.fresh.find((v) => v.id === file);
  const c = s.freshCounts;
  return (
    <div className="space-y-3">
      <Box>
        <p className="text-sm font-black">
          كلّمتي النهارده {n(s.todayDone.fresh)} من {n(s.daily.fresh)}.{' '}
          {c.due
            ? `اشتروا تاني خلال ٣٠ يوم: ${n(c.back)} من ${n(c.due)} (${n((c.back / c.due) * 100)}٪)، والمطلوب ٣٠٪.`
            : 'المطلوب ٣٠٪ منهم يشتروا تاني خلال ٣٠ يوم.'}
        </p>
        <p className="text-xs font-bold text-[var(--dawaa-theme-muted)]">
          دول أول فاتورة ليهم ٤٠٠ جنيه أو أكتر، وعدّى أسبوع ومااشتروش تاني. الأكبر الأول.
        </p>
      </Box>
      <Chips
        value={tab}
        onChange={setTab}
        items={[
          ['todo', `لسه ${count('todo')}`],
          ['called', `كلّمتيهم ${count('called')}`],
          ['bought', `اشتروا تاني ${count('bought')}`],
        ]}
      />
      {rows.length ? (
        <ul className="space-y-3">
          {rows.map((v) => (
            <Card key={v.id}>
              <Head
                title={v.name}
                meta={`${short(v.branch)} · كود ${v.code} · من ${daysAr(v.days)}`}
                tag={<Tag tone="success">{n(v.firstNet)} ج</Tag>}
                onOpen={() => setFile(v.id)}
              />
              <p className="text-sm font-bold">{v.why}</p>
              {v.history[0] ? (
                <p className="text-xs font-bold text-[var(--dawaa-theme-muted)]">
                  آخر متابعة {v.history[0].when}: {v.history[0].text}
                </p>
              ) : null}
              <Btn on onClick={() => setFile(v.id)}>
                افتحي الملف وكلّميه
              </Btn>
            </Card>
          ))}
        </ul>
      ) : (
        <Empty>مفيش حد هنا ✓</Empty>
      )}
      {current ? <VipFile v={current} act={act} onClose={() => setFile(null)} /> : null}
    </div>
  );
}

const BRANCHES: Array<[string, string]> = [
  ['', 'الفرعين'],
  ['فرع شكري', 'شكري'],
  ['فرع الشامي', 'الشامي'],
];
const PAGE = 10;
function VipList({ s, act, search }: P & { search?: boolean }) {
  const [tab, setTab] = useState<VipState>('todo');
  const [q, setQ] = useState('');
  const [file, setFile] = useState<string | null>(null);
  const [branch, setBranch] = useState('');
  const [shown, setShown] = useState(PAGE);
  const needle = q.trim();
  const complaints = new Map(
    s.complaints.filter((c) => !c.closed && c.code).map((c) => [c.code as string, c.body])
  );
  const rows = sortVips(
    search
      ? [
          ...s.vips,
          ...[...s.fresh, ...s.moves].filter((m) => !s.vips.some((v) => v.code === m.code)),
        ].filter((v) => needle.length > 1 && `${v.name} ${v.code} ${v.phone}`.includes(needle))
      : s.vips.filter((v) => v.state === tab && (!branch || v.branch === branch)),
    new Set(complaints.keys())
  );
  const count = (k: VipState) => n(s.vips.filter((v) => v.state === k).length);
  const current = [...s.vips, ...s.fresh, ...s.moves].find((v) => v.id === file);
  const parts = s.tasks.find((t) => t.key === 'vip')?.parts ?? [];
  return (
    <div className="space-y-3">
      {search ? (
        <Input value={q} onChange={setQ} placeholder="كود أو اسم أو موبايل" />
      ) : (
        <>
          <Chips<VipState>
            value={tab}
            onChange={setTab}
            items={[
              ['todo', `لسه ${count('todo')}`],
              ['retry', `هنجرّب تاني ${count('retry')}`],
              ['waiting', `مستنيين رد ${count('waiting')}`],
              ['answered', `ردّ ${count('answered')}`],
              ['bought', `اشترى ${count('bought')}`],
            ]}
          />
          <Chips value={branch} onChange={setBranch} items={BRANCHES} />
          <div className="text-sm font-black">
            الشهر ده: {parts.map((p) => `${p.label} ${n(p.done)} من ${n(p.target)}`).join(' · ')}
          </div>
        </>
      )}
      {rows.length ? (
        <ul className="space-y-3">
          {rows.slice(0, shown).map((v) => (
            <VipCard
              key={v.id}
              v={v}
              act={act}
              complaint={complaints.get(v.code)}
              onOpen={() => setFile(v.id)}
            />
          ))}
        </ul>
      ) : search ? (
        <p className="text-sm font-bold text-[var(--dawaa-theme-muted)]">
          {needle.length > 1 ? 'مفيش عميل بالبيانات دي.' : 'اكتبي حرفين على الأقل.'}
        </p>
      ) : (
        <Empty>مفيش حد هنا ✓</Empty>
      )}
      {rows.length > shown ? (
        <Btn onClick={() => setShown(shown + PAGE)}>عرض كمان ({n(rows.length - shown)})</Btn>
      ) : null}
      {current ? <VipFile v={current} act={act} onClose={() => setFile(null)} /> : null}
    </div>
  );
}

export default function CustomersArea({
  s,
  act,
  tab,
  setTab,
}: P & { tab: CustomersTab; setTab: (t: CustomersTab) => void }) {
  const points = s.tasks.find((t) => t.key === 'points');
  const [vip, setVip] = useState<'call' | 'fresh' | 'moves'>('call');
  return (
    <div className="space-y-4">
      <Chips
        value={tab}
        onChange={setTab}
        items={[
          ['complaints', 'الشكاوى والآراء'],
          ['requests', 'الطلبات'],
          ['vip', 'VIP والجداد'],
          ['points', 'النقاط'],
          ['search', 'دوّري على عميل'],
        ]}
      />
      {tab === 'complaints' ? (
        <Complaints s={s} act={act} />
      ) : tab === 'requests' ? (
        <Requests s={s} act={act} />
      ) : tab === 'points' ? (
        <Box>
          <div className="text-base font-black">النقاط</div>
          <p className="text-sm font-bold">
            {points?.paused ?? `${n((points ? scoreTask(points, s.elapsed).share : 0) * 100)}٪`}
          </p>
        </Box>
      ) : tab === 'search' ? (
        <VipList key="search" s={s} act={act} search />
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2">
            <Btn on={vip === 'call'} onClick={() => setVip('call')}>
              عملاء VIP
            </Btn>
            <Btn on={vip === 'fresh'} onClick={() => setVip('fresh')}>
              عملاء جداد
            </Btn>
            <Btn on={vip === 'moves'} onClick={() => setVip('moves')}>
              زاد وقلّ
            </Btn>
          </div>
          {vip === 'call' ? (
            <VipList key="vip" s={s} act={act} />
          ) : vip === 'fresh' ? (
            <FreshList s={s} act={act} />
          ) : (
            <VipMoves s={s} act={act} />
          )}
        </>
      )}
    </div>
  );
}
