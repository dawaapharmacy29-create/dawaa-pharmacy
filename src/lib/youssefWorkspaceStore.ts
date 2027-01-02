import { supabase } from '@/supabaseClient';
import type { ManagementPlan, Metric, RecordEntry } from './youssefManagement';
import type { Memory } from './youssefMemory';

// المحادثات والمهام المحفوظة ليوسف. المحادثات للمدير العام ومسئولة خدمة العملاء، وكل حساب بيشوف حاجته. المهام للمدير بس.
export type SavedMessage = {
  id: string;
  role: 'owner' | 'youssef';
  body: string;
  extra: Record<string, unknown>;
  created_at?: string;
};
export type ThreadSummary = {
  id: string;
  title: string;
  archived: boolean;
  created_at: string;
  updated_at: string;
  messages: number;
  preview: string | null;
};
export type SavedContext = Pick<Memory, 'entries' | 'itemCode'>;
export type SavedThread = {
  id: string;
  title: string;
  archived: boolean;
  context: Partial<SavedContext>;
  total: number;
  messages: SavedMessage[];
};
export type ItemKind = 'task' | 'decision' | 'reminder';
export type ItemStatus = 'open' | 'doing' | 'done' | 'cancelled';
export type ItemDraft = {
  id: string;
  kind: ItemKind;
  title: string;
  details: string;
  owner_name: string;
  branch: string | null;
  due_on: string | null;
  due_time: string | null;
  thread_id: string | null;
};
export type WorkItem = ItemDraft & {
  status: ItemStatus;
  history: {
    at: string;
    status?: ItemStatus;
    title?: string;
    event?: 'sent' | 'recalled' | 'reply';
    name?: string;
    reply?: StaffState;
    note?: string | null;
  }[];
  created_at: string;
  updated_at: string;
  assignee_staff_id: string | null;
  sent: {
    name: string;
    title: string;
    details: string;
    due_on: string | null;
    due_time?: string;
  } | null;
  sent_at: string | null;
  seen_at: string | null;
  staff_state: StaffState | null;
  staff_note: string;
  staff_at: string | null;
  /** حالة رسالة تليجرام للنسخة المبعوتة. فاضي = الموظف مش مربوط أو الخدمة مقفولة. */
  telegram?: 'queued' | 'sending' | 'sent' | 'failed' | 'uncertain' | 'skipped' | null;
};
export type TelegramTeam = {
  enabled: boolean;
  people: {
    staff_id: string;
    name: string;
    linked: boolean;
    shown: string | null;
    broken: boolean;
    waiting: boolean;
  }[];
};
export type StaffState = 'new' | 'doing' | 'done' | 'blocked';
export type TaskTarget = { staff_id: string; name: string; last_seen: string | null };

export const newId = () => crypto.randomUUID();

async function call<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(name, args);
  if (error)
    throw new Error(
      /Could not find the function|does not exist/i.test(error.message)
        ? 'حفظ يوسف مستني تحديث قاعدة البيانات.'
        : error.message || 'تعذّر الاتصال. جرّب تاني.'
    );
  return data as T;
}

export const listThreads = (search: string, archived: boolean) =>
  call<ThreadSummary[]>('youssef_threads_list_v1', {
    p_search: search || null,
    p_archived: archived,
  });
export const openThread = (id: string) => call<SavedThread>('youssef_thread_open_v1', { p_id: id });
export type TeamThread = ThreadSummary & { person: string };
/** محادثات خدمة العملاء للمدير. قراءة بس. */
export const teamThreads = (search: string) =>
  call<TeamThread[]>('youssef_team_threads_v1', { p_search: search || null });
export const openTeamThread = (id: string) =>
  call<SavedThread & { person: string }>('youssef_team_thread_v1', { p_id: id });
export const saveThread = (
  id: string,
  title: string,
  context: SavedContext,
  messages: SavedMessage[]
) =>
  call<void>('youssef_thread_save_v1', {
    p_id: id,
    p_title: title,
    p_context: context,
    p_messages: messages,
  });
