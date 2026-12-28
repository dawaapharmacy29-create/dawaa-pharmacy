import { branches, cairoToday, type Branch } from './youssefConversation';
import { dawaaLogo, localPhoto } from './youssefDesign';
import type { Table } from './youssefLookup';
import type { InvItemSearch } from './inventory/stock';

export type Report = { text: string; table?: Table; source?: string };
export type Inspection = Report & { photo?: boolean };
export function parseStock(t: Table) {
  const fields = t.headers.map((s) => s.trim().toLowerCase());
  const code = fields.findIndex((s) => ['الكود', 'كود', 'كود الصنف', 'code', 'sku'].includes(s));
  const number = fields.findIndex((s) =>
    ['الكمية', 'الرصيد', 'رصيد', 'qty', 'quantity'].includes(s)
  );
  if (code < 0 || number < 0 || !t.rows.length || t.rows.length > 100) return null;
  const result = new Map<string, number>();
  for (const r of t.rows) {
    const key = String(r[code] ?? '').trim(),
      qty = String(r[number] ?? '').trim();
    if (!/^\d{1,12}$/.test(key) || result.has(key) || !/^[-+]?\d{1,9}(\.\d{1,6})?$/.test(qty))
      return null;
    result.set(key, Number(qty));
  }
  return result;
}
export function compareStock(
  expected: Map<string, number>,
  data: InvItemSearch,
  branch: Branch
): Report {
  if (!data.day || data.day > cairoToday() || !branches.includes(branch) || !expected.size)
    throw Error('Missing inputs');
  const rows: Table['rows'] = [];
  for (const [code, qty] of expected) {
    const items = data.rows.filter((r) => r.code === code);
    const n =
      items.length === 1 ? (branch === branches[0] ? items[0].shokry : items[0].shami) : null;
    rows.push([
      code,
      qty,
      Number.isFinite(n) ? n : 'غير مؤكد',
      Number.isFinite(n) ? Number((qty - n).toFixed(6)) : 'غير محسوب',
    ]);
  }
  return {
    text:
      'مقارنة ' +
      branch +
      ' · إجمالي الرئيسي ومخزن الدكتور. الفرق = الملف المرفق ناقص رصيد التطبيق.',
    source: 'رصيد ' + data.day + (data.day !== cairoToday() ? ' · مش ملف النهارده' : ''),
    table: { headers: ['الكود', 'ملفك', 'التطبيق', 'الفرق'], rows, metric: 3 },
  };
}
export async function inspect(file: File): Promise<Inspection> {
  if (file.size > 5 * 1024 * 1024 || !file.size) throw Error('size');
  if (file.type.startsWith('image/')) {
    const photo = await localPhoto(file);
    try {
      const api = window as Window & {
        BarcodeDetector?: new () => {
          detect: (img: ImageBitmap) => Promise<{ rawValue: string }[]>;
        };
      };
      const codes = api.BarcodeDetector
        ? await new api.BarcodeDetector().detect(photo).catch(() => [])
        : [];
      const code = codes.find((c) => /^\d{5,14}$/.test(c.rawValue))?.rawValue;
      return {
        photo: true,
        text:
          'الصورة ' +
          photo.width +
          ' × ' +
          photo.height +
          ' بكسل. ' +
          (code
            ? 'باركود محتمل ' + code + '، راجع كود الصنف في الإدارة.'
            : 'مش قادر أحدد كود المنتج تلقائيًا من الصورة.'),
      };
    } finally {
      photo.close();
    }
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (/\.pdf$/i.test(file.name)) {
    const [pdf, worker] = await Promise.all([
      import('pdfjs-dist'),
      import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
    ]);
    pdf.GlobalWorkerOptions.workerSrc = worker.default;
    const task = pdf.getDocument({
      data: bytes,
      useWorkerFetch: false,
      disableFontFace: true,
      stopAtErrors: true,
      maxImageSize: 4000000,
      enableXfa: false,
    });
    const timer = setTimeout(() => {
      void task.destroy();
    }, 20000);
    try {
      const doc = await task.promise,
        parts: string[] = [];
      for (let i = 1; i <= Math.min(doc.numPages, 6); i++) {
        const page = await doc.getPage(i);
        const t = await page.getTextContent();
        parts.push(
          t.items
            .map((it) => ('str' in it ? it.str : ''))
            .join(' ')
            .trim()
            .slice(0, 600)
        );
        page.cleanup();
      }
      return {
        text:
          'PDF · ' +
          doc.numPages +
          ' صفحة · مقتطفات من أول ٦ صفحات بحد أقصى.\n' +
          (parts.join('').trim()
            ? parts.filter(Boolean).join('\n')
            : 'الملف محتاج قراءة ضوئية. مش هقدر أستنتج أرقام من الصور.'),
      };
    } finally {
      clearTimeout(timer);
      await task.destroy();
    }
  }
  if (!/\.(csv|xlsx)$/i.test(file.name)) throw Error('extension');
  if (/\.xlsx$/i.test(file.name)) {
    const { unzipSync } = await import('fflate');
    let size = 0,
      count = 0;
    unzipSync(bytes, {
      filter: (entry) => {
        size += entry.originalSize;
        if (
          !Number.isSafeInteger(size) ||
          size > 24000000 ||
          ++count > 500 ||
          /vbaProject/i.test(entry.name)
        )
          throw Error('Too large');
        return false;
      },
    });
  } else if (file.size > 500000) throw Error('CSV size');
  const x = await import('xlsx');
  const workbook = x.read(bytes, {
    type: 'array',
    sheets: 0,
    sheetRows: 102,
    cellHTML: false,
    cellFormula: true,
    raw: true,
    codepage: 65001,
  });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  const range = x.utils.decode_range(sheet?.['!ref'] || 'A1');
  if (range.e.c > 31 || range.e.r > 100 || Object.values(sheet).some((v) => v?.f))
    throw Error('Unsupported sheet');
  const raw = x.utils.sheet_to_json<string[]>(sheet, {
    header: 1,
    blankrows: false,
    defval: '',
    raw: false,
  });
  if (raw.length < 2 || raw.some((r) => r.some((c) => String(c).length > 180)))
    throw Error('Invalid');
  const table = { headers: raw[0].map(String), rows: raw.slice(1) };
  return {
    text:
      'الشيت الأول · ' +
      table.rows.length +
      ' صف. راجع الأكواد والأصفار في أول الكود قبل المقارنة.',
    table,
  };
}

export async function exportReply(report: Report, kind: 'pdf' | 'xlsx') {
  const { download, exportSheets } = await import('./inventory/stock');
  const t = report.table;
  const title = report.source || 'يوسف · صيدليات دواء';
  if (kind === 'xlsx' && t) {
    const excel = await exportSheets(
      [
        {
          name: 'يوسف',
          rows: t.rows,
          cols: t.headers.map((header, i) => ({
            header,
            width: Math.min(55, Math.max(17, ...t.rows.map((r) => String(r[i]).length + 3))),
            value: (r: Table['rows'][number]) => r[i],
          })),
        },
      ],
      title
    );
    download(excel, 'Dawaa-' + cairoToday() + '.xlsx');
    return;
  }
  const [{ jsPDF }, logo] = await Promise.all([import('jspdf'), dawaaLogo()]);
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'px',
    format: [1240, 1754],
    hotfixes: ['px_scaling'],
  });
  const canvas = document.createElement('canvas');
  canvas.width = 1240;
  canvas.height = 1754;
  const g = canvas.getContext('2d');
  if (!g) throw Error('No canvas');
  let y = 0,
    n = 0;
  function page() {
    n++;
    g.fillStyle = 'white';
    g.fillRect(0, 0, 1240, 1754);
    g.drawImage(logo, 1064, 20, 100, 125);
    g.direction = 'rtl';
    g.textAlign = 'right';
    g.fillStyle = '#0c2236';
    g.font = 'bold 42px Arial';
    g.fillText('تقرير يوسف', 1010, 83);
    g.font = '26px Arial';
    g.fillStyle = '#007e76';
    g.fillText(title, 1010, 130, 900);
    g.fillRect(70, 165, 1100, 5);
    g.fillText('صيدليات دواء   •   ' + cairoToday() + '   •   صفحة ' + n, 1170, 1700);
    y = 230;
  }
  function save() {
    if (n > 1) pdf.addPage();
    pdf.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, 1240, 1754);
  }
  function line(value: string, color = '#0c2236', bold = false) {
    g.font = (bold ? 'bold ' : '') + '30px Arial';
    let buffer = '';
    function flush() {
      if (!buffer) return;
      if (y > 1600) {
        save();
        page();
        g.font = (bold ? 'bold ' : '') + '30px Arial';
      }
      g.fillStyle = color;
      g.fillText(buffer, 1160, y, 1080);
      y += 50;
      buffer = '';
    }
    for (const word of value.split(/\s+/)) {
      if (g.measureText(buffer + ' ' + word).width > 1070) flush();
      buffer += (buffer ? ' ' : '') + word;
    }
    flush();
  }
  page();
  report.text.split('\n').forEach((s) => line(s));
  if (t)
    t.rows.forEach((r, i) => {
      y += 20;
      line(
        i + 1 + '  •  ' + t.headers.map((h, j) => h + '  ' + r[j]).join('    |    '),
        i % 2 ? '#0c2236' : '#00685f',
        true
      );
    });
  save();
  download(pdf.output('blob'), 'Dawaa-' + cairoToday() + '.pdf');
}
