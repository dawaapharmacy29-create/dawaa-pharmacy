import {
  DECISION_META,
  URGENCY_LABEL,
  type Decision,
  type DecisionKey,
  type Tone,
} from './stockDecisions';

// إكسيل الرواكد والأوفر ستوك وقرب الانتهاء ومخزن الإكسبير (صاحب الصيدلية 2026-12-04: «تصميم الإكسيل يبقى أحسن ومنظم»):
// ١) ملخص: الأرقام الكبيرة، وكل قرار بعدده وقيمته في كل فرع.
// ٢) القايمة كلها: عنوان، رؤوس ثابتة، فلوس وتواريخ حقيقية، القرار ملوّن، وسطر إجمالي بيتغير مع الفلتر.
// ٣) حسب المورد: المرتجعات متجمعة لكل مورد (عشان تكلميه مرة واحدة).
// ٤) التحويلات: من فرع لفرع، بالكمية.
// ٥) إزاي اتحسب: القواعد ومعنى كل قرار.

export type XType = 'text' | 'qty' | 'money' | 'date' | 'days' | 'num';
export type XCol<T> = {
  header: string;
  width: number;
  type: XType;
  value: (r: T) => string | number | null | undefined;
  /** يتجمع في سطر الإجمالي. */
  sum?: boolean;
};

type ExcelJSNS = typeof import('exceljs');
type Worksheet = import('exceljs').Worksheet;
type Cell = import('exceljs').Cell;

const C = {
  brand: 'FF0F766E',
  brandDark: 'FF134E4A',
  brandSoft: 'FFE6F4F1',
  ink: 'FF0F172A',
  sub: 'FF475569',
  line: 'FFCBD5E1',
  zebra: 'FFF8FAFC',
  white: 'FFFFFFFF',
  total: 'FFF1F5F9',
};
const TONE: Record<Tone, { bg: string; fg: string }> = {
  danger: { bg: 'FFFEE2E2', fg: 'FF991B1B' },
  warning: { bg: 'FFFEF3C7', fg: 'FF92400E' },
  info: { bg: 'FFDBEAFE', fg: 'FF1E40AF' },
  success: { bg: 'FFDCFCE7', fg: 'FF166534' },
  muted: { bg: 'FFF1F5F9', fg: 'FF334155' },
};
const URG: Record<number, { bg: string; fg: string }> = {
  1: { bg: 'FFDC2626', fg: 'FFFFFFFF' },
  2: { bg: 'FFF59E0B', fg: 'FF1F2937' },
  3: { bg: 'FFE2E8F0', fg: 'FF334155' },
};
const FONT = 'Calibri';
const FMT: Record<XType, string> = {
  text: '@',
  // General: ٣ تبان ٣ و٢٫٦٧ تبان ٢٫٦٧ (من غير «٣.»)؛ القيمة بتتقرّب قبلها
  qty: 'General',
  money: '#,##0 "ج";-#,##0 "ج";"—"',
  date: 'd/m/yyyy',
  days: '#,##0;-#,##0;0',
  num: 'General',
};

const fill = (argb: string) => ({
  type: 'pattern' as const,
  pattern: 'solid' as const,
  fgColor: { argb },
});
const thin = { style: 'thin' as const, color: { argb: C.line } };
const box = { top: thin, bottom: thin, left: thin, right: thin };

function toDate(iso: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : iso;
}
const dm = (iso: string | null | undefined) =>
  iso ? `${Number(iso.slice(8, 10))}/${Number(iso.slice(5, 7))}/${iso.slice(0, 4)}` : '—';
const colLetter = (n: number) => {
  let s = '';
  for (let x = n; x > 0; x = Math.floor((x - 1) / 26))
    s = String.fromCharCode(65 + ((x - 1) % 26)) + s;
  return s;
};

function setValue(cell: Cell, type: XType, v: string | number | null | undefined) {
  if (v == null || v === '') {
    cell.value = null;
    return;
  }
  if (type === 'date' && typeof v === 'string') cell.value = toDate(v);
  else if (type !== 'text' && typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v)))
    cell.value = Number(v);
  else cell.value = v;
  if (typeof cell.value === 'number' && (type === 'qty' || type === 'num'))
    cell.value = Math.round(cell.value * (type === 'num' ? 10 : 100)) / (type === 'num' ? 10 : 100);
  if (type !== 'text') cell.numFmt = FMT[type];
}

