import { useRef, useState } from 'react';
import { Content } from '@radix-ui/react-dialog';
import {
  ArrowDownLeft, ArrowLeft, ArrowUpRight, Check, ChevronDown, ChevronLeft,
  ChevronRight, Copy, ExternalLink, FileText, ReceiptText, X,
} from 'lucide-react';
import {
  Dialog, DialogClose, DialogDescription, DialogOverlay, DialogPortal, DialogTitle,
} from '@/components/ui/dialog';
import type { AccountantTransaction } from '@/lib/accountantReport';
import { balanceBeforeMovement, money, movementRowId } from '@/lib/treasurySummary';

type Entry = AccountantTransaction;
type Props = {
  entry: Entry;
  vaultName: string;
  ledger?: Entry[];
  onMove: (entry: Entry, index: number) => void;
  onDismiss: () => void;
};

const dayLabel = (date: string) => {
  const day = new Date(date + 'T12:00:00');
  return Number.isFinite(day.getTime())
    ? day.toLocaleDateString('ar-EG', { day: 'numeric', month: 'long', year: 'numeric' })
    : date;
};

function Balance({ label, value }: { label: string; value: number | null }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd className={value != null && value < 0 ? 'treasury-negative' : undefined}>
        {value != null && Number.isFinite(value) && value < 0
          ? <>سالب <bdi>{money(Math.abs(value))}</bdi></>
          : <bdi>{money(value)}</bdi>}
      </dd>
    </div>
  );
}

function SourceDetails({ entry }: { entry: Entry }) {
  const [copy, setCopy] = useState<'idle' | 'done' | 'manual'>('idle');
  const source = entry.source_details;
  const fields = [
    ['البيان الأصلي', source?.original_description],
    ['مصدر التصنيف', source?.source_classification_override
      ? 'معدّل لهذه الحركة' : source?.alias_applied ? 'الدليل الموحد' : 'البند الأصلي'],
    ['ورقة المصدر', source?.source_sheet],
    ['صف المصدر', source?.source_row],
    ['تاريخ المصدر الأصلي', source?.source_date_adjusted ? source.source_original_date : null],
    ['آخر تعديل للبيان', source?.description_edited_at
      ? new Date(source.description_edited_at).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo' })
      : null],
    ['عدّل البيان', source?.description_edited_by],
  ] as const;
  const copyId = async () => {
    try {
      await navigator.clipboard.writeText(entry.id);
      setCopy('done');
    } catch {
      setCopy('manual');
    }
  };
  return (
    <details className="movement-source" onToggle={event => {
      const section = event.currentTarget;
      if (section.open) section.scrollIntoView({ block: 'start' });
    }}>
      <summary>
        <FileText size={17} aria-hidden/>المصدر وسجل التعديلات
        <ChevronDown size={17} aria-hidden/>
      </summary>
      <dl>
        {fields.map(([label, value]) => value != null && value !== '' && (
          <div key={label}><dt>{label}</dt><dd><bdi>{value}</bdi></dd></div>
        ))}
        <div>
          <dt>معرّف الحركة</dt>
          <dd>
            <bdi dir="ltr" className="movement-id">{entry.id}</bdi>
            <button type="button" className="movement-copy" onClick={copyId}>
              {copy === 'done' ? <Check size={15} aria-hidden/> : <Copy size={15} aria-hidden/>}
              <span aria-live="polite">{copy === 'done' ? 'تم النسخ' : 'نسخ المعرّف'}</span>
            </button>
            {copy === 'manual' && <p role="status">تعذّر النسخ التلقائي. حدّد المعرّف وانسخه يدويًا.</p>}
          </dd>
        </div>
      </dl>
    </details>
  );
}