export const updateThread = (id: string, change: { title?: string; archived?: boolean }) =>
  call<void>('youssef_thread_update_v1', {
    p_id: id,
    p_title: change.title ?? null,
    p_archived: change.archived ?? null,
  });
export const deleteThread = (id: string) => call<void>('youssef_thread_delete_v1', { p_id: id });
export const listItems = (closed: boolean) =>
  call<WorkItem[]>('youssef_items_list_v1', { p_closed: closed });
export const saveItem = (d: ItemDraft) =>
  call<void>('youssef_item_save_v1', {
    p_id: d.id,
    p_kind: d.kind,
    p_title: d.title,
    p_details: d.details,
    p_owner_name: d.owner_name,
    p_branch: d.branch,
    p_due_on: d.due_on,
    p_thread_id: d.thread_id,
    ...(d.due_time ? { p_due_time: d.due_time } : {}),
  });
export const setItemStatus = (id: string, status: ItemStatus) =>
  call<void>('youssef_item_status_v1', { p_id: id, p_status: status });
export const listTaskTargets = () => call<TaskTarget[]>('youssef_task_targets_v1');
/** من غير موظف = سحب المهمة منه. */
export const sendItem = (id: string, staffId: string | null) =>
  call<void>('youssef_item_send_v1', { p_id: id, p_staff_id: staffId });
export const telegramTeam = () => call<TelegramTeam>('youssef_tg_state_v1');
export const switchTelegram = (on: boolean) => call<void>('youssef_tg_switch_v1', { p_on: on });
/** مهمة تجربة على تليجرام المالك بس، حتى والإرسال مقفول. */
export const testTelegram = () => call<void>('youssef_tg_test_v1');
export const unlinkTelegram = (staffId: string) =>
  call<void>('youssef_tg_unlink_v1', { p_staff_id: staffId });
/** رابط لشخص واحد، مرة واحدة، ولمدة يوم. */
export const telegramLink = async (staffId: string) =>
  'https://t.me/YoussefDawaaBot?start=s_' +
  (await call<string>('youssef_tg_link_v1', { p_staff_id: staffId }));
export type MorningRow = {
  branch: string;
  code: string;
  name: string;
  days: number;
  qty: number;
  branch_qty: number;
  last_sale: string;
  other_qty: number;
  other_sold: number;
  cap: number;
};
export type MorningChoice = {
  id: string;
  key: string;
  decision: 'mine' | 'skip';
  title: string;
  details: string;
  stock_day: string | null;
  created_at: string;
  expires_at: string;
  lines: {
    code: string;
    name: string;
    qty: number | null;
    current_qty: number | null;
    sales: number;
    days: number;
    baseline: number;
    other_qty: number;
    other_sold: number;
    last_sale: string;
  }[];
};
export type MorningData = {
  stock_day: string | null;
  upload_id: string | null;
  made_at: string | null;
  sales_to: Record<string, string>;
  rows: MorningRow[];
  hidden: { key: string; codes: string[] }[];
  history: MorningChoice[];
  prior?: RecordEntry[];
};
export async function loadMorning() {
  const data = await call<MorningData>('youssef_morning_v1');
  if (!data || !Array.isArray(data.rows) || !Array.isArray(data.history) ||
      !Array.isArray(data.hidden) || !data.sales_to ||
      data.rows.some(row => !Number.isInteger(row.cap) || row.cap < 0)) {
    throw Error('بيانات المراجعة ناقصة. حدّث الصفحة وجرب تاني.');
  }
  return data;
}
export const markMorning = (
  key: string, action: MorningChoice['decision'], title: string, details: string,
  upload: string | null, lines: { code: string; qty: number | null }[]
) => call<string>('youssef_morning_mark_v1', {
  p_key: key, p_action: action, p_title: title, p_details: details, p_upload: upload,
  p_lines: lines.map(({code,qty}) => ({code,qty})),
});
export async function decisionMemory(branch:string,query:string,before:string|null) {
  const rows=await call<RecordEntry[]>('youssef_decision_memory_v1',{
    p_branch:branch||null,p_query:query,p_before:before
  });
  if(!Array.isArray(rows)||rows.some(r=>!r?.id||!Array.isArray(r.lines)))throw Error('تعذر قراءة سجل القرارات.');
  return rows;
}
export const recordLesson=(id:string,text:string)=>call<void>('youssef_decision_lesson_v1',{p_id:id,p_lesson:text});
export const trackWeek=(plan:ManagementPlan,metric:Metric,title:string,details:string)=>
  call<string>('youssef_track_week_v1',{
    p_branch:plan.branch,p_metric:metric,p_day:plan.day,p_net:plan.now.net,
    p_invoices:plan.now.invoices,p_title:title,p_details:details,
  });