function titleBlock(ws: Worksheet, width: number, title: string, subtitle: string) {
  ws.mergeCells(1, 1, 1, width);
  const t = ws.getCell(1, 1);
  t.value = title;
  t.font = { name: FONT, bold: true, size: 16, color: { argb: C.white } };
  t.fill = fill(C.brandDark);
  t.alignment = { horizontal: 'right', vertical: 'middle', readingOrder: 'rtl', indent: 1 };
  ws.getRow(1).height = 30;
  ws.mergeCells(2, 1, 2, width);
  const s = ws.getCell(2, 1);
  s.value = subtitle;
  s.font = { name: FONT, size: 10, color: { argb: C.sub } };
  s.fill = fill(C.brandSoft);
  s.alignment = {
    horizontal: 'right',
    vertical: 'middle',
    readingOrder: 'rtl',
    indent: 1,
    wrapText: true,
  };
  ws.getRow(2).height = 32;
}

function headerRow(ws: Worksheet, rowNo: number, headers: string[]) {
  const row = ws.getRow(rowNo);
  headers.forEach((h, i) => {
    const c = row.getCell(i + 1);
    c.value = h;
    c.font = { name: FONT, bold: true, size: 10, color: { argb: C.white } };
    c.fill = fill(C.brand);
    c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true, readingOrder: 'rtl' };
    c.border = box;
  });
  row.height = 42;
}

function decisionCells(row: import('exceljs').Row, start: number, d: Decision) {
  const meta = DECISION_META[d.key];
  const u = row.getCell(start);
  u.value = URGENCY_LABEL[d.urgency];
  u.font = { name: FONT, bold: true, size: 10, color: { argb: URG[d.urgency].fg } };
  u.fill = fill(URG[d.urgency].bg);
  u.alignment = { horizontal: 'center', vertical: 'middle' };
  const k = row.getCell(start + 1);
  k.value = meta.title;
  k.font = { name: FONT, bold: true, size: 10, color: { argb: TONE[meta.tone].fg } };
  k.fill = fill(TONE[meta.tone].bg);
  k.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  const a = row.getCell(start + 2);
  a.value = d.label;
  a.font = { name: FONT, bold: true, size: 10, color: { argb: TONE[meta.tone].fg } };
  a.alignment = { horizontal: 'right', vertical: 'middle', wrapText: true, readingOrder: 'rtl' };
  const w = row.getCell(start + 3);
  w.value = d.why;
  w.font = { name: FONT, size: 9, color: { argb: C.sub } };
  w.alignment = { horizontal: 'right', vertical: 'middle', wrapText: true, readingOrder: 'rtl' };
}

const DECISION_HEADERS = ['الأولوية', 'القرار', 'الخطوة', 'ليه'];
const DECISION_WIDTHS = [11, 15, 30, 46];

