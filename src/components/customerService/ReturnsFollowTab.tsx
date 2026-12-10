import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Loader2, RefreshCw, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import {
  EmptyState,
  MiniBox,
  Panel,
  SectionTitle,
} from '@/components/dashboard/DashboardPrimitives';
import { supabase } from '@/supabaseClient';

// المرتجعات (صاحب الصيدلية ١٠/١٢): «مكان نشوف ونراجع فيه المرتجعات وقيمتها واسم الصنف، ومتابعة ليه لحد ما يتعمل صح».
// مرتجعات التحويلات من الناحيتين (البيع في فرع والشراء في التاني) ومرتجعات المشتريات للموردين. التحويل اللي اترجع في
// الفرعين، أو الكمية فيه بعد المرتجع بقت واحدة في الفرعين، بيتعلّم لوحده. الباقي بيفضل «محتاج متابعة» لحد ما البنت
// تعلّمه «اتعمل صح» بملاحظة (dawaa_cs_returns_v1 وdawaa_cs_return_follow_save_v1).

type ReturnState = 'both' | 'settled' | 'need_purchase_return' | 'need_sale_return' | 'supplier';
type ReturnRow = {
  key: string;
  section: 'transfer' | 'supplier';
  state: ReturnState;
  from_branch: string;
  to_branch: string;
  day: string;
  code: string;
  name: string;
  qty: number | null;
  value: number | null;
  sale_invoice: string | null;
  by: string | null;
  purchase_serial: string | null;
  supplier: string | null;
  sold_qty: number | null;
  bought_qty: number | null;
  follow: { status: 'open' | 'done'; note: string | null; by: string | null; at: string } | null;
};

const cairoToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const n = (v: number | null | undefined) =>
  v == null ? '—' : Number(v).toLocaleString('ar-EG', { maximumFractionDigits: 2 });

/** Done by itself (both sides returned, or the quantities agree after the return) or marked done by her. */
const isDone = (r: ReturnRow) =>
  r.state === 'both' || r.state === 'settled' || r.follow?.status === 'done';

function stateLabel(r: ReturnRow): string {
  switch (r.state) {
    case 'both':
      return 'اتعمل في الفرعين';
    case 'settled':
      return 'اتظبط: الكمية في الفرعين واحدة بعد المرتجع';
    case 'need_purchase_return':
      return `${r.to_branch} لسه ماعملش مرتجع مشتريات (اتشرى ${n(r.bought_qty)} واتباع ${n(r.sold_qty)})`;
    case 'need_sale_return':
      return `الكمية مش متساوية: ${r.from_branch} باع ${n(r.sold_qty)} و${r.to_branch} اشترى ${n(r.bought_qty)}`;
    default:
      return r.follow?.status === 'done' ? 'اتعمل صح' : 'لسه محتاج متابعة';
  }
}

const ERRORS: Record<string, string> = {
  invalid_period: 'الفترة غلط',
  unknown_return: 'المرتجع ده مش موجود',
};
const message = (e: { message?: string } | null, fallback: string) =>
  ERRORS[(e?.message ?? '').trim()] ?? (e?.message || fallback);

