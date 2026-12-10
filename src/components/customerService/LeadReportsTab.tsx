import { useCallback, useEffect, useState } from 'react';
import { Copy, Loader2, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { followupLabel } from '@/lib/customerServiceTasks/leadCustomers';
import { loadReport, reportText, type FollowupReport } from '@/lib/customerServiceTasks/leadWorkspace';
import { cleanCustomerName } from '@/lib/customerServiceTasks/tasks';

// «التقارير» عند مسئولة خدمة العملاء: متابعاتها هي، ومتابعات الفريق لكل واحدة، وكل قايمة بمجموعاتها،
// في الفترة اللي تختارها؛ وتحت نص جاهز تنسخه وتبعته.

const n = (x: number | null | undefined) => Math.round(x ?? 0).toLocaleString('ar-EG');
const pct = (a: number, b: number) => (b > 0 ? `${n((a / b) * 100)}٪` : '—');
const short = (branch: string) => branch.replace('فرع ', '');

function addDays(day: string, days: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** The pay cycle runs from the 26th to the 25th. */
function cycleStart(today: string): string {
  const [y, m, d] = today.split('-').map(Number);
  const start = d >= 26 ? new Date(Date.UTC(y, m - 1, 26)) : new Date(Date.UTC(y, m - 2, 26));
  return start.toISOString().slice(0, 10);
}

function Box({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-xl bg-[var(--dawaa-theme-surface-2,rgba(0,0,0,0.03))] p-2 text-center">
      <div className="text-[11px] font-bold opacity-70">{label}</div>
      <div className="text-lg font-black">{value}</div>
      {sub ? <div className="text-[11px] font-bold opacity-70">{sub}</div> : null}
    </div>
  );
}

export default function LeadReportsTab({ today }: { today: string }) {
  const periods = [
    { key: 'today', label: 'النهارده', from: today, to: today },
    { key: 'week', label: 'آخر ٧ أيام', from: addDays(today, -6), to: today },
    { key: 'cycle', label: 'الدورة دي', from: cycleStart(today), to: today },
    { key: 'month', label: 'آخر ٣٠ يوم', from: addDays(today, -29), to: today },
  ];
  const [period, setPeriod] = useState('cycle');
  const [custom, setCustom] = useState({ from: addDays(today, -6), to: today });
  const range = period === 'custom' ? custom : periods.find((p) => p.key === period) ?? periods[2];
  const periodLabel = period === 'custom' ? 'فترة مختارة' : (periods.find((p) => p.key === period)?.label ?? '');
  const [report, setReport] = useState<FollowupReport | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (from: string, to: string) => {
    setLoading(true);
    try {
      setReport(await loadReport(from, to));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'تعذر تحميل التقرير');
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load(range.from, range.to);
  }, [load, range.from, range.to]);

  const lead = report?.lead;
  const team = (report?.team ?? []).filter((t) => t.tasks > 0);
  const teamTotal = team.reduce(
    (s, t) => ({ tasks: s.tasks + t.tasks, done: s.done + t.done, answered: s.answered + t.answered, returned: s.returned + t.returned }),
    { tasks: 0, done: 0, answered: 0, returned: 0 }
  );

  return (
    <div className="space-y-3" dir="rtl">
      <div className="flex flex-wrap items-center gap-2">
        {periods.map((p) => (
          <button
            key={p.key}
            type="button"
            className={`${period === p.key ? 'btn-primary' : 'btn-secondary'} rounded-full px-3 py-1 text-xs`}
            onClick={() => setPeriod(p.key)}
          >
            {p.label}
          </button>
        ))}
        <button
          type="button"
          className={`${period === 'custom' ? 'btn-primary' : 'btn-secondary'} rounded-full px-3 py-1 text-xs`}
          onClick={() => setPeriod('custom')}
        >
          فترة تانية
        </button>
        <button
          type="button"
          className="btn-secondary mr-auto"
          onClick={() => void load(range.from, range.to)}
          aria-label="تحديث"
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
        </button>
      </div>
      {period === 'custom' ? (
        <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
          من
          <input
            type="date"
            className="input-field text-xs"
            value={custom.from}
            max={custom.to}
            onChange={(e) => e.target.value && setCustom({ ...custom, from: e.target.value })}
          />
          لـ
          <input
            type="date"
            className="input-field text-xs"
            value={custom.to}
            min={custom.from}
            max={today}
            onChange={(e) => e.target.value && setCustom({ ...custom, to: e.target.value })}
          />
          <span className="text-[var(--dawaa-theme-muted)]">(لحد ٣ شهور)</span>
        </div>
      ) : null}

      {!report || !lead ? (
        loading ? (
          <div className="flex justify-center p-8">
            <Loader2 className="animate-spin" />
          </div>
        ) : null
      ) : (
        <>
          <div className="dawaa-card p-3">
            <div className="mb-2 text-base font-black">الفريق</div>
            {team.length ? (
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead>
                    <tr className="font-black">
                      <th className="p-1">مين</th>
                      <th className="p-1">مهام</th>
                      <th className="p-1">خلّصت</th>
                      <th className="p-1">ردّوا</th>
                      <th className="p-1">رسايل</th>
                      <th className="p-1">طلب / هيشتري / سجّل</th>
                      <th className="p-1">شكاوي</th>
                      <th className="p-1">رجعوا اشتروا</th>
                    </tr>
                  </thead>
                  <tbody className="font-bold">
                    {team.map((t) => (
                      <tr key={t.staff_account_id} className="border-t border-[var(--dawaa-theme-border)]">
                        <td className="p-1 font-black">{t.name ?? '—'}</td>
                        <td className="p-1">{n(t.tasks)}</td>
                        <td className="p-1">
                          {n(t.done)} ({pct(t.done, t.tasks)})
                        </td>
                        <td className="p-1">{n(t.answered)}</td>
                        <td className="p-1">{n(t.messages)}</td>
                        <td className="p-1">{n(t.positive)}</td>
                        <td className="p-1">{n(t.complaints)}</td>
                        <td className="p-1">{n(t.returned)}</td>
                      </tr>
                    ))}
                    <tr className="border-t-2 border-[var(--dawaa-theme-border)] font-black">
                      <td className="p-1">الفريق كله</td>
                      <td className="p-1">{n(teamTotal.tasks)}</td>
                      <td className="p-1">
                        {n(teamTotal.done)} ({pct(teamTotal.done, teamTotal.tasks)})
                      </td>
                      <td className="p-1">{n(teamTotal.answered)}</td>
                      <td className="p-1" colSpan={3} />
                      <td className="p-1">{n(teamTotal.returned)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="text-xs font-bold text-[var(--dawaa-theme-muted)]">مفيش مهام للفريق في الفترة دي.</div>
            )}
            <div className="mt-1 text-[11px] font-bold text-[var(--dawaa-theme-muted)]">
              «رجعوا اشتروا» = العميل اشترى من نفس الفرع خلال ٣٠ يوم بعد يوم المهمة.
            </div>
          </div>

          <div className="dawaa-card space-y-2 p-3">
            <div className="text-base font-black">متابعاتي</div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Box label="عملاء كلمتهم" value={n(lead.customers)} sub={`${n(lead.followups)} متابعة`} />
              <Box label="ردّوا" value={n(lead.answered)} sub={pct(lead.answered, lead.customers)} />
              <Box label="واتساب / مردّش" value={`${n(lead.whatsapp)} / ${n(lead.no_answer)}`} />
              <Box
                label="رجعوا اشتروا"
                value={n(lead.returned)}
                sub={`${n(lead.returned_value)} ج خلال ٣٠ يوم`}
              />
            </div>
            {lead.rows.length ? (
              <details>
                <summary className="cursor-pointer text-xs font-black">كل متابعاتي في الفترة ({n(lead.rows.length)})</summary>
                <ul className="mt-1 space-y-1">
                  {lead.rows.map((r) => (
                    <li key={`${r.at}|${r.code}`} className="text-xs font-bold">
                      {r.at.slice(0, 10)} · {short(r.branch)} ·{' '}
                      {r.name ? cleanCustomerName(r.name, r.code) : `عميل ${r.code}`} ({r.code}) ·{' '}
                      {followupLabel(r)}
                      {r.note ? ` · ${r.note}` : ''}
                      {r.list ? ` · ${r.list}` : ''}
                      {r.next_on ? ` · تاني ${r.next_on}` : ''}
                      {r.returned ? ' · رجع اشترى ✓' : ''}
                      {r.staff ? ` · ${r.staff}` : ''}
                    </li>
                  ))}
                </ul>
              </details>
            ) : (
              <div className="text-xs font-bold text-[var(--dawaa-theme-muted)]">مفيش متابعات متسجلة في الفترة دي.</div>
            )}
          </div>

          {report.lists.map((l) =>
            l.groups?.length ? (
              <div key={l.id} className="dawaa-card p-3">
                <div className="mb-2 text-base font-black">
                  قايمة {l.name} · {short(l.branch)}
                </div>
                <table className="w-full text-right text-xs">
                  <thead>
                    <tr className="font-black">
                      <th className="p-1">المجموعة</th>
                      <th className="p-1">عملاء</th>
                      <th className="p-1">اتكلمتي معاهم</th>
                      <th className="p-1">ردّوا</th>
                      <th className="p-1">رجعوا اشتروا</th>
                    </tr>
                  </thead>
                  <tbody className="font-bold">
                    {l.groups.map((g) => (
                      <tr key={g.group} className="border-t border-[var(--dawaa-theme-border)]">
                        <td className="p-1">{g.group}</td>
                        <td className="p-1">{n(g.customers)}</td>
                        <td className="p-1">
                          {n(g.contacted)} ({pct(g.contacted, g.customers)})
                        </td>
                        <td className="p-1">{n(g.answered)}</td>
                        <td className="p-1">{n(g.returned)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null
          )}

          <div className="dawaa-card space-y-2 p-3">
            <div className="flex items-center gap-2">
              <div className="text-base font-black">التقرير لصاحب الصيدلية</div>
              <button
                type="button"
                className="btn-primary mr-auto inline-flex items-center gap-1 text-sm"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(reportText(report, periodLabel));
                    toast.success('اتنسخ');
                  } catch {
                    toast.error('تعذر النسخ، علّمي النص وانسخيه');
                  }
                }}
              >
                <Copy className="h-4 w-4" /> انسخي
              </button>
            </div>
            <details>
              <summary className="cursor-pointer text-xs font-bold text-[var(--dawaa-theme-muted)]">اعرضي النص</summary>
              <pre className="mt-1 whitespace-pre-wrap rounded-xl bg-[var(--dawaa-theme-surface-2,rgba(0,0,0,0.03))] p-2 text-xs font-bold">
                {reportText(report, periodLabel)}
              </pre>
            </details>
          </div>
        </>
      )}
    </div>
  );
}
