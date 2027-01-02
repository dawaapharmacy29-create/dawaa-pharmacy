import {
  clean,
  action,
  day,
  mentionedBranch,
  when,
  type Branch,
  type Period,
} from './youssefConversation';
import {
  canonicalActiveStaff,
  type StaffDirectoryIdentity,
} from './readModels/staffDirectoryReadModel';
import type { Table } from './youssefLookup';

/** «د علا بصمت الساعة كام؟»: سؤال عن موظف واحد، أو كشف بصمات يوم، أو تأخير فترة. */
export type AttendanceAsk =
  | { kind: 'person'; id: string; name: string; period: Period }
  | { kind: 'day' | 'late'; branch: Branch; period: Period }
  | { kind: 'say'; text: string; period?: Period; followups?: string[] };
/** آخر سؤال: موظف معروف، أو فترة مستنية اختيار الاسم. */
export type LastAttendance = { period: Period; id?: string; name?: string };
export type AttendanceAnswer = { text: string; table?: Table; followups?: string[] };

const punch = /بصم|حضور|(?:^| )(?:حضر|حضرت|غاب|غابت)(?: |$)|انصراف|غياب|اتاخر|تاخير|متاخر/;
const arrived =
  /(?:^| )(?:جه|جت|وصل|وصلت|مشي|مشيت|نزل|نزلت|خرج|خرجت) (?:.* )?(?:امتي|الساعه|كام|النهارد[ها]|امبارح)(?: |$)/;
/** «تأخير» كلمة عامة: الطلبات والموردين والمهام ليها مسارها. */
const elsewhere =
  /طلب|اوردر|دليفري|مورد|سداد|دفع|فاتوره|فواتير|مهمه|مهام|متابع|عميل|عملاء|رصيد|صنف|بضاعه|شحن|استوري|مبيعات|مشتريات/;
const money = /خصم|اخصم|مكاف|كافي|مرتب|راتب|رواتب|سلفه|جزاء/;
const time = /(?:^| )(?:الساعه|امتي)(?: |$)/;
const titles = new Set(['د', 'دكتور', 'دكتوره', 'ا', 'عم', 'استاذ', 'استاذه']);
/** أجزاء أسماء مش كفاية لوحدها. */
const plain = new Set(['علي', 'عبد', 'ابو', 'ام', 'السيد']);

const words = (value: string) =>
  clean(value)
    .replace(/[^\p{L}\p{N} ]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);
const nameWords = (value: string | null) => words(value || '').filter((w) => !titles.has(w));

/** الأقرب للاسم المكتوب. لو أكتر من واحد بنفس القرب بيرجعوا كلهم، والمالك يختار. */
export function spokenStaff(text: string, staff: StaffDirectoryIdentity[]) {
  const said = words(text.replace(/^\s*يا\s+يوسف/, ''));
  const has = (word: string) =>
    said.some(
      (w) => w === word || (word.length > 2 && ['ل', 'و', 'ب'].some((p) => w === p + word))
    );
  let best = 0;
  let hits: StaffDirectoryIdentity[] = [];
  for (const row of canonicalActiveStaff(staff)) {
    const name = nameWords(row.name);
    const found = name.filter(has);
    // «عبد» أو «السيد» لوحدها مش اسم كفاية.
    if (!found.some((w) => w.length > 2 && !plain.has(w))) continue;
    if (found.length > best) {
      best = found.length;
      hits = [];
    }
    if (found.length === best) hits.push(row);
  }
  // «محمد» لو فيه موظف اسمه كده بالظبط: هو المقصود.
  const exact = hits.filter((r) => nameWords(r.name).length === best);
  return exact.length === 1 ? exact : hits;
}

