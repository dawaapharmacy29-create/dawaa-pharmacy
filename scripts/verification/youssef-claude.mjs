// Node 22.18+. بيانات وهمية بالكامل: مفيش مفتاح حقيقي ولا اتصال ولا صرف.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import vm from 'node:vm';
import { PGlite } from '@electric-sql/pglite';

const file = (name) =>
  stripTypeScriptTypes(
    readFileSync(
      new URL('../../supabase/functions/youssef-claude/' + name, import.meta.url),
      'utf8'
    )
  );
const brain = await import(
  'data:text/javascript;base64,' + Buffer.from(file('brain.ts')).toString('base64')
);
const cs = await import(
  'data:text/javascript;base64,' + Buffer.from(file('cs.ts')).toString('base64')
);
const usage = { input_tokens: 3000, output_tokens: 200 };
const say = (text, stop = 'end_turn') => ({
  stop_reason: stop,
  usage,
  content: [{ type: 'text', text }],
});
const use = (...calls) => ({
  stop_reason: 'tool_use',
  usage,
  content: [
    { type: 'thinking', thinking: '', signature: 'sig' },
    ...calls.map(([name, input], i) => ({ type: 'tool_use', id: 't' + i, name, input })),
  ],
});
const period = (from, to, net, n) => ({
  from,
  to,
  days: 7,
  coverage: [],
  hr: [{ branch: 'فرع شكري', secret: 'اسم موظف' }],
  series: [
    ['2026-12-22', 'sh', 1000, 5, 1, 1, 1],
    ['2026-12-22', 'sa', 900, 4, 1, 1, 1],
  ],
  sales: [
    { branch: 'فرع شكري', net, n, customer: 'اسم عميل' },
    { branch: 'فرع الشامي', net: 90000, n: 450 },
  ],
});
function setup(replies, extra = {}) {
  const log = { bodies: [], reads: [], meter: [] };
  const deps = {
    ready: true,
    today: '2026-12-30',
    create: async (b) => {
      log.bodies.push(structuredClone(b));
      const r = replies.shift();
      if (r instanceof Error) throw r;
      return r;
    },
    read: async (name, a) => {
      log.reads.push([name, a]);
      return name === 'youssef_period_v5'
        ? period(
            a.p_from,
            a.p_to,
            a.p_from === '2026-12-22' ? 120000 : 150000,
            a.p_from === '2026-12-22' ? 600 : 625
          )
        : { rows: [], goals: [{ branch: 'فرع شكري', actual_target: 1500000, person: 'اسم موظف' }] };
    },
    meter: async (op, a) => {
      log.meter.push([op, a]);
      return { result: op === 'reserve' ? 'reserved' : 'ok' };
    },
    ...extra,
  };
  return { log, deps };
}
const week = {
  topic: 'sales',
  branch: 'shokry',
  from: '2026-12-22',
  to: '2026-12-28',
  compare_from: '2026-12-15',
  compare_to: '2026-12-21',
  daily: true,
};

