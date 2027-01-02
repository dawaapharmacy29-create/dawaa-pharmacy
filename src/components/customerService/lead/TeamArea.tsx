import { useState } from 'react';
import { missing, sheetOk } from './draft';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { GROUP_HOURS, hoursAr } from '@/lib/customerServiceTasks/leadPlan';
import type {
  DoctorCodes,
  FileState,
  GroupMessage,
  LeadActions,
  LeadState,
  QualityItem,
  TeamFiles,
} from './model';
import { Bar, Box, Btn, Card, Empty, Head, Input, Tag, Title, n, short } from './ui';

const TASKS = '/customer-service-tasks';
const HOW: Array<[string, string, string[]]> = [
  [
    'groups',
    'ملف المتابعات وملف الطلبات',
    [
      'افتحي جروب المتابعات على الموبايل، ومن القايمة اختاري «تصدير الدردشة»، وبعدها «بدون وسائط».',
      'ابعتي الملف للكمبيوتر أو احفظيه على الموبايل.',
      'اضغطي «افتحي صفحة الرفع»، وارفعي الملف من زرار «ارفعي تصدير جروب المتابعات».',
      'اتأكدي من اسم الفرع، واكتبي الكود لأي رسالة ناقصة، واضغطي «سجّلي».',
      'اعملي نفس الخطوات لجروب الطلبات من تبويب «جروب الطلبات».',
    ],
  ],
  [
    'mine',
    'شيت المتابعات',
    [
      'لو الفريق مَلا الشيت ومارفعوش: خدي الملف منهم وارفعيه من صفحة الشيت.',
      'لو محدش حضر: مكالمات اليوم ده مش محسوبة عليكي. اعملي المستعجل بس من صفحتك.',
    ],
  ],
  [
    'conversations',
    'محادثات العملاء',
    [
      'المحادثات بتتصدّر من موبايل الصيدلية في الفرع.',
      'لو الملفات وصلتلك: افتحي صفحة الرفع من كمبيوتر، واربطي الفولدر، واضغطي «فحص الآن».',
    ],
  ],
];

function FileLine({ label, f, to }: { label: string; f: FileState; to: string }) {
  return (
    <div className="flex items-center justify-between gap-2 py-1.5">
      <div className="min-w-0">
        <div className="text-sm font-black">{label}</div>
        <div className="text-xs font-bold text-[var(--dawaa-theme-muted)]">{f.last}</div>
      </div>
      {f.ok ? (
        <Tag tone="success">تمام ✓</Tag>
      ) : (
        <Link className="btn-secondary px-3 py-1.5 text-sm" to={`${TASKS}?tab=${to}`}>
          ارفعيه
        </Link>
      )}
    </div>
  );
}

function BranchFiles({ f }: { f: TeamFiles }) {
  return (
    <div className="dawaa-card" style={{ padding: 12 }}>
      <div className="flex items-center justify-between gap-2">
        <b className="text-base">
          {f.member ? `${f.member} · ${short(f.branch)}` : short(f.branch)}
        </b>
        {!f.present ? (
          <Tag tone="danger">مفيش بصمة النهارده</Tag>
        ) : missing(f).length ? (
          <Tag tone="warning">ناقص {n(missing(f).length)}</Tag>
        ) : (
          <Tag tone="success">خلّصت كله ✓</Tag>
        )}
      </div>
      <div className="divide-y divide-[var(--dawaa-theme-border)]">
        <FileLine label="جروب المتابعات" f={f.followups} to="groups" />
        <FileLine label="جروب الطلبات" f={f.requests} to="groups" />
        <FileLine
          label="شيت المتابعات"
          f={{
            ok: sheetOk(f),
            last: f.total ? `اتعمل ${n(f.done)} من ${n(f.total)}` : 'مفيش شيت النهارده',
          }}
          to="mine"
        />
        <FileLine label="محادثات العملاء" f={f.chats} to="conversations" />
      </div>
    </div>
  );
}

export function FilesCheck({ s }: { s: LeadState }) {
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        {s.files.map((f) => (
          <BranchFiles key={f.branch} f={f} />
        ))}
      </div>
      <details className="dawaa-card" style={{ padding: 12 }}>
        <summary className="cursor-pointer text-sm font-black">أرفع الملفات إزاي؟</summary>
        <div className="mt-3 space-y-4">
          {HOW.map(([tab, title, steps]) => (
            <div key={tab} className="space-y-1">
              <div className="text-sm font-black">{title}</div>
              <ol className="list-decimal space-y-1 pr-5 text-sm font-bold">
                {steps.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ol>
              <Link
                className="inline-block text-sm font-black text-[var(--dawaa-theme-primary)] underline underline-offset-4"
                to={`${TASKS}?tab=${tab}`}
              >
                افتحي صفحة الرفع
              </Link>
            </div>
          ))}
        </div>
      </details>
    </div>
  );
}

