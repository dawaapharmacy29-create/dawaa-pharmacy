// The accountant's payroll sheet: one Excel sheet the accountant pays from, laid out like the owner's monthly file
// (a band per branch, its employees under it, then the branch total). Every number comes from the payroll engine
// rows already shown on «كشف الرواتب»; nothing is recomputed. The branch is the employee's branch in the app.
import type { EmployeePayrollFinancialCompositionV2 } from './payrollFinancialCompositionService';
import { staffDebtTotals } from './staffDebts';
import { workRuleLedgerTotals, type WorkRuleLedgerLine } from './workRuleLedger';

export type AccountantSheetStaff = {
  staff_id: string;
  name: string;
  branch: string;
  role?: string | null;
};

export type AccountantSheetRow = {
  name: string;
  role: string;
  attendance: number;
  overtime: number;
  allowances: number;
  incentives: number;
  /** Rewards of the owner's work rules (قواعد الشغل), net of the ones cancelled. */
  ruleRewards: number;
  delivery: number;
  gross: number;
  advance: number;
  installment: number;
  installmentLeft: number;
  jamiya: number;
  debt: number;
  medicine: number;
  /** Penalties of the owner's work rules, net of the ones cancelled. */
  rulePenalties: number;
  otherDeductions: number;
  deductions: number;
  net: number;
  notes: string;
  /** Every work rule applied this cycle, for the «تفصيل القواعد» sheet. */
  ruleLines: WorkRuleLedgerLine[];
};

export type AccountantSheetSection = { branch: string; rows: AccountantSheetRow[] };

const BRANCH_ORDER = ['فرع شكري', 'فرع الشامي', 'المخزن', 'الإدارة'];
const ROLE_LABELS: Record<string, string> = {
  صيدلاني: 'صيدلي',
  pharmacist: 'صيدلي',
  branch_manager: 'مدير فرع',
  assistant: 'مساعد',
  مساعد: 'مساعد',
  'مساعد صيدلي': 'مساعد صيدلي',
  'فريق دواء ألفا': 'خدمة عملاء',
  delivery: 'دليفري',
  توصيل: 'دليفري',
};
const MONTHS = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
];

const num = (value: unknown) => {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
};
const r2 = (value: number) => Math.round(value * 100) / 100;

/** Staff of «كل الفروع» are the management, as on the screen. */
export const accountantBranch = (branch: string | null | undefined) =>
  !branch || branch === 'كل الفروع' ? 'الإدارة' : branch;

function roleLabel(role: string | null | undefined, delivery: boolean) {
  if (role === 'سايس') return 'سايس';
  if (delivery) return 'دليفري';
  return (role && ROLE_LABELS[role]) || role || '';
}

/** What is left of the advances an installment pays off, as the ledger reason states it («… فاضل 3000»). */
function installmentLeft(entries: ReadonlyArray<Record<string, unknown>>) {
  return entries.reduce((sum, entry) => {
    if (
      entry.category !== 'advance_installment' ||
      (entry.entry_kind ?? entry.kind) !== 'deduction'
    )
      return sum;
    const match = /فاضل\s*([\d.,]+)/.exec(String(entry.reason ?? ''));
    return match ? sum + num(match[1].replace(/,/g, '')) : sum;
  }, 0);
}

