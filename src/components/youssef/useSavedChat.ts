import { useCallback, useEffect, useRef, useState } from 'react';
import {
  newId,
  saveThread,
  threadTitle,
  toSaved,
  type SavedContext,
} from '@/lib/youssefWorkspaceStore';

type Line = Parameters<typeof toSaved>[0];
type Thread = { id: string; stored: boolean };
export type SaveState = 'idle' | 'saving' | 'saved' | 'failed';

/** بيحفظ كل رسالة مرة واحدة أول ما تكتمل. لو النت قطع، الرسايل بتفضل مستنية وبتتبعت مع اللي بعدها. */
export function useSavedChat(lines: Line[], context: SavedContext) {
  const thread = useRef<Thread>({ id: newId(), stored: false });
  const ids = useRef(new Map<number, string>());
  const stored = useRef(new Set<number>());
  const queue = useRef<Promise<void>>(Promise.resolve());
  const [state, setState] = useState<SaveState>('idle');
  const [attempt, setAttempt] = useState(0);

  const begin = useCallback((next?: Thread, known: { line: number; id: string }[] = []) => {
    thread.current = next || { id: newId(), stored: false };
    for (const k of known) {
      ids.current.set(k.line, k.id);
      stored.current.add(k.line);
    }
    setState(next?.stored ? 'saved' : 'idle');
  }, []);

  useEffect(() => {
    const start = lines.findIndex((l) => l.role === 'owner');
    if (start < 0) return;
    const target = thread.current;
    const batch = lines.slice(start).filter((l) => !l.busy && l.text);
    if (batch.every((l) => stored.current.has(l.id))) return;
    const title = threadTitle(lines);
    setState('saving');
    queue.current = queue.current.then(async () => {
      try {
        for (;;) {
          const part = batch.filter((l) => !stored.current.has(l.id)).slice(0, 40);
          if (!part.length) break;
          await saveThread(
            target.id,
            title,
            { entries: context.entries, itemCode: context.itemCode },
            part.map((l) => {
              if (!ids.current.has(l.id)) ids.current.set(l.id, newId());
              return toSaved(l, ids.current.get(l.id)!);
            })
          );
          target.stored = true;
          part.forEach((l) => stored.current.add(l.id));
        }
        if (thread.current === target) setState('saved');
      } catch {
        if (thread.current === target) setState('failed');
      }
    });
    // السياق بيتحفظ مع الرسالة اللي غيرته، فمش محتاج حفظ لوحده.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lines, attempt]);

  return {
    state,
    begin,
    retry: () => setAttempt((n) => n + 1),
    current: () => thread.current,
    /** للربط بمهمة: المحادثة لازم تكون اتحفظت فعلًا. */
    storedId: () => (thread.current.stored ? thread.current.id : null),
  };
}
