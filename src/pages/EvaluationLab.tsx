import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowDown, ArrowUp, ChevronDown, ChevronUp, Database, FlaskConical, MinusCircle, Users } from 'lucide-react';
import { DOCTOR_LEVELS, LAB_CURRENT_VERSION, LAB_FAMILY_LABELS, LAB_PILLAR_LABELS, LAB_PREVIOUS_VERSION, labVersionForCycle, type LabVersion, type LabFamily, type LabPillar } from '@/lib/evaluationLab/catalog';
import { Incentive3000Details } from '@/components/evaluation/Incentive3000Details';
import { EARNED_POOL, type EarnedIncentive } from '@/lib/evaluationLab/earnedIncentive';
import { serverCycle } from '@/lib/evaluationLab/server/cycleScores';
import { useAuth } from '@/hooks/useAuth';
import { canSeeAllBranches } from '@/lib/security/permissionScopes';
import { BranchCycleLossesPanel } from '@/components/evaluation/BranchCycleLossesPanel';
import { BranchStarsSummary, StarBadge, StarRace } from '@/components/evaluation/BranchStarView';
import { ShiftTargetBreakdown } from '@/components/evaluation/ShiftTargetBreakdown';
import { loadDoctorLevels, saveDoctorLevel } from '@/lib/doctorEvaluation';
import { EvaluationApprovalPanel } from '@/components/evaluation/EvaluationApprovalPanel';
import { hasPermission } from '@/lib/core/permissionSystem';

import { buildCycleScores, type LabEvidence, type LabPersonScore } from '@/lib/evaluationLab/buildCycleScores';
import { VIOLATION_LABELS, type ComplianceResult, type ViolationCategory } from '@/lib/evaluationLab/complianceFactor';
import { closedCycles, loadCycleEvidence, type LabCycle } from '@/lib/evaluationLab/loadCycleEvidence';
import type { AxisResult, Readiness } from '@/lib/evaluationLab/scoring';

// Evaluation Lab v6 — read-only trial of the proposed monthly evaluation. Nothing is written or paid.

const FAMILIES: LabFamily[] = ['doctor', 'assistant', 'delivery', 'branch_manager', 'branches_manager'];
const READINESS: Record<Readiness, { label: string; className: string }> = {
  ready: { label: 'قابل للاعتماد', className: 'dawaa-status-success-text dawaa-status-success-bg dawaa-status-success-border' },
  partial: { label: 'بيانات جزئية', className: 'dawaa-status-warning-text dawaa-status-warning-bg dawaa-status-warning-border' },
  insufficient: { label: 'بيانات غير كافية', className: 'dawaa-status-danger-text dawaa-status-danger-bg dawaa-status-danger-border' },
};

/** Doctor levels (v6.6 shared-hour weights): saved in the database (the doctor dashboard scores with them); this browser keeps a copy. */
const LEVELS_KEY = 'dawaa_evaluation_lab_doctor_levels_v1';
type DoctorLevel = (typeof DOCTOR_LEVELS)[number]['key'];
function readLevels(): Record<string, DoctorLevel> {
  try { return JSON.parse(localStorage.getItem(LEVELS_KEY) || '{}') || {}; } catch { return {}; }
}
function writeLevels(levels: Record<string, DoctorLevel>) {
  try { localStorage.setItem(LEVELS_KEY, JSON.stringify(levels)); } catch { /* the choice still applies to this view */ }
}

function LevelPicker({ value, onChange }: { value: DoctorLevel; onChange: (level: DoctorLevel) => void }) {
  return (
    <select
      value={value}
      onChange={(event) => onChange(event.target.value as DoctorLevel)}
      className="rounded-full border border-[var(--dawaa-theme-border)] bg-[var(--dawaa-theme-input)] px-2 py-0.5 text-[11px] font-black"
      aria-label="مستوى الصيدلي في الشيفت"
      title="وزنه لما يشارك زميل في نفس الساعة"
    >
      {DOCTOR_LEVELS.map((level) => <option key={level.key} value={level.key}>{level.label} ×{level.weight}</option>)}
    </select>
  );
}

/** A lab cycle; `share` is set for the running cycle (cut at today, counts projected to its end). */
type LabCycleOption = LabCycle & { share?: number };

