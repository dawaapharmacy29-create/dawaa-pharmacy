import { useState } from 'react';
import {
  countAr,
  projected,
  scoreBonus,
  scoreTask,
  taskBalance,
  type LeadPart,
  type LeadTaskKey,
} from '@/lib/customerServiceTasks/leadPlan';
import CustomersArea, { type CustomersTab } from './CustomersArea';
import ReviewsArea, { type ReviewsTab } from './ReviewsArea';
import TeamArea from './TeamArea';
import type { LeadActions, LeadState } from './model';
import { missing } from './draft';
import { Bar, Box, Btn, Tag, Title, n, n1, short } from './ui';

type Area = 'today' | 'customers' | 'team' | 'reviews' | 'account';
const AREAS: Array<[Area, string]> = [
  ['today', 'النهارده'],
  ['customers', 'العملاء'],
  ['team', 'الفريق'],
  ['reviews', 'التقييم'],
  ['account', 'حسابي'],
];

const KPI: Record<LeadTaskKey, { how: string; when: string }> = {
  complaints: { how: 'ردّي في ٢٤ ساعة وحلّي في ٣ أيام، ورأي عميل واحد كل يوم شغل', when: 'كل يوم' },
  requests: { how: 'اتردّ على الطلب في ٣ أيام: توفّر، بديل، أو اعتذار', when: 'كل يوم' },
  conversations: { how: 'اقري المحادثة وقيّمي ٥ بنود واكتبي ملاحظة للدكتور', when: '٥ كل يوم' },
  vip: {
    how: 'كلّمي ٥ VIP و٢ جداد كل يوم. الفلوس على اللي يردّ، والـVIP اللي كان بعيد ورجع اشترى خلال ١٤ يوم، والجديد اللي اشترى تاني خلال ٣٠ يوم',
    when: '٧ كل يوم',
  },
  camera: { how: 'راجعي البيعة على الكاميرا قبل ما يومها يفوت', when: '٥ كل يوم' },
  team: { how: 'الفريق يخلّص ٨٥٪ من شيته، ورسايل الجروب تتوجّه في يومين', when: 'كل يوم' },
  points: { how: '', when: '' },
};
/** ترتيب ليلة الشغل: الأول اللي الفريق ساب، وبعده العميل اللي مستني، وبعده الشغل الثابت. */
const ORDER: LeadTaskKey[] = ['team', 'complaints', 'requests', 'conversations', 'vip', 'camera'];

const partText = (p: LeadPart) =>
  p.kind === 'rate'
    ? `${p.label}: ${p.of ? `${n((p.done / p.of) * 100)}٪` : 'لسه مفيش'}، والمطلوب ${n(p.target)}٪${p.note ? ` (${p.note})` : ''}`
    : `${p.label}: ${n(p.done)} من ${n(p.target)} في الشهر`;

function Balance(p: {
  earned: number;
  held: string[];
  today: number;
  expected: number | null;
  period: string;
  onOpen?: () => void;
}) {
  const share = Math.min(100, (p.earned / 3000) * 100);
  return (
    <section
      className="space-y-3 rounded-2xl p-4"
      style={{
        background: 'var(--dawaa-theme-primary)',
        color: 'var(--dawaa-theme-primary-text)',
      }}
      aria-label="رصيدك"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-sm font-black">رصيدك لحد دلوقتي</div>
          <div>
            <span className="text-4xl font-black">{n(p.earned)}</span>{' '}
            <span className="text-sm font-bold">من {n(3000)} جنيه</span>
          </div>
        </div>
        <div className="text-left text-sm font-black">
          <div>شغل النهارده</div>
          <div className="text-xl">+{n(p.today)} ج</div>
        </div>
      </div>
      <div className="h-2 overflow-hidden rounded-full" style={{ background: 'rgba(0,0,0,.18)' }}>
        <div
          className="h-full rounded-full"
          style={{ width: `${share}%`, background: 'currentColor' }}
        />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
        <span>
          {p.period}
          {p.expected !== null ? `، وبالمعدل ده آخر الشهر ${n(p.expected)} ج` : ''}
        </span>
        {p.onOpen ? (
          <button
            type="button"
            className="font-black underline underline-offset-4"
            onClick={p.onOpen}
          >
            اتحسب إزاي؟
          </button>
        ) : null}
      </div>
      {p.held.length ? (
        <p className="rounded-xl p-2 text-xs font-black" style={{ background: 'rgba(0,0,0,.12)' }}>
          تحت ٧٠٪ دلوقتي: {p.held.join('، ')}. لو فضلت كده لآخر الشهر، مبلغها مش هيتصرف.
        </p>
      ) : null}
    </section>
  );
}