export default function TreasuryMovementDialog({ entry, vaultName, ledger, onMove, onDismiss }: Props) {
  const opener = useRef<HTMLElement | null>(null);
  const incoming = entry.direction === 'in';
  const Direction = incoming ? ArrowDownLeft : ArrowUpRight;
  const index = ledger?.findIndex(row => row.id === entry.id) ?? -1;
  const move = (position: number) => {
    const next = ledger?.[position];
    if (next) onMove(next, position);
  };
  return (
    <Dialog open onOpenChange={open => { if (!open) onDismiss(); }}>
      <DialogPortal>
        <DialogOverlay className="treasury-movement-overlay" />
        <Content dir="rtl" className="treasury-movement"
          onOpenAutoFocus={() => {
            if (document.activeElement instanceof HTMLElement) opener.current = document.activeElement;
          }}
          onCloseAutoFocus={event => {
            const row = ledger && document.getElementById(movementRowId(entry.id));
            const target = row ?? opener.current;
            if (target?.isConnected) {
              event.preventDefault();
              target.focus();
            }
          }}>
          <header className="movement-header">
            <span className="movement-icon"><ReceiptText size={22} aria-hidden/></span>
            <div>
              <DialogTitle>تفاصيل حركة الخزنة</DialogTitle>
              <DialogDescription>
                <bdi>{vaultName}</bdi> · <time dateTime={entry.date}>{dayLabel(entry.date)}</time>
              </DialogDescription>
            </div>
            <DialogClose aria-label="إغلاق التفاصيل" title="إغلاق" className="movement-control">
              <X size={19} aria-hidden/>
            </DialogClose>
          </header>
          <div className="movement-scroll" key={entry.id}>
            <div className="movement-main" data-flow={entry.direction}>
              <div>
                <span className="movement-flow">
                  <Direction size={17} aria-hidden/>{incoming ? 'وارد للخزنة' : 'صادر من الخزنة'}
                </span>
                {entry.is_offset_pair && <span className="treasury-badge">قيد متعادل</span>}
                <h3><bdi>{entry.description || 'بدون بيان'}</bdi></h3>
              </div>
              <strong><bdi>{money(entry.amount)}</bdi></strong>
            </div>
            <dl className="movement-balances">
              <Balance label="الرصيد قبل الحركة" value={balanceBeforeMovement(entry)}/>
              <div className="movement-arrow" aria-hidden><ArrowLeft size={18}/></div>
              <Balance label="الرصيد بعد الحركة" value={entry.running_balance}/>
            </dl>
            <dl className="movement-metadata">
              <div><dt>التصنيف</dt><dd>{entry.classification || 'غير مصنّف'}</dd></div>
              <div><dt>البند</dt><dd><bdi>{entry.category_name || 'بدون بند'}</bdi></dd></div>
              {entry.created_by_name && <div><dt>سجّلها</dt><dd><bdi>{entry.created_by_name}</bdi></dd></div>}
            </dl>
            <SourceDetails entry={entry}/>
          </div>
          <footer className="movement-footer">
            <a className="dawaa-button dawaa-button--primary"
              href={'https://dawaabill.lovable.app/accountant/' + encodeURIComponent(entry.vault_code) +
                '?movement=' + encodeURIComponent(entry.id)}
              target="_blank" rel="noopener noreferrer">
              فتح الحركة في دواء بيلز <ExternalLink size={16} aria-hidden/>
            </a>
            {ledger && index >= 0 && ledger.length > 1 && (
              <nav aria-label="التنقل بين الحركات">
                <button type="button" className="movement-control" aria-label="الحركة السابقة"
                  title="الحركة السابقة" disabled={index === 0} onClick={() => move(index - 1)}>
                  <ChevronRight size={19} aria-hidden/>
                </button>
                <span role="status" aria-atomic="true">
                  {(index + 1).toLocaleString('ar-EG')} من {ledger.length.toLocaleString('ar-EG')}
                  <span className="sr-only"> · {vaultName} · {entry.date} · {entry.description} · {incoming ? 'وارد' : 'صادر'} {money(entry.amount)}</span>
                </span>
                <button type="button" className="movement-control" aria-label="الحركة التالية"
                  title="الحركة التالية" disabled={index === ledger.length - 1} onClick={() => move(index + 1)}>
                  <ChevronLeft size={19} aria-hidden/>
                </button>
              </nav>
            )}
          </footer>
        </Content>
      </DialogPortal>
    </Dialog>
  );
}
