// Local, cancellable, text-only PDF inspection. Do not render, execute, follow links
// or treat partial extraction as structured accounting data.
import {
  PDFArray,
  PDFParser,
  PDFCatalog,
  PDFPageLeaf,
  PDFName,
  PDFRawStream,
  PDFDict,
} from 'pdf-lib/es/core';
import { unzlibSync } from 'fflate';

const hexText = (s: string) =>
  s.replace(/.{4}/g, (code) => String.fromCharCode(parseInt(code, 16)));
function readStream(stream: unknown) {
  if (!(stream instanceof PDFRawStream)) return '';
  const filter = stream.dict.get(PDFName.of('Filter'))?.toString();
  const data = stream.getContents();
  if (filter && filter !== '/FlateDecode') return '';
  const bytes = filter ? unzlibSync(data, { out: new Uint8Array(1048576) }) : data;
  if (bytes.length >= 1048576) return '';
  return new TextDecoder('latin1').decode(bytes);
}
async function inspect(bytes: Uint8Array) {
  const doc = await PDFParser.forBytesWithOptions(bytes, 100, true).parseDocument();
  if (doc.trailerInfo.Encrypt) throw Error('Encrypted PDF');
  const catalog = doc.lookup(doc.trailerInfo.Root, PDFCatalog);
  if (!(catalog instanceof PDFCatalog)) throw Error("Malformed PDF");
  const pages: PDFPageLeaf[] = [];
  catalog.Pages().traverse((node) => {
    if (node instanceof PDFPageLeaf) pages.push(node);
  });
  const parts: string[] = [];
  for (const p of pages.slice(0, 6)) {
    const streams = p.Contents();
    const fonts = p.Resources()?.lookup(PDFName.of('Font'));
    const maps = new Map<string, Map<string, string>>();
    if (fonts instanceof PDFDict)
      for (const [name, ref] of fonts.entries().slice(0, 32)) {
        const font = doc.lookup(ref);
        if (!(font instanceof PDFDict)) continue;
        const unicode = readStream(font.lookup(PDFName.of('ToUnicode')));
        if (!unicode) continue;
        const map = new Map<string, string>();
        for (const block of unicode.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
          for (const pair of block[1].matchAll(/<([\da-f]{2,4})>\s*<([\da-f]{4,16})>/gi)) {
            if (pair[2].length % 4 === 0) map.set(pair[1].toLowerCase(), hexText(pair[2]));
          }
        }
        maps.set(name.toString(), map);
      }
    const chunks =
      streams instanceof PDFArray
        ? streams
            .asArray()
            .slice(0, 20)
            .map((r) => doc.lookup(r))
        : [streams];
    let text = '';
    for (const chunk of chunks) {
      if (text.length >= 600) break;
      const raw = readStream(chunk);
      let map: Map<string, string> | undefined;
      for (const part of raw.matchAll(/BT\b([\s\S]*?)\bET/g)) {
        for (const token of part[1].matchAll(
          /(\/[^\s]+)\s+[-.\d]+\s+Tf|\(((?:\\.|[^()\\]){1,1000})\)|<([\da-f]{2,4000})>/gi
        )) {
          if (token[1]) map = maps.get(token[1]);
          if (token[2] && !map && /^[\x20-\x7e]+$/.test(token[2]))
            text += token[2].replace(/\\([()\\])/g, '$1') + ' ';
          if (token[3]) {
            const hex = token[3].toLowerCase();
            if (hex.startsWith('feff') && hex.length % 4 === 0) text += hexText(hex.slice(4));
            else if (map) {
              const width = map.keys().next().value?.length || 4;
              for (let i = 0; i < hex.length; i += width)
                text += map.get(hex.slice(i, i + width)) || '�';
            }
          }
          if (text.length >= 600) break;
        }
        if (text.length >= 600) break;
      }
    }
    if (text.trim()) parts.push(text.trim().slice(0, 600));
  }
  return (
    'PDF · ' +
    pages.length +
    ' صفحة · مقتطفات أولية لحد ٦ صفحات. راجع الأصل، بعض الخطوط وترتيب النص مش مدعومين.\n' +
    (parts.join('\n') || 'مش قادر أستخرج نص واضح. لو الملف صور محتاج قراءة ضوئية.')
  );
}
self.onmessage = (e: MessageEvent<Uint8Array>) => {
  inspect(e.data)
    .then((text) => self.postMessage({ text }))
    .catch(() => self.postMessage({ failed: true }));
};
