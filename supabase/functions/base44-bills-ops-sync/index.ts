import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'jsr:@supabase/supabase-js@2';

// مزامنة دفتر «تسوية التحصيلات» (CollectionSettlementBatch) كامل من دواء بيلز → bills_collection_batches.
// تعمل الساعة 2 الضهر و2 بالليل عن طريق pg_cron + pg_net (20261209100000_integration_sync_cadence_stage1_v1).
// رحلات ووقفات المناديب (Trip / TripStop) اتشالت يوم 9/12/2026: محدش كان بيقراها.
// دواء بيلز اتنقل من بيز٤٤ لـ Lovable يوم 14/11/2026: بتقرا من صفحة القراءة بس اللي فيه بمفتاح
// dawaabills_export_key (زي مزامنة الخزن). SOURCE = 'base44' بيرجّع القراءة من بيز٤٤.
const SOURCE: 'lovable' | 'base44' = 'lovable';
const LOVABLE_EXPORT_URL = 'https://dawaabill.lovable.app/api/public/accountant-export';
const BASE44_APP_ID = '6a00735e63f2bcce7f4bb37e';
const BASE44_API_BASE = 'https://app.base44.com/api/apps';
const PAGE = 500;

function pageRequest(
  key: string,
  entity: string,
  sort: string,
  skip: number
): [string, RequestInit] {
  if (SOURCE === 'lovable')
    return [
      `${LOVABLE_EXPORT_URL}?entity=${entity}&sort=${sort}&limit=${PAGE}&skip=${skip}`,
      { headers: { 'x-export-key': key } },
    ];
  return [
    `${BASE44_API_BASE}/${BASE44_APP_ID}/entities/${entity}?sort=${sort}&limit=${PAGE}&skip=${skip}`,
    { headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' } },
  ];
}

async function fetchPages(key: string, entity: string, sort: string, limit: number) {
  const rows: Array<Record<string, unknown>> = [];
  const seen = new Set<string>();
  for (let skip = 0; skip < limit; skip += PAGE) {
    const res = await fetch(...pageRequest(key, entity, sort, skip));
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`${SOURCE} ${entity} error ${res.status}: ${body.slice(0, 300)}`);
    }
    const page = (await res.json()) as Array<Record<string, unknown>>;
    if (!Array.isArray(page)) throw new Error(`Invalid ${entity} response`);
    for (const row of page) {
      if (!row.id) throw new Error(`Invalid ${entity} row`);
      if (seen.has(String(row.id))) continue;
      seen.add(String(row.id));
      rows.push(row);
    }
    if (page.length < PAGE) return rows;
  }
  throw new Error(`Snapshot exceeds safe limit: ${entity}`);
}

Deno.serve(async (_req: Request) => {
  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const admin = createClient(supabaseUrl, serviceRoleKey);

  try {
    const { data: keyData, error: keyError } = await admin.rpc(
      SOURCE === 'lovable' ? 'get_dawaabills_export_key_v1' : 'get_base44_api_key_v1'
    );
    if (keyError || !keyData)
      throw new Error(`تعذر جلب مفتاح ${SOURCE}: ${keyError?.message || 'مفيش مفتاح مخزن'}`);

    const batches = await fetchPages(keyData as string, 'CollectionSettlementBatch', 'id', 200000);

    // An empty ledger argument leaves the ledger as it is.
    const { data: rpcJson, error: rpcError } = await admin.rpc('import_base44_bills_ops_v1', {
      p_batches: batches,
      p_trips: [],
      p_stops: [],
    });
    if (rpcError) throw new Error(`import_base44_bills_ops_v1 error: ${rpcError.message}`);

    const result = (rpcJson || {}) as Record<string, number>;
    await admin.from('base44_sync_run_log').insert({
      source: 'bills_ops',
      status: 'success',
      total: batches.length,
      matched: result.batches ?? null,
    });
    return new Response(JSON.stringify({ ok: true, result }), {
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await admin
      .from('base44_sync_run_log')
      .insert({ source: 'bills_ops', status: 'error', error_message: message });
    return new Response(JSON.stringify({ ok: false, error: message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
});
