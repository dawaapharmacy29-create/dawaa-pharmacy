import { useState } from 'react';
import { hoursAr } from '@/lib/customerServiceTasks/leadPlan';
import type { GroupMessage, LeadActions, LeadState, QualityItem } from './model';
import { Bar, Box, Btn, Card, Empty, Head, Input, Tag, Title, n, short } from './ui';

function GroupCard({ g, act }: { g: GroupMessage; act: LeadActions }) {
  const [code, setCode] = useState(g.code ?? '');
  const late = g.ageHours >= 24;
  return (
    <Card>
      <Head
        title={g.kind}
        meta={`${g.doctor} · ${short(g.branch)} · من ${hoursAr(g.ageHours)}`}
        tag={
          <Tag tone={late || g.ageHours >= 18 ? 'danger' : 'warning'}>
            {late ? 'اتأخرت' : `باقي ${hoursAr(24 - g.ageHours)}`}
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
      <Title side="خلال ٢٤ ساعة">رسايل الجروب المهمة ({n(groups.length)})</Title>
      {groups.length ? (
        <ul className="space-y-3">
          {groups.map((g) => (
            <GroupCard key={g.id} g={g} act={act} />
          ))}
        </ul>
      ) : (
        <Empty>كله اتوجّه ✓</Empty>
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