export function accountantSheetRow(
  staff: AccountantSheetStaff,
  row: EmployeePayrollFinancialCompositionV2
): AccountantSheetRow {
  const e = row.earnings;
  const a = row.adjustments;
  const entries = (row.manual_ledger?.entries ?? []) as Array<Record<string, unknown>>;
  const debts = staffDebtTotals(entries);
  const delivery = row.delivery_mode
    ? r2(num(row.delivery_breakdown?.order_pay) + num(row.delivery_breakdown?.trip_pay))
    : 0;
  const attendance = r2(num(e.base_salary));
  const overtime = r2(num(e.approved_overtime));
  // Work rules land on the ledger as additions and deductions; they get columns of their own. A cancelled rule is an
  // adjustment that undoes it: netted inside its own column, so the gross and the deductions both drop by it.
  const rules = workRuleLedgerTotals(entries);
  const allowances = r2(
    num(e.manual_other_incentives) + num(a.manual_adjustment) - rules.earned - rules.adjustments
  );
  const incentives = r2(num(e.automated_incentives_total) - delivery + num(e.list_incentive));
  const gross = r2(attendance + overtime + allowances + incentives + rules.rewards + delivery);
  const debtSum =
    debts.cash_advance +
    debts.advance_installment +
    debts.jamiya +
    debts.debt +
    debts.medicine_withdrawal;
  const deductions = r2(num(a.deductions_total) - rules.penaltyReversals);
  // Whole pounds, rounded down (owner decision 2026-12-02): 7000.58 is paid as 7000.
  const net = Math.trunc(r2(num(row.display_net_salary)));
  const notes = [
    net < 0 ? 'الخصومات أكبر من المستحق: الفرق يترحل عليه' : '',
    rules.lines.length ? 'قواعد: ' + rules.summary : '',
    ...entries
      .filter(
        (entry) =>
          entry.category === 'medicine_withdrawal' &&
          (entry.entry_kind ?? entry.kind) === 'deduction'
      )
      .map((entry) => String(entry.reason ?? '').replace(/^[^:]+:\s*/, 'أدوية: ')),
  ].filter(Boolean);
  return {
    name: staff.name.trim(),
    role: roleLabel(staff.role, Boolean(row.delivery_mode)),
    attendance,
    overtime,
    allowances,
    incentives,
    ruleRewards: rules.rewards,
    delivery,
    gross,
    advance: debts.cash_advance,
    installment: debts.advance_installment,
    installmentLeft: installmentLeft(entries),
    jamiya: debts.jamiya,
    debt: debts.debt,
    medicine: debts.medicine_withdrawal,
    rulePenalties: rules.penalties,
    otherDeductions: r2(deductions - debtSum - rules.penalties),
    deductions,
    net,
    notes: notes.join(' · '),
    ruleLines: rules.lines,
  };
}

/** Branches in the order of the owner's file, each with its employees from the highest net down. */
export function accountantSheetSections(
  staff: ReadonlyArray<AccountantSheetStaff>,
  rows: ReadonlyMap<string, EmployeePayrollFinancialCompositionV2>
): AccountantSheetSection[] {
  const byBranch = new Map<string, AccountantSheetRow[]>();
  for (const employee of staff) {
    const row = rows.get(employee.staff_id);
    if (!row) continue;
    const branch = accountantBranch(employee.branch);
    const list = byBranch.get(branch) ?? [];
    list.push(accountantSheetRow(employee, row));
    byBranch.set(branch, list);
  }
  const rank = (branch: string) => {
    const i = BRANCH_ORDER.indexOf(branch);
    return i < 0 ? BRANCH_ORDER.length : i;
  };
  return [...byBranch.entries()]
    .sort(([x], [y]) => rank(x) - rank(y) || x.localeCompare(y, 'ar'))
    .map(([branch, list]) => ({ branch, rows: list.sort((x, y) => y.net - x.net) }));
}

export function accountantSheetTitle(cycle: string) {
  const [year, month] = cycle.split('-').map(Number);
  const previousMonth = month === 1 ? 12 : month - 1;
  return {
    month: `${MONTHS[month - 1]} ${year}`,
    period: `من 26 ${MONTHS[previousMonth - 1]} إلى 25 ${MONTHS[month - 1]} ${year}`,
  };
}

type Column = {
  key: Exclude<keyof AccountantSheetRow, 'ruleLines'> | 'n' | 'sign';
  header: string;
  width: number;
  money?: boolean;
  tone?: 'earn' | 'ded' | 'net';
};
const COLUMNS: Column[] = [
  { key: 'n', header: 'م', width: 5 },
  { key: 'name', header: 'اسم الموظف', width: 24 },
  { key: 'role', header: 'الوظيفة', width: 12 },
  { key: 'attendance', header: 'حضور وانصراف', width: 13, money: true, tone: 'earn' },
  { key: 'overtime', header: 'أوفر تايم', width: 11, money: true, tone: 'earn' },
  { key: 'allowances', header: 'إضافات بقرار الإدارة', width: 13, money: true, tone: 'earn' },
  { key: 'incentives', header: 'حوافز', width: 11, money: true, tone: 'earn' },
  { key: 'ruleRewards', header: 'مكافآت القواعد', width: 11, money: true, tone: 'earn' },
  { key: 'delivery', header: 'خدمة التوصيل', width: 12, money: true, tone: 'earn' },
  { key: 'gross', header: 'إجمالي المستحق', width: 13, money: true, tone: 'earn' },
  { key: 'advance', header: 'سلفة', width: 10, money: true, tone: 'ded' },
  { key: 'installment', header: 'قسط', width: 10, money: true, tone: 'ded' },
  { key: 'installmentLeft', header: 'باقي القسط', width: 10, money: true, tone: 'ded' },
  { key: 'jamiya', header: 'جمعية', width: 10, money: true, tone: 'ded' },
  { key: 'debt', header: 'ديون', width: 10, money: true, tone: 'ded' },
  { key: 'medicine', header: 'مسحوبات', width: 10, money: true, tone: 'ded' },
  { key: 'rulePenalties', header: 'جزاءات القواعد', width: 11, money: true, tone: 'ded' },
  { key: 'otherDeductions', header: 'خصومات أخرى', width: 11, money: true, tone: 'ded' },
  { key: 'deductions', header: 'إجمالي الخصومات', width: 13, money: true, tone: 'ded' },
  { key: 'net', header: 'صافي المرتب', width: 14, money: true, tone: 'net' },
  { key: 'sign', header: 'توقيع الاستلام', width: 16 },
  { key: 'notes', header: 'ملاحظات', width: 40 },
];
const FONT = 'Arial';
const MONEY = '#,##0.00;[Red]-#,##0.00;"-"';
const COLORS = {
  title: 'FF1F3A5F',
  band: 'FF2E5A88',
  header: 'FF455A64',
  earn: 'FF2E7D32',
  ded: 'FFC62828',
  net: 'FFEF6C00',
  earnFill: 'FFF1F8F2',
  dedFill: 'FFFDF1F0',
  netFill: 'FFFFF8E1',
  total: 'FFDCE3EC',
  zebra: 'FFF7F9FB',
  border: 'FFB0BEC5',
};

