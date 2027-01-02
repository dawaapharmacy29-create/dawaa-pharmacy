import {
  BarChart3,
  ClipboardCheck,
  Clock3,
  MessageCircleQuestion,
  PackageSearch,
  Sparkles,
  type LucideIcon,
} from 'lucide-react';

export type Starter = { title: string; detail: string; ask: string; icon: LucideIcon };

/** أول شاشة. كل كارت بيبعت سؤال جاهز، والكارت اللي الحساب مالوش صلاحيته مابيظهرش. */
export function starters(can: {
  all: boolean;
  think: boolean;
  sales: boolean;
  stock: boolean;
  attendance: boolean;
  design: boolean;
}): Starter[] {
  return [
    can.all && {
      title: 'راجعلي الشغل',
      detail: 'كل الأقسام مرة واحدة، والمهم الأول',
      ask: 'راجعلي الشغل',
      icon: ClipboardCheck,
    },
    can.think && {
      title: 'الشامي ماله الأسبوع ده؟',
      detail: 'إيه اللي اتغير، وتبدأ بإيه',
      ask: 'الشامي ماله الأسبوع ده؟',
      icon: MessageCircleQuestion,
    },
    can.sales && {
      title: 'مبيعات الشهر ده',
      detail: 'الفرعين جنب بعض',
      ask: 'مبيعات الشهر ده',
      icon: BarChart3,
    },
    can.stock && {
      title: 'الأصناف الراكدة',
      detail: 'اللي ما اتباعش من ٦٠ يوم',
      ask: 'هاتلي الأصناف اللي ما اتباعتش من 60 يوم',
      icon: PackageSearch,
    },
    can.design && {
      title: 'جهّز عروض كوزمو',
      detail: 'تصميمات على أهم ٥٠ صنف',
      ask: 'عروض على أهم ٥٠ صنف كوزمو',
      icon: Sparkles,
    },
    can.attendance && {
      title: 'مين اتأخر النهارده؟',
      detail: 'من سجل البصمات',
      ask: 'مين اتأخر النهارده؟',
      icon: Clock3,
    },
  ].filter((x): x is Starter => !!x);
}

export default function Welcome({
  title,
  note,
  list,
  due,
  resume,
  disabled,
  approve,
  follow,
  ask,
  openWork,
  openResume,
}: {
  title: string;
  note: string;
  list: Starter[];
  due: number;
  resume?: string;
  disabled: boolean;
  /** قايمة اعتماد الصبح متاحة للحساب ده. */
  approve?: () => void;
  follow?: boolean;
  ask: (text: string) => void;
  openWork: () => void;
  openResume: () => void;
}) {
  return (
    <section className="yw-welcome" aria-label="بداية المحادثة">
      <span className="yw-avatar yw-avatar--big" aria-hidden>
        <Sparkles size={26} />
      </span>
      <h2>{title}</h2>
      <p>{note}</p>
      {(approve || due > 0 || resume) && (
        <div className="yw-notes">
          {approve && (
            <button type="button" className="yw-note yw-note--due" onClick={approve}>
              اعتماد الصبح
            </button>
          )}
          {follow && <button type="button" disabled={disabled} className="yw-note" onClick={()=>ask('متابعة الإدارة')}>متابعة الإدارة</button>}
          {approve && <button type="button" disabled={disabled} className="yw-note" onClick={()=>ask('نتائج قراراتي')}>نتائج قراراتي</button>}
          {due > 0 && (
            <button type="button" className="yw-note yw-note--due" onClick={openWork}>
              عندك {due.toLocaleString('ar-EG')} بند محتاجك
            </button>
          )}
          {resume && (
            <button type="button" className="yw-note" disabled={disabled} onClick={openResume}>
              <span>كمّل: {resume}</span>
            </button>
          )}
        </div>
      )}
      <div className="yw-starters">
        {list.map(({ icon: Icon, ...x }) => (
          <button key={x.ask} type="button" disabled={disabled} onClick={() => ask(x.ask)}>
            <span className="yw-starter-icon" aria-hidden>
              <Icon size={19} />
            </span>
            <span>
              <strong>{x.title}</strong>
              <small>{x.detail}</small>
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