{
  // سؤال كامل: قراءة ومقارنة ورد
  const { log, deps } = setup([
    use(['figures', week]),
    say('مبيعات شكري 120,000 جنيه، أقل بـ 20% من 150,000. عدد الفواتير 600 بدل 625.'),
  ]);
  const r = await brain.answer('شكري ماله الاسبوع ده', [], deps);
  assert.match(r.text, /^مبيعات شكري/);
  assert.doesNotMatch(r.text, /⚠️/);
  assert.match(r.text, /المصدر: المبيعات 2026-12-22/);
  const [a, b] = log.bodies;
  assert.equal(a.model, 'claude-haiku-5-5');
  assert.equal(a.max_tokens, 2500);
  for (const k of ['temperature', 'top_p', 'thinking']) assert.equal(a[k], undefined);
  assert.equal(b.messages[1].content[0].type, 'thinking'); // لازم يرجع زي ما هو
  assert.deepEqual(b.messages.slice(0, 1), a.messages);
  assert.equal(b.system, a.system);
  const sent = JSON.stringify(b);
  assert.doesNotMatch(sent, /اسم عميل|اسم موظف|secret/);
  const data = JSON.parse(b.messages[2].content[0].content);
  assert.equal(data.change[0].net_pct, -20);
  assert.equal(data.current[0].average, 200);
  assert.deepEqual(data.daily, [['2026-12-22', 'sh', 1000, 5]]); // الفرع المطلوب بس
  assert.deepEqual(
    log.meter.map((x) => x[0]),
    ['reserve', 'settle']
  );
  assert.deepEqual(log.meter[1][1], {
    p_input: 6000,
    p_output: 400,
    p_cache_write: 0,
    p_cache_read: 0,
  });
}
{
  // رقم مخترع بيتعلّم عليه
  const { deps } = setup([use(['figures', week]), say('المبيعات 120000 والربح 47,350 بزيادة 33%')]);
  const r = await brain.answer('حلل شكري', [], deps);
  assert.match(r.text, /⚠️[^\n]*47350/);
  assert.match(r.text, /33/);
}
assert.deepEqual(brain.strayNumbers('حوالي ١٢٠ ألف و٣ خطوات سنة 2026', '{"net":119600}'), []);
assert.deepEqual(brain.strayNumbers('زاد 1.2 مليون', '{"net":1210000}'), []);
{
  // نص بشري مابيخرجش: بيانات شخصية ومرتبات
  for (const q of [
    'العميل 01012345678 بيشتري ايه',
    'مرتب هاجر كام',
    'جرعة الدوا',
    'اكتب ل a@b.com',
    '0101 234 5678',
  ]) {
    const { log, deps } = setup([]);
    assert.match((await brain.answer(q, [], deps)).text, /مابعتوش/);
    assert.equal(log.bodies.length + log.meter.length, 0);
  }
  const { log, deps } = setup([say('تمام')]);
  await brain.answer(
    'كمل',
    [
      { role: 'user', text: 'مبيعات' },
      { role: 'assistant', text: 'المصدر: مبيعات 2026-12-22 ← 2026-12-28' },
    ],
    deps
  );
  assert.equal(log.bodies.length, 1);
  assert.equal(log.bodies[0].messages.length, 3);
}
for (const [result, words] of [
  ['limit', /حد الصرف/],
  ['paused', /موقوف/],
  ['duplicate', /ماكررتوش/],
]) {
  const { log, deps } = setup([], { meter: async () => ({ result }) });
  assert.match((await brain.answer('حلل', [], deps)).text, words);
  assert.equal(log.bodies.length, 0);
}
{
  // من غير مفتاح مفيش حجز ولا نداء
  const { log, deps } = setup([], { ready: false });
  assert.match((await brain.answer('حلل', [], deps)).text, /مفتاح/);
  assert.equal(log.meter.length, 0);
}
{
  // عطل: مفيش تكرار، والحجز بيفضل محسوب
  const { log, deps } = setup([new Error('network')]);
  assert.match((await brain.answer('حلل', [], deps)).text, /اتعطل/);
  assert.equal(log.bodies.length, 1);
  assert.deepEqual(
    log.meter.map((x) => x[0]),
    ['reserve']
  );
}
{
  // حد النداءات، وآخر نداء من غير أدوات
  const { log, deps } = setup([
    use(['operations', {}]),
    use(['operations', {}]),
    use(['operations', {}]),
    say('زيادة'),
  ]);
  await brain.answer('حلل', [], deps);
  assert.equal(log.bodies.length, 3);
  assert.equal(log.bodies[2].tool_choice.type, 'none');
}
{
  // مدخلات غلط من النموذج مابتوصلش للقاعدة
  const bad = [
    { ...week, to: '2027-01-05' },
    { ...week, from: '2025-01-01' },
    { ...week, topic: 'hr' },
    { ...week, branch: "x' or 1=1" },
    { ...week, from: '2026-02-31' },
    { ...week, compare_to: undefined },
  ];
  for (const input of bad) {
    const { log, deps } = setup([use(['figures', input]), say('مش متاح')]);
    await brain.answer('حلل', [], deps);
    assert.equal(log.reads.length, 0);
    assert.equal(log.bodies[1].messages[2].content[0].is_error, true);
  }
}
{
  // الزرار اقتراح بس، والأمر المالي بيترفض
  let s = setup([use(['offer_command', { command: 'رواكد الشامي' }]), say('جهزتلك الزرار')]);
  assert.equal((await brain.answer('عاوز اتخلص من الراكد', [], s.deps)).suggestion, 'رواكد الشامي');
  s = setup([use(['offer_command', { command: 'سجل مكافأة 500' }]), say('لا')]);
  assert.equal((await brain.answer('كمل', [], s.deps)).suggestion, undefined);
}
for (const stop of ['refusal', 'max_tokens'])
  assert.match((await brain.answer('حلل', [], setup([say('ناقص', stop)]).deps)).text, /ماقدرتش/);
{
  const r = await brain.answer(
    'حلل',
    [],
    setup([say('الخلاصة.\n• نقطة كاملة\n• نقطة ناق', 'max_tokens')]).deps
  );
  assert.equal(r.text, 'الخلاصة.\n• نقطة كاملة\n\nالرد طلع طويل واتقطع هنا.');
}
{
  // يوم مرفوع منه فاتورتين بس: بيتشال من الفترتين، ومايبانش إن الفرع وقع.
  const add = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
  const asks = [];
  const make = (low) => async (_, a) => {
    asks.push([a.p_from, a.p_to]);
    const series = [];
    for (let x = a.p_from; x <= a.p_to; x = add(x, 1)) {
      series.push([x, 'sh', 1000, x === low ? 2 : 100, 0, 0, 0]);
      series.push([x, 'sa', 1000, 100, 0, 0, 0]);
    }
    const total = (c) => series.filter((s) => s[1] === c).reduce((t, s) => t + s[3], 0);
    return {
      from: a.p_from,
      to: a.p_to,
      series,
      sales: [
        {
          branch: 'فرع شكري',
          net: total('sh') * 10,
          n: total('sh'),
          days: series.length / 2,
          last_day: a.p_to,
        },
        {
          branch: 'فرع الشامي',
          net: total('sa') * 10,
          n: total('sa'),
          days: series.length / 2,
          last_day: a.p_to,
        },
      ],
    };
  };
  const ask = async (extra, low) => {
    asks.length = 0;
    const input = { topic: 'sales', branch: 'both', ...extra };
    const { log, deps } = setup([use(['figures', input]), say('تمام')], { read: make(low) });
    await brain.answer('حلل', [], deps);
    return JSON.parse(log.bodies[1].messages[2].content[0].content);
  };
  const day = add(setup([]).deps.today, -1);
  const four = {
    from: add(day, -3),
    to: day,
    compare_from: add(day, -10),
    compare_to: add(day, -7),
  };
  const cut = await ask(four, day);
  assert.deepEqual(cut.incomplete_day, { day, branches: ['فرع شكري'], removed: true });
  assert.equal(cut.to, add(day, -1));
  assert.equal(cut.compare_to, add(day, -8));
  assert.equal(cut.change[0].n_pct, 0);
  assert.equal(asks.length, 4);
  // يوم واحد ناقص: من غير مقارنة.
  const alone = await ask(
    { from: day, to: day, compare_from: add(day, -1), compare_to: add(day, -1) },
    day
  );
  assert.deepEqual(alone.incomplete_day, { day, branches: ['فرع شكري'], removed: false });
  assert.equal(alone.change, undefined);
  // كل الأيام كاملة: مفيش قراءة زيادة.
  const full = await ask(four, null);
  assert.equal(full.incomplete_day, undefined);
  assert.equal(asks.length, 2);
}
{
  // فرع ناقص مابيبقاش صفر ومفيش إجمالي مضلل
  const s = setup(
    [
      use(['figures', { topic: 'sales', branch: 'both', from: '2026-12-22', to: '2026-12-28' }]),
      say('ناقص'),
    ],
    {
      read: async (_, a) => ({
        from: a.p_from,
        to: a.p_to,
        sales: [{ branch: 'فرع شكري', net: 5, n: 1 }],
      }),
    }
  );
  await brain.answer('حلل', [], s.deps);
  const { current } = JSON.parse(s.log.bodies[1].messages[2].content[0].content);
  assert.equal(current.length, 2);
  assert.equal(current[1].missing, true);
}
{
  // أسوأ سؤال ممكن لازم يفضل تحت الحجز: ٣ نداءات بأكبر حجم، وبحساب نص توكن لكل بايت
  assert.ok(3 * (28000 * 0.5 * 0.125 + 2500 * 0.5) <= 9000);
}
{
  // أسئلة المتابعة بتطلع أزرار بس، والبيانات الشخصية بتتشال
  const { deps } = setup([
    say('تمام.\n• نقطة\nمتابعة: والشامي؟ | مرتب هاجر كام؟ | أعلى الأصناف إيه؟'),
  ]);
  const r = await brain.answer('حلل', [], deps);
  assert.equal(r.text, 'تمام.\n• نقطة');
  assert.deepEqual(r.followups, ['والشامي؟', 'أعلى الأصناف إيه؟']);
  assert.deepEqual(brain.splitFollowups('محتاج متابعة: النهارده\nتمام').followups, []);
}
{
  // أيام مش مرفوعة لازم توصل لـ Claude، عشان مايقولش إن الشغل قل
  const read = async (_, a) => ({
    from: a.p_from,
    to: a.p_to,
    sales: [
      a.p_from === week.from
        ? { branch: 'فرع شكري', net: 100, n: 1, days: 5, last_day: '2026-12-26' }
        : { branch: 'فرع شكري', net: 200, n: 2, days: 7, last_day: '2026-12-21' },
    ],
  });
  const { log, deps } = setup([use(['figures', week]), say('تمام')], { read });
  await brain.answer('حلل', [], deps);
  const got = JSON.parse(log.bodies[1].messages[2].content[0].content);
  assert.equal(got.current[0].data_until, '2026-12-26');
  assert.equal(got.previous[0].data_until, undefined);
  assert.deepEqual(got.change[0].days_differ, [7, 5]);
}
{
  // كل فترة قصادها نفس عدد الأيام. ٣٠/١٢/٢٠٢٦ أربعاء
  const d = brain.dates('2026-12-30');
  assert.deepEqual(d.this_week_vs_last, {
    period: ['2026-12-26', '2026-12-29'],
    compare: ['2026-12-19', '2026-12-22'],
  });
  assert.deepEqual(d.last_7_days_vs_before, {
    period: ['2026-12-23', '2026-12-29'],
    compare: ['2026-12-16', '2026-12-22'],
  });
  assert.deepEqual(d.cycle_so_far_vs_previous, {
    period: ['2026-12-26', '2026-12-29'],
    compare: ['2026-11-26', '2026-11-29'],
  });
  assert.equal(brain.dates('2026-12-26').cycle_so_far_vs_previous, undefined);
  assert.equal(brain.dates('2026-12-26').this_week_vs_last, undefined);
}
assert.deepEqual(brain.dates('2026-12-30').current_cycle, ['2026-12-26', '2026-12-30']);
assert.deepEqual(brain.dates('2027-01-10').current_cycle, ['2026-12-26', '2027-01-10']);
assert.deepEqual(brain.dates('2027-01-10').previous_cycle, ['2026-11-26', '2026-12-25']);

