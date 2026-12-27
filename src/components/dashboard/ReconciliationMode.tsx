export default function ReconciliationMode({ all, change, count }: {
  all: boolean;
  change: (all: boolean) => void;
  count?: number;
}) {
  return (
    <div className="flex flex-wrap gap-1" role="group" aria-label="نطاق المراجعة">
      <button type="button" className={'dawaa-tab text-sm ' + (!all ? 'is-active' : '')}
        aria-pressed={!all} onClick={() => change(false)}>
        للمراجعة فقط{count != null ? ' (' + count.toLocaleString('ar-EG') + ')' : ''}
      </button>
      <button type="button" className={'dawaa-tab text-sm ' + (all ? 'is-active' : '')}
        aria-pressed={all} onClick={() => change(true)}>عرض الكل</button>
    </div>
  );
}