const letter = (index: number) => {
  let n = index;
  let s = '';
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
};

/** Builds the workbook (one sheet). Kept apart from the download so it can be checked without a browser. */
export async function buildAccountantWorkbook(sections: AccountantSheetSection[], cycle: string) {
  const ExcelJSModule = await import('exceljs');
  const ExcelJS = (ExcelJSModule.default || ExcelJSModule) as typeof ExcelJSModule;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'صيدليات دواء';
  workbook.created = new Date();
  const { month, period } = accountantSheetTitle(cycle);
  const sheet = workbook.addWorksheet(`مرتبات ${month}`, {
    views: [{ rightToLeft: true, showGridLines: false }],
    pageSetup: {
      orientation: 'landscape',
      paperSize: 9,
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.2, right: 0.2, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 },
    },
  });
  const fill = (argb: string) => ({
    type: 'pattern' as const,
    pattern: 'solid' as const,
    fgColor: { argb },
  });
  const thin = { style: 'thin' as const, color: { argb: COLORS.border } };
  const box = { top: thin, left: thin, bottom: thin, right: thin };
  const col = (key: Column['key']) => letter(COLUMNS.findIndex((c) => c.key === key) + 1);
  const width = COLUMNS.length;
  COLUMNS.forEach((c, i) => {
    sheet.getColumn(i + 1).width = c.width;
  });

  sheet.mergeCells(1, 1, 1, width);
  const title = sheet.getCell(1, 1);
  title.value = `كشف مرتبات شهر ${month} — صيدليات دواء`;
  title.font = { name: FONT, size: 16, bold: true, color: { argb: 'FFFFFFFF' } };
  title.fill = fill(COLORS.title);
  title.alignment = { horizontal: 'center', vertical: 'middle' };
  sheet.getRow(1).height = 32;
  sheet.mergeCells(2, 1, 2, width);
  const sub = sheet.getCell(2, 1);
  sub.value = `${period} · من محرك المرتبات في البرنامج · اتصدّر ${new Date().toLocaleDateString('en-GB', { timeZone: 'Africa/Cairo' })}`;
  sub.font = { name: FONT, size: 10, italic: true, color: { argb: 'FF546E7A' } };
  sub.alignment = { horizontal: 'center' };

  let r = 4;
  const totals: Array<{ branch: string; row: number; count: number }> = [];
  for (const section of sections) {
    sheet.mergeCells(r, 1, r, width);
    const band = sheet.getCell(r, 1);
    band.value = `${section.branch}  ·  ${section.rows.length} موظف`;
    band.font = { name: FONT, size: 13, bold: true, color: { argb: 'FFFFFFFF' } };
    band.fill = fill(COLORS.band);
    band.alignment = { horizontal: 'right', vertical: 'middle', indent: 1 };
    sheet.getRow(r).height = 24;
    r += 1;
    COLUMNS.forEach((c, i) => {
      const cell = sheet.getCell(r, i + 1);
      cell.value = c.header;
      cell.font = { name: FONT, size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = fill(c.tone ? COLORS[c.tone] : COLORS.header);
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      cell.border = box;
    });
    sheet.getRow(r).height = 30;
    r += 1;
    const first = r;
    section.rows.forEach((row, index) => {
      COLUMNS.forEach((c, i) => {
        const cell = sheet.getCell(r, i + 1);
        if (c.key === 'n') cell.value = index + 1;
        else if (c.key === 'sign') cell.value = '';
        else if (c.key === 'gross') {
          cell.value = {
            formula: `SUM(${col('attendance')}${r}:${col('delivery')}${r})`,
            result: row.gross,
          };
        } else if (c.key === 'deductions') {
          cell.value = {
            formula: [
              'advance',
              'installment',
              'jamiya',
              'debt',
              'medicine',
              'rulePenalties',
              'otherDeductions',
            ]
              .map((k) => `${col(k as Column['key'])}${r}`)
              .join('+'),
            result: row.deductions,
          };
        } else if (c.key === 'net') {
          cell.value = {
            formula: `TRUNC(${col('gross')}${r}-${col('deductions')}${r})`,
            result: row.net,
          };
        } else cell.value = row[c.key];
        cell.font = {
          name: FONT,
          size: c.key === 'notes' ? 9 : 10,
          bold: c.key === 'name' || c.key === 'net',
          italic: c.key === 'installmentLeft',
          color: c.key === 'installmentLeft' ? { argb: 'FF78909C' } : undefined,
        };
        if (c.money) cell.numFmt = MONEY;
        cell.border = box;
        cell.alignment = {
          horizontal: c.key === 'name' || c.key === 'notes' ? 'right' : 'center',
          vertical: 'middle',
          wrapText: c.key === 'notes',
        };
        if (c.tone === 'net') cell.fill = fill(COLORS.netFill);
        else if (index % 2) cell.fill = fill(COLORS.zebra);
      });
      sheet.getRow(r).height = row.notes.length > 45 ? 30 : 20;
      r += 1;
    });
    const last = r - 1;
    COLUMNS.forEach((c, i) => {
      const cell = sheet.getCell(r, i + 1);
      if (c.key === 'name') cell.value = `إجمالي ${section.branch}`;
      else if (c.money && last >= first) {
        cell.value = { formula: `SUM(${letter(i + 1)}${first}:${letter(i + 1)}${last})` };
        cell.numFmt = MONEY;
      }
      cell.font = { name: FONT, size: 11, bold: true };
      cell.fill = fill(COLORS.total);
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
      cell.border = {
        top: { style: 'medium', color: { argb: COLORS.title } },
        bottom: { style: 'double', color: { argb: COLORS.title } },
        left: thin,
        right: thin,
      };
    });
    sheet.getRow(r).height = 22;
    totals.push({ branch: section.branch, row: r, count: section.rows.length });
    r += 3;
  }

  // Grand summary: one line per branch, tied to the branch totals above.
  const net = col('net');
  sheet.mergeCells(r, 2, r, 5);
  const head = sheet.getCell(r, 2);
  head.value = 'الإجمالي العام';
  head.font = { name: FONT, size: 13, bold: true, color: { argb: 'FFFFFFFF' } };
  head.fill = fill(COLORS.title);
  head.alignment = { horizontal: 'center' };
  r += 1;
  const summaryHeader = ['الفرع', 'عدد الموظفين', 'صافي المرتبات', 'المطلوب صرفه (الصافي الموجب)'];
  summaryHeader.forEach((h, i) => {
    const cell = sheet.getCell(r, i + 2);
    cell.value = h;
    cell.font = { name: FONT, size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = fill(COLORS.header);
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = box;
  });
  sheet.getRow(r).height = 30;
  r += 1;
  const firstSummary = r;
  for (const t of totals) {
    const firstEmployee = t.row - t.count;
    const values: Array<string | number | { formula: string }> = [
      t.branch,
      t.count,
      { formula: `${net}${t.row}` },
      { formula: `SUMIF(${net}${firstEmployee}:${net}${t.row - 1},">0")` },
    ];
    values.forEach((v, i) => {
      const cell = sheet.getCell(r, i + 2);
      cell.value = v;
      cell.font = { name: FONT, size: 11, bold: i === 0 };
      if (i >= 2) cell.numFmt = MONEY;
      cell.border = box;
      cell.alignment = { horizontal: 'center' };
    });
    r += 1;
  }
  [
    'الإجمالي',
    `SUM(C${firstSummary}:C${r - 1})`,
    `SUM(D${firstSummary}:D${r - 1})`,
    `SUM(E${firstSummary}:E${r - 1})`,
  ].forEach((v, i) => {
    const cell = sheet.getCell(r, i + 2);
    cell.value = i === 0 ? v : { formula: v };
    if (i >= 2) cell.numFmt = MONEY;
    cell.font = { name: FONT, size: 12, bold: true };
    cell.fill = fill(COLORS.total);
    cell.border = box;
    cell.alignment = { horizontal: 'center' };
  });
  r += 2;
  sheet.mergeCells(r, 2, r + 1, 12);
  const note = sheet.getCell(r, 2);
  note.value =
    'إجمالي المستحق = حضور وانصراف + أوفر تايم + إضافات بقرار الإدارة + حوافز + مكافآت القواعد + خدمة التوصيل. الصافي = إجمالي المستحق − إجمالي الخصومات. ' +
    'مكافآت وجزاءات القواعد = قواعد الشغل اللي اتسجلت في البرنامج، وتفصيلها في ورقة «تفصيل القواعد». ' +
    '«باقي القسط» للعلم بس ومش داخل في الحساب. الصافي بالسالب معناه إن الخصومات أكبر من المستحق والفرق يترحل على الموظف.';
  note.font = { name: FONT, size: 9, italic: true, color: { argb: 'FF546E7A' } };
  note.alignment = { horizontal: 'right', vertical: 'top', wrapText: true };
  r += 3;
  [
    ['توقيع المحاسب', 3],
    ['اعتماد الإدارة', 10],
  ].forEach(([label, at]) => {
    const cell = sheet.getCell(r, at as number);
    cell.value = `${label}: ....................................`;
    cell.font = { name: FONT, size: 11, bold: true };
  });
  sheet.pageSetup.printArea = `A1:${letter(width)}${r}`;

  // Every work rule applied this cycle: the day, who, the rule, the amount and who recorded it.
  const ruleRows = sections.flatMap((section) =>
    section.rows.flatMap((row) =>
      row.ruleLines.map((line) => ({ ...line, name: row.name, branch: section.branch }))
    )
  );
  if (ruleRows.length) {
    const rulesSheet = workbook.addWorksheet('تفصيل القواعد', {
      views: [{ rightToLeft: true, showGridLines: false }],
    });
    const headers = ['اليوم', 'الموظف', 'الفرع', 'البند', 'مكافأة', 'جزاء', 'ملاحظة', 'سجّله'];
    [12, 24, 14, 40, 11, 11, 36, 18].forEach((w, i) => {
      rulesSheet.getColumn(i + 1).width = w;
    });
    headers.forEach((h, i) => {
      const cell = rulesSheet.getCell(1, i + 1);
      cell.value = h;
      cell.font = { name: FONT, size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = fill(i === 4 ? COLORS.earn : i === 5 ? COLORS.ded : COLORS.header);
      cell.alignment = { horizontal: 'center' };
      cell.border = box;
    });
    ruleRows.forEach((line, i) => {
      [
        line.date,
        line.name,
        line.branch,
        line.title,
        line.amount > 0 ? line.amount : null,
        line.amount < 0 ? -line.amount : null,
        line.note,
        line.by,
      ].forEach((v, j) => {
        const cell = rulesSheet.getCell(i + 2, j + 1);
        cell.value = v;
        cell.font = { name: FONT, size: 10, strike: line.cancelled };
        if (j === 4 || j === 5) cell.numFmt = MONEY;
        cell.border = box;
      });
    });
    const last = ruleRows.length + 1;
    rulesSheet.getCell(last + 1, 4).value = 'الإجمالي (من غير الملغي)';
    rulesSheet.getCell(last + 1, 4).font = { name: FONT, size: 11, bold: true };
    [5, 6].forEach((c) => {
      const cell = rulesSheet.getCell(last + 1, c);
      cell.value = {
        formula: `SUM(${letter(c)}2:${letter(c)}${last})`,
        result: ruleRows
          .filter((l) => !l.cancelled)
          .reduce((sum, l) => sum + (c === 5 ? Math.max(l.amount, 0) : Math.max(-l.amount, 0)), 0),
      };
      cell.numFmt = MONEY;
      cell.font = { name: FONT, size: 11, bold: true };
    });
    // Cancelled lines are struck through and left out of the totals.
    ruleRows.forEach((line, i) => {
      if (!line.cancelled) return;
      [5, 6].forEach((c) => {
        rulesSheet.getCell(i + 2, c).value = null;
      });
      rulesSheet.getCell(i + 2, 7).value = 'اتلغى' + (line.note ? ' · ' + line.note : '');
    });
  }
  workbook.calcProperties = { fullCalcOnLoad: true };
  return workbook;
}

export async function downloadAccountantSheet(sections: AccountantSheetSection[], cycle: string) {
  const workbook = await buildAccountantWorkbook(sections, cycle);
  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `كشف مرتبات ${accountantSheetTitle(cycle).month}.xlsx`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
