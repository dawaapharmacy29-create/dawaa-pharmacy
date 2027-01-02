import RichText from './RichText';

/** النجمتين اللي لسه ماتقفلوش مابيظهروش وهو بيكتب. */
const closed = (s: string) =>
  s.split('**').length % 2 ? s : s.slice(0, s.lastIndexOf('**')) + s.slice(s.lastIndexOf('**') + 2);

/** الرد وهو بيتجهّز: يوسف بيعمل إيه، وبعدها الكلام وهو بيتكتب. */
export default function LiveReply({ text, partial }: { text: string; partial?: string }) {
  return (
    <>
      {partial && <RichText text={closed(partial)} />}
      <p className="yw-busy">
        <span className="yw-dots" aria-hidden>
          <i />
          <i />
          <i />
        </span>
        {partial ? <span className="sr-only">بيكتب…</span> : text}
      </p>
    </>
  );
}
