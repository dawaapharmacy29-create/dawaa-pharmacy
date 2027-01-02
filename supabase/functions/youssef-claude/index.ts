import Anthropic from 'npm:@anthropic-ai/sdk@1.25.0';
import { answer, expense, type Live, type Turn } from './brain.ts';
import { CS_READS, customerService } from './cs.ts';

// المدير العام، ومسئولة خدمة العملاء بأدواتها هي بس. الاتنين من جلسة التطبيق نفسها. المفتاح في أسرار السيرفر ومابيظهرش في أي رد.
const PROJECT = (Deno.env.get('SUPABASE_URL') || '').replace(/\/$/, '');
const ORIGINS = [
  'https://dawaa-pharmacy.vercel.app',
  'https://dawaa-pharmacy-dawaapharmacy29-creates-projects.vercel.app',
];
type Bag = Record<string, any>;

const named = (list: string, single: string) =>
  JSON.parse(Deno.env.get(list) || '{}')?.default || Deno.env.get(single) || '';
const bearer = (key: string) => (/^sb_/.test(key) ? {} : { Authorization: 'Bearer ' + key });
async function rpc(
  name: string,
  args: Bag,
  key: string,
  extra: Record<string, string> = {},
  wait = 9000
) {
  const res = await fetch(PROJECT + '/rest/v1/rpc/' + name, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(wait),
    headers: { apikey: key, 'Content-Type': 'application/json', ...bearer(key), ...extra },
    body: JSON.stringify(args),
  });
  if (!res.ok) throw new Error('rpc');
  return await res.json();
}
const cairo = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format();
async function sha(s: string) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const turns = (value: unknown): value is Turn[] =>
  Array.isArray(value) &&
  value.length <= 6 &&
  value.length % 2 === 0 &&
  value.every(
    (t, i) =>
      t &&
      t.role === (i % 2 ? 'assistant' : 'user') &&
      typeof t.text === 'string' &&
      t.text.trim() &&
      t.text.length <= 1200
  );

Deno.serve(async (req: Request) => {
  const origin = req.headers.get('origin') || '';
  if (!ORIGINS.includes(origin)) return new Response('{}', { status: 403 });
  const headers = {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST,OPTIONS',
    'Access-Control-Allow-Headers':
      'content-type,authorization,apikey,x-client-info,x-dawaa-session-token,x-dawaa-user-id,x-supabase-api-version',
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    Vary: 'Origin',
  };
  const out = (data: Bag, status = 200) => new Response(JSON.stringify(data), { status, headers });
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  const session = req.headers.get('x-dawaa-session-token') || '';
  if (req.method !== 'POST' || session.length < 32 || session.length > 512) return out({}, 403);
  try {
    const raw = await req.text();
    if (raw.length > 12000) return out({}, 400);
    const anon = named('SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY');
    const server = named('SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY');
    if (!anon || !server) return out({}, 503);
    const mine = { 'x-dawaa-session-token': session };
    const scope = await rpc('youssef_ai_scope_v1', {}, anon, mine, 4500).catch(() => null);
    if (scope !== 'manager' && scope !== 'customer_service') return out({}, 403);
    const lead = scope === 'customer_service';

    const { op, message, history = [], nonce, live } = JSON.parse(raw);
    const key = (Deno.env.get('YOUSSEF_ANTHROPIC_API_KEY') || '').trim();
    if (op !== undefined) {
      // المصاريف والإيقاف للمدير بس.
      if (lead) return out({}, 403);
      if (!['status', 'pause', 'resume'].includes(op)) return out({}, 400);
      return out({
        text: expense(await rpc('youssef_claude_meter_v1', { p_op: op }, server), !!key),
      });
    }
    if (
      typeof message !== 'string' ||
      !message.trim() ||
      message.length > 600 ||
      !turns(history) ||
      typeof nonce !== 'string' ||
      !/^[a-f0-9-]{36}$/.test(nonce)
    )
      return out({}, 400);
    // من غير مفتاح التطبيق بيرجع لرده المجاني.
    if (!key) return out({}, 503);
    const requestKey = await sha('youssef-claude-v1/' + nonce);
    // إعادة المحاولة التلقائية مقفولة عشان كل سؤال يتحسب مرة واحدة.
    const client = key ? new Anthropic({ apiKey: key, maxRetries: 0, timeout: 20000 }) : null;
    const think = (emit?: (event: Live) => void) =>
      answer(
        message.trim(),
        history,
        {
          ready: !!client,
          today: cairo(),
          emit,
          create: async (body, onText) => {
            if (!onText) return (await client!.messages.create(body as any)) as Bag;
            const stream = client!.messages.stream(body as any, {
              signal: AbortSignal.timeout(20000),
            });
            stream.on('text', onText);
            return (await stream.finalMessage()) as Bag;
          },
          // خدمة العملاء بتقرا بجلستها وبالمفتاح العام، يعني بنفس صلاحيتها في التطبيق بالظبط.
          read: (name, args) => {
            if (!lead) return rpc(name, args, server);
            if (!CS_READS.includes(name)) throw Error('not allowed');
            return rpc(name, args, anon, mine);
          },
          meter: (step, args = {}) =>
            rpc(
              'youssef_claude_meter_v1',
              { p_op: step, p_key: requestKey, p_scope: scope, ...args },
              server,
              {},
              5000
            ),
        },
        lead ? customerService : undefined
      );
    if (live !== true) return out(await think());

    const encoder = new TextEncoder();
    let open = true;
    const body = new ReadableStream({
      async start(controller) {
        const send = (event: Bag) => {
          if (!open) return;
          try {
            controller.enqueue(encoder.encode('data: ' + JSON.stringify(event) + '\n\n'));
          } catch {
            open = false;
          }
        };
        try {
          send({ type: 'done', ...(await think(send)) });
        } catch {
          send({ type: 'error' });
        }
        if (open) controller.close();
      },
      // لو الشاشة اتقفلت، السؤال بيكمل عشان المصاريف تتسجل صح.
      cancel() {
        open = false;
      },
    });
    return new Response(body, {
      headers: { ...headers, 'Content-Type': 'text/event-stream; charset=utf-8' },
    });
  } catch {
    return out({}, 503);
  }
});