const cycleLabel = (cycle: LabCycleOption) => {
  if (cycle.share !== undefined) return `الدورة الحالية ${cycle.start} → النهارده (متوقع لآخرها)`;
  const end = new Date(`${cycle.endExclusive}T00:00:00Z`);
  end.setUTCDate(end.getUTCDate() - 1);
  return `${cycle.start} → ${end.toISOString().slice(0, 10)}`;
};

function ScoreRing({ score }: { score: number | null }) {
  const r = 22;
  const c = 2 * Math.PI * r;
  const value = score ?? 0;
  const tone = score === null ? 'var(--dawaa-theme-border)' : value >= 70 ? 'var(--dawaa-theme-primary)' : value >= 45 ? '#d97706' : '#dc2626';
  return (
    <svg width="58" height="58" viewBox="0 0 58 58" role="img" aria-label={score === null ? 'غير محسوب' : `الدرجة ${score}`}>
      <circle cx="29" cy="29" r={r} fill="none" stroke="var(--dawaa-theme-soft)" strokeWidth="6" />
      {score !== null && (
        <circle cx="29" cy="29" r={r} fill="none" stroke={tone} strokeWidth="6" strokeLinecap="round"
          strokeDasharray={`${(value / 100) * c} ${c}`} transform="rotate(-90 29 29)" />
      )}
      <text x="29" y="33" textAnchor="middle" fontSize="13" fontWeight="800" fill="var(--dawaa-theme-heading)">
        {score === null ? '—' : Math.round(score)}
      </text>
    </svg>
  );
}

function CoverageBar({ coverage }: { coverage: number }) {
  return (
    <div className="flex items-center gap-2" title="نسبة وزن المحاور التي لها بيانات">
      <div className="h-1.5 w-24 overflow-hidden rounded-full bg-[var(--dawaa-theme-soft)]">
        <div className="h-full rounded-full bg-[var(--dawaa-theme-primary)]" style={{ width: `${Math.round(coverage * 100)}%` }} />
      </div>
      <span className="dawaa-theme-muted text-[11px] font-bold">تغطية {Math.round(coverage * 100)}٪</span>
    </div>
  );
}

function AxisRow({ axis }: { axis: AxisResult }) {
  const unmeasurable = axis.status === 'not_measurable';
  return (
    <div className="grid gap-1.5 py-2.5 sm:grid-cols-[minmax(150px,220px)_1fr_auto] sm:items-center sm:gap-3">
      <div className="flex items-center gap-2">
        <span className="text-sm font-black text-[var(--dawaa-theme-heading)]">{axis.label}</span>
        <span className="dawaa-theme-muted text-[11px] font-bold">{axis.weight ? `وزن ${axis.weight}` : 'للمعلومة'}</span>
      </div>
      <div>
        <div
          className="h-2.5 overflow-hidden rounded-full"
          style={unmeasurable
            ? { background: 'repeating-linear-gradient(45deg, var(--dawaa-theme-soft) 0 6px, transparent 6px 12px)', border: '1px dashed var(--dawaa-theme-border)' }
            : { background: 'var(--dawaa-theme-soft)' }}
        >
          {!unmeasurable && <div className="h-full rounded-full bg-[var(--dawaa-theme-primary)]" style={{ width: `${axis.score}%` }} />}
        </div>
        <p className="dawaa-theme-muted mt-1 text-[11px] leading-5">
          {unmeasurable ? `غير قابل للقياس — ${axis.reason}${axis.basis ? ` · ${axis.basis}` : ''}` : axis.basis}
        </p>
      </div>
      <div className="text-start text-sm font-black text-[var(--dawaa-theme-heading)] sm:text-end">
        {unmeasurable ? '—' : `${Math.round(axis.score as number)}/100`}
      </div>
    </div>
  );
}