/** جدول بعنوان + رؤوس + بيانات + سطر إجمالي (SUBTOTAL بيحترم الفلتر). */
function listSheet<T>(
  wb: import('exceljs').Workbook,
  name: string,
  title: string,
  subtitle: string,
  rows: Array<{ r: T; d: Decision }>,
  cols: XCol<T>[],
  opts: { highlightDays?: (r: T) => number | null | undefined } = {}
) {
  const ws = wb.addWorksheet(name.slice(0, 31), {
    views: [{ rightToLeft: true, state: 'frozen', ySplit: 3, xSplit: 2, showGridLines: false }],
    pageSetup: {
      orientation: 'landscape',
      paperSize: 9,
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 },
    },
    headerFooter: { oddFooter: '&C&8صفحة &P من &N' },
  });
  const width = cols.length + DECISION_HEADERS.length;
  titleBlock(ws, width, title, subtitle);
  headerRow(ws, 3, [...cols.map((c) => c.header), ...DECISION_HEADERS]);
  cols.forEach((c, i) => (ws.getColumn(i + 1).width = c.width));
  DECISION_WIDTHS.forEach((w, i) => (ws.getColumn(cols.length + i + 1).width = w));

  rows.forEach(({ r, d }, idx) => {
    const row = ws.getRow(4 + idx);
    cols.forEach((c, i) => {
      const cell = row.getCell(i + 1);
      setValue(cell, c.type, c.value(r));
      cell.font = { name: FONT, size: 10, color: { argb: C.ink }, bold: i === 1 };
      cell.alignment = {
        vertical: 'middle',
        horizontal: c.type === 'text' ? 'right' : 'center',
        wrapText: c.type === 'text',
        readingOrder: c.type === 'text' ? 'rtl' : undefined,
      };
      if (idx % 2 === 1) cell.fill = fill(C.zebra);
      cell.border = { bottom: thin };
    });
    const days = opts.highlightDays?.(r);
    if (days != null && days < 60) {
      cols.forEach((c, i) => {
        if (c.type === 'date' || c.type === 'days') {
          const cell = row.getCell(i + 1);
          if (cell.value != null)
            cell.font = { name: FONT, size: 10, bold: true, color: { argb: 'FFB91C1C' } };
        }
      });
    }
    decisionCells(row, cols.length + 1, d);
    for (let i = 0; i < DECISION_HEADERS.length; i++)
      row.getCell(cols.length + 1 + i).border = { bottom: thin };
    row.height = 30;
  });

  const last = 3 + rows.length;
  const tot = ws.getRow(last + 1);
  tot.getCell(2).value = `الإجمالي (${rows.length.toLocaleString('ar-EG')} سطر، بيتغير مع الفلتر)`;
  cols.forEach((c, i) => {
    const cell = tot.getCell(i + 1);
    if (c.sum && rows.length) {
      const L = colLetter(i + 1);
      cell.value = { formula: `SUBTOTAL(109,${L}4:${L}${last})` };
      cell.numFmt = FMT[c.type];
    }
    cell.font = { name: FONT, bold: true, size: 10, color: { argb: C.ink } };
    cell.fill = fill(C.total);
    cell.border = { top: { style: 'medium', color: { argb: C.brand } } };
    cell.alignment = { vertical: 'middle', horizontal: i === 1 ? 'right' : 'center' };
  });
  for (let i = cols.length + 1; i <= width; i++) {
    tot.getCell(i).fill = fill(C.total);
    tot.getCell(i).border = { top: { style: 'medium', color: { argb: C.brand } } };
  }
  tot.height = 26;
  ws.autoFilter = { from: { row: 3, column: 1 }, to: { row: last, column: width } };
  ws.pageSetup.printTitlesRow = '3:3';
  return ws;
}

export type ActionWorkbook<T> = {
  /** «الرواكد» … */
  title: string;
  /** شرح القايمة في سطر. */
  definition: string;
  /** يوم ملف الرصيد. */
  day: string | null;
  branchLabel: string;
  salesSince?: string | null;
  rows: T[];
  cols: XCol<T>[];
  decide: (r: T) => Decision;
  /** الفلوس اللي بتتجمع في الملخص (قيمة الصنف، أو الزيادة، أو اللي في خطر). */
  money: (r: T) => number;
  moneyLabel: string;
  branch: (r: T) => string;
  supplier?: (r: T) => string | null | undefined;
  /** الأيام للصلاحية: أقل من ٦٠ بيتلوّن أحمر. */
  expiryDays?: (r: T) => number | null | undefined;
  /** رصيد الفرعين مفصول حسب الصيدلية والمخزن لقوائم الرواكد والأوفر ستوك. */
  transferStock?: (r: T) => {
    sourceBranch: string; targetBranch: string;
    sourceMain: number | null; sourceWarehouseName: string; sourceWarehouse: number | null; sourceTotal: number;
    targetMain: number | null; targetWarehouseName: string; targetWarehouse: number | null; targetTotal: number;
  };
  /** أعمدة جدول المورد/التحويل: اسم الصنف والكود والكمية. */
  item: (r: T) => { name: string; code: string; qty: number; expiry?: string | null };
  rules: string[];
};

