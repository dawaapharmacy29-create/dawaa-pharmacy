/** تنسيق بسيط لرد يوسف: نقط وأرقام مميزة وتنبيه ومصدر. من غير HTML خالص. */
export type Piece = { text: string; bold: boolean };
export type Block =
  | { kind: 'text' | 'title' | 'warn'; pieces: Piece[] }
  | { kind: 'list'; ordered: boolean; start: number; items: Piece[][] };

export const pieces = (line: string): Piece[] =>
  line
    .split(/\*\*(.+?)\*\*/)
    .map((text, i) => ({ text, bold: i % 2 === 1 }))
    .filter((p) => p.text);

const latin = (s: string) => Number(s.replace(/[٠-٩]/g, (x) => String(x.charCodeAt(0) - 1632)));

export function readReply(raw: string): { blocks: Block[]; source: string } {
  const blocks: Block[] = [];
  let source = '';
  for (const line of raw.split('\n').map((x) => x.trim())) {
    if (!line) continue;
    if (line.startsWith('المصدر: ')) {
      source = line.slice(8);
      continue;
    }
    if (line.startsWith('⚠️ راجع')) {
      blocks.push({ kind: 'warn', pieces: pieces(line.slice(2).trim()) });
      continue;
    }
    const heading = line.match(/^#{1,4}\s+(.+)$/);
    if (heading) {
      blocks.push({ kind: 'title', pieces: pieces(heading[1]) });
      continue;
    }
    const bullet = line.match(/^(?:[•▪]|[-*](?=\s))\s*(.+)$/);
    // «1.5 مليون» مش بند في قايمة، فالمسافة بعد النقطة شرط.
    const numbered = bullet ? null : line.match(/^([\d٠-٩]{1,2})[.)-]\s+(.+)$/);
    if (bullet || numbered) {
      const ordered = !!numbered;
      const item = pieces(bullet ? bullet[1] : numbered![2]);
      const last = blocks[blocks.length - 1];
      if (last?.kind === 'list' && last.ordered === ordered) last.items.push(item);
      else
        blocks.push({
          kind: 'list',
          ordered,
          start: numbered ? latin(numbered[1]) : 1,
          items: [item],
        });
      continue;
    }
    blocks.push({ kind: 'text', pieces: pieces(line) });
  }
  return { blocks, source };
}

/** للنسخ والـ PDF والقراءة بالصوت: نفس الكلام من غير علامات التنسيق. */
export const plainReply = (raw: string) =>
  raw.replace(/\*\*(.+?)\*\*/g, '$1').replace(/^#{1,4}\s+/gm, '');
