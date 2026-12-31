import { useCallback, useEffect, useState } from 'react';
import {
  listTaskTargets,
  switchTelegram,
  telegramLink,
  telegramTeam,
  testTelegram,
  unlinkTelegram,
  type TaskTarget,
  type TelegramTeam,
} from '@/lib/youssefWorkspaceStore';
import { button } from './ReplyTools';

/** ربط الموظفين ببوت يوسف وتشغيل الإرسال. قبل تحديث القاعدة مابيظهرش. */
export default function TeamTelegram() {
  const [team, setTeam] = useState<TelegramTeam | null>(null);
  const [targets, setTargets] = useState<TaskTarget[]>([]);
  const [open, setOpen] = useState(false);
  const [pick, setPick] = useState('');
  const [link, setLink] = useState<{ name: string; url: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [tested, setTested] = useState(false);
  const [sure, setSure] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(
    () =>
      telegramTeam()
        .then(setTeam)
        .catch(() => setTeam(null)),
    []
  );
  useEffect(() => void load(), [load]);
  useEffect(() => {
    if (open && !targets.length)
      void listTaskTargets()
        .then(setTargets)
        .catch(() => setError('تعذّر تحميل أسماء الموظفين.'));
  }, [open, targets.length]);
  if (!team) return null;
  async function run(job: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    setSure('');
    try {
      await job();
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر التنفيذ. جرّب تاني.');
    } finally {
      setBusy(false);
    }
  }
  const linked = team.people.filter((p) => p.linked).length;
  return (
    <section aria-label="تليجرام الموظفين" className="dawaa-card rounded-2xl p-3 text-sm">
      <button
        type="button"
        aria-expanded={open}
        className="flex min-h-10 w-full items-center justify-between gap-3 text-start font-bold"
        onClick={() => setOpen(!open)}
      >
        <span>مهام الموظفين على تليجرام</span>
        <span className="dawaa-caption text-xs">
          {team.enabled ? 'شغال' : 'مقفول'} · مربوط {linked.toLocaleString('ar-EG')}
        </span>
      </button>
      {open && (
        <div className="mt-2 space-y-3">
          <p className="dawaa-caption text-xs leading-5">
            {team.enabled
              ? 'المهمة بتوصل للموظف المربوط أول ما تبعتها. لو مردش بيتفكر مرة، وبعدها بيوصلك تنبيه. والملخص بيوصلك ٩ بالليل.'
              : 'مقفول: مفيش أي رسالة بتطلع لحد. المهام بتظهر جوه التطبيق بس.'}
          </p>
          {error && (
            <p role="alert" className="dawaa-alert dawaa-alert--danger text-sm">
              {error}
            </p>
          )}
          <div className="space-y-2">
            <button
              type="button"
              className={button + ' yw-btn--on'}
              disabled={busy}
              onClick={() => {
                setTested(false);
                void run(async () => {
                  await testTelegram();
                  setTested(true);
                });
              }}
            >
              جرّبها عليا
            </button>
            <p role="status" className="dawaa-caption text-xs leading-5">
              {tested
                ? 'بعتلك مهمة تجربة. افتح بوت يوسف على تليجرام واضغط على الأزرار.'
                : 'بتوصلك إنت بس على تليجرام. مفيش موظف بيوصله حاجة.'}
            </p>
          </div>
          {team.people.map((p) => (
            <div
              key={p.staff_id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-2 text-xs"
            >
              <span>
                <strong>{p.name}</strong>
                {' · '}
                {p.linked
                  ? p.broken
                    ? 'قفل البوت، محتاج يفتحه تاني'
                    : 'مربوط' + (p.shown ? ' باسم «' + p.shown + '»' : '')
                  : p.waiting
                    ? 'مستني يفتح الرابط'
                    : 'الرابط انتهى'}
              </span>
              <button
                type="button"
                className={button}
                disabled={busy}
                onClick={() =>
                  sure === p.staff_id
                    ? void run(() => unlinkTelegram(p.staff_id))
                    : setSure(p.staff_id)
                }
              >
                {sure === p.staff_id ? 'تأكيد الفصل' : 'افصل'}
              </button>
            </div>
          ))}
          <div className="flex flex-wrap items-end gap-2">
            <label className="block min-w-40 flex-1 text-xs font-bold">
              اربط موظف
              <select
                className="dawaa-input mt-1 w-full rounded-xl px-3 py-2 text-sm"
                value={pick}
                onChange={(e) => {
                  setPick(e.target.value);
                  setLink(null);
                }}
              >
                <option value="">اختار الاسم</option>
                {targets.map((t) => (
                  <option key={t.staff_id} value={t.staff_id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className={button}
              disabled={busy || !pick}
              onClick={() =>
                void run(async () => {
                  const url = await telegramLink(pick);
                  setCopied(false);
                  setLink({ name: targets.find((t) => t.staff_id === pick)?.name || '', url });
                })
              }
            >
              اعمل رابط
            </button>
          </div>
          {link && (
            <div className="rounded-xl border p-2 text-xs leading-5">
              <p>
                الرابط ده لـ <strong>{link.name}</strong> بس، ولمرة واحدة، وصالح يوم. ابعته في رسالة
                خاصة.
              </p>
              <p dir="ltr" className="my-1 break-all">
                {link.url}
              </p>
              <button
                type="button"
                className={button}
                onClick={() =>
                  void navigator.clipboard
                    .writeText(
                      'افتح الرابط ده من موبايلك واضغط Start عشان مهام الإدارة توصلك على تليجرام:\n' +
                        link.url
                    )
                    .then(() => setCopied(true))
                    .catch(() => setError('المتصفح منع النسخ.'))
                }
              >
                {copied ? 'اتنسخ' : 'انسخ الرسالة'}
              </button>
            </div>
          )}
          <button
            type="button"
            className={button + (sure === 'switch' ? ' yw-btn--on' : '')}
            disabled={busy}
            onClick={() =>
              team.enabled || sure === 'switch'
                ? void run(() => switchTelegram(!team.enabled))
                : setSure('switch')
            }
          >
            {team.enabled
              ? 'وقف الإرسال على تليجرام'
              : sure === 'switch'
                ? 'تأكيد: ابدأ الإرسال للمربوطين'
                : 'شغّل الإرسال'}
          </button>
        </div>
      )}
    </section>
  );
}