export function attendanceAsk(
  text: string,
  staff: StaffDirectoryIdentity[],
  today: string,
  last?: LastAttendance
): AttendanceAsk | null {
  const s = clean(text);
  if (money.test(s) || elsewhere.test(s) || action.test(s) || /(?:^| )ليه(?: |$)/.test(s))
    return null;
  const direct = punch.test(s);
  const short = !!last && !direct && s.split(' ').length <= 5;
  // بعد «تقصد مين؟» الاسم لوحده كفاية.
  const follow =
    short && (last!.id ? /^(?:طب |طيب |و)/.test(s) : spokenStaff(text, staff).length > 0);
  if (!direct && !arrived.test(s) && !follow) return null;
  const people = spokenStaff(text, staff);
  if (!people.length && !direct && !follow) return null;
  const range = when(s, today);
  if (follow && !people.length && !range.period) return null;
  if (range.error) return { kind: 'say', text: range.error };
  const period = range.period || (follow ? last!.period : day(today));
  const single = period.startDate === period.endDate;
  if (Date.parse(period.endDate) - Date.parse(period.startDate) > 61 * 86400000)
    return { kind: 'say', text: 'الحضور متاح لحد شهرين في المرة. قلّل الفترة.' };
  if (people.length > 1)
    return {
      kind: 'say',
      period,
      followups: people.slice(0, 5).map((p) => p.name!.trim()),
      text:
        'فيه أكتر من موظف بالاسم ده. تقصد مين؟\n' +
        people
          .slice(0, 8)
          .map((p) => '• ' + p.name!.trim() + ' (' + (p.branch || '').replace(/^فرع /, '') + ')')
          .join('\n'),
    };
  const one = people[0] || (follow && last!.id ? { id: last!.id, name: last!.name } : null);
  if (one) return { kind: 'person', id: one.id!, name: one.name!.trim(), period };
  if (follow) return null;
  const branch = mentionedBranch(s) ?? null;
  const late = /تاخير|اتاخر|متاخر/.test(s);
  if (late && !single) return { kind: 'late', branch, period };
  if (single && /مين|كشف|اسماء|كل واحد|كل موظف/.test(s) && !late && !/غاب|غياب/.test(s))
    return { kind: 'day', branch, period };
  // سأل عن وقت حد معيّن والاسم مش معروف: ملخص الفرعين مش إجابة.
  if (time.test(s))
    return {
      kind: 'say',
      text: 'مش لاقي الاسم ده في الموظفين الحاليين. اكتبه زي ما هو في دليل الموظفين، أو اكتب «مين بصم النهارده».',
    };
  return null;
}

const digits = (n: number) => n.toLocaleString('ar-EG', { maximumFractionDigits: 0 });
export const clock = (value: unknown) => {
  const at = value ? new Date(String(value)) : null;
  return at && Number.isFinite(at.getTime())
    ? new Intl.DateTimeFormat('ar-EG', {
        hour: 'numeric',
        minute: '2-digit',
        timeZone: 'Africa/Cairo',
      }).format(at)
    : null;
};
const shiftClock = (value: unknown) => {
  const m = String(value || '').match(/^(\d{2}):(\d{2})/);
  return m
    ? new Intl.DateTimeFormat('ar-EG', {
        hour: 'numeric',
        minute: '2-digit',
        timeZone: 'UTC',
      }).format(new Date(Date.UTC(2020, 0, 1, Number(m[1]), Number(m[2]))))
    : null;
};
export function spell(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  const hours =
    h === 1 ? 'ساعة' : h === 2 ? 'ساعتين' : h ? digits(h) + (h > 10 ? ' ساعة' : ' ساعات') : '';
  return [hours, m || !h ? digits(m) + ' دقيقة' : ''].filter(Boolean).join(' و');
}
const dayCount = (n: number) =>
  n === 1 ? 'يوم واحد' : n === 2 ? 'يومين' : digits(n) + (n > 2 && n < 11 ? ' أيام' : ' يوم');
