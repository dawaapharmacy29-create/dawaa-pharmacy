import { supabase } from '@/supabaseClient';
import { followupLabel, type LeadOutcome, type LeadReach } from '@/lib/customerServiceTasks/leadCustomers';
import { cleanCustomerName } from '@/lib/customerServiceTasks/tasks';

// «عملائي» و«التقارير» عند مسئولة خدمة العملاء (صاحب الصيدلية 2026-12-10): بحث عن أي عميل، تاجات، قوايم
// خاصة بيها مرفوعة من الإكسيل (زي VIP الشامي)، متابعة بميعاد جاي، وتقرير بمتابعاتها ومتابعات الفريق.

export const BRANCHES = ['فرع شكري', 'فرع الشامي'] as const;
export type Branch = (typeof BRANCHES)[number];

/** Ready-made tags she can pick with one tap; any other text works too. */
export const SUGGESTED_TAGS = [
  'مهتم بالعروض',
  'عناية بالبشرة',
  'علاج شهري',
  'أطفال',
  'سكر وضغط',
  'مكملات وفيتامينات',
  'يفضل الواتساب',
  'يفضل المكالمة',
  'حساس للسعر',
  'توصيل دايمًا',
];

export type LastLead = {
  at: string;
  reach: LeadReach;
  outcome: LeadOutcome | null;
  note: string | null;
  next_on: string | null;
  staff: string | null;
} | null;

export type LastTeam = { day: string; reach: string | null; result: string | null; staff: string | null } | null;

/** One customer as the search and the lists show him: live numbers from the branch, tags, the last calls. */
export type CustomerCard = {
  branch: string;
  code: string;
  name: string | null;
  phone: string | null;
  profile_name: string | null;
  last_day: string | null;
  spend_365: number | null;
  spend_30: number | null;
  avg_month_prev: number | null;
  visits_365: number | null;
  med_gap: number | null;
  expected_next: string | null;
  stage: string | null;
  tier: string | null;
  tags: string[];
  lead_last: LastLead;
  team_last: LastTeam;
  lists?: Array<{ id: string; name: string }>;
};

export type ListMember = CustomerCard & {
  codes: string[];
  group_name: string | null;
  group_plan: string | null;
  sheet_note: string | null;
  position: number | null;
};

export type LeadList = {
  id: string;
  name: string;
  branch: string;
  file_name: string | null;
  updated_at: string;
  customers: number;
  contacted_30: number;
};

export type LeadListDetail = Omit<LeadList, 'customers' | 'contacted_30'> & { members: ListMember[] };

export type DueCustomer = {
  branch: string;
  code: string;
  name: string | null;
  phone: string | null;
  next_on: string;
  note: string | null;
  list: string | null;
  list_id: string | null;
};

export type TagCount = { tag: string; customers: number };

export const STAGE_LABEL: Record<string, string> = {
  active: 'منتظم',
  due: 'ميعاده جه',
  at_risk: 'بيقلّ',
  lapsed: 'غايب ٢–٤ شهور',
  lost: 'بطّل',
  new: 'جديد',
  one_time: 'مرة واحدة',
};

async function rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}

export const searchCustomers = (query: string, tag: string | null) =>
  rpc<CustomerCard[]>('dawaa_cs_customer_search_v1', { p_query: query.trim() || null, p_tag: tag }).then((d) => d ?? []);

export const setCustomerTag = (code: string, tag: string, on: boolean) =>
  rpc<string[]>('dawaa_cs_customer_tag_set_v1', { p_code: code, p_tag: tag, p_on: on }).then((d) => d ?? []);

export const loadTags = () => rpc<TagCount[]>('dawaa_cs_customer_tags_v1').then((d) => d ?? []);

export const loadDue = () => rpc<DueCustomer[]>('dawaa_cs_lead_due_v1').then((d) => d ?? []);

export const loadLists = () => rpc<LeadList[]>('dawaa_cs_lead_lists_v1').then((d) => d ?? []);

export const loadList = (id: string) => rpc<LeadListDetail>('dawaa_cs_lead_list_v1', { p_list_id: id });

export const setListMember = (listId: string, code: string, group: string | null, on: boolean) =>
  rpc<void>('dawaa_cs_lead_list_member_set_v1', { p_list_id: listId, p_code: code, p_group: group, p_on: on });

