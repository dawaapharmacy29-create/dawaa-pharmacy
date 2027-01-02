import { clean } from './youssefConversation';
import { spokenStaff } from './youssefAttendance';
import { parseManualPunchMessage, type ParsedPunchType } from './attendance/manualPunchMessageParser';
import type { StaffDirectoryIdentity } from './readModels/staffDirectoryReadModel';

export type PunchDraft = {
  staffId: string; staffName: string; branch: string; type: ParsedPunchType;
  date: string; time: string; placement: '' | 'same' | 'next'; reason: string;
  reasonKind: '' | 'forgot' | 'work_errand';
};

export function isPunchCommand(text: string) {
  const s = clean(text);
  return /بصم|حضور|انصراف|خروج|دخول/.test(s) && /(?:^| )(?:[انت]?سجل\S*|متسجل\S*|ماتسجل\S*|ضيف\S*|اضف\S*|اثبت\S*|ثبت\S*|عدل\S*|الغ\S*|امسح\S*)(?= |$)/.test(s);
}

/** Deterministic draft only; never chooses a shift date or invents a reason. */
export function planPunch(text: string, staff: StaffDirectoryIdentity[], today: string): { draft: PunchDraft } | { error: string } {
  const s = clean(text);
  if (!isPunchCommand(text) || /(?:^| )(?:هل|لو|ازاي|امتي|كام|ليه|بلاش|مش|ما|متسجل\S*|ماتسجل\S*|الغ\S*|امسح\S*|عدل\S*|بدل|خصم|مكافا\S*)(?= |$)/.test(s) || /[؟?]/.test(text))
    return { error: 'التسجيل هنا لبصمة جديدة واحدة فقط، مش تعديل أو إلغاء أو استفسار. لم أسجل حاجة.' };
  const people = spokenStaff(text, staff);
  if (people.length !== 1 || !people[0].id || !people[0].name)
    return { error: 'محتاج اسم موظف واحد واضح من دليل الموظفين. لم أسجل حاجة.' };
  const clockCount = (s.match(/\d{1,2}[:.]\d{2}/g) || []).length;
  if(clockCount>1 || (s.match(/حضور|انصراف|خروج|دخول/g)||[]).length>1 || /(?:^| )(?:او|ولا|ثم|وبعدين)(?: |$)/.test(s))
    return { error: 'اطلب بصمة واحدة ووقت واحد فقط. لم أسجل حاجة.' };
  const parsed = parseManualPunchMessage(text, today);
  if (parsed.length !== 1 || !parsed[0].type || !parsed[0].time || parsed[0].ambiguous || !/^([01]\d|2[0-3]):[0-5]\d$/.test(parsed[0].time))
    return { error: 'حدد بصمة واحدة ووقت واضح صباحًا أو مساءً، مثل «سجل بصمة خروج أحمد محمد ٨:١٠ ص». لم أسجل حاجة.' };
  const p = parsed[0];
  return { draft: {
    staffId: people[0].id, staffName: people[0].name, branch: people[0].branch || '',
    type: p.type!, time: p.time!, date: '', placement: p.type === 'check_in' ? 'same' : '',
    reason: '', reasonKind: '',
  } };
}

export function punchDate(date: string, next = false) {
  const d = new Date(date + 'T00:00:00Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(d.getTime()) || d.toISOString().slice(0,10) !== date) return '';
  if (next) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0,10);
}
export function validPunch(d: PunchDraft, today: string) {
  const actual = punchDate(d.date, d.placement === 'next');
  return !!actual && d.date <= today && Date.parse(today)-Date.parse(d.date) <= 40*86400000 &&
    actual <= today && /^([01]\d|2[0-3]):[0-5]\d$/.test(d.time) &&
    (d.placement === 'same' || (d.type === 'check_out' && d.placement === 'next')) &&
    (d.reasonKind === 'forgot' || (d.type === 'check_out' && d.reasonKind === 'work_errand')) &&
    d.reason.trim().length >= 3 && d.reason.trim().length <= 200;
}
