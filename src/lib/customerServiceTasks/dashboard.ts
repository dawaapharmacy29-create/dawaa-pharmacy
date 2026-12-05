import { supabase } from '@/supabaseClient';

// لوحة مسئولة خدمة العملاء (صاحب الصيدلية 2026-12-05، المرحلة ٣): أداء كل واحدة في الفريق من أول الدورة، والأيام
// اللي فرع ماخلصش فيها حاجة، والحضانة (هي قصاد الفريق قصاد الضابطة)، والطلبات، وشغلها هي.

export type DashboardPerson = {
  staff_account_id: string;
  name: string;
  is_lead: boolean;
  /** false = left the work (account closed), like نور 30/11. */
  active: boolean;
  tasks: number;
  done: number;
  reached: number;
  complaints: number;
  bought_after: number;
  doctor_tasks: number;
  doctor_done: number;
  inc_tasks: number;
  inc_done: number;
  inc_reached: number;
  days_worked: number;
  quality: number | null;
  quality_n: number;
  routed: number;
  routed_done: number;
};

export type DashboardDay = { day: string; branch: string; tasks: number; done: number };

export type IncubationGroup = 'control' | 'lead' | 'team' | 'not_reached';
export type DashboardIncubation = {
  branch: string;
  group: IncubationGroup;
  members: number;
  returned: number;
  spend_90: number;
};

export type DashboardRequests = {
  branch: string;
  total: number;
  bought: number;
  answered: number;
  closed: number;
  stuck: number;
};

export type DashboardData = {
  from: string;
  to: string;
  today: string;
  lead: string | null;
  people: DashboardPerson[];
  days: DashboardDay[];
  incubation: DashboardIncubation[];
  incubation_calls: Array<{ who: 'lead' | 'team'; tasks: number; done: number; reached: number }>;
  requests: DashboardRequests[];
  followups: { total: number; with_task: number; skipped: number; stranded: number; done: number };
  lead_work: {
    routed: number;
    reviewed: number;
    samples: number;
    checklist_days: number;
    work_days: number;
  };
  /** Group messages per doctor in the period, and how many came with no customer code or phone. */
  doctor_codes: DoctorCodes[];
};

export type DoctorCodes = {
  branch: string;
  doctor: string;
  followups: number;
  requests: number;
  total: number;
  no_code: number;
};

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
function numbers<T extends Record<string, unknown>>(row: T, keep: string[] = []): T {
  const out: Record<string, unknown> = { ...row };
  for (const [k, v] of Object.entries(row))
    if (
      !keep.includes(k) &&
      (typeof v === 'number' || (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v)))
    )
      out[k] = num(v);
  return out as T;
}

export async function loadDashboard(
  from?: string | null,
  to?: string | null
): Promise<DashboardData> {
  const { data, error } = await supabase.rpc('dawaa_cs_lead_dashboard_v1', {
    p_from: from ?? null,
    p_to: to ?? null,
  });
  if (error) {
    if (/function .* does not exist|Could not find the function/i.test(error.message))
      throw new Error('الصفحة لسه مستنية تحديث قاعدة البيانات');
    throw new Error(error.message || 'حصلت مشكلة في الاتصال، جرّب تاني');
  }
  const d = data as DashboardData;
  return {
    ...d,
    people: (d.people ?? []).map((p) => ({
      ...numbers(p, ['staff_account_id', 'name']),
      quality: p.quality == null ? null : num(p.quality),
    })),
    days: (d.days ?? []).map((x) => ({ ...x, tasks: num(x.tasks), done: num(x.done) })),
    incubation: (d.incubation ?? []).map((x) => numbers(x, ['branch'])),
    incubation_calls: (d.incubation_calls ?? []).map((x) => numbers(x)),
    requests: (d.requests ?? []).map((x) => numbers(x, ['branch'])),
    doctor_codes: (d.doctor_codes ?? []).map((x) => numbers(x, ['branch', 'doctor'])),
    followups: numbers(d.followups ?? { total: 0, with_task: 0, skipped: 0, stranded: 0, done: 0 }),
    lead_work: numbers(
      d.lead_work ?? { routed: 0, reviewed: 0, samples: 0, checklist_days: 0, work_days: 0 }
    ),
  };
}

