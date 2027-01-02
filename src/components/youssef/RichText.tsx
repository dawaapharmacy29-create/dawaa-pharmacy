import { useMemo } from 'react';
import { TriangleAlert } from 'lucide-react';
import { readReply, type Piece } from '@/lib/youssefRichText';

const inline = (list: Piece[]) =>
  list.map((p, i) => (p.bold ? <strong key={i}>{p.text}</strong> : <span key={i}>{p.text}</span>));

export default function RichText({ text }: { text: string }) {
  const { blocks, source } = useMemo(() => readReply(text), [text]);
  return (
    <div className="yw-rich">
      {blocks.map((b, i) => {
        if (b.kind === 'list') {
          const List = b.ordered ? 'ol' : 'ul';
          return (
            <List key={i} {...(b.ordered ? { start: b.start } : {})}>
              {b.items.map((item, j) => (
                <li key={j}>
                  <div>{inline(item)}</div>
                </li>
              ))}
            </List>
          );
        }
        if (b.kind === 'title') return <h3 key={i}>{inline(b.pieces)}</h3>;
        if (b.kind === 'warn')
          return (
            <p key={i} className="yw-warn">
              <TriangleAlert size={15} aria-hidden />
              <span>{inline(b.pieces)}</span>
            </p>
          );
        return <p key={i}>{inline(b.pieces)}</p>;
      })}
      {source && (
        <details className="yw-source">
          <summary>الأرقام دي منين؟</summary>
          <p>{source}</p>
        </details>
      )}
    </div>
  );
}