/** Change against the previous lab version, so every proposal is reviewed by its effect. */
function BaselineDelta({ total, baseline, baselineVersion }: { total: number | null; baseline: number | null | undefined; baselineVersion: LabVersion }) {
  if (baseline === undefined) return null;
  if (total === null || baseline === null) {
    return <span className="dawaa-theme-muted text-[11px] font-bold">{baselineVersion}: {baseline === null ? 'غير محسوب' : Math.round(baseline)}</span>;
  }
  const delta = Math.round(total - baseline);
  if (delta === 0) return <span className="dawaa-theme-muted text-[11px] font-bold">بدون تغيير عن {baselineVersion}</span>;
  const Icon = delta > 0 ? ArrowUp : ArrowDown;
  return (
    <span className={`flex items-center gap-0.5 text-[11px] font-black ${delta > 0 ? 'dawaa-status-success-text' : 'dawaa-status-danger-text'}`} title={`${baselineVersion}: ${Math.round(baseline)}`}>
      <Icon size={11} /> {Math.abs(delta)} عن {baselineVersion}
    </span>
  );
}

const egp = (value: number) => Math.round(value).toLocaleString('ar-EG');

function EarnedBadge({ earned }: { earned: EarnedIncentive }) {
  const tone = earned.total <= 0 ? 'dawaa-badge--danger' : earned.tierPercent >= 85 ? 'dawaa-badge--success' : 'dawaa-badge--warning';
  return (
    <span className={`dawaa-badge ${tone} rounded-full px-2 py-0.5 text-[11px] font-black`} title="الحافز المكتسب">
      {earned.score === null ? 'الحافز: بيانات غير كافية' : `${earned.tierLabel} · الحافز ${egp(earned.total)} ج`}
    </span>
  );
}

function EarnedDetails({ earned }: { earned: EarnedIncentive }) {
  if (earned.scheme3000) return <Incentive3000Details scheme={earned.scheme3000} />;
  const lines = [
    earned.score === null ? 'الدرجة ما اتحسبتش (بنود مقاسة قليلة)' : `الدرجة ${Math.round(earned.score)} → ${earned.tierLabel} = ${earned.tierPercent}٪ من ${egp(EARNED_POOL)} ج`,
    earned.branchAchievement === null ? 'مفيش تارجت للفرع → معامل الفرع صفر' : `الفرع حقق ${earned.branchAchievement}٪ من التارجت → معامل ×${earned.branchFactor}`,
    earned.absenceCut ? `غياب ${earned.absenceDays} يوم من غير إذن → خصم ${Math.round(earned.absenceCut * 100)}٪ من الحافز كله` : `غياب من غير إذن: ${earned.absenceDays} يوم (مفيش خصم)`,
    ...(earned.hours ? [`ساعات شغل حقيقية ${egp(earned.hours.worked)} ساعة${earned.hours.leaveDays ? ` + ${earned.hours.leaveDays} يوم إجازة معتمدة` : ''} من ${egp(earned.hours.needed)} ساعة للحافز الكامل → ×${earned.hours.factor}`] : []),
    `حافز الأداء ${egp(earned.performance)} ج + مكافأة تارجت الفرع ${egp(earned.bonus)} ج${earned.score !== null && earned.score < 60 ? ' (المكافأة لـ ٦٠ نقطة وأكتر)' : ''}`,
  ];
  return (
    <div className="mt-3 rounded-xl border border-[var(--dawaa-theme-border)] p-3 text-xs font-bold">
      <div className="font-black text-[var(--dawaa-theme-heading)]">الحافز المكتسب: {egp(earned.total)} ج</div>
      <ul className="dawaa-theme-muted mt-1 space-y-0.5">{lines.map((line) => <li key={line}>{line}</li>)}</ul>
      {earned.next ? <div className="dawaa-status-info-text mt-1">ناقصه {earned.next.points} نقطة ويوصل {earned.next.min} ({earned.next.percent}٪ من الحافز)</div> : null}
    </div>
  );
}

function ComplianceBadge({ compliance }: { compliance: ComplianceResult }) {
  const tone = compliance.factor >= 1 ? 'dawaa-badge--success' : compliance.factor >= 0.75 ? 'dawaa-badge--warning' : 'dawaa-badge--danger';
  return (
    <span className={`dawaa-badge ${tone} rounded-full px-2 py-0.5 text-[11px] font-black`} title="معامل الالتزام × شريحة الحافز">
      الالتزام ×{Math.round(compliance.factor * 100)}٪{compliance.payout !== null ? ` · الحافز ${compliance.payout}٪` : ' · الحافز: بيانات غير كافية'}
    </span>
  );
}

