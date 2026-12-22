import { supabase } from '@/lib/supabase';

// The doctors' publishing site (GitHub Pages) reports here: migration 20261222032732.

export interface CampaignSlot {
  slot: number;
  items: number;
  by: string | null;
  at: string | null;
}
export interface CampaignDoctor {
  id: string;
  name: string;
  has_code: boolean;
  locked: boolean;
}
/** An item the site hides: `by` is the doctor who pressed «خلص», null when the stock file shows none left. */
export interface CampaignOutItem {
  code: string;
  title: string;
  next_day: string;
  by: string | null;
  at: string | null;
}
export interface CampaignBranch {
  name: string;
  slots: CampaignSlot[];
  doctors: CampaignDoctor[];
  out: CampaignOutItem[];
}
export interface CampaignAdminState {
  day: string;
  stock_day: string | null;
  plan_until: string | null;
  branches: CampaignBranch[];
  history: Array<{ day: string; done: number; total: number }>;
}

export const CAMPAIGN_SITE_URL = 'https://dawaapharmacy29-create.github.io/dawaa-hikayat/';
export const CAMPAIGN_SLOT_TIMES = ['1 الضهر', '5 العصر', '8 بالليل'];

export async function loadCampaignAdminState() {
  const { data, error } = await supabase.rpc('campaign_admin_state_v1');
  if (error) throw error;
  return data as CampaignAdminState;
}

/** Makes a new code for a doctor and returns it once; the old one stops working. */
export async function issueCampaignCode(staffId: string) {
  const { data, error } = await supabase.rpc('campaign_issue_code_v1', { p_staff: staffId });
  if (error) throw error;
  return String(data);
}

export function campaignErrorMessage(error: unknown) {
  const message = String((error as { message?: string })?.message ?? error ?? '');
  if (message.includes('not_authorized')) return 'الصفحة دي للمدير العام بس';
  if (message.includes('invalid_doctor')) return 'الدكتور ده مش من دكاترة الفرعين الشغالين';
  return 'حصلت مشكلة، جرّب تاني';
}
