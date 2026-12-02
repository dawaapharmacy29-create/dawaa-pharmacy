import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  cairoToday,
  listWorkRuleIncidents,
  listWorkRules,
  recordWorkRuleIncident,
  reverseWorkRuleIncident,
  rulesForGroup,
  workRuleGroupOf,
  WORK_RULE_GROUP_LABEL,
  WORK_RULE_STATUS_LABEL,
  WORK_RULES_APPLICATION,
  type WorkRule,
  type WorkRuleGroup,
  type WorkRuleIncident,
} from '@/lib/payroll/workRulesService';

type Employee = {
  staff_id: string;
  name: string;
  branch: string;
  role: string | null;
  delivery: boolean;
};

const CARD =
  'rounded-2xl border border-gray-100 bg-white p-3 shadow-sm dark:border-slate-800 dark:bg-slate-900';
const MUTED = 'text-gray-500 dark:text-slate-400';
const INPUT =
  'w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100';
const BTN = 'rounded-xl px-3 py-2 text-sm font-bold disabled:opacity-50';

const cycleOf = (date: string) => {
  const [y, m, d] = date.split('-').map(Number);
  if (d < 26) return date.slice(0, 7);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
};
const minusDay = (date: string) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
};
const pounds = (value: number) => `${Math.round(value).toLocaleString('ar-EG')} ج`;
const dayLabel = (date: string) => `${Number(date.slice(8))}/${Number(date.slice(5, 7))}`;

