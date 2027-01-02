import { useState } from 'react';
import {
  INVOICE_CRITERIA,
  invoiceReviewScore,
  type InvoiceCriteria,
} from '@/lib/evaluationLab/reviewSamples';
import { DOSE_WEAK_CAP, chatScore } from '@/lib/customerServiceTasks/leadPlan';
import type { CameraSale, Chat, LeadActions, LeadState } from './model';
import { Bar, Box, Btn, Card, Chips, Empty, Head, Input, Tag, Title, n, short } from './ui';

export type ReviewsTab = 'chats' | 'camera';
const DOSE = 'الاستشارة والجرعة';
const CHAT_ITEMS = ['فهم الطلب', DOSE, 'البدائل والاقتراح', 'الأسلوب', 'إنهاء الطلب'];
/** أقصر ملاحظة تتقبل: كلمة زي «تمام» مابتقولش إن المحادثة اتقرت. */
const MIN_NOTE = 12;
const RATES: Array<[number, string]> = [
  [2, 'ممتاز'],
  [1, 'كويس'],
  [0, 'ضعيف'],
];

function ChatCard({ c, act }: { c: Chat; act: LeadActions }) {
  const [rates, setRates] = useState<Record<string, number | null>>({});
  const [note, setNote] = useState('');
  const [share, setShare] = useState(true);
  const [skip, setSkip] = useState(false);
  const [why, setWhy] = useState('');
  const { score, capped, rated } = chatScore(Object.values(rates), rates[DOSE]);
  const all = CHAT_ITEMS.every((i) => i in rates) && rated >= 3;
  const weak = Object.values(rates).includes(0);
  const noted = note.trim().length >= MIN_NOTE;
  return (
    <div className="space-y-3">
      <Card>
        <Head title={c.doctor} meta={`${short(c.branch)} · ${c.customer}`} />
        <div className="space-y-2 rounded-xl border border-[var(--dawaa-theme-border)] p-3">
          {c.messages.map((m, i) => (
            <p
              key={i}
              className={`max-w-[85%] rounded-xl px-3 py-2 text-sm font-bold ${m.me ? 'mr-auto' : ''}`}
              style={{
                background: m.me
                  ? 'var(--dawaa-status-success-bg)'
                  : 'var(--dawaa-theme-surface-soft, rgba(127,127,127,.12))',
              }}
            >
              {m.text}
            </p>
          ))}
        </div>
        <p className="text-xs font-bold text-[var(--dawaa-theme-muted)]">
          البرنامج حسب لوحده: {c.auto.join(' · ')}
        </p>
      </Card>
      <Card>
        {CHAT_ITEMS.map((item) => (
          <div key={item} className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-black">{item}</span>
            <div className="flex gap-1">
              {RATES.map(([v, label]) => (
                <Btn
                  key={v}
                  on={rates[item] === v}
                  onClick={() => setRates({ ...rates, [item]: v })}
                >
                  {label}
                </Btn>
              ))}
              <Btn on={rates[item] === null} onClick={() => setRates({ ...rates, [item]: null })}>
                —
              </Btn>
            </div>
          </div>
        ))}
        {capped ? (
          <p className="text-xs font-bold text-[var(--dawaa-status-danger-text)]">
            «{DOSE}» ضعيف، فالدرجة ماتعدّيش {n(DOSE_WEAK_CAP)}٪.
          </p>
        ) : null}
        <div className="text-sm font-black">أهم حاجة لاحظتيها في المحادثة</div>
        <Input
          value={note}
          onChange={setNote}
          placeholder="اكتبي سطر: عمل إيه كويس، أو كان ناقص إيه؟"
        />
        <Chips
          value={weak || share ? 'doctor' : 'me'}
          onChange={(v) => setShare(v === 'doctor')}
          items={
            weak
              ? [['doctor', 'هتوصل للدكتور']]
              : [
                  ['doctor', 'توصل للدكتور'],
                  ['me', 'ملاحظة ليا بس'],
                ]
          }
        />
        <div className="flex flex-wrap gap-2">
          <Btn
            on
            disabled={!all || !noted}
            onClick={() =>
              act.rateChat(
                c.id,
                CHAT_ITEMS.map((i) => rates[i] ?? null),
                note.trim(),
                weak || share
              )
            }
          >
            {!all
              ? 'قيّمي الخمس بنود'
              : !noted
                ? 'اكتبي الملاحظة الأول'
                : `احفظي (${n(score)}٪) وهاتي اللي بعدها`}
          </Btn>
          <Btn onClick={() => setSkip(!skip)}>بدّليها</Btn>
        </div>
        {skip ? (
          <Box>
            <Input value={why} onChange={setWhy} placeholder="ليه؟ (مثلًا: محادثة ناقصة)" />
            <Btn on disabled={!why.trim()} onClick={() => act.skipChat(c.id, why.trim())}>
              بدّلي
            </Btn>
          </Box>
        ) : null}
      </Card>
    </div>
  );
}