export const archiveList = (listId: string) => rpc<void>('dawaa_cs_lead_list_archive_v1', { p_list_id: listId });

export function addFollowup(input: {
  branch: string;
  code: string;
  reach: LeadReach;
  outcome: LeadOutcome | null;
  note: string;
  nextOn: string | null;
  listId: string | null;
}) {
  return rpc<string>('dawaa_cs_lead_followup_add_v2', {
    p_branch: input.branch,
    p_code: input.code,
    p_reach: input.reach,
    p_outcome: input.reach === 'answered' ? input.outcome : null,
    p_note: input.note.trim() || null,
    p_next_on: input.nextOn,
    p_list_id: input.listId,
  });
}

// ---------- الشيت ----------

export type SheetRow = { codes: string[]; name: string; group: string | null; plan: string | null; note: string | null };
export type ParsedSheet = { rows: SheetRow[]; groups: string[]; skipped: number };

const cell = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim();
const toLatinDigits = (s: string) => s.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));

/** «8295/8107» → ['8295', '8107']; a cell with no number gives nothing. */
export function splitCodes(v: unknown): string[] {
  return toLatinDigits(cell(v))
    .split(/[^\d]+/)
    .filter((c) => c.length > 0 && c.length <= 9)
    .filter((c, i, all) => all.indexOf(c) === i);
}

/** «١. عملاء منتظمون كل أسبوع تقريبًا — 51 عميل» → «عملاء منتظمون كل أسبوع تقريبًا». */
export function cleanGroupName(v: unknown): string {
  return cell(v)
    .replace(/^[\d٠-٩]+\s*[.)\-–]\s*/, '')
    .replace(/\s*[—–-]\s*[\d٠-٩]+\s*عميل\s*$/, '')
    .trim();
}

function findColumn(header: string[], words: string[]): number {
  return header.findIndex((h) => words.some((w) => h.includes(w)));
}

/**
 * Reads her customers sheet: a header row with «كود», then customers, with group rows between them (a title in the
 * first cell and no code; its plan sits in the «الخطة» column). Works for any sheet that has a code column.
 * A second sheet with a follow-up log (code + notes, ✓ for WhatsApp/call) is folded into each customer's note.
 */
export function parseLeadSheet(sheets: Array<{ name: string; rows: unknown[][] }>): ParsedSheet {
  const main = sheets.find((s) => s.rows.some((r) => r.some((c) => cell(c).includes('كود')))) ?? sheets[0];
  const out: SheetRow[] = [];
  const groups: string[] = [];
  let skipped = 0;
  if (!main) return { rows: out, groups, skipped };

  const headerIdx = main.rows.findIndex((r) => r.some((c) => cell(c).includes('كود')));
  const header = (main.rows[headerIdx] ?? []).map(cell);
  const codeCol = findColumn(header, ['كود']);
  const nameCol = findColumn(header, ['اسم']);
  const planCol = findColumn(header, ['الخطة', 'خطة']);
  const noteCol = findColumn(header, ['ملاحظ']);

  // Follow-up log on another sheet (e.g. «متابعة الرسائل والمكالمات»): code → what was done.
  const logNotes = new Map<string, string>();
  for (const s of sheets) {
    if (s === main) continue;
    const hIdx = s.rows.findIndex((r) => r.some((c) => cell(c).includes('كود')));
    if (hIdx < 0) continue;
    const h = (s.rows[hIdx] ?? []).map(cell);
    const c = findColumn(h, ['كود']);
    const wa = findColumn(h, ['واتساب']);
    const call = findColumn(h, ['مكالمة']);
    const date = findColumn(h, ['تاريخ']);
    const note = findColumn(h, ['ملاحظ']);
    for (const r of s.rows.slice(hIdx + 1)) {
      const code = splitCodes(r[c])[0];
      if (!code) continue;
      const parts = [
        wa >= 0 && cell(r[wa]) ? 'واتساب ✓' : '',
        call >= 0 && cell(r[call]) ? 'مكالمة ✓' : '',
        date >= 0 && cell(r[date]) ? cell(r[date]) : '',
        note >= 0 ? cell(r[note]) : '',
      ].filter(Boolean);
      if (parts.length) logNotes.set(code, parts.join(' · '));
    }
  }

  let group: string | null = null;
  let plan: string | null = null;
  for (const r of main.rows.slice(headerIdx + 1)) {
    const codes = codeCol >= 0 ? splitCodes(r[codeCol]) : [];
    if (!codes.length) {
      const title = cell(r.find((c) => cell(c)) ?? '');
      // A group title: text in the row and no code. A total or an empty row is skipped.
      if (title && /[؀-ۿ]/.test(title) && !/^(الإجمالي|الاجمالي|إجمالي)/.test(title)) {
        group = cleanGroupName(title);
        plan = planCol >= 0 ? cell(r[planCol]) || null : null;
        if (group && !groups.includes(group)) groups.push(group);
      } else if (r.some((c) => cell(c))) {
        skipped += 1;
      }
      continue;
    }
    const name = nameCol >= 0 ? cell(r[nameCol]) : '';
    const sheetNote = noteCol >= 0 ? cell(r[noteCol]) : '';
    const fromLog = logNotes.get(codes[0]);
    const note = [sheetNote, fromLog ? `من الشيت: ${fromLog}` : ''].filter(Boolean).join(' — ') || null;
    out.push({ codes, name, group, plan, note });
  }
  return { rows: out, groups, skipped };
}

