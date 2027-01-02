import { supabase } from '@/supabaseClient';

// المهام اللي الإدارة بعتتها للموظف اللي داخل دلوقتي. القاعدة بتحدد صاحب الحساب من جلسة الدخول.
export type OwnerTaskState = 'new' | 'doing' | 'done' | 'blocked';
export type StaffTask = {
  id: string;
  title: string;
  details: string;
  due_on: string | null;
  due_time?: string | null;
  sent_at: string;
  seen_at: string | null;
  state: OwnerTaskState;
  note: string;
};

export async function listMyOwnerTasks(): Promise<StaffTask[]> {
  const { data, error } = await supabase.rpc('my_owner_tasks_v1');
  if (error) throw new Error(error.message);
  return (data || []) as StaffTask[];
}

export async function answerOwnerTask(
  id: string,
  state: Exclude<OwnerTaskState, 'new'> | 'seen',
  note = ''
) {
  const { error } = await supabase.rpc('my_owner_task_update_v1', {
    p_id: id,
    p_state: state,
    p_note: note,
  });
  if (error) throw new Error(error.message);
}