function SaleCard({ c, act }: { c: CameraSale; act: LeadActions }) {
  const [open, setOpen] = useState(false);
  const [missing, setMissing] = useState(false);
  const [text, setText] = useState('');
  const [criteria, setCriteria] = useState<InvoiceCriteria>({});
  const score = invoiceReviewScore(criteria);
  return (
    <Card>
      <Head
        title={c.doctor}
        meta={`${short(c.branch)} · ${c.when} · ${n(c.net)} ج · ${n(c.items)} صنف`}
        tag={
          <Tag tone={c.origin === 'program' ? 'danger' : 'warning'}>
            {c.origin === 'program' ? c.left : 'اختيارك'}
          </Tag>
        }
      />
      <div className="flex flex-wrap gap-2">
        <Btn
          on={open}
          onClick={() => {
            setOpen(!open);
            setMissing(false);
          }}
        >
          راجعيها
        </Btn>
        <Btn
          on={missing}
          onClick={() => {
            setMissing(!missing);
            setOpen(false);
          }}
        >
          مش لاقياها
        </Btn>
      </div>
      {open ? (
        <Box>
          {INVOICE_CRITERIA.map((k) => (
            <div key={k.key} className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-bold">{k.label}</span>
              <div className="flex gap-1">
                {(
                  [
                    [2, 'تمام'],
                    [1, 'نص نص'],
                    [0, 'لأ'],
                  ] as const
                ).map(([v, l]) => (
                  <Btn
                    key={v}
                    on={criteria[k.key] === v}
                    onClick={() => setCriteria({ ...criteria, [k.key]: v })}
                  >
                    {l}
                  </Btn>
                ))}
                <Btn
                  on={criteria[k.key] === null}
                  onClick={() => setCriteria({ ...criteria, [k.key]: null })}
                >
                  مش باين
                </Btn>
              </div>
            </div>
          ))}
          <Input value={text} onChange={setText} placeholder="ملاحظة (لو فيه)" />
          <Btn
            on
            disabled={score == null}
            onClick={() => act.rateCamera(c.id, criteria, text.trim())}
          >
            {score == null ? 'قيّمي ٣ بنود على الأقل' : `احفظي (${n(score)}٪)`}
          </Btn>
        </Box>
      ) : null}
      {missing ? (
        <Box>
          <Input value={text} onChange={setText} placeholder="ليه؟ (مثلًا: الكاميرا مسحتها)" />
          <Btn on disabled={!text.trim()} onClick={() => act.swapCamera(c.id, text.trim())}>
            هاتي بيعة تانية لنفس الدكتور
          </Btn>
        </Box>
      ) : null}
    </Card>
  );
}

const cairoDay = (back: number) =>
  new Date(Date.now() - back * 86_400_000).toLocaleDateString('en-CA', {
    timeZone: 'Africa/Cairo',
  });