/** Whole percent, or null when there is nothing to divide by. */
export function pct(part: number, whole: number): number | null {
  return whole > 0 ? Math.round((part / whole) * 100) : null;
}

export type DayCell = {
  day: string;
  tasks: number;
  done: number;
  rate: number | null;
  friday: boolean;
};

/**
 * Every day of the period for one branch, the days with no tasks included (a day nobody uploaded the sheet shows
 * as empty, not missing).
 */
export function branchDays(
  days: DashboardDay[],
  branch: string,
  from: string,
  to: string
): DayCell[] {
  const byDay = new Map(days.filter((d) => d.branch === branch).map((d) => [d.day, d]));
  const out: DayCell[] = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += 86400000) {
    const day = new Date(t).toISOString().slice(0, 10);
    const d = byDay.get(day);
    const tasks = d?.tasks ?? 0;
    const done = d?.done ?? 0;
    out.push({ day, tasks, done, rate: pct(done, tasks), friday: new Date(t).getUTCDay() === 5 });
  }
  return out;
}

/** The days a branch had tasks and nobody finished any (the today is left out: the day is not over). */
export function deadDays(cells: DayCell[], today: string): DayCell[] {
  return cells.filter((c) => c.day < today && c.tasks > 0 && c.done === 0);
}

export type IncubationRow = {
  group: IncubationGroup;
  members: number;
  returned: number;
  rate: number | null;
  spend: number;
};
const GROUP_ORDER: IncubationGroup[] = ['lead', 'team', 'not_reached', 'control'];

/** The incubation groups over the chosen branch (or both), in a fixed order: her calls, the team's, nobody, control. */
export function incubationRows(
  rows: DashboardIncubation[],
  branch: string | null
): IncubationRow[] {
  return GROUP_ORDER.map((group) => {
    const g = rows.filter((r) => r.group === group && (!branch || r.branch === branch));
    const members = g.reduce((s, r) => s + r.members, 0);
    const returned = g.reduce((s, r) => s + r.returned, 0);
    return {
      group,
      members,
      returned,
      rate: pct(returned, members),
      spend: g.reduce((s, r) => s + r.spend_90, 0),
    };
  });
}

const ar = (v: number) => v.toLocaleString('ar-EG');

export type Flag = { tone: 'danger' | 'warning'; text: string };

/** What the lead should look at for one person: few tasks done, almost nobody reached, low quality. */
export function personFlags(p: DashboardPerson): Flag[] {
  const flags: Flag[] = [];
  if (p.is_lead || !p.active) return flags;
  const done = pct(p.done, p.tasks);
  if (done != null && done < 30)
    flags.push({ tone: 'danger', text: `مخلّصة ${ar(done)}٪ بس من الشيت` });
  else if (done != null && done < 60)
    flags.push({ tone: 'warning', text: `مخلّصة ${ar(done)}٪ من الشيت` });
  const reached = pct(p.reached, p.done);
  if (p.done >= 20 && reached != null && reached < 25)
    flags.push({ tone: 'warning', text: `الرد ${ar(reached)}٪ بس من اللي اتكلموا` });
  if (p.quality != null && p.quality_n >= 3 && p.quality < 60)
    flags.push({ tone: 'danger', text: `الجودة ${ar(p.quality)} من ١٠٠` });
  if (p.doctor_tasks > 0 && p.doctor_done < p.doctor_tasks / 2)
    flags.push({
      tone: 'warning',
      text: `حالات الدكاترة ${ar(p.doctor_done)} من ${ar(p.doctor_tasks)}`,
    });
  return flags;
}
