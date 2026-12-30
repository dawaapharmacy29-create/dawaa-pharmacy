import { useState } from 'react';
import {
  projected,
  scoreBonus,
  scoreTask,
  type LeadPart,
  type LeadTaskKey,
} from '@/lib/customerServiceTasks/leadPlan';
import CustomersArea, { type CustomersTab } from './CustomersArea';
import ReviewsArea, { type ReviewsTab } from './ReviewsArea';
import TeamArea from './TeamArea';
import type { LeadActions, LeadState } from './model';
import { Bar, Box, Btn, Tag, Title, n } from './ui';

type Area = 'today' | 'customers' | 'team' | 'reviews' | 'account';
const AREAS: Array<[Area, string]> = [
  ['today', 'النهارده'],
  ['customers', 'العملاء'],
  ['team', 'الفريق'],
  ['reviews', 'التقييم'],
  ['account', 'حسابي'],
];

const partText = (p: LeadPart, elapsed: number) =>
  p.kind === 'rate'
    ? `${p.label} ${n(p.of ? (p.done / p.of) * 100 : 100)}٪، والمطلوب ${n(p.target)}٪${p.note ? ` (${p.note})` : ''}`
    : `${p.label} ${n(p.done)}، والمطلوب لحد النهارده ${n(p.target * elapsed)}`;

function Money(p: { total: number; max: number; label: string; early: boolean }) {
  const { total, max, label } = p;
  if (p.early)
    return (
      <div className="dawaa-card p-3 text-center">
        <div className="text-lg font-black">لسه في أول الشهر</div>
        <div className="text-sm font-bold">
          المبلغ المتوقع هيظهر بعد أول أسبوع · لحد {n(max)} جنيه
        </div>
        <div className="text-xs font-bold text-[var(--dawaa-theme-muted)]">{label}</div>
      </div>
    );
  return (
    <div className="dawaa-card p-3 text-center">
      <div className="text-xs font-bold text-[var(--dawaa-theme-muted)]">
        متوقع لو كمّلتي بنفس المعدل
      </div>
      <div>
        <span className="text-3xl font-black">{n(total)}</span>{' '}
        <span className="text-sm font-bold">من {n(max)} جنيه</span>
      </div>
      <div className="text-xs font-bold text-[var(--dawaa-theme-muted)]">{label}</div>
      <div className="text-xs font-black">الرقم بيثبت آخر الشهر</div>
    </div>
  );
}