export default function LeadWorkspace({ s, act }: { s: LeadState; act: LeadActions }) {
  const [area, setArea] = useState<Area>('today');
  const [customers, setCustomers] = useState<CustomersTab>('complaints');
  const [reviews, setReviews] = useState<ReviewsTab>('chats');
  const [open, setOpen] = useState<LeadTaskKey | null>(null);
  const tasks = s.tasks.map((t) => scoreTask(t, s.elapsed));
  const byKey = new Map(tasks.map((t) => [t.key, t]));
  const balance = new Map(s.tasks.map((t) => [t.key, taskBalance(t, s.elapsed)]));
  const earned = [...balance.values()].reduce((a, b) => a + b.earned, 0);
  // المهمة اللي ماعدّاش عليها يوم شغل كامل ماتتقالش إنها متأخرة
  const held =
    s.elapsed > 0
      ? tasks.filter((t) => balance.get(t.key)?.held && !t.paused).map((t) => t.title)
      : [];
  const total = tasks.reduce((a, t) => a + t.money, 0);
  /** قيمة الوحدة من كل عدد: مبلغ جزءه ÷ المطلوب في الشهر. */
  const unit = (key: LeadTaskKey, i: number) => {
    const t = byKey.get(key);
    const p = t?.parts[i];
    return t && p?.kind === 'count' && p.target ? t.amount / t.parts.length / p.target : 0;
  };
  const d = s.todayDone;
  const todayMoney =
    d.chats * unit('conversations', 0) +
    d.replied * unit('vip', 0) +
    d.won * unit('vip', 1) +
    d.opinions * unit('complaints', 1) +
    d.camera * unit('camera', 0);
  const urgent = s.complaints.filter((c) => !c.closed && !c.reply && !c.old).length;
  const goalText: Record<LeadTaskKey, string> = {
    team: 'ملفات الجروبات والشيت، ورسايل الجروب',
    complaints: `كل رأي بـ ${n1(unit('complaints', 1))} ج`,
    requests: 'اتردّ على ٦٠٪ على الأقل في ٣ أيام',
    conversations: `كل محادثة بـ ${n1(unit('conversations', 0))} ج`,
    vip: `اللي يردّ بـ ${n1(unit('vip', 0))} ج، والـVIP اللي يرجع يشتري بـ ${n1(unit('vip', 1))} ج`,
    camera: `كل بيعة بـ ${n1(unit('camera', 0))} ج`,
    points: '',
  };
  const steps = ORDER.map((k) => byKey.get(k)!).filter(Boolean);
  const lastDay = s.cameraSales.filter((c) => c.score === null && c.lastDay).length;
  const finished = steps.filter((t) => !s.today[t.key]).length;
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
          <Balance
            earned={earned}
            held={held}
            today={todayMoney}
            expected={s.early ? null : total}
            period={s.periodLabel}
            onOpen={() => go('account')}
          />
          {s.branchDay ? (
            <section className="dawaa-card space-y-2" style={{ padding: 16 }}>
              <div className="text-base font-black">النهارده يوم الفرع</div>
              <p className="text-sm font-bold">
                مفيش مهام مطلوبة على الصفحة، والنهارده مش محسوب في المطلوب منك.
              </p>
              {urgent ? (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-black text-[var(--dawaa-status-danger-text)]">
                    بس فيه {urgent === 1 ? 'شكوى مستنية' : `${n(urgent)} شكاوى مستنية`} رد
                  </span>
                  <Btn on onClick={() => start('complaints')}>
                    ردّي عليها
                  </Btn>
                </div>
              ) : null}
            </section>
          ) : (
            <>
              <Title
                side={
                  finished
                    ? `خلصتي ${n(finished)} من ${n(steps.length)}`
                    : `${n(steps.length)} خطوات`
                }
              >
                خطوات الليلة بالترتيب
              </Title>
              {lastDay ? (
                <div
                  className="flex items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-sm font-black"
                  style={{
                    background: 'var(--dawaa-status-danger-bg)',
                    color: 'var(--dawaa-status-danger-text)',
                  }}
                >
                  <span>
                    ابدئي بالكاميرا: {countAr(lastDay, ['بيعة واحدة', 'بيعتين', 'بيعات', 'بيعة'])}{' '}
                    النهارده آخر يوم
                    {lastDay === 1 ? ' ليها' : ' ليهم'}
                  </span>
                  <Btn on onClick={() => start('camera')}>
                    افتحي
                  </Btn>
                </div>
              ) : null}
              <ol className="space-y-2">
                {steps.map((t, i) => {
                  const text = s.today[t.key];
                  const main = t.key === 'conversations';
                  return (
                    <li
                      key={t.key}
                      className="dawaa-card flex items-start gap-3"
                      style={{
                        padding: 12,
                        ...(main
                          ? { borderColor: 'var(--dawaa-theme-primary)', borderWidth: 2 }
                          : {}),
                      }}
                    >
                      <span
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-black"
                        style={
                          text
                            ? {
                                background: 'var(--dawaa-theme-primary)',
                                color: 'var(--dawaa-theme-primary-text)',
                              }
                            : {
                                background: 'var(--dawaa-status-success-bg)',
                                color: 'var(--dawaa-status-success-text)',
                              }
                        }
                      >
                        {text ? n(i + 1) : '✓'}
                      </span>
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-base font-black">
                            {t.key === 'team' ? 'اللي الفريق عمله النهارده' : t.title}
                          </span>
                          {main ? <Tag tone="warning">الأهم</Tag> : null}
                        </div>
                        <div className="text-sm font-bold">{text || 'خلصت شغل النهارده'}</div>
                        {t.key === 'team'
                          ? s.files.map((f) => {
                              const left = missing(f);
                              return (
                                <div
                                  key={f.branch}
                                  className="my-1 rounded-lg px-2 py-1.5 text-xs font-bold"
                                  style={{
                                    background: `var(--dawaa-status-${left.length ? 'warning' : 'success'}-bg)`,
                                    color: `var(--dawaa-status-${left.length ? 'warning' : 'success'}-text)`,
                                  }}
                                >
                                  <b>
                                    {f.member ?? 'الفريق'} ({short(f.branch)})
                                    {f.present ? '' : ' · مفيش بصمة'}:
                                  </b>{' '}
                                  {left.length ? `ناقص ${left.join('، ')}` : 'خلّصت كل شغلها ✓'}
                                </div>
                              );
                            })
                          : null}
                        <div className="text-xs font-bold text-[var(--dawaa-theme-muted)]">
                          {goalText[t.key]}
                        </div>
                      </div>
                      <div className="shrink-0 space-y-1 text-left">
                        <Btn on={!!text} onClick={() => start(t.key)}>
                          {text ? 'ابدئي' : 'افتحي'}
                        </Btn>
                        <div className="text-xs font-black">
                          {n(balance.get(t.key)?.earned ?? 0)} من {n(t.amount)} ج
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </>
          )}
        </>
      ) : area === 'customers' ? (
        <CustomersArea s={s} act={act} tab={customers} setTab={setCustomers} />
      ) : area === 'team' ? (
        <TeamArea s={s} act={act} />
      ) : area === 'reviews' ? (
        <ReviewsArea s={s} act={act} tab={reviews} setTab={setReviews} />
      ) : (
        <>
          <Balance
            earned={earned}
            held={held}
            today={todayMoney}
            expected={s.early ? null : total}
            period={s.periodLabel}
          />
          <Box>
            <div className="text-sm font-black">الحساب في ٣ سطور</div>
            <p className="text-sm font-bold">١) كل حاجة بتسجّليها بتضيف نصيبها في رصيدك على طول.</p>
            <p className="text-sm font-bold">
              ٢) النسب (الشكاوى والطلبات والفريق) بتضيف يوم بيوم على قد مستواها.
            </p>
            <p className="text-sm font-bold">
              ٣) آخر الشهر: المهمة اللي وصلت ٧٠٪ أو أكتر بتتصرف على قد نسبتها، واللي أقل بصفر.
            </p>
          </Box>
          <ul
            className="dawaa-card divide-y divide-[var(--dawaa-theme-border)]"
            style={{ padding: 0 }}
          >
            {steps.map((t) => (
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
                      {KPI[t.key].when} · مستواكي دلوقتي{' '}
                      {s.elapsed > 0 ? `${n(t.share * 100)}٪` : 'لسه هيتحسب'}
                    </span>
                    {s.elapsed > 0 ? <Bar share={t.share} /> : null}
                  </span>
                  <span className="shrink-0 text-left">
                    <b className="text-lg">{n(balance.get(t.key)?.earned ?? 0)} </b>
                    <small>من {n(t.amount)}</small>
                  </span>
                </button>
                {open === t.key ? (
                  <div className="mt-2">
                    <Box>
                      <p className="text-sm font-black">{KPI[t.key].how}</p>
                      {t.parts.map((p, i) => (
                        <p key={p.label} className="text-sm font-bold">
                          {partText(p)}، بمبلغ {n(t.amount / t.parts.length)} ج
                          {p.kind === 'count' ? ` (الواحدة بـ ${n1(unit(t.key, i))} ج)` : ''}
                        </p>
                      ))}
                      <Btn on onClick={() => start(t.key)}>
                        افتحي شغلها
                      </Btn>
                    </Box>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
          <Title side="لحد ١٬٠٠٠ جنيه فوق الـ ٣٬٠٠٠">
            المكافآت{s.early ? '' : `: المتوقع ${n(extra)} ج`}
          </Title>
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
                    {b.title}: {n(b.value)}٪ من المطلوب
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
