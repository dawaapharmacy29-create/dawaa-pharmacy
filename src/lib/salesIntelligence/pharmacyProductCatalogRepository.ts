import {
  buildCanonicalProduct,
  countNormalizedNames,
  type RawProductRow,
} from './pharmacyProducts/canonicalProduct';
import {
  buildPharmacyProductIndex,
  type PharmacyProductIndex,
} from './pharmacyProducts/pharmacyProductResolverV2';
import { normalizePharmacyText } from './pharmacyProducts/pharmacyNormalization';

// Reading the whole catalog costs ~13 database pages, so one client reuses it for a short while.
// The limit keeps a long-lived server instance from missing newly synced products or prices.
export const PRODUCT_CATALOG_TTL_MS = 10 * 60 * 1000;
const catalogCache = new WeakMap<
  object,
  { promise: Promise<PharmacyProductIndex>; loadedAt: number }
>();

async function fetchAllProductRows(supabaseClient: any): Promise<RawProductRow[]> {
  const rows: RawProductRow[] = [];
  const pageSize = 1000;
  let from = 0;

  for (;;) {
    const { data, error } = await supabaseClient
      .from('products')
      .select('id,name,product_code,normalized_name,category,price,source')
      .order('id', { ascending: true })
      .range(from, from + pageSize - 1);
    if (error) throw error;

    const page = (data ?? [])
      .filter((row: any) => row?.id && row?.name && row?.product_code)
      .map((row: any) => ({
        id: String(row.id),
        name: String(row.name),
        product_code: String(row.product_code),
        normalized_name: String(row.normalized_name ?? row.name),
        category: row.category == null ? null : String(row.category),
        price: row.price,
        source: String(row.source ?? 'products'),
      })) satisfies RawProductRow[];

    rows.push(...page);
    if ((data ?? []).length < pageSize) break;
    from += pageSize;
  }

  return rows;
}

export async function fetchPharmacyProductIndex(
  supabaseClient: any,
  options: { forceRefresh?: boolean } = {}
): Promise<PharmacyProductIndex> {
  const cacheable = Boolean(supabaseClient) && typeof supabaseClient === 'object';
  const cached = cacheable ? catalogCache.get(supabaseClient) : undefined;
  if (!options.forceRefresh && cached && Date.now() - cached.loadedAt < PRODUCT_CATALOG_TTL_MS) {
    return cached.promise;
  }

  const promise = (async () => {
    const rows = await fetchAllProductRows(supabaseClient);
    const counts = countNormalizedNames(rows);
    const catalog = rows.map((row) =>
      buildCanonicalProduct(row, counts, normalizePharmacyText)
    );
    return buildPharmacyProductIndex(catalog);
  })();

  if (cacheable) catalogCache.set(supabaseClient, { promise, loadedAt: Date.now() });

  try {
    return await promise;
  } catch (error) {
    if (cacheable && catalogCache.get(supabaseClient)?.promise === promise) {
      catalogCache.delete(supabaseClient);
    }
    throw error;
  }
}