export default function LeadWorkspace({ s, act }: { s: LeadState; act: LeadActions }) {
  const [area, setArea] = useState<Area>('today');
  const [customers, setCustomers] = useState<CustomersTab>('complaints');
  const [reviews, setReviews] = useState<ReviewsTab>('chats');
  const [open, setOpen] = useState<LeadTaskKey | null>(null);
  const tasks = s.tasks.map((t) => scoreTask(t, s.elapsed));
  const total = tasks.reduce((a, t) => a + t.money, 0);
  const bonuses = s.bonuses.map(scoreBonus);
  const camera = projected(s.camera.done, s.elapsed);
  const chats = projected(s.conversations.done, s.elapsed);
  const stopped = camera < s.camera.floor || chats < s.conversations.floor;
  const extra = stopped ? 0 : bonuses.reduce((a, b) => a + b.money, 0);

  const go = (next: Area) => {
    setArea(next);
    window.scrollTo(0, 0);
  };
  const start = (key: LeadTaskKey) => {
    if (key === 'team') return go('team');
    if (key === 'conversations' || key === 'camera') {
      setReviews(key === 'camera' ? 'camera' : 'chats');
      return go('reviews');
    }
    setCustomers(key);
    go('customers');
  };

  return (
    <div className="space-y-4" dir="rtl">
      <div className="sticky top-0 z-20 -mx-2 rounded-xl border border-[var(--dawaa-theme-border)] bg-[var(--dawaa-theme-surface-raised)] px-1">
        <nav className="flex">
          {AREAS.map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-current={area === key ? 'page' : undefined}
              className="shrink-0 grow whitespace-nowrap border-b-[3px] !px-0.5 py-3 text-[13px] font-black"
              style={{
                fontSize: 13,
                ...(area === key
                  ? {
                      borderColor: 'var(--dawaa-theme-primary)',
                      color: 'var(--dawaa-theme-primary)',
                    }
                  : { borderColor: 'transparent' }),
              }}
              onClick={() => go(key)}
            >
              {label}
            </button>
          ))}
        </nav>
        {s.last ? (
          <div
            role="status"
            className="flex items-center justify-between gap-2 border-t border-[var(--dawaa-theme-border)] px-2 py-2 text-sm font-black text-[var(--dawaa-status-success-text)]"
          >
            <span>✓ {s.last}</span>
            <Btn onClick={act.undo}>تراجع</Btn>
          </div>
        ) : null}
      </div>

      {area === 'today' ? (
        <>
          <Money total={total} max={3000} label={s.periodLabel} early={s.early} />
          <ol
            className="dawaa-card divide-y divide-[var(--dawaa-theme-border)]"
            style={{ padding: 0 }}
          >
            {tasks.map((t, i) => {
              const text = t.paused ?? s.today[t.key];
              const done = !t.paused && !text;
              return (
                <li key={t.key} className="flex items-center gap-3 px-3 py-3">
                  <span className="w-5 shrink-0 text-center text-sm font-black">{n(i + 1)}</span>
                  <div className="min-w-0 flex-1">
                    <div className="text-base font-black">{t.title}</div>
                    <div className="text-xs font-bold text-[var(--dawaa-theme-muted)]">
                      {text || 'شغل النهارده خلص'}
                    </div>
                    {!t.paused ? <Bar share={t.share} /> : null}
                  </div>
                  {t.paused ? (
                    <Tag tone="warning">قريب</Tag>
                  ) : done ? (
                    <Tag tone="success">تمام ✓</Tag>
                  ) : (
                    <Btn on onClick={() => start(t.key)}>
                      ابدئي
                    </Btn>
                  )}
                </li>
              );
            })}
          </ol>
        </>
      ) : area === 'customers' ? (
        <CustomersArea s={s} act={act} tab={customers} setTab={setCustomers} />
      ) : area === 'team' ? (
        <TeamArea s={s} act={act} />
      ) : area === 'reviews' ? (
        <ReviewsArea s={s} act={act} tab={reviews} setTab={setReviews} />
      ) : (
        <>
          <Money
            total={total + extra}
            max={4000}
            label={
              s.early ? s.periodLabel : `مهام ${n(total)} + مكافآت ${n(extra)} · ${s.periodLabel}`
            }
            early={s.early}
          />
          <ul
            className="dawaa-card divide-y divide-[var(--dawaa-theme-border)]"
            style={{ padding: 0 }}
          >
            {tasks.map((t) => (
              <li key={t.key} className="px-3 py-3">
                <button
                  type="button"
                  className="flex w-full items-center justify-between gap-3 text-right"
                  aria-expanded={open === t.key}
                  onClick={() => setOpen(open === t.key ? null : t.key)}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-black">{t.title}</span>
                    <span className="block text-xs font-bold text-[var(--dawaa-theme-muted)]">
                      {t.paused ?? `وصلتي ${n(t.share * 100)}٪ من المطلوب`}
                    </span>
                  </span>
                  {!t.paused ? (
                    <span className="text-left">
                      {s.early ? null : <b className="text-lg">{n(t.money)} </b>}
                      <small>
                        {s.early ? 'لحد' : 'من'} {n(t.amount)}
                      </small>
                    </span>
                  ) : null}
                </button>
                {open === t.key && !t.paused ? (
                  <div className="mt-2">
                    <Box>
                      {t.parts.map((p) => (
                        <p key={p.label} className="text-sm font-bold">
                          {partText(p, s.elapsed)}
                        </p>
                      ))}
                      {t.parts.length > 1 ? (
                        <p className="text-xs font-bold">بناخد متوسط الاتنين.</p>
                      ) : null}
                      <p className="text-xs font-bold">
                        {s.early
                          ? 'المهمة بتتحسب من أول ٧٠٪، والمبلغ بيظهر بعد أول أسبوع.'
                          : t.money
                            ? `${n(t.amount)} × ${n(t.share * 100)}٪ = ${n(t.money)} جنيه`
                            : 'أقل من ٧٠٪، فالمهمة دي صفر لحد دلوقتي.'}
                      </p>
                      <Btn on onClick={() => start(t.key)}>
                        كمّلي شغلها
                      </Btn>
                    </Box>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
          <Title side="لحد ١٬٠٠٠ جنيه · بتثبت آخر الشهر">المكافآت المتوقعة</Title>
          {stopped && !s.early ? (
            <Box>
              <Tag tone="danger">المكافآت واقفة</Tag>
              <p className="text-sm font-bold">
                بالمعدل ده آخر الشهر: محادثات {n(chats)} من {n(s.conversations.floor)} على الأقل،
                وكاميرا {n(camera)} من {n(s.camera.floor)} على الأقل.
              </p>
            </Box>
          ) : null}
          <ul
            className="dawaa-card divide-y divide-[var(--dawaa-theme-border)]"
            style={{ padding: 0 }}
          >
            {bonuses.map((b) => (
              <li key={b.key} className="flex items-center justify-between gap-3 px-3 py-3">
                <div>
                  <div className="text-sm font-black">
                    {b.title}: {n(b.value)}٪
                  </div>
                  <div className="text-xs font-bold text-[var(--dawaa-theme-muted)]">
                    {b.next
                      ? `توصلي ${n(b.next.at)}٪ تاخدي ${n(b.next.money)}`
                      : 'وصلتي لأعلى مكافأة'}
                  </div>
                </div>
                {s.early ? null : <b className="text-lg">{n(stopped ? 0 : b.money)}</b>}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
