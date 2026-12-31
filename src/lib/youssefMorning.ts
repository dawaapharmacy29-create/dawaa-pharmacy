import type { Finding } from './youssefFullReview';
import type { MorningChoice, MorningData, MorningRow } from './youssefWorkspaceStore';

export type MorningLine = { code: string; qty: number | null; row: MorningRow };
export type Proposal = {
  key: string;
  branch: string;
  group: 'move' | 'buy';
  lines: MorningLine[];
  total: number;
};
export const number = (v: number) => v.toLocaleString('ar-EG', {maximumFractionDigits: 3});
export const short = (b: string) => b.replace(/^فرع\s*/, '');
export const other = (b: string) => (b === 'فرع شكري' ? 'الشامي' : 'شكري');
export const date = (iso: string) => iso.slice(0,10).split('-').reverse().map(Number).join('/');
export const items = (n: number) =>
  n === 1 ? 'صنف واحد' : n === 2 ? 'صنفين' : number(n) + (n >= 3 && n <= 10 ? ' أصناف' : ' صنف');

export function label(p: Proposal, count: number) {
  const to = p.branch === 'فرع شكري' ? 'لشكري' : 'للشامي';
  return p.group === 'move'
    ? 'تحويل ' + items(count) + ' من ' + other(p.branch) + ' ' + to
    : 'مراجعة شراء ' + items(count) + ' ' + to;
}

// The DB uses unrounded quantities. Never recompute a larger limit from display values.
export function stockProposals(data: MorningData): Proposal[] {
  const cards: Proposal[] = [];
  for (const group of ['move','buy'] as const) {
    for (const branch of ['فرع شكري','فرع الشامي']) {
      const rows = data.rows.filter(r=>r.branch===branch && (r.cap>0)===(group==='move'));
      if (rows.length) cards.push({
        key:group+':'+branch, group, branch, total:rows.length,
        lines:rows.slice(0,20).map(row=>({code:branch+'|'+row.code, qty:row.cap||null, row})),
      });
    }
  }
  return cards;
}
export function validLine(line: MorningLine) {
  return line.row.cap===0 ? line.qty===null :
    line.qty!==null && Number.isInteger(line.qty) && line.qty>=1 && line.qty<=line.row.cap;
}

export function stockSummary(rows: MorningRow[]) {
  const move = rows.filter(r=>r.cap>0).length;
  return {total:rows.length, distinct:new Set(rows.map(r=>r.code)).size, move, buy:rows.length-move};
}
export const findingKey = (f: Pick<Finding,'section'|'branch'|'title'>) =>
  ('review:' + f.section + ':' + (f.branch || '') + ':' + f.title.replace(/[\d٠-٩.,٬٫]+/g,'#')).slice(0,400);

export const tooOld = (day: string | null, today: string) => {
  const age=day ? Date.parse(today) - Date.parse(day) : NaN;
  return !Number.isFinite(age) || age<0 || age>2*86400000;
};

export function outcome(l: MorningChoice['lines'][number]) {
  if (l.current_qty===null) return 'مستني ملف رصيد بتاريخ أحدث';
  const now = number(l.current_qty);
  if (l.qty===null) return l.current_qty>0 ? 'ظهر رصيد · '+now : 'لسه ناقص · '+now;
  const missing = l.qty-l.current_qty;
  return 'المطلوب '+number(l.qty)+' · الرصيد '+now+' · '+
    (missing<=0 ? 'الكمية متاحة' : l.current_qty>0 ? 'جزئي، ناقص '+number(missing) : 'لسه ناقص');
}