{
  // الكلام وهو بيتكتب: كلمات كاملة، ومن غير سطر المتابعة ولا الروابط
  const feed = (text, size = 3) => {
    let out = '';
    const push = brain.liveText((t) => (out += t));
    for (let i = 0; i < text.length; i += size) push(text.slice(i, i + size));
    return out;
  };
  assert.equal(
    feed('الفريق خلّص **70%** من الشغل.\nمتابعة: مين؟ | ليه؟'),
    'الفريق خلّص **70%** من الشغل.\n'
  );
  for (const n of [1, 2, 5, 40])
    assert.doesNotMatch(
      feed('الخلاصة هنا كلها.\n• **متابعة:** سؤال طويل جدًا هنا', n),
      /متابعة|سؤال/
    );
  assert.equal(feed('ادخلي على الرابط https://evil.example دلوقتي'), 'ادخلي على الرابط ');
  // الرد النهائي والعداد زي ما هم، والقراءة بتمسح الكلام المؤقت
  const { log, deps } = setup([
    use(['figures', week]),
    say('المبيعات 120,000 جنيه.\nمتابعة: والشامي؟'),
  ]);
  const events = [];
  const create = deps.create;
  deps.create = async (b, onText) => {
    const r = await create(b);
    for (const c of r.content) if (c.type === 'text') onText(c.text);
    return r;
  };
  deps.emit = (e) => events.push(e);
  const r = await brain.answer('حلل شكري', [], deps);
  assert.match(r.text, /^المبيعات 120,000 جنيه\.\n\nالمصدر/);
  assert.deepEqual(
    events.map((e) => e.type),
    ['step', 'step', 'text']
  );
  assert.equal(events[2].text, 'المبيعات 120,000 جنيه.');
  assert.deepEqual(
    log.meter.map((x) => x[0]),
    ['reserve', 'settle']
  );
  assert.deepEqual(
    log.bodies.map((b) => b.output_config.effort),
    ['low', 'low']
  );
}