export async function readLeadSheetFile(file: File): Promise<ParsedSheet> {
  const XLSX = await import('xlsx');
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
  const sheets = wb.SheetNames.map((name) => ({
    name,
    rows: XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, defval: '', raw: false }),
  }));
  return parseLeadSheet(sheets);
}

export function guessBranch(fileName: string): Branch | null {
  if (/شام/.test(fileName)) return 'فرع الشامي';
  if (/شكر/.test(fileName)) return 'فرع شكري';
  return null;
}

export const importList = (name: string, branch: string, fileName: string, rows: SheetRow[]) =>
  rpc<{ id: string; customers: number; unknown: number }>('dawaa_cs_lead_list_import_v1', {
    p_name: name,
    p_branch: branch,
    p_file_name: fileName,
    p_rows: rows,
  });

// ---------- التقرير ----------

export type TeamRow = {
  staff_account_id: string;
  name: string | null;
  tasks: number;
  done: number;
  answered: number;
  messages: number;
  positive: number;
  complaints: number;
  returned: number;
};

export type ReportRow = {
  at: string;
  branch: string;
  code: string;
  name: string | null;
  reach: LeadReach;
  outcome: LeadOutcome | null;
  note: string | null;
  next_on: string | null;
  list: string | null;
  staff: string | null;
  returned: boolean;
};

export type FollowupReport = {
  from: string;
  to: string;
  lead: {
    followups: number;
    customers: number;
    answered: number;
    whatsapp: number;
    no_answer: number;
    wrong_number: number;
    returned: number;
    returned_value: number;
    by_outcome: Record<string, number>;
    by_day: Array<{ day: string; n: number }>;
    rows: ReportRow[];
  };
  team: TeamRow[];
  lists: Array<{
    id: string;
    name: string;
    branch: string;
    groups: Array<{ group: string; customers: number; contacted: number; answered: number; returned: number }> | null;
  }>;
};

export const loadReport = (from: string, to: string) =>
  rpc<FollowupReport>('dawaa_cs_followup_report_v1', { p_from: from, p_to: to });

const ar = (x: number) => Math.round(x).toLocaleString('ar-EG');
const pct = (a: number, b: number) => (b > 0 ? `${ar((a / b) * 100)}٪` : '—');

