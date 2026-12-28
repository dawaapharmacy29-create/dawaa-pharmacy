import { supabase } from '@/lib/supabase';
import type { Branch } from '../youssefConversation';

// Same rules table as IncentiveMedicines. Read terms as recorded, never settle incentives here.
export async function readIncentiveList(branch: Branch, today: string) {
  let query = supabase
    .from('incentive_medicines')
    .select('product_code,product_name,branch,incentive_type,incentive_percent,incentive_value')
    .eq('active', true)
    .or('effective_date.is.null,effective_date.lte.' + today)
    .or('expiry_date.is.null,expiry_date.gte.' + today);
  if (branch) query = query.in('branch', [branch, 'الكل', 'كل الفروع', '']);
  const { data, error } = await query.order('product_name').limit(40);
  if (error || !data?.length) throw new Error('List unavailable');
  return data;
}