/** Record the owner's work rules (rewards and penalties) and see this cycle's, per employee. */
export default function WorkRulesTab({ employees }: { employees: ReadonlyArray<Employee> }) {
  const today = cairoToday();
  const cycle = cycleOf(today);
  const [rules, setRules] = useState<WorkRule[]>([]);
  const [incidents, setIncidents] = useState<WorkRuleIncident[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [staffId, setStaffId] = useState('');
  const [ruleCode, setRuleCode] = useState('');
  const [date, setDate] = useState(today);
  const [note, setNote] = useState('');
  const [catalogGroup, setCatalogGroup] = useState<WorkRuleGroup>('doctor');

  const load = useCallback(async () => {
    try {
      const [catalog, rows] = await Promise.all([listWorkRules(), listWorkRuleIncidents(cycle)]);
      setRules(catalog);
      setIncidents(rows);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [cycle]);
  useEffect(() => {
    void load();
  }, [load]);

  const people = useMemo(
    () =>
      employees
        .map((employee) => ({ ...employee, group: workRuleGroupOf(employee) }))
        .filter((employee) => employee.group)
        .sort(
          (a, b) => a.branch.localeCompare(b.branch, 'ar') || a.name.localeCompare(b.name, 'ar')
        ),
    [employees]
  );
  const person = people.find((p) => p.staff_id === staffId) || null;
  const choices = useMemo(() => rulesForGroup(rules, person?.group || null), [rules, person]);
  const rule = choices.find((r) => r.code === ruleCode) || null;
  const visible = useMemo(() => {
    const ids = new Set(employees.map((e) => e.staff_id));
    return incidents.filter((row) => ids.has(row.staff_id));
  }, [incidents, employees]);
  const totals = useMemo(() => {
    let rewards = 0;
    let penalties = 0;
    for (const row of visible) {
      if (row.status !== 'charged') continue;
      if (row.rule_kind === 'reward') rewards += row.applied_amount;
      else penalties += row.applied_amount;
    }
    return { rewards, penalties };
  }, [visible]);

  const save = async () => {
    if (!person || !rule) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const row = await recordWorkRuleIncident({
        staffId: person.staff_id,
        ruleCode: rule.code,
        date,
        note,
      });
      const label =
        row.status === 'charged'
          ? `${rule.rule_kind === 'reward' ? 'مكافأة' : 'جزاء'} ${pounds(Number(row.applied_amount))}${row.doubled ? ' (بالضعف، المرة ' + row.occurrence + ')' : ''}`
          : WORK_RULE_STATUS_LABEL[row.status];
      setNotice(`اتسجل على ${person.name}: ${rule.title} · ${label}`);
      setRuleCode('');
      setNote('');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const reverse = async (row: WorkRuleIncident) => {
    const reason = window.prompt(
      `سبب إلغاء «${row.title}» على ${row.staff_name}؟ (مثلًا: اعتراض مقبول من مدير الفرع)`
    );
    if (!reason || reason.trim().length < 3) return;
    setBusy(true);
    try {
      await reverseWorkRuleIncident(row.id, reason.trim());
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3" dir="rtl">
      <div className={CARD}>
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-base font-black">تسجيل مكافأة أو جزاء</h2>
          <span className={`text-xs ${MUTED}`}>
            بيتسجل على مرتب شهر {cycle} · المبلغ بينزل لوحده من القايمة
          </span>
        </div>
        <div className="grid gap-2 md:grid-cols-4">
          <select
            className={INPUT}
            value={staffId}
            onChange={(e) => {
              setStaffId(e.target.value);
              setRuleCode('');
            }}
          >
            <option value="">الموظف</option>
            {people.map((p) => (
              <option key={p.staff_id} value={p.staff_id}>
                {p.name} · {p.branch} · {WORK_RULE_GROUP_LABEL[p.group!]}
              </option>
            ))}
          </select>
          <select
            className={INPUT}
            value={ruleCode}
            onChange={(e) => setRuleCode(e.target.value)}
            disabled={!person}
          >
            <option value="">البند</option>
            <optgroup label="الجزاءات">
              {choices
                .filter((r) => r.rule_kind === 'penalty')
                .map((r) => (
                  <option key={r.code} value={r.code}>
                    {r.title} ({r.amount})
                  </option>
                ))}
            </optgroup>
            <optgroup label="المكافآت">
              {choices
                .filter((r) => r.rule_kind === 'reward')
                .map((r) => (
                  <option key={r.code} value={r.code}>
                    {r.title} (+{r.amount})
                  </option>
                ))}
            </optgroup>
          </select>
          <select className={INPUT} value={date} onChange={(e) => setDate(e.target.value)}>
            <option value={today}>النهارده {dayLabel(today)}</option>
            <option value={minusDay(today)}>امبارح {dayLabel(minusDay(today))} (شيفت ليل)</option>
          </select>
          <input
            className={INPUT}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={
              rule?.rule_kind === 'reward'
                ? 'الدليل (لازم): مين قال أو فين السكرين شوت'
                : 'ملاحظة (اختياري)'
            }
          />
        </div>
        {rule?.details ? <div className={`mt-2 text-xs ${MUTED}`}>{rule.details}</div> : null}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!person || !rule || busy}
            onClick={() => void save()}
            className={`${BTN} ${rule?.rule_kind === 'reward' ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'}`}
          >
            {rule
              ? `${rule.rule_kind === 'reward' ? 'سجّل المكافأة' : 'سجّل الجزاء'} ${rule.amount} ج`
              : 'سجّل'}
          </button>
          {notice ? (
            <span className="text-sm font-bold text-emerald-700 dark:text-emerald-300">
              {notice}
            </span>
          ) : null}
          {error ? <span className="text-sm font-bold text-rose-600">{error}</span> : null}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
        <div className={CARD}>
          <div className={`text-xs ${MUTED}`}>مكافآت القواعد الشهر ده</div>
          <div className="text-lg font-black text-emerald-600">{pounds(totals.rewards)}</div>
        </div>
        <div className={CARD}>
          <div className={`text-xs ${MUTED}`}>جزاءات القواعد الشهر ده</div>
          <div className="text-lg font-black text-rose-600">{pounds(totals.penalties)}</div>
        </div>
        <div className={CARD}>
          <div className={`text-xs ${MUTED}`}>عدد البنود المتسجلة</div>
          <div className="text-lg font-black">
            {visible.filter((r) => r.status !== 'reversed').length.toLocaleString('ar-EG')}
          </div>
        </div>
      </div>

      <div className={CARD}>
        <h3 className="mb-2 text-sm font-black">اللي اتسجل الشهر ده</h3>
        {visible.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className={`text-xs ${MUTED}`}>
                  <th className="p-1 text-right">اليوم</th>
                  <th className="p-1 text-right">الموظف</th>
                  <th className="p-1 text-right">البند</th>
                  <th className="p-1">المبلغ</th>
                  <th className="p-1 text-right">الحالة</th>
                  <th className="p-1 text-right">سجّله</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => (
                  <tr
                    key={row.id}
                    className={`border-t border-gray-100 dark:border-slate-800 ${row.status === 'reversed' ? 'opacity-50 line-through' : ''}`}
                  >
                    <td className="p-1">{dayLabel(row.incident_date)}</td>
                    <td className="p-1 font-bold">{row.staff_name}</td>
                    <td className="p-1">
                      {row.title}
                      {row.note ? <div className={`text-xs ${MUTED}`}>{row.note}</div> : null}
                    </td>
                    <td
                      className={`p-1 text-center font-black ${row.rule_kind === 'reward' ? 'text-emerald-600' : 'text-rose-600'}`}
                    >
                      {row.rule_kind === 'reward' ? '+' : '−'}
                      {Math.round(row.applied_amount).toLocaleString('ar-EG')}
                      {row.doubled ? <div className="text-[10px]">بالضعف</div> : null}
                    </td>
                    <td className="p-1 text-xs">
                      {WORK_RULE_STATUS_LABEL[row.status]}
                      {row.reversed_reason ? ` · ${row.reversed_reason}` : ''}
                    </td>
                    <td className={`p-1 text-xs ${MUTED}`}>{row.created_by_name}</td>
                    <td className="p-1">
                      {row.status !== 'reversed' ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void reverse(row)}
                          className={`text-xs font-bold text-gray-500 underline`}
                        >
                          إلغاء
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className={`text-sm ${MUTED}`}>مفيش بنود متسجلة الشهر ده لسه.</div>
        )}
      </div>

      <div className={CARD}>
        <div className="mb-2 flex flex-wrap items-center gap-1">
          <h3 className="me-2 text-sm font-black">القواعد</h3>
          {(['doctor', 'delivery', 'assistant', 'cs'] as const).map((group) => (
            <button
              key={group}
              type="button"
              onClick={() => setCatalogGroup(group)}
              className={`rounded-lg px-2 py-1 text-xs font-bold ${catalogGroup === group ? 'bg-violet-50 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300' : 'border border-gray-200 dark:border-slate-700'}`}
            >
              {WORK_RULE_GROUP_LABEL[group]}
            </button>
          ))}
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          {(['penalty', 'reward'] as const).map((kind) => (
            <div key={kind}>
              <div
                className={`mb-1 text-xs font-black ${kind === 'reward' ? 'text-emerald-600' : 'text-rose-600'}`}
              >
                {kind === 'reward' ? 'المكافآت' : 'الجزاءات'}
              </div>
              {rulesForGroup(rules, catalogGroup)
                .filter((r) => r.rule_kind === kind)
                .map((r) => (
                  <div
                    key={r.code}
                    className="flex justify-between gap-2 border-t border-gray-100 py-1 text-sm dark:border-slate-800"
                  >
                    <span>
                      {r.title}
                      {r.details ? (
                        <span className={`block text-xs ${MUTED}`}>{r.details}</span>
                      ) : null}
                    </span>
                    <b>{r.amount}</b>
                  </div>
                ))}
            </div>
          ))}
        </div>
        <ul className={`mt-3 list-disc space-y-0.5 pe-4 text-xs ${MUTED}`}>
          {WORK_RULES_APPLICATION.map((line) => (
            <li key={line}>{line}</li>
          ))}
          <li>أول أسبوع (26/11 – 2/12) تنبيه بس من غير خصم.</li>
        </ul>
      </div>
    </div>
  );
}