const dayName = (iso: string) =>
  new Intl.DateTimeFormat('ar-EG', {
    weekday: 'long',
    day: 'numeric',
    month: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(iso));
const spoken = (iso: string, today: string) =>
  iso === today
    ? 'النهارده'
    : Date.parse(today) - Date.parse(iso) === 86400000
      ? 'امبارح'
      : 'يوم ' + dayName(iso);

type Row = Record<string, unknown>;
/** من غير بصمة: السبب زي ما مركز الحضور مسجله. */
const missing: Record<string, string> = {
  off: 'إجازة أسبوعية.',
  approved_exception: 'إجازة أو إذن معتمد.',
  sync_pending: 'مفيش بصمة وصلت لحد دلوقتي، وبصمات الفرع لسه بتتحدّث.',
  not_arrived: 'مفيش بصمة حضور لحد دلوقتي.',
  scheduled: 'الشيفت لسه مابدأش.',
  absent: 'مفيش بصمة حضور. راجعها قبل ما تعتبرها غياب.',
  schedule_missing: 'مفيش شيفت متسجل ومفيش بصمة.',
};

export function personDay(row: Row | undefined, name: string, date: string, today: string) {
  const head = name + ' · ' + spoken(date, today);
  if (!row) return head + '\nمفيش شيفت ولا بصمة متسجلين في اليوم ده.';
  const came = clock(row.first_check_in);
  const left = clock(row.last_check_out);
  const from = shiftClock(row.shift_start);
  const to = shiftClock(row.shift_end);
  const late = Number(row.late_minutes) || 0;
  const early = Number(row.early_leave_minutes) || 0;
  const shift = from && to ? '• الشيفت: من ' + from + ' لـ ' + to : '';
  const excuse = row.approved_exception_type ? '• إذن معتمد: ' + row.approved_exception_type : '';
  if (!came && !left)
    return [head, missing[String(row.attendance_status)] || 'مفيش بصمة متسجلة.', shift, excuse]
      .filter(Boolean)
      .join('\n');
  const waiting = String(row.attendance_status) === 'missing_checkout';
  return [
    head,
    came ? 'بصمة الحضور الساعة **' + came + '**.' : 'مفيش بصمة حضور، بس فيه بصمة انصراف.',
    shift,
    came && from ? '• التأخير: ' + (late ? spell(late) : 'مفيش') : '',
    '• الانصراف: ' +
      (left
        ? left + (early ? ' (قبل ميعاده بـ ' + spell(early) + ')' : '')
        : waiting
          ? 'البصمة ناقصة'
          : 'لسه'),
    excuse,
  ]
    .filter(Boolean)
    .join('\n');
}

const reportDay = (d: Row) =>
  d.is_off_day && !d.first_in ? 'إجازة' : String(d.time_off_kind || '') ? 'إجازة أو إذن' : '—';

export async function readAttendance(
  ask: Exclude<AttendanceAsk, { kind: 'say' }>,
  today: string
): Promise<AttendanceAnswer> {
  const { startDate: from, endDate: to } = ask.period;
  if (from === to && ask.kind !== 'late') {
    const { getAttendanceDailyCommand } = await import('./attendance/attendanceOperationsService');
    const rows = (
      await getAttendanceDailyCommand(from, ask.kind === 'day' ? ask.branch : null)
    ).filter((r) => r.work_date === from);
    if (!rows.length) throw Error('attendance unavailable');
    if (ask.kind === 'person')
      return {
        text: personDay(
          rows.find((r) => r.staff_id === ask.id),
          ask.name,
          from,
          today
        ),
        followups: [
          ...(from === today ? ['وامبارح؟'] : []),
          'تأخير ' + ask.name + ' من أول الدورة',
          'مين بصم ' + (from === today ? 'النهارده' : from),
        ],
      };
    const came = rows
      .filter((r) => r.first_check_in)
      .sort((a, b) => String(a.first_check_in).localeCompare(String(b.first_check_in)));
    const late = came.filter((r) => Number(r.late_minutes) > 0).length;
    return {
      text:
        'البصمات · ' +
        (ask.branch || 'الفرعين') +
        ' · ' +
        spoken(from, today) +
        '\n' +
        (came.length
          ? digits(came.length) + ' بصموا حضور، منهم ' + digits(late) + ' بعد ميعادهم.'
          : 'مفيش بصمات حضور وصلت لحد دلوقتي.'),
      table: came.length
        ? {
            headers: ['الاسم', 'الفرع', 'الحضور', 'الانصراف', 'دقايق التأخير'],
            rows: came.map((r) => [
              String(r.staff_name).trim(),
              String(r.branch).replace(/^فرع /, ''),
              clock(r.first_check_in) || '—',
              clock(r.last_check_out) || '—',
              Number(r.late_minutes) || 0,
            ]),
          }
        : undefined,
    };
  }
  const { getStaffAttendanceDetail, getBranchAttendanceRoster } =
    await import('./attendance/attendanceBreakdownService');
  const label = from + ' إلى ' + to;
  if (ask.kind === 'person') {
    const { days, summary } = await getStaffAttendanceDetail(ask.id, from, to);
    const rows = days.filter((d) => d.attendance_date <= today);
    const n = (v: unknown) => Number(v) || 0;
    // ملخص مركز الحضور بيعدّ الأيام المعتمدة بس، فالباقي بيتقال لوحده.
    const review = rows.filter((d) => d.approval_state === 'pending_review' && n(d.late_minutes));
    const open = rows.filter((d) => d.approval_state === 'not_materialized');
    return {
      text: [
        ask.name + ' · ' + label,
        n(summary.late_days)
          ? 'التأخير **' +
            spell(n(summary.total_late_minutes)) +
            '** في ' +
            dayCount(n(summary.late_days)) +
            '.'
          : 'مفيش تأخير في الأيام المعتمدة.',
        ...(review.length
          ? [
              '• غير ' +
                spell(review.reduce((sum, d) => sum + n(d.late_minutes), 0)) +
                ' في ' +
                dayCount(review.length) +
                ' لسه تحت المراجعة.',
            ]
          : []),
        '• أيام الشغل: ' + digits(n(summary.actual_worked_days)),
        ...(n(summary.missing_punch_days)
          ? ['• بصمة ناقصة: ' + dayCount(n(summary.missing_punch_days))]
          : []),
        ...(n(summary.absence_review_days)
          ? ['• غياب محتاج مراجعة: ' + dayCount(n(summary.absence_review_days))]
          : []),
        ...(n(summary.pending_review_days)
          ? [
              '• ' +
                dayCount(n(summary.pending_review_days)) +
                ' لسه تحت المراجعة، ومش محسوب في أيام الشغل.',
            ]
          : []),
        ...(open.some((d) => d.attendance_date === today) ? ['• النهارده لسه ماتحسبش.'] : []),
      ].join('\n'),
      table: rows.length
        ? {
            headers: ['اليوم', 'الحضور', 'الانصراف', 'دقايق التأخير'],
            rows: rows.map((d) => [
              dayName(d.attendance_date),
              clock(d.first_in) ||
                (d.approval_state === 'not_materialized'
                  ? 'لسه ماتحسبش'
                  : reportDay(d as unknown as Row)),
              clock(d.last_out) || '—',
              n(d.late_minutes),
            ]),
          }
        : undefined,
    };
  }
  const branches = ask.branch ? [ask.branch] : ['فرع شكري', 'فرع الشامي', 'المخزن'];
  const lists = await Promise.all(branches.map((b) => getBranchAttendanceRoster(b, from, to)));
  const rows = lists
    .flatMap((list, i) => list.map((r) => ({ ...r, branch: branches[i] })))
    .filter((r) => Number(r.total_late_minutes) > 0)
    .sort((a, b) => Number(b.total_late_minutes) - Number(a.total_late_minutes));
  return {
    text: [
      'التأخير · ' + (ask.branch || 'الفرعين') + ' · ' + label,
      rows.length
        ? 'عدد اللي عندهم تأخير: ' + digits(rows.length) + '. الأعلى:'
        : 'مفيش تأخير في الأيام المعتمدة.',
      ...rows
        .slice(0, 5)
        .map(
          (r) =>
            '• ' +
            r.staff_name.trim() +
            ': ' +
            spell(Number(r.total_late_minutes)) +
            ' في ' +
            dayCount(Number(r.late_days))
        ),
      'الأرقام للأيام المعتمدة بس. اليوم اللي تحت المراجعة، والنهارده، لسه مش محسوبين.',
    ].join('\n'),
    table: rows.length
      ? {
          headers: ['الاسم', 'الفرع', 'أيام التأخير', 'دقايق التأخير'],
          rows: rows.map((r) => [
            r.staff_name.trim(),
            r.branch.replace(/^فرع /, ''),
            Number(r.late_days),
            Number(r.total_late_minutes),
          ]),
          metric: 3,
        }
      : undefined,
  };
}
