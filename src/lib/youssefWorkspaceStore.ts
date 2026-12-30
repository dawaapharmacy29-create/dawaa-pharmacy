import { supabase } from '@/supabaseClient';
import type { DecisionWatch } from './youssefDecisions';
import { branches } from './youssefConversation';
import type { Memory } from './youssefMemory';

// المحادثات والمهام المحفوظة ليوسف. القاعدة بتسمح للمدير العام بس، وكل حساب بيشوف حاجته.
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
  decision_watch?: DecisionWatch | null;
  id: string;
  kind: ItemKind;
  title: string;
  details: string;
  owner_name: string;
  branch: string | null;
  due_on: string | null;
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
  sent: { name: string; title: string; details: string; due_on: string | null } | null;
  sent_at: string | null;
  seen_at: string | null;
  staff_state: StaffState | null;
  staff_note: string;
  staff_at: string | null;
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
export const startDecision = (d: ItemDraft) => {
  if (d.kind !== 'decision' || !d.decision_watch) throw Error('راجع بيانات المتابعة.');
  return call<void>('youssef_decision_start_v1', {
    p_id: d.id,
    p_title: d.title,
    p_details: d.details,
    p_owner_name: d.owner_name,
    p_branch: d.branch,
    p_thread_id: d.thread_id,
    p_day: d.decision_watch.day,
    p_baseline: d.decision_watch.baseline,
    p_metric: d.decision_watch.metric,
  });
};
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
  });
export const setItemStatus = (id: string, status: ItemStatus) =>
  call<void>('youssef_item_status_v1', { p_id: id, p_status: status });
export const listTaskTargets = () => call<TaskTarget[]>('youssef_task_targets_v1');
/** من غير موظف = سحب المهمة منه. */
export const sendItem = (id: string, staffId: string | null) =>
  call<void>('youssef_item_send_v1', { p_id: id, p_staff_id: staffId });
export const salesUploadState = (day: string) =>
  call<{ branch: string; uploaded_at: string | null; complete: boolean }[]>(
    'youssef_sales_upload_state_v1',
    { p_day: day }
  );

type Line = {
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
  reviewContext?: import('./youssefReviewLanguage').ReviewContext;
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
  if (line.reviewContext) extra.reviewContext = line.reviewContext;
  if (line.source) extra.source = line.source;
  if (line.href?.startsWith('/')) {
    extra.href = line.href;
    extra.linkLabel = line.linkLabel;
  }
  if (line.products?.length) extra.design = true;
  return { id, role: line.role, body: line.text.slice(0, 12000), extra };
}

/** الرد القديم بيرجع زي ما اتقال وقتها. زر التصميم بيعيد الطلب من الأول بالرصيد والسعر الحاليين. */
export function fromSaved(messages: SavedMessage[], first: number): Line[] {
  let asked = '';
  return messages.map((m, i) => {
    if (m.role === 'owner') asked = m.body;
    const e = m.extra || {};
    const ctx = e.reviewContext as Line['reviewContext'];
    const table = e.table as Line['table'];
    return {
      id: first + i,
      role: m.role,
      text: m.body,
      savedAt: m.created_at,
      reviewContext:
        m.role === 'youssef' &&
        ctx &&
        ['ideas', 'review', 'results'].includes(ctx.mode) &&
        (ctx.branch === null || branches.includes(ctx.branch))
          ? { mode: ctx.mode, branch: ctx.branch }
          : undefined,
      table: table && Array.isArray(table.headers) && Array.isArray(table.rows) ? table : undefined,
      source: typeof e.source === 'string' ? e.source : undefined,
      href: typeof e.href === 'string' && /^\/(?!\/)/.test(e.href) ? e.href : undefined,
      linkLabel: typeof e.linkLabel === 'string' ? e.linkLabel : undefined,
      suggestion: e.design === true && asked ? asked : undefined,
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