export default function ReturnsFollowTab() {
  const today = cairoToday();
  const [from, setFrom] = useState(addDays(today, -30));
  const [to, setTo] = useState(today);
  const [branch, setBranch] = useState('');
  const [canPick, setCanPick] = useState(true);
  const [showAll, setShowAll] = useState(false);
  const [rows, setRows] = useState<ReturnRow[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);

  const load = useCallback(async () => {
    setBusy(true);
    setError('');
    const { data, error: e } = await supabase.rpc('dawaa_cs_returns_v2', {
      p_from: from,
      p_to: to,
      p_branch: branch || null,
    });
    setBusy(false);
    if (e) {
      setError(message(e, 'تعذّر تحميل المرتجعات'));
      return;
    }
    const result = (data ?? {}) as { branch?: string | null; can_pick?: boolean; rows?: ReturnRow[] };
    setCanPick(result.can_pick !== false);
    if (result.can_pick === false && result.branch) setBranch(result.branch);
    setRows(result.rows ?? []);
  }, [from, to, branch]);
  useEffect(() => {
    void load();
  }, [load]);

  const totals = useMemo(() => {
    const list = rows ?? [];
    const sum = (xs: ReturnRow[]) => xs.reduce((t, r) => t + (Number(r.value) || 0), 0);
    const open = list.filter((r) => !isDone(r));
    const supplier = list.filter((r) => r.section === 'supplier');
    const transfer = list.filter((r) => r.section === 'transfer');
    return {
      open: open.length,
      openValue: sum(open),
      supplier: supplier.length,
      supplierValue: sum(supplier),
      transfer: transfer.length,
      transferValue: sum(transfer),
    };
  }, [rows]);

  function saved(key: string, status: 'open' | 'done', note: string, by: string) {
    setRows((list) =>
      (list ?? []).map((r) =>
        r.key === key
          ? { ...r, follow: { status, note: note || null, by, at: new Date().toISOString() } }
          : r
      )
    );
    setEditing(null);
  }

  const shown = (rows ?? []).filter((r) => showAll || !isDone(r));
  const sections: Array<{ key: ReturnRow['section']; title: string; subtitle: string }> = [
    {
      key: 'supplier',
      title: 'مرتجعات للموردين',
      subtitle:
        'كمية مرتجعة على فاتورة شراء. علّميها «اتعمل صح» لما المورد ياخد الصنف ويتخصم من حسابه.',
    },
    {
      key: 'transfer',
      title: 'مرتجعات التحويلات بين الفرعين',
      subtitle:
        'المرتجع لازم يتعمل في الفرعين: مرتجع بيع في الفرع اللي باع، ومرتجع مشتريات في الفرع اللي استلم.',
    },
  ];

  return (
    <div className="space-y-4">
      <Panel>
        <SectionTitle
          title="المرتجعات"
          subtitle="كل مرتجع بقيمته واسم الصنف، ومتابعته لحد ما يتعمل صح"
        />
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <label className="text-xs font-bold">
            من
            <input
              type="date"
              className="input-field mt-1 !w-auto"
              value={from}
              max={to}
              onChange={(e) => e.target.value && setFrom(e.target.value)}
            />
          </label>
          <label className="text-xs font-bold">
            لحد
            <input
              type="date"
              className="input-field mt-1 !w-auto"
              value={to}
              min={from}
              max={today}
              onChange={(e) => e.target.value && setTo(e.target.value)}
            />
          </label>
          <label className="text-xs font-bold">
            الفرع
            <select
              className="input-field mt-1 !w-auto"
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
              disabled={!canPick}
            >
              {canPick && <option value="">الفرعين</option>}
              <option value="فرع شكري">فرع شكري</option>
              <option value="فرع الشامي">فرع الشامي</option>
            </select>
          </label>
          <button
            className="btn-secondary inline-flex items-center gap-1"
            onClick={() => void load()}
            disabled={busy}
          >
            {busy ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />} تحديث
          </button>
          <label className="mr-auto inline-flex items-center gap-1 text-xs font-bold">
            <input
              type="checkbox"
              checked={showAll}
              onChange={(e) => setShowAll(e.target.checked)}
            />
            اعرض اللي خلص كمان
          </label>
        </div>
        {rows ? (
          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
            <MiniBox
              label={`محتاج متابعة · ${n(totals.openValue)} ج`}
              value={String(totals.open)}
              tone={totals.open ? 'amber' : 'green'}
            />
            <MiniBox
              label={`للموردين · ${n(totals.supplierValue)} ج`}
              value={String(totals.supplier)}
              tone="blue"
            />
            <MiniBox
              label={`تحويلات · ${n(totals.transferValue)} ج`}
              value={String(totals.transfer)}
              tone="cyan"
            />
          </div>
        ) : null}
        {error ? (
          <p className="mt-2 text-sm font-black text-[var(--dawaa-status-danger-text)]">{error}</p>
        ) : null}
      </Panel>

      {!rows ? (
        <div className="flex justify-center p-10">
          <Loader2 className="animate-spin" />
        </div>
      ) : !shown.length ? (
        <Panel>
          <EmptyState
            label={showAll ? 'مفيش مرتجعات في الفترة دي' : 'مفيش مرتجعات محتاجة متابعة'}
          />
        </Panel>
      ) : (
        sections.map((s) => {
          const list = shown.filter((r) => r.section === s.key);
          if (!list.length) return null;
          return (
            <Panel key={s.key}>
              <SectionTitle title={s.title} subtitle={s.subtitle} />
              <ul className="mt-2 space-y-2">
                {list.map((r) => (
                  <li
                    key={r.key}
                    className={`rounded-2xl border border-r-4 border-[var(--dawaa-theme-border)] p-3 ${
                      isDone(r)
                        ? 'border-r-[var(--dawaa-status-success-text)]'
                        : 'border-r-[var(--dawaa-status-warning-text,#b45309)]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <Undo2 size={14} className="opacity-60" />
                      <span className="min-w-0 flex-1 text-sm font-black break-words" dir="auto">
                        {r.name}
                      </span>
                      <span className="rounded-md bg-[var(--dawaa-theme-soft)] px-1.5 text-sm font-black">
                        × {n(r.qty)}
                      </span>
                      <span className="text-sm font-black">{n(r.value)} ج</span>
                    </div>
                    <div className="mt-1 text-xs opacity-75">
                      {r.day} · كود {r.code} ·{' '}
                      {r.section === 'supplier'
                        ? `${r.from_branch} · المورد ${r.supplier ?? '—'} · مسلسل ${r.purchase_serial}`
                        : `من ${r.from_branch} لـ ${r.to_branch}${r.sale_invoice ? ` · مرتجع بيع على فاتورة ${r.sale_invoice}` : ''}${
                            r.purchase_serial ? ` · مرتجع شراء على مسلسل ${r.purchase_serial}` : ''
                          }`}
                      {r.by ? ` · ${r.by}` : ''}
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className={`rounded-full px-2 py-0.5 font-black ${
                          isDone(r)
                            ? 'bg-[var(--dawaa-theme-soft)] text-[var(--dawaa-status-success-text)]'
                            : 'bg-[var(--dawaa-status-warning-bg,#fef3c7)] text-[var(--dawaa-status-warning-text,#b45309)]'
                        }`}
                      >
                        {stateLabel(r)}
                      </span>
                      {r.follow ? (
                        <span className="font-bold opacity-75">
                          {r.follow.status === 'done' ? 'اتعمل صح' : 'لسه'}
                          {r.follow.note ? `: ${r.follow.note}` : ''} · {r.follow.by}
                        </span>
                      ) : null}
                      {r.state !== 'both' && r.state !== 'settled' ? (
                        <button
                          className="btn-secondary !px-2 !py-1 mr-auto"
                          onClick={() => setEditing(r.key)}
                        >
                          {r.follow ? 'عدّل المتابعة' : 'سجّل المتابعة'}
                        </button>
                      ) : null}
                    </div>
                    {editing === r.key ? (
                      <FollowForm row={r} onClose={() => setEditing(null)} onSaved={saved} />
                    ) : null}
                  </li>
                ))}
              </ul>
            </Panel>
          );
        })
      )}
    </div>
  );
}

function FollowForm({
  row,
  onClose,
  onSaved,
}: {
  row: ReturnRow;
  onClose: () => void;
  onSaved: (key: string, status: 'open' | 'done', note: string, by: string) => void;
}) {
  const [note, setNote] = useState(row.follow?.note ?? '');
  const [saving, setSaving] = useState(false);
  async function save(status: 'open' | 'done') {
    setSaving(true);
    const { data, error } = await supabase.rpc('dawaa_cs_return_follow_save_v1', {
      p_key: row.key,
      p_status: status,
      p_note: note.trim() || null,
    });
    setSaving(false);
    if (error) {
      toast.error(message(error, 'تعذّر الحفظ'));
      return;
    }
    toast.success(status === 'done' ? 'اتعلّم إنه اتعمل صح' : 'اتحفظ ولسه مفتوح');
    onSaved(row.key, status, note.trim(), String((data as { by?: string } | null)?.by ?? ''));
  }
  return (
    <div className="mt-2 space-y-2 rounded-xl bg-[var(--dawaa-theme-soft)] p-2">
      <label className="block text-xs font-bold">
        ملاحظة (اللي اتعمل أو اللي ناقص)
        <input
          className="input-field mt-1"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="مثلاً: المندوب أخد الصنف، أو الشامي عمل مرتجع مشتريات مسلسل كذا"
        />
      </label>
      <div className="flex flex-wrap gap-2">
        <button
          className="btn-primary inline-flex items-center gap-1"
          disabled={saving}
          onClick={() => void save('done')}
        >
          {saving ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />} اتعمل صح
        </button>
        <button className="btn-secondary" disabled={saving} onClick={() => void save('open')}>
          لسه (احفظ الملاحظة)
        </button>
        <button className="btn-secondary" disabled={saving} onClick={onClose}>
          إلغاء
        </button>
      </div>
    </div>
  );
}