export const undoMorning = (id: string) => call<void>('youssef_morning_undo_v1', { p_id:id });
export type DayEvidence={branch:string;day:string;invoices:number;net:number|null;top:number|null;complete:boolean};
export async function reviewSalesDays(){
  const rows=await call<DayEvidence[]>('youssef_review_days_v1');
  if(!Array.isArray(rows))throw Error('تعذّرت مطابقة المبيعات.');
  return rows;
}
export const salesUploadState = (day: string) =>
  call<{ branch: string; uploaded_at: string | null; complete: boolean }[]>(
    'youssef_sales_upload_state_v1',
    { p_day: day }
  );

type Line = {
  /** رد من Claude: بيرجعله تاني لما المحادثة المحفوظة تتفتح. */
  ai?: boolean;
  id: number;
  role: 'owner' | 'youssef';
  text: string;
  busy?: boolean;
  table?: { headers: string[]; rows: unknown[][]; metric?: number };
  products?: unknown[];
  source?: string;
  href?: string;
  linkLabel?: string;
  suggestion?: string;
  savedAt?: string;
};

/** بيحفظ النص والجدول والمصدر. الأصناف المرشحة للتصميم مابتتحفظش عشان رصيدها وسعرها بيتغيروا. */
export function toSaved(line: Line, id: string): SavedMessage {
  const extra: Record<string, unknown> = {};
  if (line.table)
    extra.table = {
      headers: line.table.headers,
      rows: line.table.rows.slice(0, 100),
      metric: line.table.metric,
    };
  if (line.source) extra.source = line.source;
  if (line.href?.startsWith('/')) {
    extra.href = line.href;
    extra.linkLabel = line.linkLabel;
  }
  if (line.products?.length) extra.design = true;
  if (line.ai) extra.ai = true;
  return { id, role: line.role, body: line.text.slice(0, 12000), extra };
}

/** الرد القديم بيرجع زي ما اتقال وقتها. زر التصميم بيعيد الطلب من الأول بالرصيد والسعر الحاليين. */
export function fromSaved(messages: SavedMessage[], first: number): Line[] {
  let asked = '';
  return messages.map((m, i) => {
    if (m.role === 'owner') asked = m.body;
    const e = m.extra || {};
    const table = e.table as Line['table'];
    return {
      id: first + i,
      role: m.role,
      text: m.body,
      savedAt: m.created_at,
      table: table && Array.isArray(table.headers) && Array.isArray(table.rows) ? table : undefined,
      source: typeof e.source === 'string' ? e.source : undefined,
      href: typeof e.href === 'string' && /^\/(?!\/)/.test(e.href) ? e.href : undefined,
      linkLabel: typeof e.linkLabel === 'string' ? e.linkLabel : undefined,
      suggestion: e.design === true && asked ? asked : undefined,
      ai: e.ai === true || undefined,
    };
  });
}

export function threadTitle(lines: Line[]) {
  const first =
    lines
      .find((l) => l.role === 'owner')
      ?.text.replace(/\s+/g, ' ')
      .trim() || 'محادثة';
  return first.length > 70 ? first.slice(0, 69) + '…' : first;
}