function ComplianceDetails({ compliance }: { compliance: ComplianceResult }) {
  const parts = Object.entries(compliance.byCategory).map(([key, n]) => `${VIOLATION_LABELS[key as ViolationCategory]} ×${n}`);
  if (compliance.punchOverPoints) parts.push(`بصمات ناقصة فوق المسموح ×${compliance.punchOverPoints}`);
  return (
    <div className="mt-3 rounded-xl border border-[var(--dawaa-theme-border)] p-3 text-xs font-bold">
      <div className="font-black text-[var(--dawaa-theme-heading)]">
        الالتزام: {compliance.points} نقطة → معامل {Math.round(compliance.factor * 100)}٪
        {compliance.tierPayout !== null ? ` · شريحة الأداء ${compliance.tierPayout}٪ × المعامل = ${compliance.payout}٪` : ' · الحافز ما يتحددش لحد ما تتقاس بنود كفاية'}
      </div>
      <div className="dawaa-theme-muted mt-1">{parts.length ? parts.join(' · ') : 'مفيش مخالفات مسجلة في الدورة'}</div>
    </div>
  );
}

function PersonCard({ person, rank, baseline, baselineVersion, control }: { person: LabPersonScore; rank: number | null; baseline?: number | null; baselineVersion: LabVersion; control?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const readiness = READINESS[person.readiness];
  return (
    <div className="dawaa-card dawaa-surface rounded-2xl border border-[var(--dawaa-theme-border)]">
      <button type="button" onClick={() => setOpen((v) => !v)} className="flex w-full items-center gap-3 p-3 text-start sm:p-4" aria-expanded={open}>
        <span className="dawaa-theme-muted w-6 text-center text-sm font-black">{rank ?? "—"}</span>
        <ScoreRing score={person.total} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-base font-black text-[var(--dawaa-theme-heading)]">{person.name}</div>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <span className="dawaa-theme-muted text-xs font-bold">{person.branch || '—'}</span>
            <span className={`rounded-full border px-2 py-0.5 text-[11px] font-black ${readiness.className}`}>{readiness.label}</span>
            <CoverageBar coverage={person.coverage} />
            <BaselineDelta total={person.total} baseline={baseline} baselineVersion={baselineVersion} />
            {person.earned ? <EarnedBadge earned={person.earned} /> : person.compliance ? <ComplianceBadge compliance={person.compliance} /> : null}
            {person.star ? <StarBadge star={person.star} /> : null}
          </div>
        </div>
        {open ? <ChevronUp size={18} className="dawaa-theme-muted" /> : <ChevronDown size={18} className="dawaa-theme-muted" />}
      </button>
      {control ? <div className="-mt-1 flex items-center gap-2 px-3 pb-3 ps-[4.5rem] text-[11px] font-bold sm:px-4 sm:ps-[5rem]"><span className="dawaa-theme-muted">مستواه في الشيفت:</span>{control}</div> : null}
      {open && (
        <div className="border-t border-[var(--dawaa-theme-border)] px-3 pb-3 sm:px-4">
          <div className="divide-y divide-[var(--dawaa-theme-divider)]">
            {groupByPillar(person.axes).map(({ pillar, axes }) => (
              <div key={pillar || 'all'}>
                {pillar ? <PillarHeader pillar={pillar} axes={axes} /> : null}
                {axes.map((axis) => <AxisRow key={axis.key} axis={axis} />)}
              </div>
            ))}
          </div>
          {person.earned ? <EarnedDetails earned={person.earned} /> : person.compliance ? <ComplianceDetails compliance={person.compliance} /> : null}
          {person.star ? <StarRace star={person.star} /> : null}
          {person.shifts ? <ShiftTargetBreakdown shifts={person.shifts} owner /> : null}
          {person.adjustments.length ? (
            <div className="dawaa-status-danger-bg dawaa-status-danger-border mt-3 space-y-1 rounded-xl border p-3">
              {person.adjustments.map((adjustment) => (
                <div key={adjustment.label} className="dawaa-status-danger-text flex items-center gap-2 text-xs font-black">
                  <MinusCircle size={14} /> {adjustment.label}: {adjustment.points} درجة · {adjustment.reason}
                  <span className="dawaa-theme-muted font-bold">(قبل الخصم {Math.round(person.baseTotal as number)})</span>
                </div>
              ))}
            </div>
          ) : null}
          {person.team?.length ? (
            <div className="mt-3 rounded-xl bg-[var(--dawaa-theme-bg-soft)] p-3">
              <div className="mb-2 flex items-center gap-2 text-xs font-black text-[var(--dawaa-theme-heading)]"><Users size={14} /> الفريق الذي يدخل في التقييم</div>
              <div className="flex flex-wrap gap-2">
                {person.team.map((member) => (
                  <span key={member.staffId} className="rounded-full border border-[var(--dawaa-theme-border)] bg-[var(--dawaa-theme-surface)] px-2.5 py-1 text-[11px] font-bold">
                    {member.name} · {member.total === null ? 'غير محسوب' : Math.round(member.total)}
                  </span>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}

const DORMANT_LABELS: Array<[string, string]> = [
  ['followups', 'متابعة العملاء'],
  ['assistant_checklist', 'قائمة مهام المساعدين'],
  ['delivery_ratings', 'تقييم التوصيل'],
];

function groupByPillar(axes: AxisResult[]): Array<{ pillar: LabPillar | null; axes: AxisResult[] }> {
  if (!axes.some((axis) => axis.pillar)) return [{ pillar: null, axes }];
  const groups: Array<{ pillar: LabPillar | null; axes: AxisResult[] }> = [];
  for (const axis of axes) {
    const pillar = axis.pillar ?? null;
    const group = groups.find((g) => g.pillar === pillar);
    if (group) group.axes.push(axis); else groups.push({ pillar, axes: [axis] });
  }
  return groups;
}

/** Pillar header: its weight, the measured share of that weight and its weighted score. */
function PillarHeader({ pillar, axes }: { pillar: LabPillar; axes: AxisResult[] }) {
  const weight = axes.reduce((s, a) => s + a.weight, 0);
  const measuredAxes = axes.filter((a) => a.status === 'measured' && a.weight > 0);
  const measuredWeight = measuredAxes.reduce((s, a) => s + a.weight, 0);
  const score = measuredWeight ? measuredAxes.reduce((s, a) => s + a.weight * (a.score as number), 0) / measuredWeight : null;
  return (
    <div className="mt-3 flex items-center justify-between rounded-xl bg-[var(--dawaa-theme-bg-soft)] px-3 py-2">
      <span className="text-sm font-black text-[var(--dawaa-theme-heading)]">{LAB_PILLAR_LABELS[pillar]} · وزن {weight}</span>
      <span className="dawaa-theme-muted text-xs font-bold">
        {score === null ? 'غير قابل للقياس بعد' : `${Math.round(score)}/100`} · مُقاس {measuredWeight} من {weight}
      </span>
    </div>
  );
}

function SourceStrip({ evidence }: { evidence: LabEvidence }) {
  const sources = [
    { label: 'فواتير مرتبطة بموظف', count: evidence.invoices.filter((i) => i.staffId).length },
    { label: 'مراجعات محادثات رسمية', count: evidence.reviews.length },
    { label: 'أيام حضور', count: evidence.attendance.length },
    { label: 'طلبات عملاء', count: evidence.requests.length },
    { label: 'فواتير مشتريات', count: evidence.purchases ? evidence.purchases.length : null },
    { label: 'توصيلات مرتبطة', count: evidence.invoices.filter((i) => i.deliveryStaffId).length },
  ];
  const internal = evidence.excludedInternal;
  return (
    <div className="flex flex-wrap gap-2">
      {sources.map((source) => (
        <span key={source.label} className="flex items-center gap-1.5 rounded-full border border-[var(--dawaa-theme-border)] bg-[var(--dawaa-theme-surface)] px-3 py-1 text-xs font-bold">
          <Database size={12} className="dawaa-theme-muted" /> {source.label}: {source.count === null ? 'غير متاح' : source.count.toLocaleString('ar-EG')}
        </span>
      ))}
      {internal?.invoices ? (
        <span className="dawaa-status-info-text flex items-center gap-1.5 rounded-full border border-[var(--dawaa-theme-accent-border)] bg-[var(--dawaa-theme-accent-soft)] px-3 py-1 text-xs font-black"
          title="تحويلات الشامي وأبو العزم، الزكاة، عجز الرصيد، التوالف، استعمال الصيدلية والمخزن">
          <MinusCircle size={12} /> أكواد داخلية مستثناة: {internal.invoices.toLocaleString('ar-EG')} فاتورة بـ {Math.round(internal.net).toLocaleString('ar-EG')} ج
        </span>
      ) : null}
      {DORMANT_LABELS.filter(([key]) => evidence.dormantSources.includes(key)).map(([key, label]) => (
        <span key={key} className="dawaa-status-warning-text dawaa-status-warning-bg dawaa-status-warning-border flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-black">
          <AlertTriangle size={12} /> {label}: لا توجد بيانات في الدورة (لا تُحسب صفرًا)
        </span>
      ))}
    </div>
  );
}

// Every evaluation track and where it lives today. The weekly manager evaluation pages were retired 2026-12-09
// (two entries ever, the last in August): the managers are read in the lab. The current monthly evaluation stays the official
// one for everybody; the lab only adds a trial reading for the families it covers.
const EVALUATION_TRACKS: { label: string; inLab: boolean; current: { path: string; label: string }[] }[] = [
  { label: 'الصيادلة', inLab: true, current: [{ path: '/staff-monthly-evaluation', label: 'التقييم الشهري' }] },
  { label: 'المساعدون', inLab: true, current: [{ path: '/staff-monthly-evaluation', label: 'التقييم الشهري' }] },
  { label: 'الدليفري', inLab: true, current: [{ path: '/staff-monthly-evaluation', label: 'التقييم الشهري' }] },
  { label: 'مديرو الفروع', inLab: true, current: [] },
  { label: 'مدير الفروع', inLab: true, current: [] },
  { label: 'خدمة العملاء ودواء ألفا', inLab: false, current: [
    { path: '/staff-monthly-evaluation', label: 'التقييم الشهري' },
  ] },
  { label: 'مسؤول الشيفت والمشتريات', inLab: false, current: [{ path: '/staff-monthly-evaluation', label: 'التقييم الشهري' }] },
];

function TrackCoverage() {
  const navigate = useNavigate();
  return (
    <details className="mt-4 rounded-xl border border-[var(--dawaa-theme-border)] px-3 py-2">
      <summary className="cursor-pointer text-xs font-black text-[var(--dawaa-theme-heading)]">
        مسارات التقييم — التقييم الشهري الحالي شغال لكل الوظائف، والمختبر قراءة تجريبية بجانبه
      </summary>
      <div className="mt-2 grid gap-1.5">
        {EVALUATION_TRACKS.map((track) => (
          <div key={track.label} className="flex flex-wrap items-center gap-2 text-xs font-bold">
            <span className="min-w-[150px] text-[var(--dawaa-theme-heading)]">{track.label}</span>
            <span className={`dawaa-badge ${track.inLab ? 'dawaa-badge--success' : ''} rounded-full px-2 py-0.5`}>
              {track.inLab ? `في المختبر ${LAB_CURRENT_VERSION}` : 'لسه مش في المختبر'}
            </span>
            {track.current.map((link) => (
              <button key={link.path} type="button" onClick={() => navigate(link.path)}
                className="dawaa-badge dawaa-badge--info rounded-full px-2 py-0.5">
                {link.label}
              </button>
            ))}
          </div>
        ))}
      </div>
    </details>
  );
}

export default function EvaluationLab() {
  const cycles = useMemo<LabCycleOption[]>(() => {
    // The running cycle first (cut at yesterday, projected to its end), then the closed ones.
    const running = serverCycle('running');
    return [...(running ? [{ start: running.start, endExclusive: running.endExclusive, share: running.elapsedDays / running.totalDays }] : []), ...closedCycles(6)];
  }, []);
  const { user } = useAuth();
  const [cycleIndex, setCycleIndex] = useState(0);
  const [family, setFamily] = useState<LabFamily>('doctor');
  const cycle = cycles[cycleIndex];
  const [levels, setLevels] = useState<Record<string, DoctorLevel>>(readLevels);
  const setLevel = (staffId: string, level: DoctorLevel) => {
    const next = { ...levels, [staffId]: level };
    setLevels(next);
    writeLevels(next);
    void saveDoctorLevel(staffId, level).catch(() => { /* kept in this browser; saved again on the next change */ });
  };
  // The saved levels win; levels chosen before they were saved are sent once.
  useEffect(() => {
    let cancelled = false;
    void loadDoctorLevels().then((saved) => {
      if (cancelled) return;
      const local = readLevels();
      if (!Object.keys(saved).length && Object.keys(local).length) {
        for (const [id, level] of Object.entries(local)) void saveDoctorLevel(id, level).catch(() => undefined);
        return;
      }
      setLevels(saved);
      writeLevels(saved);
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, []);

  const version = labVersionForCycle(cycle.start);
  const baselineVersion = LAB_PREVIOUS_VERSION[version] ?? version;
  const query = useQuery({
    queryKey: ['evaluation-lab-v6', cycle.start, cycle.endExclusive],
    queryFn: async () => {
      const loaded = await loadCycleEvidence({ start: cycle.start, endExclusive: cycle.endExclusive }, { actorId: user?.id ?? null });
      // A running cycle is measured against its own part of the monthly target.
      const evidence = cycle.share === undefined ? loaded
        : { ...loaded, cycleShare: cycle.share, targets: loaded.targets.map((t) => ({ ...t, targetAmount: t.targetAmount * (cycle.share as number) })) };
      const baseline = new Map(buildCycleScores(evidence, baselineVersion).map((person) => [person.staffId, person.total]));
      return { evidence, baseline };
    },
    staleTime: 5 * 60_000,
    // A retry reads the whole cycle again (dozens of sources): once is enough.
    retry: 1,
  });
  // Levels change the shared-hour weights only: scored again without reloading the cycle.
  const scores = useMemo(() => {
    if (!query.data) return [];
    const doctorWeights = Object.fromEntries(Object.entries(levels).map(([id, key]) => [id, DOCTOR_LEVELS.find((l) => l.key === key)?.weight ?? 1]));
    return buildCycleScores({ ...query.data.evidence, doctorWeights });
  }, [query.data, levels]);
  // Only people with enough data are ranked; "insufficient" scores are listed last, unranked.
  const rankable = (p: LabPersonScore) => p.total !== null && p.readiness !== 'insufficient' && (version !== 'v8.0' || p.family !== 'doctor' || !!p.earned);
  const visible = scores
    .filter((person) => person.family === family)
    .sort((a, b) => Number(rankable(b)) - Number(rankable(a)) || (b.total ?? -1) - (a.total ?? -1));
  const counts = (key: LabFamily) => scores.filter((person) => person.family === key).length;
  const ready = visible.filter((p) => p.readiness === 'ready').length;
  const ranked = visible.filter(rankable);

  return (
    <div className="mx-auto max-w-5xl space-y-4" dir="rtl">
      <section className="dawaa-card dawaa-surface rounded-3xl border border-[var(--dawaa-theme-border)] p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="grid h-11 w-11 place-items-center rounded-2xl bg-[var(--dawaa-theme-accent-soft)] text-[var(--dawaa-theme-primary)]"><FlaskConical size={22} /></div>
            <div>
              <h1 className="text-xl font-black text-[var(--dawaa-theme-heading)]">مختبر التقييم الشهري {version}</h1>
              <p className="dawaa-theme-muted mt-1 text-sm leading-6">
                {version === 'v8.0'
                  ? 'نظام الـ3000: مبيعات الفرع ١٬٠٠٠ + محادثات ٦٠٠ + كاميرات ٦٠٠ + متابعات ٤٠٠ + متوسط الفاتورة ٤٠٠، والكل × نسبة أيام الحضور. البند اللي ما اتراجعش قيمته صفر لحد ما يتراجع.'
                  : 'تقييم محسوب من البيانات الفعلية للدورة. المحور الذي ليس له بيانات لا يُحسب صفرًا، ويُعاد توزيع وزنه.'}
              </p>
            </div>
          </div>
          <select
            value={cycleIndex}
            onChange={(event) => setCycleIndex(Number(event.target.value))}
            className="rounded-xl border border-[var(--dawaa-theme-border)] bg-[var(--dawaa-theme-input)] px-3 py-2 text-sm font-bold"
            aria-label="الدورة"
          >
            {cycles.map((c, index) => <option key={c.start} value={index}>{cycleLabel(c)}</option>)}
          </select>
        </div>
        <div className="dawaa-status-info-text mt-4 rounded-xl border border-[var(--dawaa-theme-accent-border)] bg-[var(--dawaa-theme-accent-soft)] px-3 py-2 text-xs font-bold">
          نفس الحسبة دي بتظهر لكل دكتور في لوحته (تقييمه هو بس).
          {' '}المختبر مش بيغيّر المرتبات غير لما مدير المرتبات يضغط «اعتماد تقييم الدكاترة»؛ ساعتها الحافز المعتمد بيدخل كشف المرتب.
        </div>
        {query.data && <div className="mt-4"><SourceStrip evidence={query.data.evidence} /></div>}
        <TrackCoverage />
      </section>

      {scores.some((person) => person.star) ? <BranchStarsSummary people={scores.filter((person) => person.star)} /> : null}

      {canSeeAllBranches(user?.role) ? <BranchCycleLossesPanel /> : null}

      {query.data && (user?.role === 'general_manager' || user?.role === 'executive_manager' || hasPermission(user, 'manage_payroll'))
        ? <EvaluationApprovalPanel cycleStart={cycle.start} running={cycle.share !== undefined} scores={scores} /> : null}

      <div className="flex gap-2 overflow-x-auto pb-1" role="tablist">
        {FAMILIES.map((key) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={family === key}
            onClick={() => setFamily(key)}
            className={`whitespace-nowrap rounded-full border px-4 py-2 text-sm font-black ${family === key
              ? 'border-[var(--dawaa-theme-primary)] bg-[var(--dawaa-theme-primary)] text-[var(--dawaa-theme-primary-text)]'
              : 'border-[var(--dawaa-theme-border)] bg-[var(--dawaa-theme-surface)] text-[var(--dawaa-theme-heading)]'}`}
          >
            {LAB_FAMILY_LABELS[key]} {query.data ? `(${counts(key)})` : ''}
          </button>
        ))}
      </div>

      {query.isLoading && <div className="dawaa-card dawaa-surface rounded-2xl p-6 text-center text-sm font-bold">جاري حساب التقييم من بيانات الدورة…</div>}
      {query.isError && (
        <div className="dawaa-status-danger-text dawaa-status-danger-bg rounded-2xl p-4 text-sm font-bold">
          تعذر تحميل بيانات الدورة؛ لم يُحسب أي تقييم بدلًا من عرض أصفار. {(query.error as Error)?.message}
        </div>
      )}

      {query.data && (
        <>
          <div className="grid grid-cols-3 gap-2">
            {[
              { label: 'في القائمة', value: visible.length },
              { label: 'قابل للاعتماد', value: ready },
              { label: 'الوسيط', value: ranked.length ? Math.round([...ranked].sort((a, b) => (a.total as number) - (b.total as number))[Math.floor(ranked.length / 2)].total as number) : '—' },
            ].map((tile) => (
              <div key={tile.label} className="dawaa-card dawaa-surface rounded-2xl border border-[var(--dawaa-theme-border)] p-3 text-center">
                <div className="text-xl font-black text-[var(--dawaa-theme-heading)]">{tile.value}</div>
                <div className="dawaa-theme-muted text-xs font-bold">{tile.label}</div>
              </div>
            ))}
          </div>
          <div className="space-y-2">
            {visible.length === 0
              ? <div className="dawaa-card dawaa-surface rounded-2xl p-6 text-center text-sm font-bold">لا يوجد موظفون نشطون في هذه الفئة.</div>
              : visible.map((person, index) => (
                <PersonCard key={person.staffId} person={person} rank={rankable(person) ? index + 1 : null} baseline={query.data.baseline.get(person.staffId)} baselineVersion={baselineVersion}
                  control={person.family === 'doctor' ? <LevelPicker value={levels[person.staffId] || 'primary'} onChange={(level) => setLevel(person.staffId, level)} /> : undefined} />
              ))}
          </div>
        </>
      )}
    </div>
  );
}
