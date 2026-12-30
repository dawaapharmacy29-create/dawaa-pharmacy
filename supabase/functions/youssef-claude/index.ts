import Anthropic from 'npm:@anthropic-ai/sdk@1.25.0';
import { answer, expense, type Turn } from './brain.ts';

// المدير العام بس، من جلسة التطبيق نفسها. المفتاح في أسرار السيرفر ومابيظهرش في أي رد.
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
    const allowed = await rpc(
      'youssef_ai_manager_v1',
      {},
      anon,
      { 'x-dawaa-session-token': session },
      4500
    ).catch(() => false);
    if (allowed !== true) return out({}, 403);

    const { op, message, history = [], nonce } = JSON.parse(raw);
    const key = (Deno.env.get('YOUSSEF_ANTHROPIC_API_KEY') || '').trim();
    if (op !== undefined) {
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
    return out(
      await answer(message.trim(), history, {
        ready: !!client,
        today: cairo(),
        create: (body) => client!.messages.create(body as any) as Promise<Bag>,
        read: (name, args) => rpc(name, args, server),
        meter: (step, args = {}) =>
          rpc(
            'youssef_claude_meter_v1',
            { p_op: step, p_key: requestKey, ...args },
            server,
            {},
            5000
          ),
      })
    );
  } catch {
    return out({}, 503);
  }
});
