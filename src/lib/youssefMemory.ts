import {
  branches,
  cairoToday,
  subjects,
  validPeriod,
  type Branch,
  type Period,
  type Question,
} from './youssefConversation';

const week = 7 * 86400000;
type Entry = Question & { at: number };
export type Memory = {
  entries: Entry[];
  history?: { entries: Entry[]; itemCode?: string }[];
  preference?: { branch: Branch; at: number };
  temporary?: boolean;
  options?: { concise: boolean; hidePrice: boolean };
  itemCode?: string;
};

const allowedBranch = (b: unknown) => b === null || branches.some((name) => name === b);
const fresh = (at: number) =>
  Number.isSafeInteger(at) && at > Date.now() - week && at <= Date.now();

function range(p: Period | null, today: string) {
  if (p === null) return null;
  if (!validPeriod(p, today)) throw new Error('Invalid period');
  return { startDate: p.startDate, endDate: p.endDate };
}

// Project a strict allowlist on both read and write. Never persist any chat, figures, employee or draft fields.
export function activeMemory(memory: Memory): Memory {
  const today = cairoToday();
  const entries: Entry[] = [];
  for (const item of memory.entries.slice(0, 8)) {
    if (
      !item ||
      !fresh(item.at) ||
      !allowedBranch(item.branch) ||
      typeof item.topic !== 'string' ||
      !Object.prototype.hasOwnProperty.call(subjects, item.topic)
    )
      continue;
    try {
      const period = range(item.period, today);
      const comparison =
        item.comparison === 'branches' ? 'branches' : range(item.comparison, today);
      entries.push({ topic: item.topic, branch: item.branch, period, comparison, at: item.at });
    } catch {
      continue;
    }
  }
  const pref = memory.preference;
  const preference =
    pref && allowedBranch(pref.branch) && Number.isSafeInteger(pref.at) && pref.at <= Date.now()
      ? { branch: pref.branch, at: pref.at }
      : undefined;
  const options = memory.options
    ? { concise: memory.options.concise === true, hidePrice: memory.options.hidePrice === true }
    : undefined;
  const itemCode =
    entries[0]?.topic === 'stock' &&
    typeof memory.itemCode === 'string' &&
    /^\d{2,8}$/.test(memory.itemCode)
      ? memory.itemCode
      : undefined;
  const history = Array.isArray(memory.history)
    ? memory.history.slice(0, 10).flatMap((h) => {
        if (!Array.isArray(h?.entries)) return [];
        const safe = activeMemory({ entries: h.entries, itemCode: h.itemCode });
        return safe.entries.length ? [{ entries: safe.entries, itemCode: safe.itemCode }] : [];
      })
    : [];
  return { entries, preference, options, itemCode, history: history.length ? history : undefined };
}

export function saveMemory(key: string, memory: Memory): Memory {
  const data = activeMemory(memory);
  try {
    if (!key) return { ...data, temporary: true };
    if (!data.entries.length && !data.history?.length && !data.preference && !data.options)
      localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(data));
    const expected =
      !data.entries.length && !data.history?.length && !data.preference && !data.options
        ? null
        : JSON.stringify(data);
    if (localStorage.getItem(key) !== expected) return { ...data, temporary: true };
    return data;
  } catch {
    return { ...data, temporary: true };
  }
}

export function readMemory(key: string): Memory {
  if (!key) return { entries: [], temporary: true };
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return { entries: [] };
    const parsed = activeMemory(JSON.parse(raw));
    return JSON.stringify(parsed) === raw ? parsed : saveMemory(key, parsed);
  } catch {
    return { entries: [], temporary: true };
  }
}