const doctorMessage = (d: DoctorCodes) =>
  [
    `مساء الخير د/ ${d.doctor.replace(/^د\s*[/.]?\s*/, '')} 🌿`,
    d.noCode
      ? `عندنا ${n(d.noCode)} متابعة من حضرتك في الجروب من غير كود العميل، فمش بنعرف نكلمه.`
      : 'متابعات حضرتك بتوصلنا، وعايزين نعرف تفاصيل أكتر عشان نكلم العميل صح.',
    'محتاجين المتابعة تتكتب كده:',
    '١) أول سطر: كود العميل، أو رقمه لو مالوش كود',
    '٢) عنده إيه أو أخد إيه',
    '٣) نسأله على إيه بالظبط',
    '٤) نكلمه إمتى',
    '',
    'مثال:',
    '12345',
    'أخد مضاد حيوي لابنه عشان التهاب في الحلق',
    'نسأل الحرارة نزلت ولا لأ، وبياخد الجرعة في ميعادها',
    'بعد يومين',
  ].join('\n');

function DoctorCard({ d, act }: { d: DoctorCodes; act: LeadActions }) {
  return (
    <Card>
      <Head
        title={d.doctor}
        meta={`${short(d.branch)} · ${n(d.total)} متابعة في آخر أسبوعين`}
        tag={
          d.talked ? (
            <Tag tone="success">اتكلمتوا {d.talked}</Tag>
          ) : (
            <Tag tone={d.noCode ? 'danger' : 'warning'}>
              {d.noCode ? `${n(d.noCode)} من غير كود` : `${n(d.thin)} ناقصة تفاصيل`}
            </Tag>
          )
        }
      />
      {d.example ? (
        <p className="text-xs font-bold text-[var(--dawaa-theme-muted)]">مثال: {d.example}</p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Btn
          onClick={() =>
            navigator.clipboard
              .writeText(doctorMessage(d))
              .then(() => toast.success('الرسالة اتنسخت، ابعتيها للدكتور'))
              .catch(() => toast.error('النسخ مانجحش من المتصفح ده'))
          }
        >
          انسخي رسالة للدكتور
        </Btn>
        {!d.talked ? (
          <Btn on onClick={() => act.talkedDoctor(d.id)}>
            كلمته ✓
          </Btn>
        ) : null}
      </div>
    </Card>
  );
}

function GroupCard({ g, act }: { g: GroupMessage; act: LeadActions }) {
  const [code, setCode] = useState(g.code ?? '');
  const late = g.ageHours >= GROUP_HOURS;
  return (
    <Card>
      <Head
        title={g.kind}
        meta={`${g.doctor} · ${short(g.branch)} · من ${hoursAr(g.ageHours)}`}
        tag={
          <Tag tone={late || g.ageHours >= GROUP_HOURS - 24 ? 'danger' : 'warning'}>
            {late ? 'اتأخرت' : `باقي ${hoursAr(GROUP_HOURS - g.ageHours)}`}
          </Tag>
        }
      />
      <p className="text-sm font-bold">{g.body}</p>
      {!g.code ? (
        <Box>
          <div className="text-xs font-black">
            مين العميل؟ {g.guesses.length ? 'فواتير الدكتور قبل الرسالة:' : ''}
          </div>
          <div className="flex flex-wrap gap-2">
            {g.guesses.map((x) => (
              <Btn key={x.code} on={code === x.code} onClick={() => setCode(x.code)}>
                {x.name} · {x.code}
              </Btn>
            ))}
          </div>
          <Input value={code} onChange={setCode} placeholder="أو اكتبي الكود" />
        </Box>
      ) : (
        <p className="text-xs font-bold text-[var(--dawaa-theme-muted)]">كود {g.code}</p>
      )}
      <div className="flex flex-wrap gap-2">
        <Btn on disabled={!code.trim()} onClick={() => act.routeGroup(g.id, 'للفريق', code.trim())}>
          للفريق
        </Btn>
        <Btn
          disabled={!code.trim()}
          onClick={() => act.routeGroup(g.id, 'هتابعها أنا', code.trim())}
        >
          هتابعها أنا
        </Btn>
        <Btn onClick={() => act.routeGroup(g.id, 'مش محتاجة', null)}>مش محتاجة</Btn>
      </div>
    </Card>
  );
}

function QualityCard({ q, act }: { q: QualityItem; act: LeadActions }) {
  const [result, setResult] = useState('');
  const [note, setNote] = useState('');
  const pick = (r: string) => {
    if (r === 'تمام') act.rateQuality(q.id, r, '');
    else setResult(r);
  };
  return (
    <Card>
      <Head title={q.kind} meta={short(q.branch)} />
      <p className="text-sm font-bold">اللي اتسجل: {q.recorded}</p>
      <p className="text-xs font-bold text-[var(--dawaa-theme-muted)]">{q.after}</p>
      <div className="flex flex-wrap gap-2">
        {['تمام', 'محتاجة تتحسن', 'غلط'].map((r) => (
          <Btn key={r} on={result === r} onClick={() => pick(r)}>
            {r}
          </Btn>
        ))}
      </div>
      {result ? (
        <Box>
          <Input value={note} onChange={setNote} placeholder="كان المفروض يحصل إيه؟" />
          <Btn
            on
            disabled={!note.trim()}
            onClick={() => act.rateQuality(q.id, result, note.trim())}
          >
            احفظي
          </Btn>
        </Box>
      ) : null}
    </Card>
  );
}

export default function TeamArea({ s, act }: { s: LeadState; act: LeadActions }) {
  const done = s.team.reduce((a, b) => a + b.done, 0);
  const total = s.team.reduce((a, b) => a + b.total, 0);
  const groups = s.groups.filter((g) => !g.action).sort((a, b) => b.ageHours - a.ageHours);
  const quality = s.quality.filter((q) => !q.result);
  return (
    <div className="space-y-4">
      <Title side="بيتبص عليها أول ما تفتحي">ملفات النهارده</Title>
      <FilesCheck s={s} />
      <Title side="المطلوب ٨٥٪">الفريق خلّص {n(total ? (done / total) * 100 : 0)}٪</Title>
      <div className="grid grid-cols-2 gap-3">
        {s.team.map((b) => (
          <div key={b.branch} className="dawaa-card space-y-2 p-3">
            <div className="text-sm font-black">{short(b.branch)}</div>
            <div className="text-2xl font-black">{n(b.total ? (b.done / b.total) * 100 : 0)}٪</div>
            <div className="text-xs font-bold">
              {n(b.done)} من {n(b.total)}
            </div>
            <Bar share={b.done / b.total / 0.85} />
            <p
              className="text-xs font-bold"
              style={{ color: `var(--dawaa-status-${b.ok ? 'success' : 'danger'}-text)` }}
            >
              {b.sheet}
            </p>
            {!b.ok ? (
              <Btn disabled={b.reminded} onClick={() => act.remindTeam(b.branch)}>
                {b.reminded ? 'فكّرتيهم ✓' : 'فكّريهم'}
              </Btn>
            ) : null}
          </div>
        ))}
      </div>
      {s.freshCounts.smallDue ? (
        <Box>
          <div className="text-sm font-black">
            عملاء جداد مع الفريق: اشترى تاني{' '}
            {n((s.freshCounts.smallBack / s.freshCounts.smallDue) * 100)}٪، والمطلوب ٢٥٪
          </div>
          <div className="text-xs font-bold text-[var(--dawaa-theme-muted)]">
            {n(s.freshCounts.smallBack)} من {n(s.freshCounts.smallDue)} كمّلوا شهر. للمتابعة بس، مش
            محسوبة على حافزك.
          </div>
        </Box>
      ) : null}
      <Title side="خلال يومين">رسايل الجروب المهمة ({n(groups.length)})</Title>
      {groups.length ? (
        <ul className="space-y-3">
          {groups.map((g) => (
            <GroupCard key={g.id} g={g} act={act} />
          ))}
        </ul>
      ) : (
        <Empty>كله اتوجّه ✓</Empty>
      )}
      <Title side="آخر أسبوعين">
        دكاترة محتاجين كلمة ({n(s.coders.filter((d) => !d.talked).length)})
      </Title>
      <p className="text-xs font-bold text-[var(--dawaa-theme-muted)]">
        المتابعة من غير كود مابتوصلش للعميل. كلّمي الدكتور، وابعتيله الشكل المطلوب.
      </p>
      {s.coders.length ? (
        <ul className="space-y-3">
          {s.coders.map((d) => (
            <DoctorCard key={`${d.id}${d.branch}`} d={d} act={act} />
          ))}
        </ul>
      ) : (
        <Empty>كل الدكاترة بيكتبوا الكود ✓</Empty>
      )}
      <Title side={`اتراجع ${n(s.quality.length - quality.length)} من ${n(s.quality.length)}`}>
        عينة الجودة
      </Title>
      {quality.length ? (
        <ul className="space-y-3">
          {quality.map((q) => (
            <QualityCard key={q.id} q={q} act={act} />
          ))}
        </ul>
      ) : (
        <Empty>العينة خلصت ✓</Empty>
      )}
    </div>
  );
}