function CameraSearch({
  find,
  pick,
}: {
  find: NonNullable<LeadActions['findCamera']>;
  pick: (id: string) => void;
}) {
  const [branch, setBranch] = useState('فرع شكري');
  const [back, setBack] = useState('0');
  const [time, setTime] = useState('');
  const [rows, setRows] = useState<CameraSale[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    setError('');
    try {
      setRows(await find(cairoDay(Number(back)), branch, time));
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  };
  return (
    <Box>
      <Chips
        value={branch}
        onChange={setBranch}
        items={[
          ['فرع شكري', 'شكري'],
          ['فرع الشامي', 'الشامي'],
        ]}
      />
      <Chips
        value={back}
        onChange={setBack}
        items={[
          ['0', 'النهارده'],
          ['1', 'امبارح'],
          ['2', 'أول امبارح'],
        ]}
      />
      <label className="flex items-center gap-2 text-sm font-black">
        الساعة كام على الكاميرا؟
        <input
          type="time"
          value={time}
          onChange={(e) => setTime(e.target.value)}
          className="dawaa-input"
          style={{ width: 'auto' }}
        />
      </label>
      <Btn on disabled={busy || !time} onClick={go}>
        {busy ? 'بيدوّر…' : 'هاتي البيعات'}
      </Btn>
      {error ? (
        <p className="text-xs font-bold text-[var(--dawaa-status-danger-text)]">{error}</p>
      ) : null}
      {rows ? (
        rows.length ? (
          <ul className="space-y-2">
            {rows.slice(0, 15).map((c) => (
              <Card key={c.id}>
                <Head
                  title={c.doctor}
                  meta={`${c.when} · ${n(c.net)} ج · ${n(c.items)} صنف`}
                  tag={<Btn onClick={() => pick(c.id)}>اختاريها</Btn>}
                />
              </Card>
            ))}
          </ul>
        ) : (
          <Empty>مفيش بيعات قريبة من الوقت ده.</Empty>
        )
      ) : null}
    </Box>
  );
}

export default function ReviewsArea({
  s,
  act,
  tab,
  setTab,
}: {
  s: LeadState;
  act: LeadActions;
  tab: ReviewsTab;
  setTab: (t: ReviewsTab) => void;
}) {
  const [picking, setPicking] = useState(false);
  const chats = s.chats.filter((c) => c.score === null);
  const sales = s.cameraSales.filter((c) => c.score === null);
  const camera = s.tasks.find((t) => t.key === 'camera')?.parts ?? [];
  return (
    <div className="space-y-4">
      <Chips
        value={tab}
        onChange={setTab}
        items={[
          ['chats', `المحادثات (${n(chats.length)})`],
          ['camera', `الكاميرا (${n(sales.length)})`],
        ]}
      />
      {tab === 'chats' ? (
        <>
          <Title side={`الشهر ${n(s.conversations.done)} من ${n(s.conversations.target)}`}>
            النهارده {n(s.conversations.today)} من ٥
          </Title>
          <Bar share={s.conversations.today / 5} />
          <p className="text-xs font-bold text-[var(--dawaa-theme-muted)]">
            البرنامج بيختار، والدكتور اللي ليه أقل عدد الأول.
          </p>
          {chats[0] ? (
            <ChatCard key={chats[0].id} c={chats[0]} act={act} />
          ) : (
            <Empty>خلصتي محادثات النهارده ✓</Empty>
          )}
        </>
      ) : (
        <>
          <Title side="الكاميرا بتمسح بعد ٥ أيام">
            الشهر {n(s.camera.done)} من {n(s.camera.target)}
          </Title>
          {camera.map((p) => (
            <div key={p.label} className="text-sm font-bold">
              {p.label}: {n(p.done)} من {n(p.target)}
              <Bar
                share={p.done / p.target}
                pace={s.elapsed ? p.done / (p.target * s.elapsed) : 1}
              />
            </div>
          ))}
          {sales.length ? (
            <ul className="space-y-3">
              {sales.map((c) => (
                <SaleCard key={c.id} c={c} act={act} />
              ))}
            </ul>
          ) : (
            <Empty>مفيش بيعات مستنية ✓</Empty>
          )}
          <Btn on={!picking} onClick={() => setPicking(!picking)}>
            {picking ? 'رجوع' : '+ سجّلي بيعة شفتيها على الكاميرا'}
          </Btn>
          {picking && act.findCamera ? (
            <CameraSearch
              find={act.findCamera}
              pick={async (id) => {
                if (!(await act.pickCamera(id))) setPicking(false);
              }}
            />
          ) : picking ? (
            <ul className="space-y-2">
              {s.cameraChoices.map((c) => (
                <Card key={c.id}>
                  <Head
                    title={c.doctor}
                    meta={`${short(c.branch)} · ${c.when} · ${n(c.net)} ج · ${n(c.items)} صنف`}
                    tag={
                      <Btn
                        onClick={() => {
                          act.pickCamera(c.id);
                          setPicking(false);
                        }}
                      >
                        اختاريها
                      </Btn>
                    }
                  />
                </Card>
              ))}
            </ul>
          ) : null}
        </>
      )}
    </div>
  );
}
