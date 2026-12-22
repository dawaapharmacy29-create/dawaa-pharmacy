import { supabase } from '@/lib/supabase';

// The doctors' publishing site (GitHub Pages) reports here: migrations 20261222032732 and 20261222124238.

export interface CampaignSlot {
  slot: number;
  items: number;
  by: string | null;
  at: string | null;
}
export interface CampaignDoctor {
  id: string;
  name: string;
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
  /** Private part of the branch link; whoever has it can record under any name in the branch. */
  link_key: string;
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

export function campaignBranchLink(branch: CampaignBranch) {
  const key = branch.name === 'فرع الشامي' ? 'shami' : 'shukri';
  return `${CAMPAIGN_SITE_URL}#k=${key}.${branch.link_key}`;
}

/** Replaces the branch link; the old one stops working. */
export async function renewCampaignLink(branchName: string) {
  const { error } = await supabase.rpc('campaign_new_link_v1', { p_branch: branchName });
  if (error) throw error;
}

export function campaignErrorMessage(error: unknown) {
  const message = String((error as { message?: string })?.message ?? error ?? '');
  if (message.includes('not_authorized')) return 'الصفحة دي للمدير العام بس';
  return 'حصلت مشكلة، جرّب تاني';
}