export async function buildActionWorkbook<T>(spec: ActionWorkbook<T>): Promise<Blob> {
  const ExcelJS = ((await import('exceljs')) as unknown as { default: ExcelJSNS }).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'صيدلية دواء';
  wb.created = new Date();

  const decided = spec.rows
    .map((r) => ({ r, d: spec.decide(r) }))
    .sort((a, b) => a.d.urgency - b.d.urgency || spec.money(b.r) - spec.money(a.r));
  const exported = new Intl.DateTimeFormat('ar-EG', {
    timeZone: 'Africa/Cairo',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date());
  const sub =
    `${spec.definition}\nملف الرصيد: ${dm(spec.day)} · ${spec.branchLabel} · اتصدر ${exported}` +
    (spec.salesSince ? ` · «آخر بيع» من بيانات البيع بالصنف من ${dm(spec.salesSince)}` : '');

  // ---------- ١) الملخص ----------
  const sum = wb.addWorksheet('ملخص', {
    views: [{ rightToLeft: true, showGridLines: false }],
    pageSetup: {
      orientation: 'landscape',
      paperSize: 9,
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
    },
  });
  const branches = [...new Set(decided.map((x) => spec.branch(x.r)))].sort();
  const sumWidth = 3 + branches.length * 2 + 1;
  titleBlock(sum, sumWidth, `${spec.title} — صيدلية دواء`, sub);
  [24, 12, 16, ...branches.flatMap(() => [10, 14]), 48].forEach(
    (w, i) => (sum.getColumn(i + 1).width = w)
  );

  const totalMoney = decided.reduce((s, x) => s + spec.money(x.r), 0);
  const today = decided.filter((x) => x.d.urgency === 1);
  const kpis: Array<[string, string]> = [
    ['عدد الأصناف', decided.length.toLocaleString('ar-EG')],
    [spec.moneyLabel, `${Math.round(totalMoney).toLocaleString('ar-EG')} ج`],
    ['يتعمل النهارده', `${today.length.toLocaleString('ar-EG')} صنف`],
    [
      'فلوس «النهارده»',
      `${Math.round(today.reduce((s, x) => s + spec.money(x.r), 0)).toLocaleString('ar-EG')} ج`,
    ],
  ];
  const kRow = sum.getRow(4);
  const vRow = sum.getRow(5);
  kpis.forEach(([k, v], i) => {
    const col = 1 + i;
    const kc = kRow.getCell(col);
    kc.value = k;
    kc.font = { name: FONT, size: 9, color: { argb: C.sub } };
    kc.alignment = { horizontal: 'center' };
    kc.fill = fill(C.brandSoft);
    const vc = vRow.getCell(col);
    vc.value = v;
    vc.font = { name: FONT, size: 14, bold: true, color: { argb: C.brandDark } };
    vc.alignment = { horizontal: 'center', vertical: 'middle' };
    vc.fill = fill(C.brandSoft);
    vc.border = { bottom: { style: 'medium', color: { argb: C.brand } } };
  });
  vRow.height = 28;

  const hdr = [
    'القرار',
    'عدد الأصناف',
    spec.moneyLabel,
    ...branches.flatMap((b) => [`${b}: عدد`, `${b}: فلوس`]),
    'يعني إيه',
  ];
  headerRow(sum, 7, hdr);
  const groups = new Map<DecisionKey, typeof decided>();
  for (const x of decided) groups.set(x.d.key, [...(groups.get(x.d.key) ?? []), x]);
  const order = [...groups.entries()].sort(
    (a, b) =>
      b[1].reduce((s, x) => s + spec.money(x.r), 0) - a[1].reduce((s, x) => s + spec.money(x.r), 0)
  );
  order.forEach(([key, list], i) => {
    const meta = DECISION_META[key];
    const row = sum.getRow(8 + i);
    const vals: Array<string | number> = [
      meta.title,
      list.length,
      Math.round(list.reduce((s, x) => s + spec.money(x.r), 0)),
      ...branches.flatMap((b) => {
        const l = list.filter((x) => spec.branch(x.r) === b);
        return [l.length, Math.round(l.reduce((s, x) => s + spec.money(x.r), 0))];
      }),
      meta.hint,
    ];
    vals.forEach((v, j) => {
      const c = row.getCell(j + 1);
      c.value = v;
      c.border = box;
      c.font = {
        name: FONT,
        size: 10,
        bold: j === 0,
        color: { argb: j === 0 ? TONE[meta.tone].fg : C.ink },
      };
      c.alignment = {
        horizontal: j === 0 || j === vals.length - 1 ? 'right' : 'center',
        vertical: 'middle',
        wrapText: true,
      };
      if (j === 0) c.fill = fill(TONE[meta.tone].bg);
      if (typeof v === 'number')
        c.numFmt = j === 1 || (j >= 3 && (j - 3) % 2 === 0) ? '#,##0' : FMT.money;
    });
    row.height = 24;
  });
  const tRow = sum.getRow(8 + order.length);
  const tVals: Array<string | number> = [
    'الإجمالي',
    decided.length,
    Math.round(totalMoney),
    ...branches.flatMap((b) => {
      const l = decided.filter((x) => spec.branch(x.r) === b);
      return [l.length, Math.round(l.reduce((s, x) => s + spec.money(x.r), 0))];
    }),
    '',
  ];
  tVals.forEach((v, j) => {
    const c = tRow.getCell(j + 1);
    c.value = v;
    c.font = { name: FONT, bold: true, size: 10 };
    c.fill = fill(C.total);
    c.border = { top: { style: 'medium', color: { argb: C.brand } } };
    c.alignment = { horizontal: j === 0 ? 'right' : 'center' };
    if (typeof v === 'number')
      c.numFmt = j === 1 || (j >= 3 && (j - 3) % 2 === 0) ? '#,##0' : FMT.money;
  });

  sum.mergeCells(9 + order.length + 1, 1, 9 + order.length + 1, sumWidth);
  const hint = sum.getCell(9 + order.length + 1, 1);
  hint.value = today.length
    ? `👈 الأصناف اللي تتعمل النهارده (${today.length.toLocaleString('ar-EG')}) بالصلاحية والخطوة في صفحة «يتعمل النهارده»، والقايمة كلها في صفحة «${spec.title}».`
    : `القايمة كلها في صفحة «${spec.title}».`;
  hint.font = { name: FONT, size: 11, bold: true, color: { argb: C.brandDark } };
  hint.alignment = { horizontal: 'right', readingOrder: 'rtl' };

  // ---------- ١ب) يتعمل النهارده: جدول منظم، كل معلومة في عمود لوحدها ----------
  if (today.length) {
    const ws = wb.addWorksheet('يتعمل النهارده', {
      views: [{ rightToLeft: true, state: 'frozen', ySplit: 3, xSplit: 3, showGridLines: false }],
      pageSetup: {
        orientation: 'landscape',
        paperSize: 9,
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
        margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 },
      },
    });
    const heads = [
      '#',
      'الصنف',
      'الكود',
      'الفرع',
      'الرصيد',
      'الصلاحية',
      'باقي (يوم)',
      spec.moneyLabel,
      'القرار',
      'الخطوة',
      'الكمية',
      'ليه',
    ];
    titleBlock(
      ws,
      heads.length,
      `${spec.title}: يتعمل النهارده (${today.length.toLocaleString('ar-EG')} صنف)`,
      'الأهم الأول بالفلوس. «الخطوة» هي المطلوب بالظبط، و«ليه» السبب بالأرقام. الصلاحية الحمرا = أقل من ٦ شهور.'
    );
    headerRow(ws, 3, heads);
    [5, 36, 10, 11, 8, 12, 9, 13, 15, 30, 8, 52].forEach((w, i) => (ws.getColumn(i + 1).width = w));
    const todayDate = Date.parse(new Date().toISOString().slice(0, 10));
    today.forEach((x, i) => {
      const it = spec.item(x.r);
      const meta = DECISION_META[x.d.key];
      const left =
        it.expiry != null
          ? Math.round((Date.parse(it.expiry.slice(0, 10)) - todayDate) / 86400000)
          : null;
      const row = ws.getRow(4 + i);
      const vals: Array<[XType, string | number | null | undefined]> = [
        ['days', i + 1],
        ['text', it.name],
        ['text', it.code],
        ['text', spec.branch(x.r)],
        ['qty', it.qty],
        ['date', it.expiry ?? null],
        ['days', left],
        ['money', Math.round(spec.money(x.r))],
        ['text', meta.title],
        ['text', x.d.label],
        ['qty', x.d.qty ?? null],
        ['text', x.d.why],
      ];
      vals.forEach(([t, v], j) => {
        const c = row.getCell(j + 1);
        setValue(c, t, v);
        c.font = { name: FONT, size: 10, bold: j === 1 || j === 9, color: { argb: C.ink } };
        c.alignment = {
          horizontal: t === 'text' && j !== 2 && j !== 8 ? 'right' : 'center',
          vertical: 'middle',
          wrapText: j === 1 || j === 9 || j === 11,
          readingOrder: 'rtl',
        };
        c.border = { bottom: thin };
        if (i % 2 === 1) c.fill = fill(C.zebra);
      });
      const dec = row.getCell(9);
      dec.fill = fill(TONE[meta.tone].bg);
      dec.font = { name: FONT, size: 10, bold: true, color: { argb: TONE[meta.tone].fg } };
      row.getCell(10).font = {
        name: FONT,
        size: 10,
        bold: true,
        color: { argb: TONE[meta.tone].fg },
      };
      row.getCell(12).font = { name: FONT, size: 9, color: { argb: C.sub } };
      if (left != null && left < 180)
        for (const j of [6, 7])
          row.getCell(j).font = { name: FONT, size: 10, bold: true, color: { argb: 'FFB91C1C' } };
      row.height = 34;
    });
    ws.autoFilter = {
      from: { row: 3, column: 1 },
      to: { row: 3 + today.length, column: heads.length },
    };
    ws.pageSetup.printTitlesRow = '3:3';
  }

  // ---------- ١ج) رصيد كل فرع ومخزنه ----------
  if (spec.transferStock && decided.length) {
    type BranchBalanceRow = {
      sourceBranch:string; targetBranch:string; name:string; code:string;
      sourceMain:number|null; sourceWarehouseName:string; sourceWarehouse:number|null; sourceTotal:number;
      targetMain:number|null; targetWarehouseName:string; targetWarehouse:number|null; targetTotal:number;
    };
    const balanceRows:BranchBalanceRow[]=decided.map(({r})=>{
      const s=spec.transferStock!(r);
      const it=spec.item(r);
      return {...s,name:it.name,code:it.code};
    });
    const ws=wb.addWorksheet('رصيد الفروع', {
      views:[{rightToLeft:true,state:'frozen',ySplit:3,xSplit:3,showGridLines:false}],
      pageSetup:{orientation:'landscape',paperSize:9,fitToPage:true,fitToWidth:1,fitToHeight:0},
    });
    const headers=['الفرع المرسل','الصنف','الكود','صيدلية المرسل · حالي','اسم مخزن المرسل','رصيد مخزن المرسل · حالي','إجمالي المرسل · حالي','الفرع الآخر','صيدلية الفرع الآخر · حالي','اسم مخزن الفرع الآخر','رصيد مخزن الفرع الآخر · حالي','إجمالي الفرع الآخر · حالي'];
    const readableQty=(value:number|null):[XType,string|number|null]=>value==null?['text','غير متاح في القائمة']:['qty',value];
    titleBlock(ws,headers.length,`${spec.title}: أرصدة الصيدلية والمخزن`,'الأرصدة الحالية من ملف الرصيد نفسه، مفصولة بين الصيدلية ومخزن كل فرع. ورقة التحويلات المقترحة للمراجعة فقط؛ راجعي مركز التحويلات لتأكيد التشغيلات والكمية.');
    headerRow(ws,3,headers);
    [14,38,12,16,20,18,18,14,18,22,20,20].forEach((w,i)=>(ws.getColumn(i+1).width=w));
    balanceRows.forEach((r,i)=>{
      const vals:Array<[XType,string|number|null|undefined]>=[
        ['text',r.sourceBranch],['text',r.name],['text',r.code],readableQty(r.sourceMain),
        ['text',r.sourceWarehouseName],readableQty(r.sourceWarehouse),['qty',r.sourceTotal],
        ['text',r.targetBranch],readableQty(r.targetMain),['text',r.targetWarehouseName],readableQty(r.targetWarehouse),['qty',r.targetTotal],
      ];
      const row=ws.getRow(4+i);
      vals.forEach(([type,value],j)=>{
        const cell=row.getCell(j+1);
        setValue(cell,type,value);
        cell.font={name:FONT,size:10,bold:j===1};
        cell.alignment={horizontal:type==='text'?'right':'center',vertical:'middle',wrapText:type==='text',readingOrder:type==='text'?'rtl':undefined};
        cell.border={bottom:thin};
        if(i%2===1)cell.fill=fill(C.zebra);
      });
      row.height=28;
    });
    ws.autoFilter={from:{row:3,column:1},to:{row:3+balanceRows.length,column:headers.length}};
    ws.pageSetup.printTitlesRow='3:3';
  }

  // ---------- ٢) القايمة كلها ----------
  listSheet(wb, spec.title, spec.title, sub, decided, spec.cols, {
    highlightDays: spec.expiryDays,
  });

  // ---------- ٣) حسب المورد ----------
  const returns = decided.filter((x) => x.d.key === 'return');
  if (returns.length && spec.supplier) {
    const ws = wb.addWorksheet('مرتجع حسب المورد', {
      views: [{ rightToLeft: true, state: 'frozen', ySplit: 3, showGridLines: false }],
      pageSetup: {
        orientation: 'portrait',
        paperSize: 9,
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
      },
    });
    titleBlock(
      ws,
      7,
      `${spec.title}: مرتجع حسب المورد`,
      'كل مورد ومعاه أصنافه، عشان تكلميه مرة واحدة. الكمية = اللي مقترح يرجع.'
    );
    headerRow(ws, 3, ['المورد', 'الفرع', 'الصنف', 'الكود', 'الكمية', 'الصلاحية', spec.moneyLabel]);
    [24, 11, 38, 10, 9, 12, 14].forEach((w, i) => (ws.getColumn(i + 1).width = w));
    const bySup = new Map<string, typeof returns>();
    for (const x of returns) {
      const s = (spec.supplier(x.r) || '').trim() || 'من غير مورد مسجل';
      bySup.set(s, [...(bySup.get(s) ?? []), x]);
    }
    let rn = 4;
    [...bySup.entries()]
      .sort(
        (a, b) =>
          b[1].reduce((s, x) => s + spec.money(x.r), 0) -
          a[1].reduce((s, x) => s + spec.money(x.r), 0)
      )
      .forEach(([sup, list]) => {
        const g = ws.getRow(rn++);
        ws.mergeCells(g.number, 1, g.number, 6);
        g.getCell(1).value = `${sup} — ${list.length.toLocaleString('ar-EG')} صنف`;
        g.getCell(7).value = Math.round(list.reduce((s, x) => s + spec.money(x.r), 0));
        g.getCell(7).numFmt = FMT.money;
        for (let j = 1; j <= 7; j++) {
          const c = g.getCell(j);
          c.font = { name: FONT, bold: true, size: 11, color: { argb: C.brandDark } };
          c.fill = fill(C.brandSoft);
          c.alignment = { horizontal: j === 7 ? 'center' : 'right', vertical: 'middle' };
        }
        g.height = 24;
        for (const x of list.sort((a, b) => spec.branch(a.r).localeCompare(spec.branch(b.r)))) {
          const it = spec.item(x.r);
          const row = ws.getRow(rn++);
          const vals: Array<[XType, string | number | null | undefined]> = [
            ['text', ''],
            ['text', spec.branch(x.r)],
            ['text', it.name],
            ['text', it.code],
            ['qty', x.d.qty ?? it.qty],
            ['date', it.expiry ?? null],
            ['money', Math.round(spec.money(x.r))],
          ];
          vals.forEach(([t, v], j) => {
            const c = row.getCell(j + 1);
            setValue(c, t, v);
            c.font = { name: FONT, size: 10 };
            c.alignment = { horizontal: t === 'text' ? 'right' : 'center', vertical: 'middle' };
            c.border = { bottom: thin };
          });
        }
        rn++;
      });
  }

  // ---------- ٤) التحويلات ----------
  const transfers = decided.filter((x) => x.d.key === 'transfer');
  if (transfers.length) {
    const hasSplit = !!spec.transferStock;
    const headers = [
      'من الفرع', 'إلى الفرع', 'الصنف', 'الكود', 'كمية مبدئية للمراجعة',
      ...(hasSplit ? [
        'صيدلية المرسل · حالي', 'اسم مخزن المرسل', 'رصيد مخزن المرسل · حالي', 'إجمالي المرسل · حالي',
        'صيدلية المستلم · حالي', 'اسم مخزن المستلم', 'رصيد مخزن المستلم · حالي', 'إجمالي المستلم · حالي',
      ] : ['رصيد السطر الحالي']),
      'أقرب صلاحية', 'سبب الاقتراح',
    ];
    const widths = [14, 14, 38, 12, 18, ...(hasSplit ? [16, 18, 18, 18, 16, 18, 18, 18] : [16]), 14, 54];
    const ws = wb.addWorksheet('التحويلات المقترحة', {
      views: [{ rightToLeft: true, state: 'frozen', ySplit: 3, showGridLines: false }],
      pageSetup: { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    });
    titleBlock(
      ws, headers.length, `${spec.title}: التحويلات المقترحة`,
      'اقتراح مبدئي للمراجعة. بعض قوائم التحليل تعرض إجمالي الفرعين فقط؛ الخانات الفارغة تعني أن التفصيل غير موجود في مصدر القائمة. راجعي «مركز التحويلات والفائض» لتأكيد الأرصدة والتشغيلات قبل التنفيذ.'
    );
    headerRow(ws, 3, headers);
    widths.forEach((w, i) => (ws.getColumn(i + 1).width = w));
    transfers
      .sort((a, b) => spec.branch(a.r).localeCompare(spec.branch(b.r)) || spec.money(b.r) - spec.money(a.r))
      .forEach((x, i) => {
        const it = spec.item(x.r);
        const stock = spec.transferStock?.(x.r);
        const from = stock?.sourceBranch ?? spec.branch(x.r);
        const to = stock?.targetBranch ?? (from.includes('شكري') ? 'فرع الشامي' : 'فرع شكري');
        const qty = x.d.qty ?? null;
        const splitValues: Array<[XType, string | number | null | undefined]> = stock ? [
          ['qty', stock.sourceMain], ['text', stock.sourceWarehouseName], ['qty', stock.sourceWarehouse], ['qty', stock.sourceTotal],
          ['qty', stock.targetMain], ['text', stock.targetWarehouseName], ['qty', stock.targetWarehouse], ['qty', stock.targetTotal],
        ] : [['qty', it.qty]];
        const vals: Array<[XType, string | number | null | undefined]> = [
          ['text', from], ['text', to], ['text', it.name], ['text', it.code], ['qty', qty],
          ...splitValues,
          ['date', it.expiry ?? null], ['text', x.d.why],
        ];
        const row = ws.getRow(4 + i);
        vals.forEach(([t, v], j) => {
          const c = row.getCell(j + 1);
          setValue(c, t, v);
          c.font = { name: FONT, size: 10, bold: j === 4 };
          c.alignment = {
            horizontal: t === 'text' ? 'right' : 'center',
            vertical: 'middle',
            wrapText: j === 2 || j === vals.length - 1,
            readingOrder: t === 'text' ? 'rtl' : undefined,
          };
          c.border = { bottom: thin };
          if (i % 2 === 1) c.fill = fill(C.zebra);
        });
        row.height = 32;
      });
    ws.autoFilter = { from: { row: 3, column: 1 }, to: { row: 3 + transfers.length, column: headers.length } };
    ws.pageSetup.printTitlesRow = '3:3';
  }

  // ---------- ٥) إزاي اتحسب ----------
  const info = wb.addWorksheet('إزاي اتحسب', {
    views: [{ rightToLeft: true, showGridLines: false }],
  });
  info.getColumn(1).width = 22;
  info.getColumn(2).width = 100;
  titleBlock(info, 2, 'إزاي اتحسب الملف ده', `${spec.definition}`);
  let r = 4;
  for (const line of spec.rules) {
    info.mergeCells(r, 1, r, 2);
    const c = info.getCell(r, 1);
    c.value = `• ${line}`;
    c.font = { name: FONT, size: 10 };
    c.alignment = { horizontal: 'right', wrapText: true, readingOrder: 'rtl' };
    info.getRow(r).height = 30;
    r++;
  }
  r++;
  headerRow(info, r++, ['القرار', 'يعني إيه']);
  for (const [key] of order) {
    const meta = DECISION_META[key];
    const a = info.getCell(r, 1);
    a.value = meta.title;
    a.font = { name: FONT, bold: true, size: 10, color: { argb: TONE[meta.tone].fg } };
    a.fill = fill(TONE[meta.tone].bg);
    a.border = box;
    const b = info.getCell(r, 2);
    b.value = meta.hint;
    b.font = { name: FONT, size: 10 };
    b.border = box;
    b.alignment = { horizontal: 'right', wrapText: true };
    r++;
  }
  r++;
  info.mergeCells(r, 1, r, 2);
  info.getCell(r, 1).value =
    'الأولوية: «النهارده» = فلوس كتير أو ميعاد قريب، «الأسبوع ده» = مهم بس يستنى أيام، «لما يبقى فيه وقت» = قيمة قليلة.';
  info.getCell(r, 1).font = { name: FONT, size: 10, italic: true, color: { argb: C.sub } };

  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}