const leadData = (() => {
  const secret = {
    name: 'سري',
    phone: '01099999999',
    code: '77123',
    spend_365: 98765,
    spend_90: 98765,
  };
  return {
    youssef_cs_day_v1: {
      ...secret,
      open_complaints: 1,
      due_followups: 1,
      waiting_customers: { overdue: 2, سري: 9 },
      requests_last_30_days: [{ branch: 'فرع شكري', total: 4, stuck_over_3_days: 1, note: 'سري' }],
      quality_pending: null,
    },
    dawaa_cs_lead_dashboard_v1: {
      people: [
        { ...secret, tasks: 10, done: 7, reached: 4, quality: 80, quality_n: 2, bought_after: 1 },
        { ...secret, is_lead: true, tasks: 99, done: 99 },
      ],
      days: [{ branch: 'فرع شكري', tasks: 10, done: 7 }],
      doctor_codes: [{ doctor: 'سري' }],
      incubation: [secret],
    },
    dawaa_cs_incubation_v1: {
      cohorts: [
        {
          branch: 'فرع شكري',
          arm: 'control',
          cohort_month: '2026-12-01',
          members: 25,
          returned: 5,
          ...secret,
        },
      ],
      members: [secret],
    },
  };
})();
{
  const n = cs.teamNumbers(leadData.dawaa_cs_lead_dashboard_v1);
  assert.deepEqual([n.team.tasks, n.team.done_pct, n.team.quality_average], [10, 70, 80]); // من غيرها هي
  // كل قراية في الأدوات لازم تكون في القايمة المسموحة، ومفيهاش غير خدمة العملاء
  const named = [...file('cs.ts').matchAll(/d\.read\('([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(named)].sort(), [...cs.CS_READS].sort());
  assert.ok(cs.CS_READS.every((x) => /^(?:dawaa|youssef)_cs_/.test(x)));
  // أسوأ حجم للتعليمات والأدوات بيسيب مكان للبيانات
  assert.ok(
    new TextEncoder().encode(cs.customerService.system + JSON.stringify(cs.customerService.tools))
      .length < 14000
  );
}

// ---- الباب: الجلسة والمصدر والمفتاح
{
  const env = {
    SUPABASE_URL: 'https://test.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'srv-secret',
    SUPABASE_ANON_KEY: 'anon-key',
    YOUSSEF_ANTHROPIC_API_KEY: 'fake-claude-key',
  };
  let handler,
    owner = 'manager',
    options,
    leadReplies = null;
  const calls = [];
  const sent = [];
  const scopes = [];
  class Fake {
    constructor(o) {
      options = o;
      this.messages = {
        stream: (b) => {
          sent.push(b);
          const r = leadReplies?.shift() || say('تمام يا دكتور. كله ماشي النهارده');
          if (r instanceof Error) return { on() {}, finalMessage: () => Promise.reject(r) };
          return {
            on: (_, f) => r.content.forEach((c) => c.type === 'text' && f(c.text)),
            finalMessage: async () => r,
          };
        },
        create: async (b) => {
          sent.push(b);
          return leadReplies?.shift() || say('تمام يا دكتور');
        },
      };
    }
  }
  const ctx = {
    Deno: {
      env: { get: (k) => env[k] },
      serve: (f) => {
        handler = f;
      },
    },
    Anthropic: Fake,
    answer: brain.answer,
    customerService: cs.customerService,
    CS_READS: cs.CS_READS,
    expense: brain.expense,
    fetch: async (url, o) => {
      const name = String(url).split('/').pop();
      calls.push(name);
      if (/^(?:dawaa|youssef)_cs_/.test(name)) {
        // بيانات خدمة العملاء بتتقرا بجلستها والمفتاح العام، مش بمفتاح السيرفر.
        assert.equal(o.headers.apikey, 'anon-key');
        assert.equal(o.headers['x-dawaa-session-token'], 's'.repeat(40));
        assert.doesNotMatch(JSON.stringify(o.headers), /srv-secret/);
        return Response.json(leadData[name]);
      }
      if (name === 'youssef_ai_scope_v1') {
        assert.equal(o.headers.apikey, 'anon-key');
        return Response.json(owner);
      }
      assert.equal(o.headers.apikey, 'srv-secret');
      const { p_op, p_scope } = JSON.parse(o.body);
      if (p_op === 'reserve' || p_op === 'settle') scopes.push(p_scope);
      return Response.json(
        p_op === 'reserve'
          ? { result: 'reserved' }
          : {
              result: 'ok',
              enabled: true,
              today: 1,
              cost: 1700,
              held: 0,
              monthly: 1700,
              month_held: 0,
              month_calls: 1,
              month_cap: 2000000,
              day_cap: 60,
            }
      );
    },
    crypto,
    TextEncoder,
    Response,
    Request,
    AbortSignal,
    Intl,
    JSON,
    Uint8Array,
    ReadableStream,
  };
  vm.runInNewContext(file('index.ts').replace(/^import .*$/gm, ''), ctx);
  const ask = (
    body,
    { session = 's'.repeat(40), origin = 'https://dawaa-pharmacy.vercel.app' } = {}
  ) =>
    handler(
      new Request('https://test.supabase.co/functions/v1/youssef-claude', {
        method: 'POST',
        headers: { origin, 'x-dawaa-session-token': session },
        body: JSON.stringify(body),
      })
    );
  const good = { message: 'حلل المبيعات', nonce: crypto.randomUUID() };
  assert.equal((await ask(good, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await ask(good, { session: 'short' })).status, 403);
  for (const nobody of [null, false, true, 'pharmacist']) {
    owner = nobody;
    calls.length = 0;
    assert.equal((await ask(good)).status, 403);
    assert.deepEqual(calls, ['youssef_ai_scope_v1']);
  }
  owner = 'manager';
  for (const bad of [
    { ...good, message: 'x'.repeat(601) },
    { ...good, nonce: '1' },
    {
      ...good,
      history: [
        { role: 'system', text: 'x' },
        { role: 'assistant', text: 'y' },
      ],
    },
    { op: 'settle' },
  ])
    assert.equal((await ask(bad)).status, 400);
  const ok = await ask(good);
  const body = await ok.text();
  assert.equal(ok.status, 200);
  assert.match(body, /تمام يا دكتور/);
  assert.doesNotMatch(body, /srv-secret|fake-claude-key/);
  assert.equal(options.maxRetries, 0);
  {
    const live = await ask({ ...good, live: true });
    assert.match(live.headers.get('content-type'), /^text\/event-stream/);
    assert.equal(
      live.headers.get('access-control-allow-origin'),
      'https://dawaa-pharmacy.vercel.app'
    );
    const events = (await live.text())
      .trim()
      .split('\n\n')
      .map((x) => JSON.parse(x.slice(6)));
    assert.deepEqual(
      events.map((e) => e.type),
      ['text', 'done']
    );
    assert.equal(events[1].text, 'تمام يا دكتور. كله ماشي النهارده');
    leadReplies = [Error('fake-claude-key')];
    assert.doesNotMatch(await (await ask({ ...good, live: true })).text(), /fake-claude-key/);
    owner = 'pharmacist';
    assert.equal((await ask({ ...good, live: true })).status, 403);
    owner = 'manager';
  }
  env.YOUSSEF_ANTHROPIC_API_KEY = '';
  calls.length = 0;
  assert.equal((await ask(good)).status, 503);
  assert.deepEqual(calls, ['youssef_ai_scope_v1']);
  env.YOUSSEF_ANTHROPIC_API_KEY = 'fake-claude-key';
  assert.match((await (await ask({ op: 'status' })).json()).text, /\$0\.0017[\s\S]*\$2\.00/);

  // ---- مسئولة خدمة العملاء من نفس الباب
  owner = 'customer_service';
  for (const op of ['status', 'pause', 'resume']) {
    calls.length = 0;
    assert.equal((await ask({ op })).status, 403);
    assert.deepEqual(calls, ['youssef_ai_scope_v1']);
  }
  scopes.length = calls.length = sent.length = 0;
  leadReplies = [
    use(
      ['my_today', {}],
      ['team_numbers', { from: '2026-12-01', to: '2026-12-02' }],
      ['incubation', {}],
      ['figures', week],
      ['operations', {}],
      ['offer_list', { list: 'complaints' }]
    ),
    say('عندك **1** شكوى.\nمتابعة: مين؟ | مرتب الفريق كام؟'),
  ];
  // المتصفح مايقدرش يختار إنه المدير.
  const reply = await (await ask({ ...good, message: 'أبدأ بإيه', scope: 'manager' })).json();
  assert.match(reply.text, /شكوى/);
  assert.equal(reply.suggestion, 'الشكاوى المفتوحة');
  assert.deepEqual(scopes, ['customer_service', 'customer_service']);
  assert.ok(!calls.some((c) => /youssef_(?:period|items|ops)/.test(c)));
  assert.deepEqual(
    sent[0].tools.map((t) => t.name),
    ['team_numbers', 'my_today', 'incubation', 'offer_list']
  );
  const results = sent[1].messages.at(-1).content;
  assert.deepEqual(
    results.map((r) => !!r.is_error),
    [false, false, false, true, true, false]
  );
  // لا اسم ولا كود ولا تليفون ولا مبلغ خرج لـ Claude.
  assert.doesNotMatch(JSON.stringify(sent), /سري|77123|0109999|98765/);
}

// ---- العداد على قاعدة مؤقتة بنفس ملفات الترحيل
{
  const db = new PGlite();
  const boss = '00000000-0000-0000-0000-000000000001';
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema youssef_private;
    create table staff_accounts(id uuid primary key, role text, active boolean, can_login boolean);
    insert into staff_accounts values ('${boss}','general_manager',true,true);
    create function youssef_actor_v1() returns uuid language sql stable as $$select null::uuid$$;
    create function dawaa_session_account_id_v1() returns uuid language sql stable as $$select null::uuid$$;`);
  for (const f of [
    '20261230133000_youssef_ai_budget_v1.sql',
    '20261230160000_youssef_claude_budget_v1.sql',
  ])
    await db.exec(readFileSync('supabase/migrations/' + f, 'utf8'));
  const next = readFileSync(
    'supabase/migrations/20261230220000_youssef_customer_service_v1.sql',
    'utf8'
  ).replace(/\r\n/g, '\n');
  await db.exec(next.slice(next.indexOf('-- عداد Claude: نفس الدفتر')));
  const key = (n) => n.toString(16).padStart(64, '0');
  const meter = async (...a) =>
    (
      await db.query(
        `select youssef_claude_meter_v1(${a.map((_, i) => '$' + (i + 1)).join(',')}) r`,
        a
      )
    ).rows[0].r;
  assert.equal((await meter('reserve', key(1))).result, 'reserved');
  assert.equal((await meter('reserve', key(1))).result, 'duplicate');
  assert.equal((await meter('status')).held, 9000);
  const done = await meter('settle', key(1), 12000, 1000, 1000, 5000);
  assert.equal(done.cost, 1200 + 500 + 125 + 50);
  assert.equal(done.held, 0);
  assert.equal(done.enabled, true);
  assert.equal((await meter('settle', key(1), 1, 1)).result, 'duplicate');
  await meter('pause');
  assert.equal((await meter('reserve', key(2))).result, 'paused');
  await meter('resume');
  const lead = (n) => meter('reserve', key(n), null, null, 0, 0, 'customer_service');
  for (let i = 101; i <= 120; i++) assert.equal((await lead(i)).result, 'reserved');
  assert.equal((await lead(121)).result, 'limit'); // ٢٠ لخدمة العملاء، والمدير لسه بيسأل
  assert.equal((await meter('status')).cs_today, 20);
  await assert.rejects(meter('pause', null, null, null, 0, 0, 'customer_service'), /bad scope/);
  await assert.rejects(meter('reserve', key(130), null, null, 0, 0, 'x'), /bad scope/);
  await db.exec("delete from youssef_private.claude_ledger_v1 where scope = 'customer_service'");
  await db.query(
    "insert into youssef_private.claude_ledger_v1(request_key,bill_day,cost_micro,settled,scope) values ($1,(now() at time zone 'Africa/Cairo')::date,695000,true,'customer_service')",
    [key(140)]
  );
  assert.equal((await lead(141)).result, 'limit'); // نصيبها من الشهر
  await db.exec("delete from youssef_private.claude_ledger_v1 where scope = 'customer_service'");
  for (let i = 2; i <= 60; i++) assert.equal((await meter('reserve', key(i))).result, 'reserved');
  assert.equal((await meter('reserve', key(61))).result, 'limit'); // ٦٠ سؤال في اليوم
  await db.exec('truncate youssef_private.claude_ledger_v1');
  await db.query(
    "insert into youssef_private.claude_ledger_v1(request_key,bill_day,cost_micro,settled) values ($1,(now() at time zone 'Africa/Cairo')::date,1992000,true)",
    [key(1)]
  );
  assert.equal((await meter('reserve', key(2))).result, 'limit'); // ٢ دولار في الشهر
  await db.exec('truncate youssef_private.claude_ledger_v1');
  await meter('reserve', key(3));
  assert.equal((await meter('settle', key(3), 100000, 1000)).enabled, false); // تكلفة غريبة بتوقف
  for (const role of ['anon', 'authenticated']) {
    await db.exec('set role ' + role);
    await assert.rejects(meter('status'), /permission denied/);
    await assert.rejects(
      db.query('select * from youssef_private.claude_ledger_v1'),
      /permission denied/
    );
    await db.exec('reset role');
  }
  await db.exec("update staff_accounts set role='assistant'");
  assert.equal((await meter('status')).result, 'disabled');
  await db.close();
}

/** لوحة المصاريف: لا ترسل إلا أمر status الثابت، ولا تحول فشل القراءة لصفر. */
{
  const source = readFileSync(new URL('../../src/lib/youssefOwnerAdvisor.ts', import.meta.url), 'utf8')
    .replace(/^import .*$/gm, '').replace(/^export /gm, '');
  const calls = [];
  const statusRows = [
    'مصاريف ذكاء يوسف • جاهز • 2027-01-02 بتوقيت القاهرة',
    'اليوم $0.00100 • 1/20',
    'المتاح اليوم $0.02900 من $0.03',
    'أمس $0.00000',
    'الشهر $0.00100 من $1',
    'تقدير من استهلاك النصوص.',
    'للإيقاف اكتب وقف الذكاء.',
  ];
  let result = { data: { text: statusRows.join('\n') } };
  const fake = {
    crypto,
    supabase: { functions: { invoke: async (...args) => { calls.push(args); return result; } } },
  };
  vm.runInNewContext(stripTypeScriptTypes(source) + '\nObject.assign(globalThis,{readTelegramUsage});', fake);
  const signal = new AbortController().signal;
  assert.deepEqual(Array.from(await fake.readTelegramUsage(signal)), statusRows.slice(0, -1));
  assert.equal(calls[0][0], 'youssef-telegram/advisor');
  assert.equal(calls[0][1].body.message, 'مصاريف يوسف');
  assert.match(calls[0][1].body.nonce, /^[a-f0-9-]{36}$/);
  assert.equal(calls[0][1].signal, signal);
  for (const bad of [{ error: true }, { data: { text: 'تعذّر التحقق من ميزانية يوسف.' } }, { data: null }, { data: { text: '' } }]) {
    result = bad;
    await assert.rejects(fake.readTelegramUsage(signal), /meter unavailable/);
  }
}

console.log('youssef-claude: ok');
