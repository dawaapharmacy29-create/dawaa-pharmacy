import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { supabase } from '@/supabaseClient';
import { leadView, type LeadRaw } from '@/components/customerService/lead/draft';
import type { LeadActions, SaveResult } from '@/components/customerService/lead/model';
import {
  generateDueBatches,
  reviewErrorMessage,
  searchReviewCandidates,
} from '@/lib/evaluationLab/reviewSamples';
import { toLeadRaw, toSale, type LeadPreviewData } from './leadPreview';

// الحفظ الحقيقي لصفحات المسئولة: كل زرار بيتسجّل في السيرفر، وبعده الصفحة بتقرا الأرقام من جديد.

type Live = LeadPreviewData & { last: string | null };
export type LeadSave = { action: string; id: string | null; data: Record<string, unknown> };

const KIND: Record<string, string> = { شكر: 'thanks', اقتراح: 'note', شكوى: 'complaint' };
const OUTCOME: Record<string, string> = {
  تمام: 'fine',
  هيشتري: 'will_buy',
  'عايز صنف': 'want_item',
  'عنده مشكلة': 'problem',
};
const DAYS: Record<string, number> = {
  بكرة: 1,
  'بعد ٣ أيام': 3,
  'بعد أسبوع': 7,
  'بعد أسبوعين': 14,
};
const ROUTE: Record<string, string> = {
  للفريق: 'team',
  'هتابعها أنا': 'self',
  'مش محتاجة': 'skip',
};

/** رقم مصري للواتساب: ‏01xxxxxxxxx ← ‏201xxxxxxxxx. */
export function whatsappNumber(phone: string): string {
  const digits = phone.replace(/\D/g, '').replace(/^00/, '');
  return digits.startsWith('20') ? digits : `20${digits.replace(/^0/, '')}`;
}

/** كلام الصفحة ← أمر الحفظ اللي السيرفر بيفهمه. */
export function leadCommands(
  send: (s: LeadSave) => SaveResult
): Omit<LeadActions, 'undo' | 'contact' | 'findCamera'> {
  const go = (action: string, id: string | null, data: Record<string, unknown> = {}) =>
    send({ action, id, data });
  return {
    linkComplaint: (id, code) => go('complaint_link', id, { code }),
    replyComplaint: (id, text) => go('complaint_reply', id, { text }),
    closeComplaint: (id, text, happy) =>
      go(happy ? 'complaint_close' : 'complaint_try', id, { text }),
    addOpinion: (code, kind, text) => go('opinion', null, { code, kind: KIND[kind], text }),
    answerRequest: (id, answer, note) => go('request_answer', id, { answer, note }),
    remindRequest: (id) => go('request_remind', id),
    linkRequest: (id, code) => go('request_link', id, { code }),
    talkedDoctor: (id) => go('doctor_talk', id),
    logVip: (id, reach, outcome, text, next) => {
      const cut = id.lastIndexOf(':');
      return go('vip_call', null, {
        branch: id.slice(0, cut),
        code: id.slice(cut + 1),
        reach,
        outcome: OUTCOME[outcome] ?? null,
        text,
        days: next ? DAYS[next] : null,
      });
    },
    routeGroup: (id, action, code) => go('group_route', id, { route: ROUTE[action], code }),
    rateQuality: (id, result, text) => go('quality', id, { result, text }),
    remindTeam: (branch) => go('team_remind', branch),
    rateChat: (id, rates, text, share) => go('chat', id, { rates, text, share }),
    skipChat: (id, text) => go('chat_skip', id, { text }),
    rateCamera: (id, criteria, text) => go('camera', id, { criteria, text }),
    swapCamera: (id, text) => go('camera_swap', id, { text }),
    pickCamera: (id) => go('camera_pick', id),
  };
}

const rpc = async <T>(name: string, args: Record<string, unknown> = {}): Promise<T> => {
  const { data, error } = await supabase.rpc(name as never, args as never);
  if (error)
    throw new Error(
      /Failed to fetch|NetworkError/i.test(error.message)
        ? 'النت قطع. اتأكدي إن الحاجة اتسجلت قبل ما تعيديها'
        : reviewErrorMessage(error.message)
    );
  return data as T;
};

export function useLeadLive() {
  const [data, setData] = useState<{ raw: LeadRaw; last: string | null } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const running = useRef(false);

  const read = useCallback(async (draw: boolean) => {
    const d = await rpc<Live>('dawaa_cs_lead_workspace_v1', { p_draw: draw });
    setData({ raw: toLeadRaw(d), last: d.last });
  }, []);
  const load = useCallback(async () => {
    setError('');
    try {
      // سحب بيعات الكاميرا لو مانجحش، باقي الشغل يفتح عادي
      await generateDueBatches().catch(() => 0);
      await read(true);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [read]);
  useEffect(() => void load(), [load]);

  const run = useCallback(
    async (name: string, args: Record<string, unknown>, say: (label: string) => string) => {
      if (running.current) return 'استني لحظة، بيحفظ';
      running.current = true;
      setBusy(true);
      try {
        const { label } = await rpc<{ label: string }>(name, args);
        toast.success(say(label));
        // اللي اتحفظ اتحفظ: لو القراية بعده وقعت، مانقولش إن الحفظ فشل
        await read(false).catch(() => toast.error('اتحفظ، بس الأرقام ماتحدثتش. افتحي الصفحة تاني'));
        return null;
      } catch (e) {
        toast.error((e as Error).message);
        return (e as Error).message;
      } finally {
        running.current = false;
        setBusy(false);
      }
    },
    [read]
  );

  const act = useMemo<LeadActions>(
    () => ({
      ...leadCommands((s) =>
        run(
          'dawaa_cs_lead_save_v1',
          { p_action: s.action, p_id: s.id, p_data: s.data },
          (label) => label
        )
      ),
      undo: () => run('dawaa_cs_lead_undo_v1', {}, (label) => `رجعنا في: ${label}`),
      contact: (kind, phone) => {
        if (kind === 'call') window.location.href = `tel:${phone}`;
        else window.open(`https://wa.me/${whatsappNumber(phone)}`, '_blank', 'noopener');
      },
      findCamera: async (day, branch, time) => {
        const rows = await searchReviewCandidates('invoice', { day, branch, time });
        return rows.filter((r) => !r.sampled).map(toSale);
      },
    }),
    [run]
  );
  const state = useMemo(() => (data ? { ...leadView(data.raw), last: data.last } : null), [data]);
  return { state, act, busy, error, load };
}