/** The text she copies and sends: her calls, the team, and each list. */
export function reportText(r: FollowupReport, periodLabel: string): string {
  const lines: string[] = [];
  lines.push(`تقرير متابعات خدمة العملاء — ${periodLabel} (${r.from} لـ ${r.to})`);
  lines.push('');
  lines.push('متابعاتي:');
  lines.push(
    `• كلمت ${ar(r.lead.customers)} عميل (${ar(r.lead.followups)} متابعة)، رد ${ar(r.lead.answered)} (${pct(r.lead.answered, r.lead.customers)})، واتساب ${ar(r.lead.whatsapp)}، مردش ${ar(r.lead.no_answer)}.`
  );
  lines.push(
    `• رجع اشترى ${ar(r.lead.returned)} عميل خلال ٣٠ يوم من المكالمة بـ ${ar(r.lead.returned_value)} ج.`
  );
  if (r.team.length) {
    lines.push('');
    lines.push('الفريق:');
    for (const t of r.team.filter((x) => x.tasks > 0)) {
      lines.push(
        `• ${t.name ?? '—'}: خلّصت ${ar(t.done)} من ${ar(t.tasks)} (${pct(t.done, t.tasks)})، رد ${ar(t.answered)}، رسايل ${ar(t.messages)}، طلب/هيشتري/سجّل ${ar(t.positive)}، رجع اشترى ${ar(t.returned)}.`
      );
    }
  }
  for (const l of r.lists) {
    if (!l.groups?.length) continue;
    const total = l.groups.reduce((s, g) => s + g.customers, 0);
    const contacted = l.groups.reduce((s, g) => s + g.contacted, 0);
    lines.push('');
    lines.push(`قايمة ${l.name}: اتكلم ${ar(contacted)} من ${ar(total)}`);
    for (const g of l.groups) {
      lines.push(`• ${g.group}: ${ar(g.contacted)} من ${ar(g.customers)}، رد ${ar(g.answered)}، رجع ${ar(g.returned)}`);
    }
  }
  return lines.join('\n');
}

// ── تصدير عملاء تاج أو قايمة لإكسيل (صاحب الصيدلية 2026-12-10). ──

export type ExportCustomer = {
  code: string;
  branches: string | null;
  name: string | null;
  phone: string | null;
  tags: string | null;
  stage: string | null;
  first_day: string | null;
  last_day: string | null;
  visits_365: number | null;
  spend_365: number | null;
  spend_30: number | null;
  med_gap: number | null;
  top_items: string | null;
  lead_last: { at: string; reach: string; outcome: string | null; note: string | null; next_on: string | null } | null;
  team_last: { day: string; result: string | null; staff: string | null } | null;
};

export const loadExport = (tag: string | null, listId: string | null) =>
  rpc<ExportCustomer[]>('dawaa_cs_customers_export_v1', { p_tag: tag, p_list_id: listId }).then((d) => d ?? []);

/** One spreadsheet row per customer, Arabic headers in the order she reads them. */
export function exportRows(rows: ExportCustomer[]): Array<Record<string, string | number>> {
  return rows.map((r) => ({
    'كود العميل': r.code,
    'الاسم': r.name ? cleanCustomerName(r.name, r.code) : '',
    'الموبايل': r.phone ?? '',
    'الفرع': (r.branches ?? '').replace(/فرع /g, ''),
    'التاجات': r.tags ?? '',
    'حالته': r.stage ? (STAGE_LABEL[r.stage] ?? r.stage) : '',
    'أول شرا': r.first_day ?? '',
    'آخر شرا': r.last_day ?? '',
    'مرات الشرا في السنة': r.visits_365 ?? 0,
    'صرف السنة (ج)': r.spend_365 ?? 0,
    'صرف آخر ٣٠ يوم (ج)': r.spend_30 ?? 0,
    'بيشتري كل (يوم)': r.med_gap ?? '',
    'أكتر أصناف بيشتريها': r.top_items ?? '',
    'آخر متابعة ليكي': r.lead_last
      ? `${r.lead_last.at} · ${followupLabel({ reach: r.lead_last.reach as LeadReach, outcome: r.lead_last.outcome as LeadOutcome | null })}${r.lead_last.note ? ` · ${r.lead_last.note}` : ''}`
      : '',
    'ميعاد المتابعة الجاية': r.lead_last?.next_on ?? '',
    'آخر متابعة للفريق': r.team_last ? `${r.team_last.day} · ${r.team_last.staff ?? ''} · ${r.team_last.result ?? ''}` : '',
  }));
}

export async function downloadCustomersExcel(rows: ExportCustomer[], title: string): Promise<void> {
  const XLSX = await import('xlsx');
  const sheet = XLSX.utils.json_to_sheet(exportRows(rows));
  sheet['!cols'] = [8, 24, 14, 12, 20, 14, 11, 11, 10, 12, 12, 10, 60, 40, 14, 36].map((wch) => ({ wch }));
  const book = XLSX.utils.book_new();
  book.Workbook = { Views: [{ RTL: true }] };
  XLSX.utils.book_append_sheet(book, sheet, 'العملاء');
  const safe = title.replace(/[\\/:*?"<>|]/g, ' ').trim() || 'عملاء';
  XLSX.writeFile(book, `${safe} ${new Date().toISOString().slice(0, 10)}.xlsx`);
}
