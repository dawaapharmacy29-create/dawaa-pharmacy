import { supabase } from '@/supabaseClient';

// حضانة العملاء (المرحلة التانية، صاحب الصيدلية 2026-12-04): كل شهر كل فرع بياخد دفعة من العملاء اللي بيقلّوا أو
// بطّلوا، ١٠٠ نشتغل عليهم و٢٥ نسيبهم من غير تواصل (مجموعة ضابطة) لمدة ٣ شهور. كل واحد بياخد عرض على حسب هو بيشتري
// إيه، ومكالماته بتنزل في شيت خدمة العملاء، وكل ليلة بيتحسب اشترى بكام من ساعة ما دخل.

export type IncubationSegment =
  | 'chronic'
  | 'baby'
  | 'cosmetic'
  | 'supplement'
  | 'home_care'
  | 'acute'
  | 'general';

export const SEGMENT_LABELS: Record<IncubationSegment, string> = {
  chronic: 'علاج شهري',
  baby: 'أم وطفل',
  cosmetic: 'تجميل وعناية',
  supplement: 'فيتامينات ومكملات',
  home_care: 'رعاية منزلية',
  acute: 'روشتات عادية',
  general: 'مش معروف',
};

export const STAGE_LABELS: Record<string, string> = {
  at_risk: 'بيقلّ',
  lapsed: 'غايب ٢–٤ شهور',
  lost: 'بطّل',
};

export type IncubationOffer = {
  segment: IncubationSegment;
  title: string;
  offer_text: string;
  discount_pct: number;
  free_delivery: boolean;
  gift: string | null;
  updated_by: string | null;
};

export type IncubationCohort = {
  cohort_month: string;
  branch: string;
  arm: 'incubate' | 'control';
  members: number;
  started_on: string;
  returned: number;
  returned_twice: number;
  reached: number;
  closed: number;
  spend_30: number;
  spend_60: number;
  spend_90: number;
  baseline_month: number;
  total_90: number;
  days_in: number;
};

export type IncubationMember = {
  id: string;
  cohort_month: string;
  branch: string;
  code: string;
  name: string | null;
  phone: string | null;
  arm: 'incubate' | 'control';
  entry_stage: string;
  tier: string;
  segment: IncubationSegment;
  top_items: string | null;
  offer_text: string | null;
  entry_note: string | null;
  baseline_month: number;
  started_on: string;
  ends_on: string;
  status: 'active' | 'ended' | 'closed' | 'removed';
  answered_calls: number;
  attempts: number;
  last_call_day: string | null;
  last_outcome: string | null;
  leave_reason: string | null;
  leave_note: string | null;
  first_buy_after: string | null;
  visits_after: number;
  spend_90: number;
};

export type IncubationData = {
  today: string;
  month: string;
  offers: IncubationOffer[];
  cohorts: IncubationCohort[];
  segments: Array<{
    segment: IncubationSegment;
    arm: string;
    members: number;
    returned: number;
    spend_90: number;
  }>;
  reasons: Array<{ leave_reason: string; n: number }>;
  members: IncubationMember[];
};

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

function fail(message: string): Error {
  if (/function .* does not exist|Could not find the function/i.test(message))
    return new Error('الصفحة لسه مستنية تحديث قاعدة البيانات');
  return new Error(message || 'حصلت مشكلة في الاتصال، جرّب تاني');
}

export async function loadIncubation(month: string | null = null): Promise<IncubationData> {
  const { data, error } = await supabase.rpc('dawaa_cs_incubation_v1', { p_month: month });
  if (error) throw fail(error.message);
  const d = data as IncubationData;
  return {
    ...d,
    offers: d.offers ?? [],
    cohorts: (d.cohorts ?? []).map((c) => ({
      ...c,
      members: num(c.members),
      returned: num(c.returned),
      returned_twice: num(c.returned_twice),
      reached: num(c.reached),
      closed: num(c.closed),
      spend_30: num(c.spend_30),
      spend_60: num(c.spend_60),
      spend_90: num(c.spend_90),
      baseline_month: num(c.baseline_month),
      total_90: num(c.total_90),
      days_in: num(c.days_in),
    })),
    segments: d.segments ?? [],
    reasons: d.reasons ?? [],
    members: d.members ?? [],
  };
}

export async function startCohort(
  branch: string,
  size: number,
  control: number
): Promise<{ members: number; arms: Record<string, number>; segments: Record<string, number> }> {
  const { data, error } = await supabase.rpc('dawaa_cs_incubation_start_v1', {
    p_branch: branch,
    p_size: size,
    p_control: control,
  });
  if (error) throw fail(error.message);
  return data as {
    members: number;
    arms: Record<string, number>;
    segments: Record<string, number>;
  };
}

export async function saveOffers(offers: IncubationOffer[]): Promise<void> {
  const { error } = await supabase.rpc('dawaa_cs_incubation_offers_save_v1', {
    p_rows: offers.map((o) => ({
      segment: o.segment,
      offer_text: o.offer_text,
      discount_pct: o.discount_pct,
      free_delivery: o.free_delivery,
      gift: o.gift,
    })),
  });
  if (error) throw fail(error.message);
}

export async function setMemberStatus(
  id: string,
  status: 'active' | 'removed',
  note: string | null
): Promise<void> {
  const { error } = await supabase.rpc('dawaa_cs_incubation_member_status_v1', {
    p_id: id,
    p_status: status,
    p_note: note,
  });
  if (error) throw fail(error.message);
}

/** The result of one branch's cohort: the incubated against the control group (the difference is what the calls did). */
export function cohortLift(
  incubate: IncubationCohort | undefined,
  control: IncubationCohort | undefined
) {
  const rate = (c?: IncubationCohort) => (c && c.members ? c.returned / c.members : null);
  const ri = rate(incubate);
  const rc = rate(control);
  return {
    returnRate: ri,
    controlRate: rc,
    /** Extra customers who came back because of the incubation (out of the incubated). */
    extraReturned:
      incubate && ri != null && rc != null ? Math.round((ri - rc) * incubate.members) : null,
    /** Extra sales over 90 days per incubated customer, against the control group. */
    extraPerMember: incubate && control ? incubate.spend_90 - control.spend_90 : null,
  };
}
