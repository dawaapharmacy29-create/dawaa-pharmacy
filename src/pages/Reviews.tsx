/* eslint-disable no-empty */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Eye,
  ListChecks,
  Pencil,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  Star,
  UserCheck,
  X,
} from 'lucide-react';
import {
  defaultReviewState,
  defaultSevereErrors,
  evaluateConversationReview,
  monthCycleFromDate,
  reviewerDisplayName,
  MAX_CONVERSATION_PENALTY,
  ACTIVE_REVIEW_CRITERIA,
  REVIEW_CRITERIA,
  isRetiredCriterion,
  SEVERE_ERRORS,
  trainingByErrorType,
  type ConversationReviewState,
  type ReviewCriterionKey,
  type SevereErrorKey,
  type SevereErrorsState,
} from '@/lib/conversationReviews';
import { evaluateSalesJourneyReviewV2 } from '@/lib/salesJourneyReviewV2';
import { supabase } from '@/lib/supabase';
import { useAuth, getCurrentUserProfile } from '@/hooks/useAuth';
import { normalizeBranchName } from '@/lib/branch';
import { normalizeRole } from '@/lib/core/permissionSystem';
import { isConversationReviewLead, REVIEW_LEAD_BRANCHES } from '@/lib/reviewWorkspaceAccess';
import {
  canViewAllBranches,
  getReviewAllowedBranches,
  isDoctorRole,
  normalizeArabicName,
  rowMatchesCurrentUserScope,
} from '@/lib/security/userDataScope';
import { toast } from 'sonner';
import { useSupabaseQuery, logActivity } from '@/hooks/useSupabaseQuery';
import { getStaffSessionToken } from '@/lib/auth/staffSession';
// Human (non-versioned) review edits still post manager adjustments through the canonical points
// writer; the reviewer save path uses the staff-session command record_conversation_review_points_v1.
// Automatic reviews and manager corrections are corrected only through the versioning command in
// conversationReviewCorrection (points are reversed/applied server-side in the same transaction).
import {
  buildConversationReviewCorrection,
  conversationReviewKindLabel,
  correctConversationReviewVersion,
  correctionErrorMessage,
  isVersionedConversationReview,
  newCorrectionIdempotencyKey,
} from '@/lib/reviews/conversationReviewCorrection';
import { getCycleForDate } from '@/lib/pharmacy-cycle';
import type { Customer } from '@/types/database';
import type { CustomerMetric } from '@/lib/api/customers';
import { getCustomers } from '@/lib/api/customers';
import { toNumber } from '@/lib/utils';
import { isActiveStaffFilter } from '@/lib/staffActiveFilter';
import { mergeStaffChoices } from '@/lib/staffFallback';
import { TABLES } from '@/lib/supabaseTables';
import { notifyEmployee } from '@/lib/notificationService';
import { usePendingFormNavigationGuard } from '@/hooks/useUnsavedChangesGuard';
import { useNavigationGuard } from '@/contexts/NavigationGuardContext';
import {
  isReviewEditDirty,
  reviewEditFingerprint,
  reviewEditorCloseTarget,
} from '@/lib/reviews/reviewEditorDirty';
import {
  discardReviewDraft,
  isReviewDraftDirty,
  persistReviewDraft,
  reviewMeaningfulFingerprint,
} from '@/lib/reviews/reviewDraftLifecycle';
import {
  detailsDeepLinkReviewId,
  editRouteReviewId,
  parseReviewsRoute,
  reselectReviewById,
  reviewDetailsPath,
  reviewEditPath,
} from '@/lib/reviews/reviewRouteState';
import { deriveConversationReviewEvaluationFlags } from '@/lib/reviews/conversationReviewEvaluationColumns';
import { ReviewCanonicalIdentity } from '@/components/reviews/ReviewCanonicalIdentity';
import {
  clearedReviewCustomerFields,
  deterministicActionUuid,
  isReviewCustomerLocked,
  legacyEditIdentityPatch,
  newReviewSourceBranch,
  reviewCustomerFieldsFromRecord,
  reviewCustomerPayload,
  reviewPointsConvergencePlan,
  reviewResponsibleStaffId,
  staffAttributionOrFilter,
} from '@/lib/reviews/reviewIdentity';
import { useDebounce } from '@/hooks/useDebounce';
import {
  clearPendingConversationReviewTransfer,
  readPendingConversationReviewTransfer,
  type ConversationReviewSnapshot,
} from '@/lib/conversationReviewTranscript';
import type { CustomerSearchResult } from '@/lib/customerSearch';

interface StaffOpt {
  id: string;
  name: string;
  role: string;
  branch: string;
  branch_id?: string | null;
  status?: string | null;
  active?: boolean | null;
  deleted_at?: string | null;
  is_deleted?: boolean | null;
  points?: number | null;
  max_points?: number | null;
}

interface ConversationReviewHistoryRow {
  id?: string;
  is_current?: boolean | null;
  created_at?: string | null;
  updated_at?: string | null;
  reviewer_id?: string | null;
  reviewer_name?: string | null;
  reviewer_role?: string | null;
  staff_id?: string | null;
  doctor_id?: string | null;
  staff_name?: string | null;
  staff_role?: string | null;
  doctor_name?: string | null;
  branch?: string | null;
  customer_id?: string | null;
  customer_name?: string | null;
  customer_code?: string | null;
  customer_phone?: string | null;
  invoice_number?: string | null;
  evaluation_kind?: string | null;
  conversation_type?: string | null;
  evaluation_reason?: string | null;
  conversation_date?: string | null;
  total_score?: number | string | null;
  final_score?: number | string | null;
  level?: string | null;
  point_impact?: number | string | null;
  doctor_points_impact?: number | string | null;
  main_positive_reason?: string | null;
  main_negative_reason?: string | null;
  reviewer_notes?: string | null;
  training_recommendation?: string | null;
  month_cycle?: string | null;
  raw_scores?: any;
  review_items?: any;
  manager_review_score?: number | string | null;
  manager_review_notes?: string | null;
  manager_reviewed_by?: string | null;
  manager_reviewed_at?: string | null;
  repeat_count?: number | string | null;
  repeat_multiplier?: number | string | null;
}

interface ReviewDraftPayload {
  form: typeof emptyReviewForm;
  reviewState: ConversationReviewState;
  severeErrors: SevereErrorsState;
  custSearch: string;
  savedAt: string;
}

const EVAL_KINDS = [
  'واتساب',
  'مكالمة',
  'داخل الفرع',
  'متابعة عميل',
  'شكوى',
  'عملية بيع',
  'مراجعة فاتورة',
];
const EVAL_REASONS = [
  'مراجعة عشوائية',
  'شكوى عميل',
  'متابعة جودة',
  'عملية بيع مهمة',
  'عميل VIP',
  'خطأ فاتورة',
  'تقييم تدريب',
  'مراجعة أداء شهرية',
];
const REVIEW_DRAFT_KEY = 'dawaa_conversation_review_draft_v3';
// v2: rows are current versions only; v1 caches could still hold superseded/reconciled rows.
const REVIEW_HISTORY_CACHE_KEY = 'dawaa_conversation_review_history_v2';

/** Every review mutation drops the tab's history cache so no pre-mutation row is rendered again. */
function invalidateReviewHistoryCache(userId: string | null | undefined) {
  try {
    window.sessionStorage.removeItem(`${REVIEW_HISTORY_CACHE_KEY}:${userId || 'anonymous'}`);
  } catch {
    // Storage unavailable: nothing cached either.
  }
}
const REVIEW_HISTORY_SELECT =
  'id,created_at,updated_at,reviewer_id,reviewer_name,reviewer_role,staff_id,doctor_id,staff_name,staff_role,doctor_name,branch,customer_id,customer_name,customer_code,customer_phone,invoice_number,evaluation_kind,conversation_type,evaluation_reason,conversation_date,total_score,final_score,level,point_impact,doctor_points_impact,main_positive_reason,main_negative_reason,reviewer_notes,training_recommendation,month_cycle,manager_review_score,manager_review_notes,manager_reviewed_by,manager_reviewed_at';

const emptyReviewForm = {
  reviewerId: '',
  staffId: '',
  customerId: '',
  customerCode: '',
  customerName: '',
  customerPhone: '',
  customerType: '',
  evaluationKind: 'واتساب',
  evaluationReason: 'مراجعة عشوائية',
  invoiceNo: '',
  convertedToSale: '' as '' | 'yes' | 'no',
  conversationDate: '',
  firstCustomerMessageAt: '',
  firstStaffReplyAt: '',
  followUpPromised: false,
  followUpPromisedAt: '',
  followUpReturnedAt: '',
  notes: '',
  reviewerNotes: '',
  trainingRecommendationManual: '',
};

function canUserSeeConversationReviewBranch(
  user:
    | {
        role?: string | null;
        name?: string | null;
        username?: string | null;
        branch?: string | null;
      }
    | null
    | undefined,
  branch?: string | null,
  reviewLead = false
) {
  if (!user) return false;
  if (canViewAllBranches(user)) return true;

  const normalizedBranch = normalizeBranchName(branch || '');
  const allowedReviewBranches = new Set(['فرع الشامي', 'فرع شكري']);
  const isCustomerServiceManager = normalizeRole(user.role) === 'customer_service_manager';

  // مسؤولو خدمة العملاء بيشوفوا تقييمات محادثات الفرعين، لأن نفس الدكتور
  // ممكن يغطي فرع تاني مؤقتًا. الفحص ده بالدور مش بالاسم، فبيشتغل تلقائيًا
  // لأي مسؤولة جديدة تنضم بعد كده من غير ما نحتاج نعدل الكود.
  if ((isCustomerServiceManager || reviewLead) && allowedReviewBranches.has(normalizedBranch)) {
    return true;
  }

  return rowMatchesCurrentUserScope(user, { branch } as Record<string, unknown>);
}

function asUuid(value?: string | null) {
  if (!value) return null;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{12}$/i.test(value)
    ? value
    : null;
}

function buildEmptyReviewEditableState(reviewerId: string) {
  return {
    form: { ...emptyReviewForm, reviewerId, conversationDate: isoInputNow() },
    reviewState: defaultReviewState(),
    severeErrors: defaultSevereErrors(),
    custSearch: '',
  };
}

function isoInputNow() {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

function minutesBetween(start?: string, end?: string) {
  if (!start || !end) return null;
  const a = new Date(start).getTime();
  const b = new Date(end).getTime();
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return null;
  return Math.round((b - a) / 60000);
}

function responseChoice(minutes: number | null) {
  if (minutes == null) return null;
  if (minutes <= 5) return 'within_5';
  if (minutes <= 10) return 'five_to_10';
  if (minutes <= 20) return 'ten_to_20';
  if (minutes <= 30) return 'over_20';
  return 'over_30';
}

function followupChoice(minutes: number | null, promised: boolean) {
  if (!promised) return null;
  // No return time recorded = the promise is still pending (followUpPromiseLifecycle), not
  // "لم يرجع نهائيًا". Only the reviewer may choose "never" explicitly after checking.
  if (minutes == null) return null;
  if (minutes <= 5) return 'within_5';
  if (minutes <= 10) return 'five_to_10';
  if (minutes <= 20) return 'over_10';
  return 'over_20';
}

function choiceLabel(key: ReviewCriterionKey, choice: string) {
  const criterion = REVIEW_CRITERIA.find((item) => item.key === key);
  return criterion?.choices.find((item) => item.value === choice)?.label || choice;
}

function choicePoints(key: ReviewCriterionKey, choice: string) {
  const criterion = REVIEW_CRITERIA.find((item) => item.key === key);
  return criterion?.choices.find((item) => item.value === choice)?.pointsEarned ?? 0;
}

function getScore(key: ReviewCriterionKey, state: ConversationReviewState) {
  const criterion = REVIEW_CRITERIA.find((item) => item.key === key);
  if (!criterion || !state[key]?.applies) return null;
  return choicePoints(key, state[key].choice);
}

function scoreOf(row: ConversationReviewHistoryRow) {
  return toNumber(row.final_score ?? row.total_score ?? 0);
}

function impactOf(row: ConversationReviewHistoryRow) {
  return toNumber(row.doctor_points_impact ?? row.point_impact ?? 0);
}

function formatDateTime(value?: string | null) {
  if (!value) return '-';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value).slice(0, 16);
  return d.toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' });
}

function missingColumnName(message?: string) {
  if (!message) return null;
  const patterns = [
    /column\s+"?([a-zA-Z0-9_]+)"?\s+of relation/i,
    /column\s+"?([a-zA-Z0-9_]+)"?\s+does not exist/i,
    /Could not find the '([^']+)' column/i,
    /Could not find the column '([^']+)'/i,
  ];
  for (const pattern of patterns) {
    const match = message.match(pattern);
    if (match?.[1]) return match[1];
  }
  return null;
}

async function insertSafe(table: string, payload: Record<string, unknown>) {
  const currentPayload = { ...payload };
  const removedColumns: string[] = [];
  for (let attempt = 0; attempt < 35; attempt += 1) {
    const ins = await supabase.from(table).insert(currentPayload).select('id').single();
    if (!ins.error) return { id: ins.data?.id as string | undefined, removedColumns, reusedExisting: false };

    // A caller-chosen primary key that already exists is the same logical action saved by an
    // earlier attempt (retry / double submit): converge on it instead of failing or duplicating.
    if (ins.error.code === '23505' && typeof currentPayload.id === 'string' && /_pkey/.test(ins.error.message || '')) {
      return { id: currentPayload.id, removedColumns, reusedExisting: true };
    }

    // لو حصل retry بعد إن السيرفر حفظ التقييم لكن المتصفح ما استلمش الرد،
    // رجّع نفس الصف بدل ما نعتبره خطأ أو نكرر التقييم/النقاط.
    if (table === 'conversation_sales_reviews' && ins.error.code === '23505') {
      const staffName = String(currentPayload.staff_name || '');
      const reviewerName = String(currentPayload.reviewer_name || '');
      const conversationDate = currentPayload.conversation_date as string | null | undefined;
      const customerName = currentPayload.customer_name as string | null | undefined;
      let query = supabase
        .from(table)
        .select('id')
        .eq('staff_name', staffName)
        .eq('reviewer_name', reviewerName)
        .eq('conversation_date', conversationDate || '');
      query = customerName == null ? query.is('customer_name', null) : query.eq('customer_name', customerName);
      const existing = await query.order('created_at', { ascending: false }).limit(1).maybeSingle();
      if (!existing.error && existing.data?.id) {
        return { id: String(existing.data.id), removedColumns, reusedExisting: true };
      }
    }

    const missing = missingColumnName(ins.error.message);
    if (missing && Object.prototype.hasOwnProperty.call(currentPayload, missing)) {
      delete currentPayload[missing];
      removedColumns.push(missing);
      continue;
    }
    throw new Error(`${table}: ${ins.error.message}`);
  }
  throw new Error(`${table}: schema mismatch too large`);
}

async function updateSafe(table: string, id: string, payload: Record<string, unknown>) {
  const currentPayload = { ...payload };
  const removedColumns: string[] = [];
  for (let attempt = 0; attempt < 35; attempt += 1) {
    const upd = await supabase
      .from(table)
      .update(currentPayload)
      .eq('id', id)
      .select('id')
      .single();
    if (!upd.error) return { id: upd.data?.id as string | undefined, removedColumns };
    const missing = missingColumnName(upd.error.message);
    if (missing && Object.prototype.hasOwnProperty.call(currentPayload, missing)) {
      delete currentPayload[missing];
      removedColumns.push(missing);
      continue;
    }
    throw new Error(`${table}: ${upd.error.message}`);
  }
  throw new Error(`${table}: schema mismatch too large`);
}

function normalizeRawScores(raw: any) {
  if (!raw) return null;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }
  return raw;
}

function rowReviewItems(row: ConversationReviewHistoryRow) {
  const explicit = Array.isArray(row.review_items) ? row.review_items : null;
  if (explicit) return explicit;
  const raw = normalizeRawScores(row.raw_scores);
  if (Array.isArray(raw?.result?.reviewItems)) return raw.result.reviewItems;
  if (Array.isArray(raw?.review_items)) return raw.review_items;
  return [];
}

function reviewStateFromRow(row: ConversationReviewHistoryRow): ConversationReviewState {
  const next = defaultReviewState();
  const raw = normalizeRawScores(row.raw_scores);
  if (raw?.criteria && typeof raw.criteria === 'object') {
    for (const criterion of REVIEW_CRITERIA) {
      const saved = raw.criteria[criterion.key];
      if (!saved || typeof saved !== 'object') continue;
      next[criterion.key] = {
        ...next[criterion.key],
        ...saved,
        applies: saved.applies !== false,
      };
    }
    return next;
  }

  for (const item of rowReviewItems(row)) {
    const key = item?.key as ReviewCriterionKey | undefined;
    const criterion = REVIEW_CRITERIA.find((candidate) => candidate.key === key);
    if (!criterion || !key) continue;
    const selected = String(item.choice || item.selectedOption || '');
    const matchingChoice =
      criterion.choices.find((choice) => choice.value === selected) ||
      criterion.choices.find((choice) => choice.label === selected);
    next[key] = {
      ...next[key],
      applies: item.applies !== false,
      choice: matchingChoice?.value || next[key].choice,
      notes: item.notes || '',
    };
  }
  return next;
}

function severeErrorsFromRow(row: ConversationReviewHistoryRow): SevereErrorsState {
  const next = defaultSevereErrors();
  const raw = normalizeRawScores(row.raw_scores);
  const saved = raw?.severe_errors;
  if (!saved || typeof saved !== 'object') return next;
  for (const key of Object.keys(next) as SevereErrorKey[]) {
    next[key] = Boolean(saved[key]);
  }
  return next;
}

export default function Reviews() {
  const { user, checkPermission } = useAuth();
  const reviewLead = isConversationReviewLead(user, checkPermission);
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const newOnlyMode = searchParams.get('mode') === 'new';
  const historyOnlyMode = searchParams.get('section') === 'history';
  // The in-page history list is only shown on section=history (outside mode=new). On the main,
  // new and edit routes it is never visible, so it is neither fetched nor rendered there.
  const historyVisible = historyOnlyMode && !newOnlyMode;
  const reviewsRoute = useMemo(() => parseReviewsRoute(searchParams), [searchParams]);
  // mode=edit&id=<id>: the stable identity of the review being edited. Only the URL selects it, so no
  // field edit, save, refetch or details-modal close can drop it.
  const editRouteId = editRouteReviewId(reviewsRoute);
  const detailsDeepLinkId = detailsDeepLinkReviewId(reviewsRoute);
  const [saving, setSaving] = useState(false);
  const saveInFlightRef = useRef(false);
  const editSaveInFlightRef = useRef(false);
  const managerReviewInFlightRef = useRef(false);
  // One key per manager-review attempt: kept across retries, renewed per open (PK of the row).
  const managerReviewAttemptRef = useRef<string | null>(null);
  // Only the latest openEdit() may hydrate the editor (a slower earlier hydration is dropped).
  const openEditSeqRef = useRef(0);
  // نسخة "المقترح وقت التعبئة" لبنود الـconfident اللي اتعمل لها prefill تلقائي — تُستخدم
  // فقط لحساب humanModifiedCriteriaCount وقت الحفظ (كام بند غيّره المراجع عن اقتراح النظام)،
  // مش لأي غرض آخر.
  const smartPrefillBaselineRef = useRef<Partial<Record<ReviewCriterionKey, string>>>({});
  // One initial (untouched) state shared by the form and its dirty-tracking baseline.
  const initialReviewEditableRef = useRef<ReturnType<typeof buildEmptyReviewEditableState> | null>(null);
  if (!initialReviewEditableRef.current) initialReviewEditableRef.current = buildEmptyReviewEditableState(user?.id || '');
  const [reviewState, setReviewState] = useState<ConversationReviewState>(() => initialReviewEditableRef.current!.reviewState);
  const [severeErrors, setSevereErrors] = useState<SevereErrorsState>(() => initialReviewEditableRef.current!.severeErrors);
  const [custSearch, setCustSearch] = useState('');
  // Baseline of the review as opened: defaults never make the page dirty; only real edits (or an
  // explicit Smart transfer / restored unsaved draft) do.
  const [reviewBaseline, setReviewBaseline] = useState(() =>
    reviewMeaningfulFingerprint(initialReviewEditableRef.current!)
  );
  const autosaveTimerRef = useRef<number | null>(null);
  const [custHits, setCustHits] = useState<CustomerMetric[]>([]);
  const [repeatInfo, setRepeatInfo] = useState<{ count: number; multiplier: number } | null>(null);
  const [smartSnapshot, setSmartSnapshot] = useState<ConversationReviewSnapshot | null>(null);
  const [smartTransferApplied, setSmartTransferApplied] = useState(false);
  // لو staffIdentity من الـWatcher جالها أكتر من مرشح محتمل (ambiguous) — ما نختارش تلقائيًا،
  // نعرض القائمة ونستنى اختيار بشري صريح من staffOptions.
  const [ambiguousStaffIdentity, setAmbiguousStaffIdentity] = useState<ConversationReviewSnapshot['staffIdentity'] | null>(null);
  // نفس المنطق للعميل — لو الـresolver في الـWatcher رجع أكتر من مرشح محتمل.
  const [ambiguousCustomerCandidates, setAmbiguousCustomerCandidates] = useState<CustomerSearchResult[] | null>(null);
  // ID الرسائل اللي المراجع دوس "عرض الدليل" عليها لبند معين — تتعمل لها تمييز مؤقت
  // (highlight) في عرض المحادثة، بدون ما تغيّر شكل "دليل" العام الدائم لكل المحادثة.
  const [focusedEvidenceIds, setFocusedEvidenceIds] = useState<string[]>([]);
  // قرار المراجع البشري الصريح على التقييم الذكي المقترح — audit field بس، مفيش نقاط أو
  // حفظ رسمي مرتبط بيه مباشرة؛ الحفظ الفعلي لسه محتاج ضغط زر الحفظ الرئيسي.
  const [humanDecision, setHumanDecision] = useState<'approved_as_is' | 'edited_then_approved' | 'rejected' | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  // When set, the list on screen is the tab's cached copy (saved at this time), not a live read.
  const [historyCachedAt, setHistoryCachedAt] = useState<number | null>(null);
  const [reviewHistory, setReviewHistory] = useState<ConversationReviewHistoryRow[]>([]);
  const [draftRestored, setDraftRestored] = useState(false);
  const [draftSavedAt, setDraftSavedAt] = useState<string | null>(null);
  const [selectedReview, setSelectedReview] = useState<ConversationReviewHistoryRow | null>(null);
  const [selectedReviewId, setSelectedReviewId] = useState<string | null>(null);
  const [editingReview, setEditingReview] = useState<ConversationReviewHistoryRow | null>(null);
  // Versioned correction: one idempotency key per editor open (kept across retries of a failed
  // save), and the id of the NEW current version once the command has succeeded.
  const correctionAttemptRef = useRef<{ reviewId: string; key: string } | null>(null);
  const correctedReviewIdRef = useRef<string | null>(null);
  const [managerReviewTarget, setManagerReviewTarget] =
    useState<ConversationReviewHistoryRow | null>(null);

  // فلاتر سجل التقييمات: دكتور / عميل / تاريخ من - إلى
  const [historyFilterStaffId, setHistoryFilterStaffId] = useState('');
  const [historyFilterCustomer, setHistoryFilterCustomer] = useState('');
  const [historyFilterDateFrom, setHistoryFilterDateFrom] = useState('');
  const [historyFilterDateTo, setHistoryFilterDateTo] = useState('');
  const historyFilterCustomerDebounced = useDebounce(historyFilterCustomer, 350);

  const closeSelectedReview = useCallback(() => {
    setSelectedReview(null);
    setSelectedReviewId(null);
    setHistoryError(null);
    setHistoryLoading(false);
    // ما نلمسش رابط الصفحة خالص لو مفيش ?id= أصلاً — نداء setSearchParams
    // من غير داعي (حتى لو النتيجة النهائية للرابط متطابقة) بيخلق كائن
    // location جديد في react-router، وده كان بيسبب فتح وقفل متكرر لصفحة
    // "تقييم جديد" كل ما الكومبوننت يعيد الرندر لأي سبب.
    setSearchParams(
      (prev) => {
        if (!prev.has('id')) return prev;
        const next = new URLSearchParams(prev);
        next.delete('id');
        return next;
      },
      { replace: true }
    );
  }, [setSearchParams]);

  const openReviewDetails = useCallback((row: ConversationReviewHistoryRow) => {
    setSelectedReview(row);
    setSelectedReviewId(row.id || null);
  }, []);

  // Notification deep-link: /reviews?section=history&id=<review-id>
  // Load the exact row directly so the full details modal opens immediately. The edit route
  // (mode=edit&id=) opens the editor instead and never re-opens a details modal.
  useEffect(() => {
    const reviewId = detailsDeepLinkId;
    if (!reviewId || selectedReviewId === reviewId) return;

    let cancelled = false;
    setHistoryLoading(true);
    setHistoryError(null);
    supabase
      .from('conversation_sales_reviews')
      .select('*')
      .eq('id', reviewId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelled) return;
        setHistoryLoading(false);
        if (error) {
          setHistoryError('تعذر تحميل تفاصيل تقييم المحادثة من الإشعار.');
          return;
        }
        if (!data) {
          setHistoryError('لم يتم العثور على تقييم المحادثة المرتبط بهذا الإشعار.');
          return;
        }
        setSelectedReview(data as ConversationReviewHistoryRow);
        setSelectedReviewId(reviewId);
      })
      .catch(() => {
        if (cancelled) return;
        setHistoryLoading(false);
        setHistoryError('تعذر تحميل تفاصيل تقييم المحادثة من الإشعار.');
      });

    return () => {
      cancelled = true;
    };
  }, [detailsDeepLinkId, selectedReviewId]);

  // Do not mutate the reviews URL during unmount. ReviewsEnhanced intentionally
  // unmounts this component when ?section=history is selected; changing search
  // params from the cleanup races the parent route and bounces the user back to
  // the default/new-review screen. URL cleanup belongs only to explicit close
  // actions through closeSelectedReview().
  const [managerSaving, setManagerSaving] = useState(false);
  const [managerForm, setManagerForm] = useState({
    score: '100',
    notes: '',
    strengths: '',
    improvements: '',
  });
  const [editReviewState, setEditReviewState] = useState<ConversationReviewState>(defaultReviewState());
  const [editSevereErrors, setEditSevereErrors] = useState<SevereErrorsState>(defaultSevereErrors());
  const [editForm, setEditForm] = useState({
    reviewer_id: '',
    reviewer_name: '',
    reviewer_role: '',
    staff_id: '',
    staff_name: '',
    staff_role: '',
    branch: '',
    customer_name: '',
    customer_code: '',
    customer_phone: '',
    evaluation_kind: 'واتساب',
    evaluation_reason: 'مراجعة عشوائية',
    conversation_date: '',
    invoice_number: '',
    reviewer_notes: '',
    training_recommendation: '',
    manager_note: '',
  });
  // Fingerprint of the editor state exactly as openEdit() loaded it; the editor is dirty only when
  // its current state differs from this baseline (an open editor alone is never dirty).
  const [editBaseline, setEditBaseline] = useState<string | null>(null);
  const [form, setForm] = useState(() => initialReviewEditableRef.current!.form);

  const { data: staff } = useSupabaseQuery<StaffOpt>({
    table: 'staff',
    filters: isActiveStaffFilter(),
    realtimeEnabled: false,
  });
  const [coverageDoctors, setCoverageDoctors] = useState<StaffOpt[]>([]);
  useEffect(() => {
    const ownBranch = normalizeBranchName(user?.branch || '');
    if (!ownBranch || canViewAllBranches(user)) {
      setCoverageDoctors([]);
      return;
    }
    let cancelled = false;
    supabase
      .rpc('get_active_coverage_doctors', { p_branch: ownBranch })
      .then(({ data: rows, error: err }) => {
        if (cancelled || err) return;
        setCoverageDoctors((rows as StaffOpt[]) || []);
      })
      .catch(() => {
        if (!cancelled) setCoverageDoctors([]);
      });
    return () => {
      cancelled = true;
    };
  }, [user?.branch, user]);
  const [reviewTargetType, setReviewTargetType] = useState<'staff' | 'delivery'>('staff');
  const isDeliveryRole = (role: string) => /توصيل|دليفري|delivery|rider|مندوب/i.test(role || '');
  const reviewAllowedBranches = useMemo(
    () => (reviewLead ? REVIEW_LEAD_BRANCHES : getReviewAllowedBranches(user)),
    [reviewLead, user]
  );
  const canPickTargetBranch = reviewAllowedBranches.length > 1;
  const [targetBranch, setTargetBranch] = useState<string>(
    () => normalizeBranchName(user?.branch || '') || reviewAllowedBranches[0] || ''
  );
  const canManageCoverage = checkPermission('approve_reviews');
  const [showCoveragePanel, setShowCoveragePanel] = useState(false);
  const [coverageList, setCoverageList] = useState<any[]>([]);
  const [coverageForm, setCoverageForm] = useState({ staffId: '', endDate: '' });
  const refreshCoverageList = () => {
    const ownBranch = normalizeBranchName(user?.branch || '');
    if (!ownBranch) return;
    supabase
      .rpc('list_branch_coverage', { p_branch: ownBranch })
      .then(({ data: rows }) => setCoverageList((rows as any[]) || []));
  };
  useEffect(() => {
    if (showCoveragePanel) refreshCoverageList();
  }, [showCoveragePanel]);
  const otherBranchDoctors = useMemo(() => {
    const ownBranch = normalizeBranchName(user?.branch || '');
    return mergeStaffChoices(staff).filter(
      (row) => normalizeBranchName(row.branch) !== ownBranch && !isDeliveryRole(row.role)
    );
  }, [staff, user?.branch]);
  const submitCoverage = async () => {
    const doctor = otherBranchDoctors.find((row) => row.id === coverageForm.staffId);
    const ownBranch = normalizeBranchName(user?.branch || '');
    if (!doctor || !ownBranch) {
      toast.error('اختر الدكتور اللي هيغطي');
      return;
    }
    const { error: err } = await supabase.rpc('add_branch_coverage', {
      p_staff_id: doctor.id,
      p_staff_name: doctor.name,
      p_role: doctor.role,
      p_home_branch: doctor.branch,
      p_covering_branch: ownBranch,
      p_start_date: new Date().toISOString().slice(0, 10),
      p_end_date: coverageForm.endDate || null,
      p_notes: null,
      p_created_by_name: user?.name || '',
    });
    if (err) {
      toast.error('تعذر تسجيل التغطية');
      return;
    }
    toast.success('اتسجلت التغطية، الدكتور هيظهر في قايمة التقييم دلوقتي');
    setCoverageForm({ staffId: '', endDate: '' });
    refreshCoverageList();
    supabase
      .rpc('get_active_coverage_doctors', { p_branch: ownBranch })
      .then(({ data: rows }) => setCoverageDoctors((rows as StaffOpt[]) || []));
  };
  const endCoverage = async (id: string) => {
    await supabase.rpc('end_branch_coverage', { p_id: id, p_ended_by_name: user?.name || '' });
    refreshCoverageList();
    const ownBranch = normalizeBranchName(user?.branch || '');
    supabase
      .rpc('get_active_coverage_doctors', { p_branch: ownBranch })
      .then(({ data: rows }) => setCoverageDoctors((rows as StaffOpt[]) || []));
  };
  const staffOptions = useMemo(() => {
    const choices = mergeStaffChoices(staff);
    // أمان: مفيش حد (دكتور أو حتى مدير) يظهر كخيار "الدكتور المقصود بالتقييم" لنفسه.
    // مفيش داعي شرعي لأي مستخدم يقيّم نفسه، فالاستبعاد ده عام مش مربوط بدور الدكتور بس.
    const withoutSelf = (rows: StaffOpt[]) =>
      rows.filter((row) => row.id !== (user?.staffId || user?.id) && row.name !== user?.name);
    const byTargetType = (rows: StaffOpt[]) =>
      rows.filter((row) =>
        reviewTargetType === 'delivery' ? isDeliveryRole(row.role) : !isDeliveryRole(row.role)
      );
    if (canViewAllBranches(user)) return byTargetType(withoutSelf(choices));
    if (isDoctorRole(user) && !reviewLead) {
      return byTargetType(
        withoutSelf([
          ...choices.filter(
            (row) =>
              row.id === (user?.staffId || user?.id) ||
              row.name === user?.name ||
              rowMatchesCurrentUserScope(user, row as unknown as Record<string, unknown>)
          ),
          ...coverageDoctors,
        ])
      );
    }
    return byTargetType(
      withoutSelf([
        ...choices.filter(
          (row) =>
            reviewAllowedBranches.includes(normalizeBranchName(row.branch)) &&
            (!canPickTargetBranch || normalizeBranchName(row.branch) === targetBranch)
        ),
        ...coverageDoctors,
      ])
    );
  }, [
    staff,
    user,
    reviewTargetType,
    coverageDoctors,
    canPickTargetBranch,
    targetBranch,
    reviewAllowedBranches,
    reviewLead,
  ]);
  useEffect(() => {
    if (smartTransferApplied || !draftRestored || !newOnlyMode || searchParams.get('fromSmart') !== '1') return;
    const snapshot = readPendingConversationReviewTransfer();
    if (!snapshot) {
      setSmartTransferApplied(true);
      return;
    }

    const identity = snapshot.staffIdentity;
    // Legacy snapshots (من قبل staffIdentity contract) لسه محتاجين مطابقة بالاسم القديمة —
    // مفيش داعي غيرها لو مفيش identity خالص جايه من الـWatcher.
    const isLegacySnapshot = !identity;
    let matchedStaff: (typeof staffOptions)[number] | undefined;
    if (isLegacySnapshot) {
      const normalizedTarget = normalizeArabicName(snapshot.staffName || '');
      matchedStaff = staffOptions.find((item) => normalizeArabicName(item.name || '') === normalizedTarget);
      // استنى تحميل قائمة الموظفين قبل ما نعتبر إن المطابقة فشلت (مسار legacy بس).
      if (!matchedStaff && !staffOptions.length) return;
    }

    const firstScored =
      snapshot.messages.find((message) => message.scope === 'scored') ||
      snapshot.messages[0] ||
      null;
    const conversationDate = firstScored?.timestamp
      ? (() => {
          const d = new Date(firstScored.timestamp);
          if (Number.isNaN(d.getTime())) return isoInputNow();
          d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
          return d.toISOString().slice(0, 16);
        })()
      : isoInputNow();

    // An explicit Smart transfer starts a NEW review from a clean form: a stale local draft must not
    // be merged into it. The transferred review is dirty against this clean baseline (discardable).
    const freshEditable = buildEmptyReviewEditableState(user?.id || '');
    setReviewState(freshEditable.reviewState);
    setSevereErrors(freshEditable.severeErrors);
    setCustSearch('');
    setReviewBaseline(reviewMeaningfulFingerprint(freshEditable));

    const draft = snapshot.officialReviewDraft;
    setSmartSnapshot(
      draft
        ? {
            ...snapshot,
            smartDraftGeneratedAt: new Date().toISOString(),
            smartDraftVersion: draft.version,
            smartSuggestedScore: draft.provisionalScore,
          }
        : snapshot
    );
    setHumanDecision(null);
    smartPrefillBaselineRef.current = {};

    // هوية العميل — لو مؤكدة (customerId حقيقي، مش ambiguous)، تُنقل مباشرة للفورم من غير
    // أي إعادة بحث بالاسم. لو ambiguous، نعرض قائمة اختيار بشري (نفس منطق الموظف).
    const customerResolution = snapshot.smartIntelligence?.customer || null;
    const resolvedCustomer = customerResolution?.customer || null;
    // Resolved: every customer field from that ONE customer record. Otherwise the conversation's
    // display name stays an unresolved snapshot with no customer_id (ambiguity is kept).
    const customerFields = resolvedCustomer
      ? reviewCustomerFieldsFromRecord(resolvedCustomer)
      : { ...clearedReviewCustomerFields(), customerName: snapshot.customerName || '' };

    const evaluationV2 = snapshot.smartIntelligence?.evaluationV2 || null;
    const saleTransferFields = evaluationV2?.sale.outcome === 'invoice_verified_sale'
      ? {
          convertedToSale: 'yes' as const,
          invoiceNo: evaluationV2.sale.invoiceNumber || '',
          evaluationReason: 'عملية بيع مهمة',
        }
      : evaluationV2?.sale.outcome === 'order_confirmed'
        ? {
            convertedToSale: '' as const,
            invoiceNo: '',
            evaluationReason: 'متابعة جودة',
          }
        : {
            convertedToSale: '' as const,
            invoiceNo: '',
            evaluationReason: 'متابعة جودة',
          };
    if (customerResolution?.strategy === 'ambiguous' && customerResolution.candidates.length) {
      setAmbiguousCustomerCandidates(customerResolution.candidates);
    } else {
      setAmbiguousCustomerCandidates(null);
    }

    // Prefill تلقائي للبنود الواثقة فقط (status === 'confident') — أي بند محتاج مراجعة أو
    // غير مدعوم بيفضل على الافتراضي، والمقترح بيتعرض جنبه للمراجع بدون ما يتفرض عليه.
    // AI evaluates -> Human approves: الـprefill بيملأ الاختيار، لكن مفيش نقاط أو حفظ رسمي
    // إلا لما المراجع نفسه يضغط حفظ.
    if (draft) {
      setReviewState((current) => {
        const next = { ...current };
        for (const criterion of draft.criteria) {
          if (criterion.status === 'confident' && criterion.suggestedChoice) {
            next[criterion.criterionKey] = {
              applies: criterion.applies,
              choice: criterion.suggestedChoice,
              notes: `اقتراح تلقائي من التقييم الذكي (ثقة ${criterion.confidence}%)`,
            };
            smartPrefillBaselineRef.current[criterion.criterionKey] = criterion.suggestedChoice;
          }
        }
        return next;
      });
    }

    // المسار الجديد: هوية مؤكدة (staff_id حقيقي، مش ambiguous) — تُستخدم مباشرة، بدون أي
    // إعادة تخمين بالاسم خالص.
    if (identity && identity.staffId && !identity.ambiguous) {
      if (identity.branch) setTargetBranch(normalizeBranchName(identity.branch));
      setForm(() => ({
        ...freshEditable.form,
        staffId: identity.staffId!,
        ...customerFields,
        ...saleTransferFields,
        evaluationKind: 'واتساب',
        conversationDate,
      }));
      setAmbiguousStaffIdentity(null);
      clearPendingConversationReviewTransfer();
      setSmartTransferApplied(true);
      toast.success(`تم تجهيز Draft التقييم لـ ${identity.canonicalStaffName} (${identity.identitySource}) من المحادثة الذكية`);
      return;
    }

    // هوية غامضة (أكتر من مرشح) — ما نختارش تلقائيًا، نعرض القائمة ونستنى اختيار بشري.
    if (identity && identity.ambiguous) {
      setForm(() => ({
        ...freshEditable.form,
        ...customerFields,
        ...saleTransferFields,
        evaluationKind: 'واتساب',
        conversationDate,
      }));
      setAmbiguousStaffIdentity(identity);
      clearPendingConversationReviewTransfer();
      setSmartTransferApplied(true);
      toast.warning(`المسؤول غير محسوم — "${identity.displayName}" مطابق لأكتر من موظف، اختر يدويًا من القائمة`);
      return;
    }

    // legacy fallback (بالاسم فقط) — نفس السلوك القديم بالظبط.
    if (matchedStaff?.branch) setTargetBranch(normalizeBranchName(matchedStaff.branch));
    setForm(() => ({
      ...freshEditable.form,
      staffId: matchedStaff?.id || '',
      ...customerFields,
      evaluationKind: 'واتساب',
      evaluationReason: 'متابعة جودة',
      conversationDate,
    }));
    setAmbiguousStaffIdentity(null);
    clearPendingConversationReviewTransfer();
    setSmartTransferApplied(true);

    if (matchedStaff) {
      toast.success(`تم تجهيز Draft التقييم لـ ${matchedStaff.name} من المحادثة الذكية`);
    } else {
      toast.warning(`تم نقل المحادثة، لكن اسم المسؤول «${snapshot.staffName}» يحتاج اختيار يدوي من القائمة`);
    }
  }, [
    draftRestored,
    newOnlyMode,
    searchParams,
    smartTransferApplied,
    staffOptions,
    user?.id,
  ]);

  const canEditReviews = checkPermission('edit_reviews');
  const canApproveReviews = checkPermission('approve_reviews');
  const selectedStaff = staffOptions.find((s) => s.id === form.staffId) || null;
  const customerLocked = isReviewCustomerLocked(form);
  // The conversation's branch (source provenance), never the reviewed employee's home branch when
  // the conversation context is known (Smart transfer, or the branch the reviewer reviews for).
  const reviewSourceBranch = newReviewSourceBranch({
    conversationBranch: smartSnapshot?.smartIntelligence?.branchHint?.value || null,
    reviewerBranch: canViewAllBranches(user)
      ? null
      : canPickTargetBranch
        ? targetBranch
        : normalizeBranchName(user?.branch || ''),
    staffHomeBranch: selectedStaff?.branch || null,
  });
  // المراجع دايمًا هو صاحب الجلسة الحالية — مش أي قيمة جاية من الفورم أو مسودة
  // محفوظة، عشان نضمن إن كل تقييم يتسجل باسم اللي فعليًا بيعمله.
  const selectedReviewer = user
    ? {
        id: user.id,
        name: user.name,
        role: user.role,
        branch: user.branch || '',
        points: null,
        max_points: null,
      }
    : null;
  const responseMinutes = useMemo(
    () => minutesBetween(form.firstCustomerMessageAt, form.firstStaffReplyAt),
    [form.firstCustomerMessageAt, form.firstStaffReplyAt]
  );
  const followupDelayMinutes = useMemo(
    () => minutesBetween(form.followUpPromisedAt, form.followUpReturnedAt),
    [form.followUpPromisedAt, form.followUpReturnedAt]
  );
  const result = useMemo(() => {
    try {
      if (smartSnapshot?.smartIntelligence?.evaluationV2) {
        return evaluateSalesJourneyReviewV2(
          reviewState,
          severeErrors,
          smartSnapshot.smartIntelligence.evaluationV2,
          form.customerType
        );
      }
      return evaluateConversationReview(reviewState, severeErrors, form.customerType);
    } catch (err) {
      console.warn('[reviews] evaluateConversationReview failed', err);
      return {
        finalScore: 0,
        earnedPoints: 0,
        totalApplicablePoints: 0,
        totalApplicableItems: 0,
        totalNotApplicableItems: 0,
        baseDoctorImpact: 0,
        extraPenaltyPoints: 0,
        doctorPointsImpact: 0,
        appliedCustomerWeightMultiplier: 1,
        impactStatus: 'pending',
        impactLabel: '',
        impactReason: '',
        level: 'غير محدد',
        mainPositiveReason: '',
        mainNegativeReason: '',
        trainingRecommendation: '',
        hasSevereError: false,
        forgottenCustomer: false,
        missedSalesOpportunity: false,
        successfulCrossSell: false,
        handledAngryCustomerWell: false,
        excellentCase: false,
        repeatErrorType: null,
        reviewItems: [],
        extraPenalties: [],
      } as any;
    }
  }, [reviewState, severeErrors, form.customerType, smartSnapshot]);
  const salesJourneyResult =
    (result as any)?.scoringVersion === 'sales-journey-review-v2' ? (result as any) : null;
  const finalTraining = form.trainingRecommendationManual || result.trainingRecommendation;
  const conversationDate = form.conversationDate || isoInputNow();
  const reviewCycle = useMemo(
    () => getCycleForDate(new Date(conversationDate)),
    [conversationDate]
  );
  const monthCycle = useMemo(() => monthCycleFromDate(conversationDate), [conversationDate]);

  const historyStats = useMemo(() => {
    const byBranch = new Map<
      string,
      {
        branch: string;
        count: number;
        total: number;
        low: number;
        positive: number;
        negative: number;
      }
    >();
    for (const row of reviewHistory) {
      const branch = row.branch || 'غير محدد';
      const score = scoreOf(row);
      const impact = impactOf(row);
      const entry = byBranch.get(branch) || {
        branch,
        count: 0,
        total: 0,
        low: 0,
        positive: 0,
        negative: 0,
      };
      entry.count += 1;
      entry.total += score;
      if (score < 70) entry.low += 1;
      if (impact > 0) entry.positive += impact;
      if (impact < 0) entry.negative += Math.abs(impact);
      byBranch.set(branch, entry);
    }
    return Array.from(byBranch.values())
      .map((row) => ({ ...row, avg: row.count ? Math.round(row.total / row.count) : 0 }))
      .sort((a, b) => b.count - a.count);
  }, [reviewHistory]);

  const historyLoadSeq = useRef(0);
  const historyFiltersActive = Boolean(
    historyFilterStaffId || historyFilterCustomerDebounced.trim() || historyFilterDateFrom || historyFilterDateTo
  );
  const loadReviewHistory = useCallback(async () => {
    const requestId = ++historyLoadSeq.current;
    const cacheKey = `${REVIEW_HISTORY_CACHE_KEY}:${user?.id || 'anonymous'}`;
    let cachedRows: ConversationReviewHistoryRow[] = [];

    setHistoryLoading(true);
    setHistoryError(null);

    // الكاش بيغطي بس حالة "من غير فلاتر" — أي فلتر شغال بيروح مباشرة للسيرفر
    // عشان يجيب النتيجة المفلترة الصح، مش يفلتر نسخة قديمة محفوظة محليًا.
    if (!historyFiltersActive) {
      try {
        const cachedRaw = window.sessionStorage.getItem(cacheKey);
        if (cachedRaw) {
          const cached = JSON.parse(cachedRaw) as {
            savedAt?: number;
            rows?: ConversationReviewHistoryRow[];
          };
          const freshEnough = cached.savedAt && Date.now() - cached.savedAt < 10 * 60 * 1000;
          if (freshEnough && Array.isArray(cached.rows)) {
            cachedRows = cached.rows.filter((row) =>
              canUserSeeConversationReviewBranch(user, row.branch, reviewLead)
            );
            if (cachedRows.length) {
              setReviewHistory(cachedRows);
              setHistoryCachedAt(cached.savedAt || null);
            }
          }
        }
      } catch {
        // Cache is best-effort only; never block the live request.
      }
    }

    try {
      const queryHistory = () => {
        let q = supabase
          .from('conversation_sales_reviews')
          .select(REVIEW_HISTORY_SELECT)
          .eq('is_current', true)
          .order('created_at', { ascending: false });

        if (historyFilterStaffId) {
          // staff_id is the attribution; the legacy doctor_id mirror counts only when staff_id is empty.
          q = q.or(staffAttributionOrFilter(historyFilterStaffId));
        }
        const customerTerm = historyFilterCustomerDebounced.trim();
        if (customerTerm) {
          const escaped = customerTerm.replace(/[%,]/g, '');
          q = q.or(
            `customer_name.ilike.%${escaped}%,customer_phone.ilike.%${escaped}%,customer_code.ilike.%${escaped}%`
          );
        }
        if (historyFilterDateFrom) {
          q = q.gte('conversation_date', `${historyFilterDateFrom}T00:00:00`);
        }
        if (historyFilterDateTo) {
          q = q.lte('conversation_date', `${historyFilterDateTo}T23:59:59`);
        }

        return q.limit(historyFiltersActive ? 1000 : 3000);
      };

      let response = await queryHistory();
      if (response.error && /schema cache|retrying|PGRST002/i.test(response.error.message || '')) {
        await new Promise((resolve) => window.setTimeout(resolve, 450));
        response = await queryHistory();
      }
      if (response.error) throw response.error;
      if (requestId !== historyLoadSeq.current) return;

      const sourceRows = (response.data || []) as ConversationReviewHistoryRow[];
      const rows = sourceRows.filter((row) => canUserSeeConversationReviewBranch(user, row.branch, reviewLead));
      setReviewHistory(rows);
      setHistoryCachedAt(null);

      if (!historyFiltersActive) {
        try {
          window.sessionStorage.setItem(
            cacheKey,
            JSON.stringify({ savedAt: Date.now(), rows: sourceRows })
          );
        } catch {
          // Storage quota/privacy mode must not break history rendering.
        }
      }

      // Re-select by stable review id only — never on the edit route, where a refetch must not
      // replace the open editor with a details modal.
      // A row the current-only list does not contain (e.g. a superseded version opened by its id)
      // stays as loaded by the deep link instead of being cleared and re-fetched.
      const reselection = reselectReviewById(rows, parseReviewsRoute(window.location.search));
      if (reselection.apply && reselection.row) {
        setSelectedReview(reselection.row);
        setSelectedReviewId(reselection.row?.id ?? null);
      }
    } catch (error) {
      if (requestId !== historyLoadSeq.current) return;
      setHistoryError((error as Error).message);
      if (!cachedRows.length) {
        setReviewHistory([]);
        setHistoryCachedAt(null);
      }
    } finally {
      if (requestId === historyLoadSeq.current) setHistoryLoading(false);
    }
  }, [
    user,
    historyFiltersActive,
    historyFilterStaffId,
    historyFilterCustomerDebounced,
    historyFilterDateFrom,
    historyFilterDateTo,
  ]);

  useEffect(() => {
    if (historyVisible) void loadReviewHistory();
  }, [historyVisible, loadReviewHistory]);

  useEffect(() => {
    const id = selectedReviewId;
    if (!id || !selectedReview || selectedReview.id !== id) return;
    if (selectedReview.raw_scores != null || selectedReview.review_items != null) return;

    let cancelled = false;
    supabase
      .from('conversation_sales_reviews')
      .select('*')
      .eq('id', id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelled || error || !data) return;
        setSelectedReview(data as ConversationReviewHistoryRow);
      })
      .catch(() => {
        // The lightweight row still keeps the history usable if detail hydration fails.
      });

    return () => {
      cancelled = true;
    };
  }, [selectedReviewId, selectedReview]);

  useEffect(() => {
    if (draftRestored) return;
    try {
      const raw = window.localStorage.getItem(REVIEW_DRAFT_KEY);
      if (!raw) {
        setDraftRestored(true);
        return;
      }
      const draft = JSON.parse(raw) as Partial<ReviewDraftPayload>;
      if (draft.form)
        setForm((current) => ({
          ...current,
          ...draft.form,
          // الحساب اللي بيسجل التقييم لازم يبقى هو نفسه صاحب الجلسة الحالية
          // دايمًا — مستقل تمامًا عن أي مسودة محفوظة قبل كده على نفس الجهاز
          // (ممكن يكون جهاز مشترك بين أكتر من موظف)، عشان محدش يظهر تقييم
          // متسجل باسم حد تاني غير اللي فاتح الحساب فعليًا وقت الحفظ.
          reviewerId: user?.id || '',
        }));
      if (draft.reviewState) setReviewState(draft.reviewState);
      if (draft.severeErrors) setSevereErrors(draft.severeErrors);
      if (typeof draft.custSearch === 'string') setCustSearch(draft.custSearch);
      if (draft.savedAt) setDraftSavedAt(draft.savedAt);
    } catch {
      // تجاهل أي مسودة تالفة
    } finally {
      setDraftRestored(true);
    }
  }, [draftRestored, user?.id]);

  const newReviewDirty = useMemo(
    () => isReviewDraftDirty({ form, reviewState, severeErrors, custSearch }, reviewBaseline),
    [custSearch, form, reviewBaseline, reviewState, severeErrors]
  );

  useEffect(() => {
    if (!draftRestored) return;
    // Autosave only real (meaningful) modifications; an untouched form never creates a draft and a
    // form edited back to its baseline removes the stored one.
    const timer = window.setTimeout(() => {
      autosaveTimerRef.current = null;
      try {
        const savedAt = new Date().toISOString();
        const outcome = persistReviewDraft(
          window.localStorage,
          REVIEW_DRAFT_KEY,
          { form, reviewState, severeErrors, custSearch } satisfies Omit<ReviewDraftPayload, 'savedAt'>,
          newReviewDirty,
          savedAt
        );
        setDraftSavedAt(outcome === 'saved' ? savedAt : null);
      } catch {
        // storage unavailable — the in-memory review is unaffected
      }
    }, 350);
    autosaveTimerRef.current = timer;
    return () => window.clearTimeout(timer);
  }, [custSearch, draftRestored, form, newReviewDirty, reviewState, severeErrors]);

  const setCriterionApplies = (key: ReviewCriterionKey, applies: boolean) => {
    setReviewState((current) => ({ ...current, [key]: { ...current[key], applies } }));
  };

  const setCriterionChoice = (key: ReviewCriterionKey, choice: string) => {
    setReviewState((current) => ({ ...current, [key]: { ...current[key], choice } }));
  };

  const setCriterionNotes = (key: ReviewCriterionKey, notes: string) => {
    setReviewState((current) => ({ ...current, [key]: { ...current[key], notes } }));
  };

  const setSevere = (key: SevereErrorKey, active: boolean) => {
    setSevereErrors((current) => ({ ...current, [key]: active }));
  };

  const showCriterionEvidence = (messageIds: string[]) => {
    setFocusedEvidenceIds(messageIds);
    const firstId = messageIds[0];
    if (!firstId) return;
    window.setTimeout(() => {
      document.getElementById(`smart-msg-${firstId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 0);
  };

  const applyTiming = () => {
    const firstChoice = responseChoice(responseMinutes);
    const waitChoice = followupChoice(followupDelayMinutes, form.followUpPromised);
    const followupPending = form.followUpPromised && followupDelayMinutes == null;
    setReviewState((current) => ({
      ...current,
      first_response_speed: firstChoice
        ? {
            ...current.first_response_speed,
            applies: true,
            choice: firstChoice,
            notes: `مدة أول رد: ${responseMinutes} دقيقة`,
          }
        : current.first_response_speed,
      followup_after_wait: waitChoice
        ? {
            ...current.followup_after_wait,
            applies: true,
            choice: waitChoice,
            notes: `مدة الرجوع بعد الوعد: ${followupDelayMinutes} دقيقة`,
          }
        : followupPending
          ? current.followup_after_wait
          : { ...current.followup_after_wait, applies: false },
    }));
    if (followupPending) {
      toast.message(
        'وعد المتابعة بدون وقت رجوع = قيد الانتظار (pending)، لا يُحسب "لم يرجع نهائيًا" تلقائيًا. اختره يدويًا فقط بعد التأكد من انتهاء المهلة.'
      );
    } else {
      toast.success('تم تطبيق توقيت الرد والمتابعة على بنود التقييم');
    }
  };

  const [custSearched, setCustSearched] = useState(false);
  const loadCustomersHits = async () => {
    const q = custSearch.trim();
    if (q.length < 2) {
      setCustHits([]);
      setCustSearched(false);
      toast.error('اكتب حرفين على الأقل للبحث');
      return;
    }
    try {
      const res = await getCustomers({ search: q, limit: 15, offset: 0 });
      setCustHits(res.customers);
      setCustSearched(true);
    } catch (error) {
      setCustHits([]);
      setCustSearched(true);
      toast.error(error instanceof Error ? `تعذر البحث: ${error.message}` : 'تعذر البحث عن العميل');
    }
  };

  const countPreviousReviewErrors = async () => {
    if (!selectedStaff || !result.repeatErrorType) return 0;
    try {
      const { data, error } = await supabase
        .from(TABLES.employeeTransactions)
        .select('id,description,month_cycle')
        .eq('staff_id', selectedStaff.id)
        .eq('month_cycle', monthCycle)
        .ilike('description', `%review_error:${result.repeatErrorType}%`);
      if (!error) return data?.length || 0;
    } catch {
      // fallback below
    }

    const { data } = await supabase
      .from(TABLES.employeeTransactions)
      .select('id,description,created_at')
      .eq('staff_id', selectedStaff.id)
      .gte('created_at', `${reviewCycle.start.toISOString().slice(0, 10)}T00:00:00`)
      .lte('created_at', `${reviewCycle.end.toISOString().slice(0, 10)}T23:59:59`)
      .ilike('description', `%review_error:${result.repeatErrorType}%`);
    return data?.length || 0;
  };

  const save = async (): Promise<boolean> => {
    if (!selectedStaff) {
      toast.error('اختر الدكتور أو الموظف الذي يتم تقييمه');
      return false;
    }
    if (!selectedReviewer) {
      toast.error('اختر من يقوم بالتقييم');
      return false;
    }
    if (result.totalApplicableItems === 0 || result.totalApplicablePoints === 0) {
      toast.error('فعّل بند واحد على الأقل قبل حفظ التقييم');
      return false;
    }
    if (form.convertedToSale === '') {
      toast.error('حدد هل المحادثة دي اتحولت لعملية بيع ولا لأ');
      return false;
    }
    if (form.convertedToSale === 'yes' && !form.invoiceNo.trim()) {
      toast.error('اكتب رقم الفاتورة عشان اتحولت لعملية بيع');
      return false;
    }

    if (saveInFlightRef.current) {
      toast.info('جاري حفظ التقييم بالفعل...');
      return false;
    }
    saveInFlightRef.current = true;
    setSaving(true);
    try {
      const previousCount = await countPreviousReviewErrors();
      // سقف موحّد مع conversationReviews.ts: أقصى خصم لأي محادثة واحدة -20 نقطة،
      // حتى بعد تطبيق مضاعف التكرار (كان فيه سقف منفصل -30 هنا يتعارض مع
      // MAX_CONVERSATION_PENALTY في المكتبة — دلوقتي مصدر واحد للحقيقة).
      const MAX_REPEAT_MULTIPLIER = 2;
      const rawMultiplier =
        result.doctorPointsImpact < 0 && result.repeatErrorType ? previousCount + 1 : 1;
      const multiplier = Math.min(rawMultiplier, MAX_REPEAT_MULTIPLIER);
      const repeatedDoctorImpact =
        result.doctorPointsImpact < 0
          ? -Math.min(
              Math.abs(result.doctorPointsImpact) * multiplier,
              Math.abs(MAX_CONVERSATION_PENALTY)
            )
          : result.doctorPointsImpact;
      setRepeatInfo({ count: previousCount, multiplier });

      const selectedChoices = reviewState;

      // audit فقط: كام بند من البنود اللي عملها الـWatcher prefill تلقائي (confident) غيّره
      // المراجع فعليًا قبل الحفظ، وإيه القرار النهائي — مفيش أثر على النقاط أو الحفظ نفسه.
      const prefillBaseline = smartPrefillBaselineRef.current;
      const humanModifiedCriteriaCount = Object.keys(prefillBaseline).reduce((count, key) => {
        const criterionKey = key as ReviewCriterionKey;
        const original = prefillBaseline[criterionKey];
        const current = selectedChoices[criterionKey];
        if (!current || original === undefined) return count;
        return current.choice !== original ? count + 1 : count;
      }, 0);
      const finalHumanDecision: NonNullable<ConversationReviewSnapshot['humanDecision']> | null =
        smartSnapshot?.officialReviewDraft
          ? humanDecision ?? (humanModifiedCriteriaCount > 0 ? 'edited_then_approved' : 'approved_as_is')
          : null;
      const smartSnapshotForSave: ConversationReviewSnapshot | null = smartSnapshot
        ? {
            ...smartSnapshot,
            humanDecision: finalHumanDecision,
            humanModifiedCriteriaCount: smartSnapshot.officialReviewDraft ? humanModifiedCriteriaCount : null,
          }
        : null;

      const payload = {
        reviewer_id: asUuid(selectedReviewer.id || user?.id),
        reviewer_name: selectedReviewer.name || user?.name || null,
        reviewer_role: selectedReviewer.role || user?.role || null,
        staff_id: asUuid(selectedStaff.id),
        doctor_id: asUuid(selectedStaff.id),
        staff_name: selectedStaff.name,
        staff_role: selectedStaff.role,
        branch: reviewSourceBranch || null,
        // branch_id names the same (source) branch; the staff's home branch id only when it is that branch.
        branch_id:
          normalizeBranchName(selectedStaff.branch || '') === normalizeBranchName(reviewSourceBranch)
            ? (asUuid(selectedStaff.branch_id) ?? null)
            : null,
        ...reviewCustomerPayload(form),
        evaluation_kind: form.evaluationKind,
        conversation_type: form.evaluationKind,
        conversation_date: new Date(conversationDate).toISOString(),
        invoice_number: form.convertedToSale === 'yes' ? form.invoiceNo || null : null,
        converted_to_sale: form.convertedToSale === 'yes',
        invoice_time: form.conversationDate ? new Date(form.conversationDate).toISOString() : null,
        evaluation_reason: form.evaluationReason,
        base_score: 100,
        positive_points: result.earnedPoints,
        negative_points: Math.max(0, result.totalApplicablePoints - result.earnedPoints),
        severe_error_points: Math.abs(result.extraPenaltyPoints),
        total_score: result.finalScore,
        final_score: result.finalScore,
        level: result.level,
        conversation_level: result.level,
        point_impact: repeatedDoctorImpact,
        base_points_impact: result.baseDoctorImpact,
        extra_penalty_points: result.extraPenaltyPoints,
        doctor_points_impact: repeatedDoctorImpact,
        impact_status: result.impactStatus,
        total_applicable_items: result.totalApplicableItems,
        total_not_applicable_items: result.totalNotApplicableItems,
        total_applicable_points: result.totalApplicablePoints,
        earned_points: result.earnedPoints,
        main_positive_reason: result.mainPositiveReason,
        main_negative_reason: result.mainNegativeReason,
        top_positive_reason: result.mainPositiveReason,
        top_deduction_reason: result.mainNegativeReason,
        forgotten_customer: result.forgottenCustomer,
        missed_sales_opportunity: result.missedSalesOpportunity,
        missed_sale_opportunity: result.missedSalesOpportunity,
        successful_cross_sell: result.successfulCrossSell,
        handled_angry_customer_well: result.handledAngryCustomerWell,
        excellent_case: result.excellentCase,
        has_critical_error: result.hasSevereError,
        repeated_error_type: result.repeatErrorType,
        repeat_count: previousCount,
        repeat_multiplier: multiplier,
        month_cycle: monthCycle,
        raw_scores: {
          criteria: selectedChoices,
          severe_errors: severeErrors,
          result: { ...result, doctorPointsImpact: repeatedDoctorImpact },
          conversation_snapshot: smartSnapshotForSave,
          smart_review_source: smartSnapshot
            ? {
                source: smartSnapshot.source,
                source_file_name: smartSnapshot.sourceFileName,
                session_id: smartSnapshot.sessionId,
                decision: smartSnapshot.decision,
                transferred_at: new Date().toISOString(),
                human_confirmed: true,
              }
            : null,
        },
        review_items: result.reviewItems,
        first_customer_message_at: form.firstCustomerMessageAt
          ? new Date(form.firstCustomerMessageAt).toISOString()
          : null,
        first_staff_reply_at: form.firstStaffReplyAt
          ? new Date(form.firstStaffReplyAt).toISOString()
          : null,
        first_response_minutes: responseMinutes,
        response_speed_score: getScore('first_response_speed', selectedChoices),
        greeting_score: getScore('greeting', selectedChoices),
        greeting_message_used: selectedChoices.greeting.applies
          ? choiceLabel('greeting', selectedChoices.greeting.choice)
          : null,
        doctor_name_used_in_greeting:
          selectedChoices.greeting.applies &&
          ['official_full', 'close_with_name'].includes(selectedChoices.greeting.choice),
        doctor_name_used:
          selectedChoices.doctor_name.applies && selectedChoices.doctor_name.choice !== 'none',
        doctor_name_score: getScore('doctor_name', selectedChoices),
        customer_name_used:
          selectedChoices.customer_name.applies && selectedChoices.customer_name.choice === 'used',
        customer_name_score: getScore('customer_name', selectedChoices),
        tone_language_score: getScore('tone', selectedChoices),
        bad_tone_flag:
          selectedChoices.tone.applies &&
          ['dry', 'bad', 'very_bad', 'insult'].includes(selectedChoices.tone.choice),
        understanding_score: getScore('understanding', selectedChoices),
        follow_up_promised: form.followUpPromised || selectedChoices.followup_after_wait.applies,
        follow_up_delay_minutes: followupDelayMinutes,
        follow_up_score: getScore('followup_after_wait', selectedChoices),
        consultation_quality_score: getScore('consultation_quality', selectedChoices),
        dosage_explanation_score: getScore('dosage_explanation', selectedChoices),
        alternative_handling_score: getScore('unavailable_items', selectedChoices),
        sales_quality_score: getScore('sales_closing', selectedChoices),
        upsell_cross_sell_score: getScore('cross_sell_upsell', selectedChoices),
        complaint_handling_score: getScore('angry_customer', selectedChoices),
        order_confirmation_score: getScore('order_confirmation', selectedChoices),
        closing_message_score: getScore('closing_message', selectedChoices),
        has_complaint: Boolean(selectedChoices.angry_customer.applies || severeErrors.insult),
        has_medical_error: Boolean(
          severeErrors.medical_error ||
          result.reviewItems.some((item) => item.errorType === 'medical_error')
        ),
        has_invoice_error: Boolean(severeErrors.invoice_error),
        has_delivery_issue: Boolean(severeErrors.delivery_error),
        reviewer_notes: form.reviewerNotes || form.notes,
        training_recommendation: finalTraining,
      };

      const ins = await insertSafe('conversation_sales_reviews', payload);
      const reviewRowId = ins.id;
      const reusedExistingReview = Boolean(ins.reusedExisting);
      if (reusedExistingReview) {
        console.info('[reviews] recovered existing review after duplicate/retry', reviewRowId);
      }
      if (ins.removedColumns.length) {
        toast.warning(
          `تم حفظ التقييم، لكن قاعدة البيانات ينقصها أعمدة اختيارية: ${ins.removedColumns.slice(0, 4).join(', ')}`
        );
      }

      if (repeatedDoctorImpact !== 0) {
        const staffSessionToken = getStaffSessionToken();
        let pointsError: string | null = null;

        if (!staffSessionToken || !reviewRowId) {
          pointsError = !staffSessionToken
            ? 'جلسة الموظف غير متاحة أو انتهت. سجّل الدخول مرة أخرى ثم أعد محاولة ربط النقاط.'
            : 'تعذر تحديد التقييم المحفوظ لربط النقاط.';
        } else {
          const { error: pointsCommandError } = await supabase.rpc(
            'record_conversation_review_points_v1',
            {
              p_session_token: staffSessionToken,
              p_review_id: reviewRowId,
            }
          );
          if (pointsCommandError) pointsError = pointsCommandError.message;
        }

        if (pointsError) {
          // التقييم محفوظ بالفعل. أمر النقاط الجديد مربوط بنفس review_id ومقاوم للتكرار،
          // لذلك لا ننشئ حركة بديلة ولا نطلب من المستخدم إعادة الحفظ بشكل أعمى.
          toast.error(`تم حفظ التقييم، لكن ربط النقاط ما زال معلّقًا: ${pointsError}`);
          return false;
        }
      }

      // نمط متكرر: لو نفس نوع الخطأ اتكرر لنفس الدكتور في نفس الدورة (مش أول مرة)،
      // بدل ما يفضل التكرار مجرد مضاعف نقاط صامت، نسجّل ملاحظة تدريب واضحة تظهر
      // للدكتور وتُبنى تلقائيًا عشان محدش يحتاج يتابع الأنماط يدويًا كل شهر.
      if (previousCount >= 1 && result.repeatErrorType) {
        try {
          // One coaching note per review (PK derived from the review id): a retried or concurrent
          // save of the same review hits the primary key instead of adding a second note.
          const coachingNoteId = reviewRowId
            ? await deterministicActionUuid('staff_coaching_notes', 'conversation_review_repeat', reviewRowId)
            : undefined;
          const coachingInsert = await supabase.from('staff_coaching_notes').insert({
            ...(coachingNoteId ? { id: coachingNoteId } : {}),
            from_staff_id: asUuid(selectedReviewer.id || user?.id) || null,
            from_staff_name: selectedReviewer.name || user?.name || 'النظام',
            from_role: selectedReviewer.role || user?.role || 'system',
            to_staff_id: asUuid(selectedStaff.id),
            to_staff_name: selectedStaff.name,
            to_role: selectedStaff.role,
            branch: selectedStaff.branch,
            category: 'تكرار خطأ في تقييم محادثة',
            tone: 'تنبيه',
            note: `تكرار المرة ${previousCount + 1} لنفس نوع الخطأ (${trainingByErrorType(result.repeatErrorType) || result.repeatErrorType}) خلال دورة ${reviewCycle.shortLabel}. تم مضاعفة الخصم x${multiplier}.`,
            linked_table: 'conversation_sales_reviews',
            linked_record_id: reviewRowId || null,
          });
          if (coachingInsert.error && coachingInsert.error.code !== '23505') throw coachingInsert.error;
        } catch (coachingError) {
          // ملاحظة التدريب تحسين إضافي — فشلها ميوقفش حفظ التقييم نفسه
          console.warn('[reviews] auto coaching note failed', coachingError);
        }
      }


      const currentUserProfile = getCurrentUserProfile();

      // الحفظ الأساسي + أثر النقاط خلصوا هنا. باقي الأعمال تحسينات لاحقة لا ينبغي
      // أن تجمّد زر الحفظ أو تعطل الموظف عن بدء تقييم جديد.
      const postSaveTasks: Promise<unknown>[] = [];
      postSaveTasks.push(
        logActivity(
          currentUserProfile.id,
          currentUserProfile.name,
          'تقييم محادثة',
          'تقييم المحادثات',
          `درجة ${result.finalScore}/100 - ${selectedStaff.name}`,
          reviewSourceBranch || '',
          {
            user_role: currentUserProfile.role,
            target_type: 'conversation_review',
            target_id: reviewRowId || '',
          }
        )
      );
      postSaveTasks.push(
        notifyEmployee({
          title: result.finalScore < 70 ? 'تقييم محادثة يحتاج مراجعة' : 'تم حفظ تقييم محادثة',
          message:
            result.finalScore < 70
              ? `درجتك ${result.finalScore}/100. يرجى مراجعة التقييم لتجنب تكرار الخطأ.`
              : `تقييم المحادثة ${result.finalScore}/100. ${result.finalScore >= 90 ? 'أداء ممتاز.' : 'راجع الملاحظات للتحسين.'}`,
          type: 'conversation_review',
          priority: result.finalScore < 70 ? 'high' : 'normal',
          recipient_staff_id: selectedStaff.id,
          branch: selectedStaff.branch,
          target_type: 'conversation_review',
          target_id: reviewRowId || '',
          target_route: reviewRowId
            ? `/doctor-dashboard?tab=reviews&reviewId=${reviewRowId}`
            : '/doctor-dashboard?tab=reviews',
          requires_action: result.finalScore < 70,
          created_by: currentUserProfile.id,
          created_by_name: currentUserProfile.name,
          metadata: {
            staff_name: selectedStaff.name,
            score: result.finalScore,
            points_impact: repeatedDoctorImpact,
            positive_note: result.mainPositiveReason,
            improvement_note: result.mainNegativeReason,
          },
        })
      );

      if (result.finalScore < 70 && (form.customerName || form.customerPhone || form.customerCode)) {
        postSaveTasks.push(
          insertSafe('followups', {
            customer_id: form.customerId || null,
            customer_name: form.customerName || 'عميل يحتاج متابعة جودة',
            customer_phone: form.customerPhone || null,
            customer_code: form.customerCode || null,
            branch: reviewSourceBranch || null,
            followup_status: 'pending',
            status: 'pending',
            priority: result.hasSevereError ? 'عاجل' : 'مهم',
            followup_reason: 'تقييم محادثة سلبي يحتاج متابعة',
            followup_summary: `تقييم محادثة ${result.finalScore}/100 بواسطة ${currentUserProfile.name}. ${result.mainNegativeReason || finalTraining}`,
            assigned_staff_id: selectedStaff.id,
            responsible_name: selectedStaff.name,
            source: 'conversation_review',
            source_record_id: reviewRowId || null,
            created_by: currentUserProfile.id,
            created_by_name: currentUserProfile.name,
            created_at: new Date().toISOString(),
          })
        );
      }

      invalidateReviewHistoryCache(user?.id);
      if (historyVisible) postSaveTasks.push(loadReviewHistory());

      void Promise.allSettled(postSaveTasks).then((results) => {
        const failed = results.filter((item) => item.status === 'rejected');
        if (failed.length) console.warn('[reviews] non-critical post-save tasks failed', failed);
      });

      try {
        window.localStorage.removeItem(REVIEW_DRAFT_KEY);
        setDraftSavedAt(null);
      } catch {}
      // The saved review is the new clean baseline: leaving the page no longer prompts.
      setReviewBaseline(reviewMeaningfulFingerprint({ form, reviewState, severeErrors, custSearch }));

      toast.success(
        reusedExistingReview
          ? 'التقييم كان محفوظًا بالفعل وتم استكمال الربط بدون تكرار'
          : 'تم حفظ تقييم المحادثة وتأثير النقاط بنجاح'
      );
      return true;
    } catch (error) {
      toast.error(`تعذر الحفظ الكامل: ${(error as Error).message}`);
      return false;
    } finally {
      saveInFlightRef.current = false;
      setSaving(false);
    }
  };

  const startNewReview = () => {
    const fresh = buildEmptyReviewEditableState(user?.id || '');
    setForm(fresh.form);
    setReviewState(fresh.reviewState);
    setSevereErrors(fresh.severeErrors);
    setCustSearch('');
    setReviewBaseline(reviewMeaningfulFingerprint(fresh));
    setCustHits([]);
    setCustSearched(false);
    setRepeatInfo(null);
    setDraftSavedAt(null);
    setHumanDecision(null);
    setFocusedEvidenceIds([]);
    smartPrefillBaselineRef.current = {};
    window.localStorage.removeItem(REVIEW_DRAFT_KEY);
    toast.success('تم فتح تقييم جديد');
  };

  const openEdit = async (row: ConversationReviewHistoryRow) => {
    const openSeq = ++openEditSeqRef.current;
    let fullRow = row;
    if (row.id && row.raw_scores == null && row.review_items == null) {
      const { data, error } = await supabase
        .from('conversation_sales_reviews')
        .select('*')
        .eq('id', row.id)
        .maybeSingle();
      if (!error && data) fullRow = data as ConversationReviewHistoryRow;
    }
    // Another review was opened (or the route changed) while this one was loading.
    if (openSeq !== openEditSeqRef.current) return;

    const nextReviewState = reviewStateFromRow(fullRow);
    const nextSevereErrors = severeErrorsFromRow(fullRow);
    const nextForm = {
      reviewer_id: fullRow.reviewer_id || '',
      reviewer_name: fullRow.reviewer_name || '',
      reviewer_role: fullRow.reviewer_role || '',
      staff_id: fullRow.staff_id || fullRow.doctor_id || '',
      staff_name: fullRow.staff_name || fullRow.doctor_name || '',
      staff_role: fullRow.staff_role || '',
      branch: fullRow.branch || '',
      customer_name: fullRow.customer_name || '',
      customer_code: fullRow.customer_code || '',
      customer_phone: fullRow.customer_phone || '',
      evaluation_kind: fullRow.evaluation_kind || fullRow.conversation_type || 'واتساب',
      evaluation_reason: fullRow.evaluation_reason || 'مراجعة عشوائية',
      conversation_date: fullRow.conversation_date
        ? new Date(fullRow.conversation_date).toISOString().slice(0, 16)
        : '',
      invoice_number: fullRow.invoice_number || '',
      reviewer_notes: fullRow.reviewer_notes || '',
      training_recommendation: fullRow.training_recommendation || '',
      manager_note: fullRow.manager_review_notes || '',
    };
    correctionAttemptRef.current = null;
    correctedReviewIdRef.current = null;
    setEditingReview(fullRow);
    setEditReviewState(nextReviewState);
    setEditSevereErrors(nextSevereErrors);
    setEditForm(nextForm);
    setEditBaseline(
      reviewEditFingerprint({
        form: nextForm,
        reviewState: nextReviewState,
        severeErrors: nextSevereErrors,
      })
    );
  };

  // Edit route: open the editor for exactly the review named by the URL. Keyed on the id string
  // only — editing, saving or refetching never re-runs it, so the editor state is never reset.
  const openEditRef = useRef(openEdit);
  openEditRef.current = openEdit;
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  const editRouteOpenedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!editRouteId || editRouteOpenedRef.current === editRouteId) return;
    editRouteOpenedRef.current = editRouteId;
    let cancelled = false;
    supabase
      .from('conversation_sales_reviews')
      .select('*')
      .eq('id', editRouteId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error || !data) {
          toast.error('تعذر تحميل التقييم المطلوب للتعديل.');
          return;
        }
        // A superseded version is frozen lineage: show it read-only instead of editing it.
        if ((data as ConversationReviewHistoryRow).is_current === false) {
          toast.error('هذه نسخة سابقة من التقييم تم استبدالها، ولا يمكن تعديلها.');
          navigateRef.current(reviewDetailsPath(editRouteId), { replace: true });
          return;
        }
        void openEditRef.current(data as ConversationReviewHistoryRow);
      })
      .catch(() => {
        if (!cancelled) toast.error('تعذر تحميل التقييم المطلوب للتعديل.');
      });
    return () => {
      cancelled = true;
      // An interrupted load (e.g. StrictMode re-run) must be allowed to load again.
      if (editRouteOpenedRef.current === editRouteId) editRouteOpenedRef.current = null;
    };
  }, [editRouteId]);

  const editDirty = useMemo(
    () =>
      Boolean(editingReview) &&
      isReviewEditDirty(
        { form: editForm, reviewState: editReviewState, severeErrors: editSevereErrors },
        editBaseline
      ),
    [editBaseline, editForm, editReviewState, editSevereErrors, editingReview]
  );

  const { requestNavigation } = useNavigationGuard();

  // Where closing the editor goes. Resolved lazily (at the moment the navigation completes) so that
  // after "حفظ ثم الانتقال" a succeeded versioned correction lands on the NEW current version; on
  // the edit route it is never the Reviews root. null = editor opened off-route, just close it.
  const editorCloseTarget = useCallback(
    () => reviewEditorCloseTarget({ correctedReviewId: correctedReviewIdRef.current, editRouteId }),
    [editRouteId]
  );

  // Drops the edit state only — no review, points or ledger write ever happens here.
  const discardEditor = useCallback(() => {
    setEditingReview(null);
    setEditBaseline(null);
    correctionAttemptRef.current = null;
    correctedReviewIdRef.current = null;
  }, []);

  // Unguarded close: only after the decision is made (clean editor, or a save that succeeded).
  const finishEditorClose = useCallback(() => {
    const target = editorCloseTarget();
    discardEditor();
    if (target) navigate(target, { replace: true });
  }, [discardEditor, editorCloseTarget, navigate]);

  // Every editor-close action (X / Escape / backdrop). A clean editor closes straight to the same
  // review's details; a dirty one goes through the SAME navigation guard as the sidebar, and nothing
  // is cleared before the user decides (cancel keeps the editor and draft exactly as-is).
  const closeEditor = useCallback(() => {
    if (!editDirty) {
      finishEditorClose();
      return;
    }
    requestNavigation(editorCloseTarget, { replace: true });
  }, [editDirty, editorCloseTarget, finishEditorClose, requestNavigation]);

  const editIsVersioned = isVersionedConversationReview(editingReview);

  const saveEdit = async (): Promise<boolean> => {
    if (!editingReview?.id) return false;
    if (!canEditReviews) {
      toast.error('لا توجد صلاحية لتعديل التقييم');
      return false;
    }
    if (!editForm.manager_note.trim()) {
      toast.error('اكتب سبب تعديل المدير العام لحفظ سجل مراجعة واضح');
      return false;
    }
    // A second click while the first save runs is ignored (the DB boundaries below also converge).
    if (editSaveInFlightRef.current) return false;
    editSaveInFlightRef.current = true;

    setSaving(true);
    try {
      const recalculated = evaluateConversationReview(editReviewState, editSevereErrors, '');
      if (!recalculated.totalApplicableItems || !recalculated.totalApplicablePoints) {
        toast.error('لازم يكون فيه بند واحد على الأقل منطبق قبل حفظ التعديل');
        return false;
      }

      const repeatMultiplier = Math.max(1, Number(editingReview.repeat_multiplier || 1) || 1);
      const impact =
        recalculated.doctorPointsImpact < 0
          ? -Math.min(
              Math.abs(recalculated.doctorPointsImpact) * repeatMultiplier,
              Math.abs(MAX_CONVERSATION_PENALTY)
            )
          : recalculated.doctorPointsImpact;
      const oldScore = scoreOf(editingReview);
      const oldImpact = impactOf(editingReview);
      const selectedReviewerEdit = mergeStaffChoices(staff).find(
        (item) => item.id === editForm.reviewer_id
      );
      const conversationDate = editForm.conversation_date
        ? new Date(editForm.conversation_date)
        : new Date(editingReview.conversation_date || editingReview.created_at || Date.now());
      const cycleLabel = monthCycleFromDate(conversationDate);
      const derivedFlags = deriveConversationReviewEvaluationFlags(
        editReviewState,
        editSevereErrors,
        recalculated.reviewItems
      );
      // A human review keeps a follow-up promise recorded outside the criteria; a versioned correction
      // derives every flag strictly from its own evaluation (the command re-checks it).
      const evaluationFlags = editIsVersioned
        ? derivedFlags
        : {
            ...derivedFlags,
            follow_up_promised:
              derivedFlags.follow_up_promised ||
              Boolean((editingReview as { follow_up_promised?: boolean }).follow_up_promised),
          };

      const payload = {
        reviewer_id: asUuid(editForm.reviewer_id),
        reviewer_name: editForm.reviewer_name.trim() || null,
        reviewer_role: editForm.reviewer_role.trim() || null,
        // Staff / customer identity columns come only from legacyEditIdentityPatch() below; the
        // source branch is never written by an edit.
        evaluation_kind: editForm.evaluation_kind,
        conversation_type: editForm.evaluation_kind,
        evaluation_reason: editForm.evaluation_reason,
        conversation_date: conversationDate.toISOString(),
        invoice_number: editForm.invoice_number.trim() || null,
        total_score: recalculated.finalScore,
        final_score: recalculated.finalScore,
        level: recalculated.level,
        conversation_level: recalculated.level,
        point_impact: impact,
        doctor_points_impact: impact,
        base_points_impact: recalculated.baseDoctorImpact,
        extra_penalty_points: recalculated.extraPenaltyPoints,
        impact_status: recalculated.impactStatus,
        total_applicable_items: recalculated.totalApplicableItems,
        total_not_applicable_items: recalculated.totalNotApplicableItems,
        total_applicable_points: recalculated.totalApplicablePoints,
        earned_points: recalculated.earnedPoints,
        positive_points: recalculated.earnedPoints,
        negative_points: Math.max(0, recalculated.totalApplicablePoints - recalculated.earnedPoints),
        severe_error_points: Math.abs(recalculated.extraPenaltyPoints),
        main_positive_reason: recalculated.mainPositiveReason,
        main_negative_reason: recalculated.mainNegativeReason,
        top_positive_reason: recalculated.mainPositiveReason,
        top_deduction_reason: recalculated.mainNegativeReason,
        forgotten_customer: recalculated.forgottenCustomer,
        missed_sales_opportunity: recalculated.missedSalesOpportunity,
        missed_sale_opportunity: recalculated.missedSalesOpportunity,
        successful_cross_sell: recalculated.successfulCrossSell,
        handled_angry_customer_well: recalculated.handledAngryCustomerWell,
        excellent_case: recalculated.excellentCase,
        has_critical_error: recalculated.hasSevereError,
        repeated_error_type: recalculated.repeatErrorType,
        month_cycle: cycleLabel,
        raw_scores: {
          criteria: editReviewState,
          severe_errors: editSevereErrors,
          result: { ...recalculated, doctorPointsImpact: impact },
          manager_edit: {
            edited_by: user?.name || 'مدير عام',
            edited_at: new Date().toISOString(),
            reason: editForm.manager_note.trim(),
            previous_score: oldScore,
            previous_points_impact: oldImpact,
          },
        },
        review_items: recalculated.reviewItems,
        response_speed_score: getScore('first_response_speed', editReviewState),
        greeting_score: getScore('greeting', editReviewState),
        greeting_message_used: editReviewState.greeting.applies
          ? choiceLabel('greeting', editReviewState.greeting.choice)
          : null,
        doctor_name_used_in_greeting:
          editReviewState.greeting.applies &&
          ['official_full', 'close_with_name'].includes(editReviewState.greeting.choice),
        doctor_name_used:
          editReviewState.doctor_name.applies && editReviewState.doctor_name.choice !== 'none',
        doctor_name_score: getScore('doctor_name', editReviewState),
        customer_name_used:
          editReviewState.customer_name.applies && editReviewState.customer_name.choice === 'used',
        customer_name_score: getScore('customer_name', editReviewState),
        tone_language_score: getScore('tone', editReviewState),
        // every derived flag comes from the same recalculation as raw_scores/score/points
        ...evaluationFlags,
        understanding_score: getScore('understanding', editReviewState),
        follow_up_score: getScore('followup_after_wait', editReviewState),
        consultation_quality_score: getScore('consultation_quality', editReviewState),
        dosage_explanation_score: getScore('dosage_explanation', editReviewState),
        alternative_handling_score: getScore('unavailable_items', editReviewState),
        sales_quality_score: getScore('sales_closing', editReviewState),
        upsell_cross_sell_score: getScore('cross_sell_upsell', editReviewState),
        complaint_handling_score: getScore('angry_customer', editReviewState),
        order_confirmation_score: getScore('order_confirmation', editReviewState),
        closing_message_score: getScore('closing_message', editReviewState),
        reviewer_notes: editForm.reviewer_notes,
        training_recommendation:
          editForm.training_recommendation.trim() || recalculated.trainingRecommendation,
        manager_review_notes: editForm.manager_note.trim(),
        manager_reviewed_by: user?.name || 'مدير عام',
        manager_reviewed_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      if (isVersionedConversationReview(editingReview)) {
        // Automatic evidence (and earlier corrections) are immutable: the manager correction becomes
        // a NEW version through one staff-session command. On failure nothing was written, the
        // editor stays open on the same route and the draft is kept; the same key is reused on retry.
        const staffId = asUuid(editForm.staff_id);
        if (!staffId) {
          toast.error('اختر الموظف المسؤول عن المحادثة قبل حفظ التصحيح');
          return false;
        }
        if (correctionAttemptRef.current?.reviewId !== editingReview.id) {
          correctionAttemptRef.current = {
            reviewId: editingReview.id,
            key: newCorrectionIdempotencyKey(),
          };
        }
        const corrected = await correctConversationReviewVersion({
          reviewId: editingReview.id,
          idempotencyKey: correctionAttemptRef.current.key,
          reason: editForm.manager_note.trim(),
          correction: buildConversationReviewCorrection(payload, staffId),
        });
        if (!corrected.ok) {
          toast.error(correctionErrorMessage(corrected.error));
          return false;
        }
        correctionAttemptRef.current = null;
        correctedReviewIdRef.current = corrected.currentReviewId;

        const correctionActor = getCurrentUserProfile();
        await logActivity(
          correctionActor.id,
          correctionActor.name,
          'تصحيح تقييم محادثة (نسخة جديدة)',
          'تقييم المحادثات',
          `${editForm.staff_name || editingReview.staff_name || 'موظف'}: ${oldScore}/100 ← ${recalculated.finalScore}/100`,
          editingReview.branch || '',
          {
            user_role: correctionActor.role,
            target_type: 'conversation_review',
            target_id: corrected.currentReviewId,
            superseded_review_id: corrected.supersededReviewId,
            reason: editForm.manager_note.trim(),
            previous_score: oldScore,
            new_score: recalculated.finalScore,
            previous_points_impact: oldImpact,
            new_points_impact: impact,
          }
        );
        invalidateReviewHistoryCache(user?.id);
        if (historyVisible) await loadReviewHistory();
        setEditingReview(null);
        toast.success(
          corrected.status === 'already_applied'
            ? 'هذا التصحيح محفوظ بالفعل من محاولة سابقة. تم فتح النسخة الحالية.'
            : 'تم حفظ نسخة تصحيح جديدة. التقييم الآلي الأصلي محفوظ كسجل ونقاط الموظف اتسوّت مرة واحدة.'
        );
        return true;
      }

      const identity = legacyEditIdentityPatch(editingReview, editForm, mergeStaffChoices(staff));
      if (identity.ok === false) {
        toast.error(
          identity.error === 'staff_required'
            ? 'اختر الموظف المسؤول عن المحادثة من القائمة'
            : 'الموظف المختار غير موجود في قائمة الموظفين النشطين'
        );
        return false;
      }
      await updateSafe('conversation_sales_reviews', editingReview.id, { ...payload, ...identity.patch });

      const previousStaffId = reviewResponsibleStaffId(editingReview);
      const nextStaffId = identity.staffChanged ? editForm.staff_id : previousStaffId;
      // Points converge on the canonical review row key (staff, cycle, source, review id).
      const pointsWrites = reviewPointsConvergencePlan(
        {
          staffId: previousStaffId,
          monthCycle: String(editingReview.month_cycle || ''),
          impact: oldImpact,
        },
        { staffId: nextStaffId, monthCycle: cycleLabel, impact }
      );
      const pointsStatus = recalculated.impactStatus === 'approved' ? 'approved' : 'pending';
      for (const write of pointsWrites) {
        const { error: pointsError } = await supabase.rpc('record_employee_points_transaction_v4', {
          p_staff_id: write.staffId,
          p_signed_points: write.points,
          p_reason: `تقييم محادثة عميل - النتيجة ${write.points === 0 && write.staffId !== nextStaffId ? oldScore : recalculated.finalScore}/100`,
          p_description:
            write.staffId === nextStaffId
              ? `تعديل إداري للتقييم: ${oldImpact} ← ${impact}. ${editForm.manager_note.trim()}`
              : `إلغاء أثر التقييم عن الموظف السابق بعد تصحيح صاحب المحادثة. ${editForm.manager_note.trim()}`,
          p_source: 'conversation_evaluation',
          p_source_id: editingReview.id,
          p_rule_code: null,
          p_month_cycle: write.monthCycle || null,
          p_branch: editingReview.branch || null,
          p_status: pointsStatus,
          p_category: null,
          p_metadata: {
            source_module: 'conversation_evaluation',
            review_id: editingReview.id,
            manager_edit: true,
            previous_staff_id: previousStaffId || null,
            previous_points_impact: oldImpact,
          },
          p_manager_override: false,
        });
        if (pointsError) {
          toast.error(
            `تم تعديل التقييم لكن تسوية النقاط لم تكتمل (إعادة الحفظ آمنة ولا تكرر النقاط): ${pointsError.message}`
          );
          return false;
        }
      }

      const actor = getCurrentUserProfile();
      await logActivity(
        actor.id,
        actor.name,
        'تعديل تقييم محادثة',
        'تقييم المحادثات',
        `${editForm.staff_name || editingReview.staff_name || 'موظف'}: ${oldScore}/100 ← ${recalculated.finalScore}/100`,
        editingReview.branch || '',
        {
          user_role: actor.role,
          target_type: 'conversation_review',
          target_id: editingReview.id,
          reason: editForm.manager_note.trim(),
          previous_score: oldScore,
          new_score: recalculated.finalScore,
          previous_points_impact: oldImpact,
          new_points_impact: impact,
          previous_reviewer: editingReview.reviewer_name || '',
          new_reviewer: editForm.reviewer_name || selectedReviewerEdit?.name || '',
        }
      );

      invalidateReviewHistoryCache(user?.id);
      if (historyVisible) await loadReviewHistory();
      setEditingReview(null);
      toast.success('تم تعديل التقييم بالكامل وإعادة احتساب الدرجة والنقاط');
      return true;
    } catch (error) {
      toast.error(`تعذر تعديل التقييم: ${(error as Error).message}`);
      return false;
    } finally {
      editSaveInFlightRef.current = false;
      setSaving(false);
    }
  };

  const openManagerReview = (row: ConversationReviewHistoryRow) => {
    managerReviewAttemptRef.current = null;
    setManagerReviewTarget(row);
    setManagerForm({
      score: String(row.manager_review_score || '100'),
      notes: '',
      strengths: '',
      improvements: '',
    });
  };

  const saveManagerReview = async (): Promise<boolean> => {
    if (!managerReviewTarget) return true;
    if (!canApproveReviews) {
      toast.error('لا توجد صلاحية لاعتماد تقييم المراجع');
      return false;
    }
    if (managerReviewInFlightRef.current) return false;
    managerReviewInFlightRef.current = true;
    if (!managerReviewAttemptRef.current) managerReviewAttemptRef.current = newCorrectionIdempotencyKey();
    setManagerSaving(true);
    try {
      const score = Math.max(0, Math.min(100, Number(managerForm.score || 0)));
      const payload = {
        // Client-chosen primary key of this attempt: a retry or a concurrent duplicate hits the PK.
        id: managerReviewAttemptRef.current,
        source_review_id: managerReviewTarget.id || null,
        linked_review_id: managerReviewTarget.id || null,
        reviewer_id: asUuid(managerReviewTarget.reviewer_id),
        reviewer_name: managerReviewTarget.reviewer_name || null,
        reviewer_role: managerReviewTarget.reviewer_role || null,
        reviewed_staff_id: asUuid(managerReviewTarget.staff_id || managerReviewTarget.doctor_id),
        reviewed_staff_name:
          managerReviewTarget.staff_name || managerReviewTarget.doctor_name || null,
        manager_id: asUuid(user?.id),
        manager_name: user?.name || 'مدير عام',
        score,
        review_score: score,
        notes: managerForm.notes,
        manager_notes: managerForm.notes,
        strengths: managerForm.strengths,
        improvements: managerForm.improvements,
        branch: managerReviewTarget.branch || null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      await insertSafe('customer_service_manager_reviews', payload);
      if (managerReviewTarget.id) {
        await updateSafe('conversation_sales_reviews', managerReviewTarget.id, {
          manager_review_score: score,
          manager_review_notes: managerForm.notes,
          manager_reviewed_by: user?.name || 'مدير عام',
          manager_reviewed_at: new Date().toISOString(),
        });
      }
      managerReviewAttemptRef.current = null;
      invalidateReviewHistoryCache(user?.id);
      if (historyVisible) await loadReviewHistory();
      setManagerReviewTarget(null);
      toast.success('تم حفظ تقييم مدير خدمة العملاء/المراجع');
      return true;
    } catch (error) {
      const message = (error as Error).message || '';
      if (/could not find the table|does not exist|schema cache/i.test(message)) {
        toast.error(
          'جدول تقييم المراجع غير موجود بعد. شغّل migration: 20260625_create_customer_service_manager_reviews.sql'
        );
      } else {
        toast.error(`تعذر حفظ تقييم المراجع: ${message}`);
      }
      return false;
    } finally {
      managerReviewInFlightRef.current = false;
      setManagerSaving(false);
    }
  };

  const reviewIsDirty = useMemo(() => {
    if (managerReviewTarget) {
      return Boolean(
        managerForm.notes.trim() ||
        managerForm.strengths.trim() ||
        managerForm.improvements.trim() ||
        managerForm.score !== '100'
      );
    }
    // An open editor is dirty only when it differs from its openEdit() baseline.
    if (editDirty) return true;
    // Baseline comparison (not "any field has a value"): defaults such as
    // evaluationReason = "مراجعة عشوائية" never make an untouched review dirty.
    return newReviewDirty;
  }, [editDirty, managerForm, managerReviewTarget, newReviewDirty]);

  // "الانتقال بدون حفظ": clear the draft and any pending Smart transfer, reset the page state and
  // deactivate the guard; the navigation guard then navigates. Nothing can resurrect the review.
  const discardCurrentReview = useCallback(() => {
    // A dirty editor is what the prompt was about: drop only the edit state (no write, the new-review
    // draft underneath is not touched). Returning to the review reloads it from the database.
    if (!managerReviewTarget && editDirty) {
      discardEditor();
      return;
    }
    if (autosaveTimerRef.current != null) {
      window.clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
    try {
      discardReviewDraft({
        storage: window.localStorage,
        draftKey: REVIEW_DRAFT_KEY,
        clearPendingTransfer: clearPendingConversationReviewTransfer,
      });
    } catch {
      // storage unavailable — state reset below still deactivates the guard
    }
    const fresh = buildEmptyReviewEditableState(user?.id || '');
    setForm(fresh.form);
    setReviewState(fresh.reviewState);
    setSevereErrors(fresh.severeErrors);
    setCustSearch('');
    setReviewBaseline(reviewMeaningfulFingerprint(fresh));
    setSmartSnapshot(null);
    setSmartTransferApplied(true);
    setHumanDecision(null);
    setFocusedEvidenceIds([]);
    setAmbiguousStaffIdentity(null);
    setAmbiguousCustomerCandidates(null);
    setDraftSavedAt(null);
    smartPrefillBaselineRef.current = {};
    discardEditor();
    setManagerReviewTarget(null);
  }, [discardEditor, editDirty, managerReviewTarget, user?.id]);

  const saveForNavigation = useCallback(async () => {
    if (managerReviewTarget) return saveManagerReview();
    if (editDirty) return saveEdit();
    return save();
  }, [editDirty, managerReviewTarget, saveEdit, saveManagerReview, save]);

  usePendingFormNavigationGuard({
    isDirty: reviewIsDirty,
    isSaving: saving || managerSaving,
    onSave: saveForNavigation,
    onDiscard: discardCurrentReview,
  });

  return (
    <div className="w-full max-w-full space-y-5 overflow-visible" dir="rtl">
      <div className="rounded-3xl border border-teal-500/30 bg-gradient-to-l from-slate-950 via-slate-900 to-teal-950/40 p-5 shadow-xl">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-teal-500/15 flex items-center justify-center text-teal-300 border border-teal-400/30">
              <Star size={24} />
            </div>
            <div>
              <h1 className="text-2xl md:text-3xl font-black text-white drop-shadow">
                تقييم المحادثات وعمليات البيع
              </h1>
              <p className="text-slate-200 text-sm mt-1">
                الهيدر والجداول محسنة للثيم الغامق + تفاصيل كاملة + تعديل المدير العام + تقييم مراجع
                خدمة العملاء.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {newOnlyMode ? (
              <button
                type="button"
                onClick={() => navigate('/reviews')}
                className="btn-secondary flex items-center gap-2"
              >
                <ListChecks size={16} />
                الرجوع لسجل التقييمات
              </button>
            ) : (
              <>
                {historyOnlyMode ? (
                  <button
                    type="button"
                    onClick={loadReviewHistory}
                    disabled={historyLoading}
                    className="btn-secondary flex items-center gap-2"
                  >
                    <RefreshCw size={16} className={historyLoading ? 'animate-spin' : ''} />
                    تحديث السجل
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => navigate('/reviews?mode=new')}
                  className="btn-primary flex items-center gap-2"
                >
                  <Star size={16} />
                  إضافة تقييم جديد
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {newOnlyMode && smartSnapshot ? (
        <section className="overflow-hidden rounded-3xl border border-emerald-500/30 bg-[#0b141a] shadow-xl">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/10 bg-[#202c33] p-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-black text-white">المحادثة المنقولة للمراجعة الرسمية</h2>
                <span className="rounded-full bg-emerald-400 px-2 py-1 text-[10px] font-black text-slate-950">
                  SMART DRAFT
                </span>
              </div>
              <div className="mt-1 text-xs text-slate-300">
                {smartSnapshot.staffName} • {smartSnapshot.customerName || 'عميل غير محدد'} • {smartSnapshot.messages.length} رسالة
              </div>
            </div>
            <div className="text-left text-xs text-slate-400">
              <div>قرار المحرك: <b className="text-white">{smartSnapshot.decision.value}</b></div>
              <div className="mt-1">لا يتم اعتماد أي درجة إلا بعد مراجعتك وحفظ النموذج.</div>
            </div>
          </div>

          {smartSnapshot.staffIdentity ? (
            <div className={`border-b border-white/10 px-4 py-3 text-xs ${smartSnapshot.staffIdentity.staffId && !smartSnapshot.staffIdentity.ambiguous ? 'bg-emerald-950/20 text-emerald-100' : 'bg-rose-950/20 text-rose-100'}`}>
              {smartSnapshot.staffIdentity.staffId && !smartSnapshot.staffIdentity.ambiguous ? (
                <div>
                  هوية الموظف: <span className="text-slate-300">{smartSnapshot.staffIdentity.displayName}</span>
                  <span className="mx-1 text-emerald-400">→</span>
                  <b>{smartSnapshot.staffIdentity.canonicalStaffName}</b>
                  {' | '}{smartSnapshot.staffIdentity.role || '-'}{' | '}{smartSnapshot.staffIdentity.branch || 'فرع غير محدد'}{' | ثقة '}{smartSnapshot.staffIdentity.identityConfidence}%
                  <span className="mr-2 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-black">{smartSnapshot.staffIdentity.identitySource}</span>
                </div>
              ) : (
                <div className="font-bold">⚠ المسؤول غير محسوم — اختر يدويًا من قائمة &quot;المسؤول&quot; تحت قبل الحفظ.</div>
              )}
            </div>
          ) : null}

          {ambiguousStaffIdentity ? (
            <div className="border-b border-white/10 bg-rose-950/10 px-4 py-3">
              <div className="mb-2 text-xs font-black text-rose-200">مرشحون محتملون لـ &quot;{ambiguousStaffIdentity.displayName}&quot;:</div>
              <div className="flex flex-wrap gap-2">
                {ambiguousStaffIdentity.candidates.map((c, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => {
                      setForm((current) => ({ ...current, staffId: c.staffId }));
                      if (c.branch) setTargetBranch(normalizeBranchName(c.branch));
                      setAmbiguousStaffIdentity(null);
                      toast.success(`تم اختيار ${c.canonicalStaffName} يدويًا`);
                    }}
                    className="rounded-xl border border-rose-700/50 bg-rose-950/30 px-3 py-2 text-right text-xs text-rose-100 hover:bg-rose-900/40"
                  >
                    <div className="font-black">{c.canonicalStaffName}</div>
                    <div className="mt-0.5 text-rose-300">{c.role || '-'} • {c.branch || 'فرع غير محدد'} • ثقة {c.confidence}%</div>
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {ambiguousCustomerCandidates ? (
            <div className="border-b border-white/10 bg-rose-950/10 px-4 py-3">
              <div className="mb-2 text-xs font-black text-rose-200">⚠ العميل غير محسوم — مرشحون محتملون:</div>
              <div className="flex flex-wrap gap-2">
                {ambiguousCustomerCandidates.map((c, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => {
                      setForm((current) => ({ ...current, ...reviewCustomerFieldsFromRecord(c) }));
                      setAmbiguousCustomerCandidates(null);
                      toast.success(`تم اختيار ${c.name} يدويًا`);
                    }}
                    className="rounded-xl border border-rose-700/50 bg-rose-950/30 px-3 py-2 text-right text-xs text-rose-100 hover:bg-rose-900/40"
                  >
                    <div className="font-black">{c.name}</div>
                    <div className="mt-0.5 text-rose-300">كود {c.code || '-'} • {c.branch || 'فرع غير محدد'} • {c.phone || 'بدون هاتف'}</div>
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {smartSnapshot.officialReviewDraft ? (
            <div className="border-b border-white/10 bg-violet-950/20 px-4 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-violet-500/20 px-2 py-1 text-[10px] font-black text-violet-200">تقييم ذكي مقترح</span>
                <span className="text-[11px] text-slate-400">AI evaluates → Human approves — مفيش نقاط أو اعتماد قبل حفظك اليدوي للنموذج تحت</span>
              </div>
              {smartSnapshot.smartIntelligence?.evaluationV2 ? (
                <>
                  <div className="mt-2 text-[10px] font-black text-slate-500">
                    مؤشرات تشخيصية — ليست الدرجة الرسمية (الدرجة الرسمية المقترحة تظهر في ملخص التقييم أدناه)
                  </div>
                  <div className="mt-1 grid gap-2 sm:grid-cols-4">
                    <div className="rounded-xl bg-black/15 p-2.5 text-xs"><div className="text-slate-500">جودة المحادثة</div><div className="mt-1 text-lg font-black text-white">{smartSnapshot.smartIntelligence.evaluationV2.qualityScore ?? '-'}</div></div>
                    <div className="rounded-xl bg-black/15 p-2.5 text-xs"><div className="text-slate-500">تغطية الأدلة</div><div className="mt-1 text-lg font-black text-cyan-200">{smartSnapshot.smartIntelligence.evaluationV2.evidenceCoverage}%</div></div>
                    <div className="rounded-xl bg-black/15 p-2.5 text-xs"><div className="text-slate-500">ثقة التحليل</div><div className="mt-1 text-lg font-black text-emerald-200">{smartSnapshot.smartIntelligence.evaluationV2.confidence}%</div></div>
                    <div className="rounded-xl bg-black/15 p-2.5 text-xs"><div className="text-slate-500">نتيجة البيع</div><div className="mt-1 font-black text-white">{smartSnapshot.smartIntelligence.evaluationV2.sale.label}</div></div>
                  </div>
                  <div className="mt-2 text-[11px] text-slate-400">{smartSnapshot.smartIntelligence.evaluationV2.scoreDisplayLabel}</div>
                </>
              ) : (
                <div className="mt-2 text-xs text-slate-200">
                  الدرجة على البنود المثبتة فقط: <b className="text-white">{smartSnapshot.officialReviewDraft.provisionalScore ?? '-'}</b> ({smartSnapshot.officialReviewDraft.scoreLabel})
                </div>
              )}
              <div className="mt-2 flex flex-wrap gap-4 text-xs text-slate-200">
                <span className="text-emerald-300">بنود واثقة: {smartSnapshot.officialReviewDraft.confidentCriteriaCount}</span>
                <span className="text-amber-300">تحتاج مراجعتك: {smartSnapshot.officialReviewDraft.needsReviewCriteriaCount}</span>
              </div>
              {smartSnapshot.officialReviewDraft.topPositives.length ? (
                <div className="mt-2 text-xs text-emerald-200">
                  <span className="font-black">أهم الإيجابيات: </span>
                  {smartSnapshot.officialReviewDraft.topPositives.join(' • ')}
                </div>
              ) : null}
              {smartSnapshot.officialReviewDraft.topConcerns.length ? (
                <div className="mt-1 text-xs text-amber-200">
                  <span className="font-black">أهم الملاحظات: </span>
                  {smartSnapshot.officialReviewDraft.topConcerns.join(' • ')}
                </div>
              ) : null}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setHumanDecision('approved_as_is')}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
                    humanDecision === 'approved_as_is'
                      ? 'bg-emerald-500 text-white'
                      : 'bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                  }`}
                >
                  اعتماد التقييم المقترح
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setHumanDecision('edited_then_approved');
                    document.getElementById('review-criteria-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
                    humanDecision === 'edited_then_approved'
                      ? 'bg-amber-500 text-white'
                      : 'bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                  }`}
                >
                  تعديل ثم اعتماد
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setHumanDecision('rejected');
                    setReviewState(defaultReviewState());
                  }}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
                    humanDecision === 'rejected'
                      ? 'bg-red-500 text-white'
                      : 'bg-red-500/15 text-red-200 hover:bg-red-500/25'
                  }`}
                >
                  رفض التقييم الذكي
                </button>
                {humanDecision && (
                  <span className="text-[11px] text-slate-400">
                    {humanDecision === 'approved_as_is' && 'تم اعتماد البنود الواثقة كما هي — لسه محتاج حفظك اليدوي تحت'}
                    {humanDecision === 'edited_then_approved' && 'عدّل البنود اللي محتاجة مراجعة تحت، ثم احفظ'}
                    {humanDecision === 'rejected' && 'تم رفض التقييم الذكي — البنود رجعت للوضع الافتراضي وابدأ التقييم يدويًا'}
                  </span>
                )}
              </div>
            </div>
          ) : null}

          {smartSnapshot.decision.reasons.length ? (
            <div className="border-b border-white/10 bg-amber-950/20 px-4 py-3 text-xs leading-6 text-amber-100">
              {smartSnapshot.decision.reasons.map((reason) => <div key={reason}>• {reason}</div>)}
            </div>
          ) : null}

          <div
            className="max-h-[52vh] overflow-y-auto p-4 md:p-5"
            style={{
              backgroundColor: '#0b141a',
              backgroundImage:
                'radial-gradient(circle at 25% 25%, rgba(255,255,255,.025) 0 1px, transparent 1px), radial-gradient(circle at 75% 75%, rgba(255,255,255,.018) 0 1px, transparent 1px)',
              backgroundSize: '28px 28px',
            }}
          >
            <div className="mx-auto max-w-3xl space-y-2">
              {smartSnapshot.messages.map((message) => {
                const inbound = message.direction === 'inbound';
                const context = message.scope === 'context';
                const focused = focusedEvidenceIds.includes(message.id);
                return (
                  <div
                    key={message.id}
                    id={`smart-msg-${message.id}`}
                    className={`flex ${inbound ? 'justify-start' : 'justify-end'} ${context ? 'opacity-60' : ''}`}
                  >
                    <div className="flex max-w-[86%] flex-col md:max-w-[74%]">
                      <div
                        className={`rounded-2xl px-3.5 py-2.5 shadow-sm transition-shadow ${
                          inbound
                            ? 'rounded-tl-sm bg-[#202c33] text-slate-100'
                            : 'rounded-tr-sm bg-[#005c4b] text-white'
                        } ${message.evidence ? 'ring-2 ring-cyan-400/80 ring-offset-2 ring-offset-[#0b141a]' : ''} ${
                          focused ? 'ring-4 ring-yellow-400 ring-offset-2 ring-offset-[#0b141a]' : ''
                        }`}
                      >
                        <div className="mb-1 flex flex-wrap items-center gap-1.5 text-[10px] font-bold opacity-80">
                          <span>{inbound ? 'العميل' : smartSnapshot.staffName}</span>
                          {message.evidence ? <span className="rounded bg-cyan-400/15 px-1.5 py-0.5 text-cyan-100">دليل</span> : null}
                          {context ? <span className="rounded bg-white/10 px-1.5 py-0.5">سياق فقط</span> : null}
                        </div>
                        <div className="whitespace-pre-wrap break-words text-sm leading-7">
                          {message.text || `[${message.kind}]`}
                        </div>
                        <div className="mt-1 text-left text-[10px] opacity-60">
                          {new Date(message.timestamp).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}
                        </div>
                      </div>
                      {context ? <div className="mt-1 text-[10px] text-slate-500">سياق فقط — لا يدخل في التقييم</div> : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      ) : null}

      {historyVisible ? (
      <section className="stat-card border border-teal-500/20 bg-teal-500/5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ListChecks className="text-teal-400" size={20} />
            <div>
              <h2 className="text-white font-bold text-lg">سجل تقييم المحادثات</h2>
              <p className="text-slate-300 text-sm">
                اضغط على أي محادثة لفتح تفاصيل التقييم كاملة، أو استخدم أزرار المدير العام للتعديل
                والتقييم.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => navigate('/reviews')}
            className="btn-secondary flex items-center gap-2"
          >
            <ListChecks size={16} />
            الرجوع للتحليل والتقارير
          </button>
        </div>

        <div className="grid gap-3 rounded-xl border border-slate-700 bg-[#0b1728] p-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="flex flex-col gap-1 text-xs text-slate-300">
            الدكتور
            <select
              value={historyFilterStaffId}
              onChange={(e) => setHistoryFilterStaffId(e.target.value)}
              className="input-field"
            >
              <option value="">كل الدكاترة</option>
              {mergeStaffChoices(staff)
                .filter((row) => !isDeliveryRole(row.role))
                .map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.name}
                  </option>
                ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs text-slate-300">
            العميل (اسم / كود / تليفون)
            <input
              type="text"
              value={historyFilterCustomer}
              onChange={(e) => setHistoryFilterCustomer(e.target.value)}
              placeholder="ابحث عن عميل..."
              className="input-field"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs text-slate-300">
            من تاريخ
            <input
              type="date"
              value={historyFilterDateFrom}
              onChange={(e) => setHistoryFilterDateFrom(e.target.value)}
              className="input-field"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs text-slate-300">
            إلى تاريخ
            <input
              type="date"
              value={historyFilterDateTo}
              onChange={(e) => setHistoryFilterDateTo(e.target.value)}
              className="input-field"
            />
          </label>
          {historyFiltersActive && (
            <button
              type="button"
              onClick={() => {
                setHistoryFilterStaffId('');
                setHistoryFilterCustomer('');
                setHistoryFilterDateFrom('');
                setHistoryFilterDateTo('');
              }}
              className="btn-secondary text-xs self-start"
            >
              مسح الفلاتر
            </button>
          )}
        </div>

        {historyError && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-amber-100 text-sm">
            تعذر تحميل سجل التقييمات. تأكد من تشغيل SQL المرفق. تفاصيل الخطأ: {historyError}
          </div>
        )}
        {historyCachedAt ? (
          <div className="rounded-xl border border-sky-400/30 bg-sky-500/10 p-3 text-sky-100 text-sm">
            {historyError ? 'تعذر التحديث: ' : 'جاري التحديث: '}
            المعروض نسخة محفوظة مؤقتًا من {new Date(historyCachedAt).toLocaleTimeString('ar-EG')} وقد لا تعكس آخر تعديل أو نسخة حالية.
          </div>
        ) : null}

        <div className="grid md:grid-cols-4 gap-3">
          <Metric label="عدد التقييمات المسجلة" value={`${reviewHistory.length}`} tone="teal" />
          <Metric
            label="متوسط آخر تقييمات"
            value={`${reviewHistory.length ? Math.round(reviewHistory.reduce((sum, row) => sum + scoreOf(row), 0) / reviewHistory.length) : 0}/100`}
            tone="blue"
          />
          <Metric
            label="تقييمات أقل من 70"
            value={`${reviewHistory.filter((row) => scoreOf(row) < 70).length}`}
            tone="red"
          />
          <Metric label="فروع تم تقييمها" value={`${historyStats.length}`} tone="slate" />
        </div>

        {historyStats.length > 0 && (
          <div className="rounded-xl border border-[#2d4063] bg-[#16253f] p-3">
            <div className="flex items-center gap-2 text-slate-100 font-bold mb-3">
              <BarChart3 size={17} className="text-teal-400" />
              تقييم المحادثات حسب الفرع
            </div>
            <div className="grid md:grid-cols-3 gap-2">
              {historyStats.slice(0, 6).map((row) => (
                <div
                  key={row.branch}
                  className="rounded-xl border border-[#2d4063] bg-[#0f1b2e] p-3"
                >
                  <div className="text-white font-bold">{row.branch}</div>
                  <div className="grid grid-cols-2 gap-2 mt-2 text-xs text-slate-200">
                    <span>
                      العدد: <b className="num text-white">{row.count}</b>
                    </span>
                    <span>
                      المتوسط: <b className="num text-white">{row.avg}/100</b>
                    </span>
                    <span>
                      أقل من 70: <b className="num text-red-300">{row.low}</b>
                    </span>
                    <span>
                      خصومات: <b className="num text-red-300">{row.negative}</b>
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="grid gap-3 min-[1100px]:hidden">
          {reviewHistory.map((row, index) => {
            const score = scoreOf(row);
            const impact = impactOf(row);
            return (
              <article
                key={row.id || index}
                className="rounded-2xl border border-slate-700 bg-[#0b1728] p-4 text-slate-100"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3
                      className="line-clamp-2 text-base font-black text-white"
                      title={row.customer_name || 'غير محدد'}
                    >
                      {row.customer_name || 'غير محدد'}
                    </h3>
                    <p className="mt-1 text-xs text-slate-400">{formatDateTime(row.created_at)}</p>
                  </div>
                  <span
                    className={
                      score >= 90
                        ? 'badge-success text-xs'
                        : score >= 70
                          ? 'badge-warning text-xs'
                          : 'badge-danger text-xs'
                    }
                  >
                    {score}/100
                  </span>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-slate-300">
                  <Info label="المراجع" value={reviewerDisplayName(row, '-')} />
                  <Info label="الدكتور" value={row.staff_name || row.doctor_name || '-'} />
                  <Info label="الفرع" value={row.branch || '-'} />
                  <Info label="النقاط" value={impact > 0 ? `+${impact}` : String(impact)} />
                  <Info
                    label="حالة المراجع"
                    value={row.manager_review_score ? `${row.manager_review_score}/100` : 'لم يقيم'}
                  />
                  <Info label="الفاتورة" value={row.invoice_number || '-'} />
                </div>
                <ReviewActions
                  row={row}
                  canEdit={canEditReviews}
                  canApprove={canApproveReviews}
                  onDetails={openReviewDetails}
                  onEdit={openEdit}
                  onManagerReview={openManagerReview}
                />
              </article>
            );
          })}
        </div>

        <div className="relative hidden w-full max-w-full overflow-x-auto overscroll-x-contain rounded-xl border border-slate-700 bg-[#0b1728] shadow-inner [scrollbar-color:#22d3ee_#0f172a] [scrollbar-width:thin] min-[1100px]:block">
          <table className="w-full min-w-[1080px] table-fixed text-[13px] text-slate-100 min-[1500px]:text-sm">
            <thead className="sticky top-0 z-20 border-b border-slate-700 bg-[#102640] text-cyan-100 shadow-sm">
              <tr>
                <th className="w-[130px] p-2 text-right font-black min-[1500px]:p-3">التاريخ</th>
                <th className="w-[130px] p-2 text-right font-black min-[1500px]:p-3">المراجع</th>
                <th className="w-[145px] p-2 text-right font-black min-[1500px]:p-3">
                  الدكتور المقيم
                </th>
                <th className="w-[105px] p-2 text-right font-black min-[1500px]:p-3">الفرع</th>
                <th className="w-[190px] p-2 text-right font-black min-[1500px]:p-3">العميل</th>
                <th className="hidden w-[135px] p-2 text-right font-black xl:table-cell min-[1500px]:p-3">
                  التفاصيل
                </th>
                <th className="w-[90px] p-2 text-right font-black min-[1500px]:p-3">التقييم</th>
                <th className="w-[80px] p-2 text-right font-black min-[1500px]:p-3">النقاط</th>
                <th className="hidden w-[110px] p-2 text-right font-black xl:table-cell min-[1500px]:p-3">
                  تقييم المراجع
                </th>
                <th className="sticky left-0 z-30 w-[140px] border-r border-slate-700 bg-[#102640] p-2 text-right font-black shadow-[8px_0_18px_rgba(2,6,23,0.45)] min-[1500px]:p-3">
                  الإجراءات
                </th>
              </tr>
            </thead>
            <tbody>
              {reviewHistory.map((row, index) => {
                const score = scoreOf(row);
                const impact = impactOf(row);
                return (
                  <tr
                    key={row.id || index}
                    onClick={() => openReviewDetails(row)}
                    className="group cursor-pointer border-t border-slate-700/80 bg-[#0b1728] transition-colors hover:bg-teal-950/30"
                  >
                    <td className="whitespace-normal p-2 text-slate-300 min-[1500px]:p-3">
                      {formatDateTime(row.created_at)}
                    </td>
                    <td className="p-2 font-bold text-slate-100 min-[1500px]:p-3">
                      <span className="line-clamp-2" title={reviewerDisplayName(row)}>
                        {reviewerDisplayName(row)}
                      </span>
                    </td>
                    <td className="p-2 font-bold text-slate-100 min-[1500px]:p-3">
                      <span
                        className="line-clamp-2"
                        title={row.staff_name || row.doctor_name || 'غير محدد'}
                      >
                        {row.staff_name || row.doctor_name || 'غير محدد'}
                      </span>
                    </td>
                    <td className="p-2 text-slate-300 min-[1500px]:p-3">
                      <span className="line-clamp-2" title={row.branch || '-'}>
                        {row.branch || '-'}
                      </span>
                    </td>
                    <td className="p-2 text-slate-100 min-[1500px]:p-3">
                      <div className="line-clamp-2" title={row.customer_name || 'غير محدد'}>
                        {row.customer_name || 'غير محدد'}
                      </div>
                      {(row.customer_code || row.customer_phone) && (
                        <div className="text-xs text-slate-400">
                          {row.customer_code || row.customer_phone}
                        </div>
                      )}
                    </td>
                    <td className="hidden p-2 text-slate-300 xl:table-cell min-[1500px]:p-3">
                      <div
                        className="line-clamp-2"
                        title={`${row.invoice_number || '-'} · ${conversationReviewKindLabel(row)}`}
                      >
                        {row.invoice_number || '-'} ·{' '}
                        {conversationReviewKindLabel(row)}
                      </div>
                    </td>
                    <td className="p-2 min-[1500px]:p-3">
                      <span
                        className={
                          score >= 90
                            ? 'badge-success text-xs'
                            : score >= 70
                              ? 'badge-warning text-xs'
                              : 'badge-danger text-xs'
                        }
                      >
                        {score}/100
                      </span>
                    </td>
                    <td
                      className={`p-2 num font-black min-[1500px]:p-3 ${impact >= 0 ? 'text-teal-300' : 'text-red-300'}`}
                    >
                      {impact > 0 ? `+${impact}` : impact}
                    </td>
                    <td className="hidden p-2 xl:table-cell min-[1500px]:p-3">
                      {row.manager_review_score ? (
                        <span className="badge-info text-xs">{row.manager_review_score}/100</span>
                      ) : (
                        <span className="inline-flex rounded-full border border-amber-400/40 bg-amber-500/15 px-2.5 py-1 text-xs font-black text-amber-200">
                          لم يقيم
                        </span>
                      )}
                    </td>
                    <td className="sticky left-0 z-10 w-[140px] border-r border-slate-700 bg-[#0b1728] p-2 shadow-[8px_0_18px_rgba(2,6,23,0.4)] transition-colors group-hover:bg-[#0d2630] min-[1500px]:p-3">
                      <ReviewActions
                        row={row}
                        canEdit={canEditReviews}
                        canApprove={canApproveReviews}
                        onDetails={openReviewDetails}
                        onEdit={openEdit}
                        onManagerReview={openManagerReview}
                      />
                    </td>
                  </tr>
                );
              })}
              {!historyLoading && reviewHistory.length === 0 && (
                <tr>
                  <td colSpan={11} className="p-6 text-center text-slate-300">
                    لا يوجد تقييمات محفوظة حتى الآن.
                  </td>
                </tr>
              )}
              {historyLoading && (
                <tr>
                  <td colSpan={11} className="p-6 text-center text-slate-300">
                    جاري تحميل سجل التقييمات...
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
      ) : null}

      {newOnlyMode ? (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Metric
              label="الدرجة الرسمية المقترحة"
              value={`${result.finalScore}/100`}
              tone={result.finalScore >= 90 ? 'teal' : result.finalScore >= 70 ? 'amber' : 'red'}
            />
            <Metric
              label="تأثير النقاط المقترح (بعد الاعتماد فقط)"
              value={result.impactLabel}
              tone={result.doctorPointsImpact >= 0 ? 'teal' : 'red'}
            />
            <Metric
              label="البنود المطبقة"
              value={`${result.totalApplicableItems}/${ACTIVE_REVIEW_CRITERIA.length}`}
              tone="blue"
            />
            <Metric
              label="توصية التدريب"
              value={finalTraining.split(' ').slice(0, 3).join(' ')}
              tone="slate"
            />
          </div>

          {salesJourneyResult ? (
            <section className="stat-card space-y-3 border border-cyan-500/20 bg-cyan-500/5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-black text-cyan-300">SALES JOURNEY RUBRIC V2</div>
                  <div className="mt-1 text-sm font-black text-white">التقييم مركز على تحويل الاحتياج إلى بيع، تنفيذ الأوردر، وزيادة فرص رجوع العميل.</div>
                </div>
                <div className="flex flex-wrap gap-2 text-[11px]">
                  {salesJourneyResult.saleOutcomeLabel ? (
                    <span className="rounded-full bg-emerald-500/10 px-3 py-1.5 font-black text-emerald-200">
                      {salesJourneyResult.saleOutcomeLabel}
                    </span>
                  ) : null}
                  <span
                    className="rounded-full border border-slate-700/60 px-2 py-1 text-[10px] font-normal text-slate-500"
                    title="الدرجة القديمة للمقارنة الفنية فقط — ليست الدرجة الرسمية"
                  >
                    مقارنة فنية (Legacy): {salesJourneyResult.legacyScore}/100
                  </span>
                </div>
              </div>

              <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
                {salesJourneyResult.salesJourneyAxes.map((axis: any) => (
                  <div key={axis.key} className="rounded-xl border border-white/10 bg-black/10 p-3">
                    <div className="text-[10px] font-bold text-slate-500">{axis.label}</div>
                    <div className="mt-1 flex items-end gap-2">
                      <div className={`text-2xl font-black ${
                        axis.score == null
                          ? 'text-slate-500'
                          : axis.score >= 90
                            ? 'text-emerald-300'
                            : axis.score >= 75
                              ? 'text-amber-300'
                              : 'text-rose-300'
                      }`}>
                        {axis.score ?? '-'}
                      </div>
                      <div className="pb-1 text-[10px] text-slate-500">وزن {axis.weight}%</div>
                    </div>
                    <div className="mt-1 text-[10px] leading-5 text-slate-400">{axis.summary}</div>
                  </div>
                ))}
              </div>

              <div className="grid gap-2 md:grid-cols-4 text-xs">
                <div className="rounded-xl bg-black/10 p-3">
                  <div className="text-slate-500">تحويل لبيع</div>
                  <div className="mt-1 font-black text-white">{salesJourneyResult.growthSignals.convertedSale ? 'نعم' : 'غير مثبت'}</div>
                </div>
                <div className="rounded-xl bg-black/10 p-3">
                  <div className="text-slate-500">بيع مؤكد بفاتورة</div>
                  <div className="mt-1 font-black text-white">{salesJourneyResult.growthSignals.verifiedSale ? 'نعم' : 'لا'}</div>
                </div>
                <div className="rounded-xl bg-black/10 p-3">
                  <div className="text-slate-500">اكتمال الأوردر</div>
                  <div className="mt-1 font-black text-white">{salesJourneyResult.growthSignals.orderCompletenessScore ?? '-'}{salesJourneyResult.growthSignals.orderCompletenessScore != null ? '%' : ''}</div>
                </div>
                <div className="rounded-xl bg-black/10 p-3">
                  <div className="text-slate-500">فرص المتابعة</div>
                  <div className="mt-1 font-black text-white">{salesJourneyResult.growthSignals.followupOpportunities}</div>
                </div>
              </div>
            </section>
          ) : null}

          {canManageCoverage ? (
            <section className="stat-card space-y-3 border border-violet-500/20 bg-violet-500/5">
              <button
                type="button"
                onClick={() => setShowCoveragePanel((v) => !v)}
                className="flex w-full items-center justify-between text-sm font-black text-violet-200"
              >
                <span>تغطية الفروع (دكتور من فرع تاني بيغطي هنا مؤقتًا)</span>
                <span className="text-xs">{showCoveragePanel ? 'إخفاء' : 'إدارة'}</span>
              </button>
              {showCoveragePanel ? (
                <div className="space-y-3">
                  <div className="grid gap-3 md:grid-cols-3">
                    <Field label="الدكتور القادم من فرع تاني">
                      <select
                        className="input-dark"
                        value={coverageForm.staffId}
                        onChange={(e) =>
                          setCoverageForm((f) => ({ ...f, staffId: e.target.value }))
                        }
                      >
                        <option value="">اختر الدكتور</option>
                        {otherBranchDoctors.map((row) => (
                          <option key={row.id} value={row.id}>
                            {row.name} - {row.branch}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="لحد تاريخ (اختياري)">
                      <input
                        type="date"
                        className="input-dark"
                        value={coverageForm.endDate}
                        onChange={(e) =>
                          setCoverageForm((f) => ({ ...f, endDate: e.target.value }))
                        }
                      />
                    </Field>
                    <div className="flex items-end">
                      <button
                        type="button"
                        onClick={() => void submitCoverage()}
                        className="btn-primary w-full"
                      >
                        تسجيل التغطية
                      </button>
                    </div>
                  </div>
                  {coverageList.length ? (
                    <div className="space-y-1.5 text-xs">
                      {coverageList.map((row) => (
                        <div
                          key={row.id}
                          className="flex items-center justify-between rounded-lg border border-white/10 bg-white/5 px-3 py-2"
                        >
                          <span className="font-bold text-white">
                            {row.staff_name} — من {row.home_branch} إلى {row.covering_branch}
                          </span>
                          <span
                            className="flex items-center gap-2"
                            style={{ color: 'var(--dawaa-theme-muted)' }}
                          >
                            {row.start_date} → {row.end_date || 'بدون تاريخ نهاية'}
                            {row.active ? (
                              <button
                                type="button"
                                onClick={() => void endCoverage(row.id)}
                                className="rounded-lg border border-rose-400/30 bg-rose-500/10 px-2 py-1 text-rose-200"
                              >
                                إنهاء
                              </button>
                            ) : (
                              <span className="text-slate-500">منتهية</span>
                            )}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs" style={{ color: 'var(--dawaa-theme-muted)' }}>
                      مفيش تغطيات مسجلة لحد دلوقتي.
                    </p>
                  )}
                </div>
              ) : null}
            </section>
          ) : null}

          <section className="stat-card space-y-4">
            <div className="section-title text-sm">بيانات المحادثة</div>
            <div className="grid md:grid-cols-3 gap-3">
              <Field label="من يقيم؟">
                {/* مقفول دايمًا على صاحب الجلسة الحالية — التقييم لازم يتسجل باسم
                اللي فاتح الحساب فعليًا وبيعمل الحركة، مش أي حد تاني، حتى لو
                عنده صلاحية تعديل. */}
                <div className="input-dark flex items-center text-slate-200">
                  {user?.name || 'أنا'}
                </div>
              </Field>
              <Field label="الدكتور / الموظف المقيم">
                {canPickTargetBranch ? (
                  <div className="mb-2 flex gap-2 text-xs font-bold">
                    {reviewAllowedBranches.map((b) => (
                      <button
                        key={b}
                        type="button"
                        onClick={() => {
                          setTargetBranch(b);
                          setForm((f) => ({ ...f, staffId: '' }));
                        }}
                        className={`rounded-lg px-3 py-1.5 transition ${targetBranch === b ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/40' : 'bg-white/5 text-slate-400 border border-white/10'}`}
                      >
                        {b}
                      </button>
                    ))}
                  </div>
                ) : null}
                <div className="mb-2 flex gap-2 text-xs font-bold">
                  <button
                    type="button"
                    onClick={() => {
                      setReviewTargetType('staff');
                      setForm((f) => ({ ...f, staffId: '' }));
                    }}
                    className={`rounded-lg px-3 py-1.5 transition ${reviewTargetType === 'staff' ? 'bg-teal-500/20 text-teal-200 border border-teal-400/40' : 'bg-white/5 text-slate-400 border border-white/10'}`}
                  >
                    دكتور / موظف صيدلية
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setReviewTargetType('delivery');
                      setForm((f) => ({ ...f, staffId: '' }));
                    }}
                    className={`rounded-lg px-3 py-1.5 transition ${reviewTargetType === 'delivery' ? 'bg-teal-500/20 text-teal-200 border border-teal-400/40' : 'bg-white/5 text-slate-400 border border-white/10'}`}
                  >
                    مندوب توصيل
                  </button>
                </div>
                <select
                  className="input-dark"
                  value={form.staffId}
                  onChange={(e) => setForm((f) => ({ ...f, staffId: e.target.value }))}
                >
                  <option value="">
                    {reviewTargetType === 'delivery'
                      ? 'اختر مندوب التوصيل'
                      : 'اختر الدكتور أو الموظف'}
                  </option>
                  {staffOptions.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.name} - {row.role} - {row.branch}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="نوع المحادثة">
                <select
                  className="input-dark"
                  value={form.evaluationKind}
                  onChange={(e) => setForm((f) => ({ ...f, evaluationKind: e.target.value }))}
                >
                  {EVAL_KINDS.map((kind) => (
                    <option key={kind}>{kind}</option>
                  ))}
                </select>
              </Field>
              <Field label="سبب التقييم">
                <select
                  className="input-dark"
                  value={form.evaluationReason}
                  onChange={(e) => setForm((f) => ({ ...f, evaluationReason: e.target.value }))}
                >
                  {EVAL_REASONS.map((reason) => (
                    <option key={reason}>{reason}</option>
                  ))}
                </select>
              </Field>
              <Field label="تاريخ المحادثة">
                <input
                  className="input-dark"
                  type="datetime-local"
                  value={form.conversationDate}
                  onChange={(e) => setForm((f) => ({ ...f, conversationDate: e.target.value }))}
                />
              </Field>
              <Field label="هل تحولت المحادثة لعملية بيع؟">
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setForm((f) => ({ ...f, convertedToSale: 'yes' }))}
                    className={`input-dark flex-1 text-sm font-black ${form.convertedToSale === 'yes' ? 'ring-2 ring-emerald-400' : ''}`}
                  >
                    نعم، اتحولت لبيع
                  </button>
                  <button
                    type="button"
                    onClick={() => setForm((f) => ({ ...f, convertedToSale: 'no', invoiceNo: '' }))}
                    className={`input-dark flex-1 text-sm font-black ${form.convertedToSale === 'no' ? 'ring-2 ring-rose-400' : ''}`}
                  >
                    لا، مش دلوقتي
                  </button>
                </div>
              </Field>
              {form.convertedToSale === 'yes' ? (
                <Field label="رقم الفاتورة">
                  <input
                    className="input-dark"
                    value={form.invoiceNo}
                    onChange={(e) => setForm((f) => ({ ...f, invoiceNo: e.target.value }))}
                    placeholder="رقم فاتورة البيع الناتجة عن المحادثة"
                  />
                </Field>
              ) : null}
            </div>
          </section>

          <section className="stat-card space-y-3">
            <div className="section-title text-sm">العميل</div>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 w-4 h-4" />
                <input
                  className="input-dark pr-10"
                  value={custSearch}
                  onChange={(e) => setCustSearch(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && loadCustomersHits()}
                  placeholder="ابحث بكود العميل أو الاسم أو الهاتف"
                />
              </div>
              <button type="button" onClick={loadCustomersHits} className="btn-secondary">
                بحث
              </button>
            </div>
            {custSearched && custHits.length === 0 ? (
              <p className="text-xs font-bold text-amber-400">
                مفيش عميل مطابق. لو الكود ده متأكد منه، سجّل خروج ودخول تاني وجرب.
              </p>
            ) : null}
            {custHits.length > 0 && (
              <div className="grid md:grid-cols-2 gap-2">
                {custHits.map((customer) => (
                  <button
                    key={customer.id}
                    type="button"
                    className="rounded-xl border border-[#2d4063] bg-[#16253f] p-3 text-right hover:border-teal-500/40"
                    onClick={() => {
                      setForm((f) => ({
                        ...f,
                        ...reviewCustomerFieldsFromRecord({
                          id: customer.id,
                          code: customer.customer_code,
                          name: customer.name,
                          phone: customer.phone,
                        }),
                        customerType: customer.segment || '',
                      }));
                      setCustSearch(customer.name || customer.customer_code || '');
                      setCustHits([]);
                      setCustSearched(false);
                    }}
                  >
                    <div className="text-white font-semibold text-sm">
                      {customer.name || 'عميل بدون اسم'}
                    </div>
                    <div className="text-slate-300 text-xs mt-1">
                      {customer.customer_code || 'بدون كود'} - {customer.phone || 'بدون هاتف'}
                    </div>
                  </button>
                ))}
              </div>
            )}
            {customerLocked ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-teal-500/30 bg-teal-500/10 p-2 text-xs font-bold text-teal-100">
                <span>عميل معتمد: الاسم والكود والهاتف من نفس سجل العميل ولا تُعدَّل يدويًا.</span>
                <button
                  type="button"
                  className="btn-secondary text-xs"
                  onClick={() => setForm((f) => ({ ...f, ...clearedReviewCustomerFields(), customerType: '' }))}
                >
                  تغيير العميل
                </button>
              </div>
            ) : form.customerName || form.customerCode || form.customerPhone ? (
              <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 p-2 text-xs font-bold text-amber-100">
                عميل غير محسوم: البيانات المكتوبة تُحفظ كلقطة نصية بدون هوية عميل. اختر العميل من البحث لربطه.
              </div>
            ) : null}
            <div className="grid md:grid-cols-3 gap-3">
              <Field label="اسم العميل">
                <input
                  className="input-dark"
                  value={form.customerName}
                  readOnly={customerLocked}
                  onChange={(e) => setForm((f) => ({ ...f, customerName: e.target.value }))}
                />
              </Field>
              <Field label="كود العميل">
                <input
                  className="input-dark"
                  value={form.customerCode}
                  readOnly={customerLocked}
                  onChange={(e) => setForm((f) => ({ ...f, customerCode: e.target.value }))}
                />
              </Field>
              <Field label="هاتف العميل">
                <input
                  className="input-dark"
                  value={form.customerPhone}
                  readOnly={customerLocked}
                  onChange={(e) => setForm((f) => ({ ...f, customerPhone: e.target.value }))}
                />
              </Field>
            </div>
          </section>

          <section className="stat-card space-y-3">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
              <div className="section-title text-sm">توقيت الرد والمتابعة</div>
              <button
                type="button"
                onClick={applyTiming}
                className="btn-secondary flex items-center gap-2"
              >
                <CheckCircle2 size={16} />
                تطبيق التوقيت على البنود
              </button>
            </div>
            <div className="grid md:grid-cols-4 gap-3">
              <Field label="أول رسالة من العميل">
                <input
                  className="input-dark"
                  type="datetime-local"
                  value={form.firstCustomerMessageAt}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, firstCustomerMessageAt: e.target.value }))
                  }
                />
              </Field>
              <Field label="أول رد من الموظف">
                <input
                  className="input-dark"
                  type="datetime-local"
                  value={form.firstStaffReplyAt}
                  onChange={(e) => setForm((f) => ({ ...f, firstStaffReplyAt: e.target.value }))}
                />
              </Field>
              <Field label="وعد بالمتابعة؟">
                <select
                  className="input-dark"
                  value={form.followUpPromised ? 'yes' : 'no'}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, followUpPromised: e.target.value === 'yes' }))
                  }
                >
                  <option value="no">لا</option>
                  <option value="yes">نعم</option>
                </select>
              </Field>
              <Info
                label="مدة أول رد"
                value={responseMinutes == null ? 'غير محسوبة' : `${responseMinutes} دقيقة`}
              />
              {form.followUpPromised && (
                <>
                  <Field label="وقت الوعد بالمتابعة">
                    <input
                      className="input-dark"
                      type="datetime-local"
                      value={form.followUpPromisedAt}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, followUpPromisedAt: e.target.value }))
                      }
                    />
                  </Field>
                  <Field label="وقت الرجوع للعميل">
                    <input
                      className="input-dark"
                      type="datetime-local"
                      value={form.followUpReturnedAt}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, followUpReturnedAt: e.target.value }))
                      }
                    />
                  </Field>
                  <Info
                    label="مدة الرجوع"
                    value={
                      followupDelayMinutes == null ? 'لم يرجع' : `${followupDelayMinutes} دقيقة`
                    }
                  />
                </>
              )}
            </div>
          </section>

          <section id="review-criteria-section" className="space-y-3">
            {ACTIVE_REVIEW_CRITERIA.map((criterion) => {
              const itemState = reviewState[criterion.key] ?? { applies: criterion.defaultApplies, choice: criterion.defaultChoice, notes: '' };
              const suggestion = smartSnapshot?.officialReviewDraft?.criteria.find(
                (c) => c.criterionKey === criterion.key
              );
              return (
                <div
                  key={criterion.key}
                  className={`stat-card border ${itemState.applies ? 'border-teal-500/20' : 'border-[#2d4063]'}`}
                >
                  <div className="flex flex-col md:flex-row md:items-start gap-3">
                    <div className="flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <div className="text-white font-bold text-sm">{criterion.label}</div>
                        <span className="badge-info text-xs">{criterion.maxPoints} نقطة</span>
                        {!itemState.applies && (
                          <span className="badge-muted text-xs">لا ينطبق</span>
                        )}
                      </div>
                      <p className="text-slate-300 text-xs mt-1 leading-relaxed">
                        {criterion.hint}
                      </p>
                    </div>
                    <label className="flex items-center gap-2 text-sm text-slate-200">
                      <input
                        type="checkbox"
                        checked={itemState.applies}
                        onChange={(e) => setCriterionApplies(criterion.key, e.target.checked)}
                      />
                      ينطبق
                    </label>
                  </div>
                  {suggestion && (
                    <div
                      className={`mt-3 rounded-lg border px-3 py-2 text-xs ${
                        suggestion.status === 'confident'
                          ? 'border-emerald-500/25 bg-emerald-950/20 text-emerald-100'
                          : suggestion.status === 'review_required'
                            ? 'border-amber-500/25 bg-amber-950/20 text-amber-100'
                            : 'border-slate-600/40 bg-slate-900/20 text-slate-400'
                      }`}
                    >
                      <div className="flex items-center gap-2 flex-wrap font-bold">
                        <span>اقتراح النظام الذكي:</span>
                        <span>
                          {suggestion.status === 'unsupported'
                            ? 'لا يوجد أساس كافٍ للاقتراح'
                            : `${suggestion.suggestedLabel} — ثقة ${suggestion.confidence}%`}
                        </span>
                        {suggestion.status === 'confident' && (
                          <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px]">تم التعبئة تلقائيًا</span>
                        )}
                        {suggestion.status === 'review_required' && (
                          <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px]">يحتاج مراجعتك</span>
                        )}
                      </div>
                      <p className="mt-1 leading-relaxed opacity-90">{suggestion.reason}</p>
                      {suggestion.evidenceMessageIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() => showCriterionEvidence(suggestion.evidenceMessageIds)}
                          className="mt-1 text-[11px] font-bold underline underline-offset-2 hover:opacity-80"
                        >
                          عرض الدليل ({suggestion.evidenceMessageIds.length})
                        </button>
                      )}
                    </div>
                  )}
                  {itemState.applies && (
                    <div className="grid md:grid-cols-2 gap-3 mt-4">
                      <select
                        className="input-dark"
                        value={itemState.choice}
                        onChange={(e) => setCriterionChoice(criterion.key, e.target.value)}
                      >
                        {criterion.choices.map((choice) => (
                          <option key={choice.value} value={choice.value}>
                            {choice.label} - {choice.pointsEarned}/{criterion.maxPoints}
                          </option>
                        ))}
                      </select>
                      <input
                        className="input-dark"
                        value={itemState.notes || ''}
                        onChange={(e) => setCriterionNotes(criterion.key, e.target.value)}
                        placeholder="ملاحظة على البند (اختياري)"
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </section>

          <section className="stat-card border border-red-500/20 space-y-3">
            <div className="flex items-center gap-2 text-red-300 font-bold">
              <AlertTriangle size={18} />
              الأخطاء الجسيمة والخصومات الإضافية
            </div>
            <div className="grid md:grid-cols-2 gap-2">
              {(
                Object.entries(SEVERE_ERRORS) as Array<
                  [SevereErrorKey, (typeof SEVERE_ERRORS)[SevereErrorKey]]
                >
              ).map(([key, error]) => (
                <label
                  key={key}
                  className="flex items-center gap-2 rounded-xl border border-[#2d4063] bg-[#16253f] p-3 text-sm text-slate-200"
                >
                  <input
                    type="checkbox"
                    checked={severeErrors[key]}
                    onChange={(e) => setSevere(key, e.target.checked)}
                  />
                  <span className="flex-1">{error.label}</span>
                  <span className="text-red-300 font-bold num">{error.points}</span>
                </label>
              ))}
            </div>
          </section>

          <section className="stat-card border border-teal-500/30 bg-teal-500/5 space-y-4">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="text-teal-400" size={20} />
              <h2 className="text-white font-bold text-lg">ملخص تقييم المحادثة</h2>
            </div>

            <div className="grid md:grid-cols-3 gap-3">
              <Info
                label="الدكتور"
                value={
                  selectedStaff
                    ? `${selectedStaff.name} - ${selectedStaff.branch}`
                    : 'لم يتم الاختيار'
                }
              />
              <Info label="العميل" value={form.customerName || 'غير محدد'} />
              <Info label="المراجع" value={selectedReviewer ? selectedReviewer.name : 'غير محدد'} />
              <Info
                label="تحولت لعملية بيع؟"
                value={
                  form.convertedToSale === 'yes'
                    ? 'نعم'
                    : form.convertedToSale === 'no'
                      ? 'لا'
                      : 'لم يتحدد'
                }
              />
              <Info label="رقم الفاتورة" value={form.invoiceNo || 'غير مسجل'} />
              <Info label="نوع المحادثة" value={form.evaluationKind} />
              <Info label="دورة النقاط" value={monthCycle} />
            </div>

            <ReviewItemsTable items={result.reviewItems} />

            <div className="grid md:grid-cols-5 gap-3">
              <Metric label="المطبقة" value={`${result.totalApplicableItems}`} tone="teal" />
              <Metric
                label="غير المطبقة"
                value={`${result.totalNotApplicableItems}`}
                tone="slate"
              />
              <Metric label="المكتسبة" value={`${result.earnedPoints}`} tone="teal" />
              <Metric label="الممكنة" value={`${result.totalApplicablePoints}`} tone="blue" />
              <Metric
                label="الدرجة الرسمية المقترحة"
                value={`${result.finalScore}/100`}
                tone={result.finalScore >= 90 ? 'teal' : result.finalScore >= 70 ? 'amber' : 'red'}
              />
            </div>

            <div className="grid md:grid-cols-2 gap-3">
              <div className="rounded-2xl bg-[#16253f] border border-[#2d4063] p-5 text-center">
                <div className="text-slate-300 text-sm">الدرجة الرسمية المقترحة</div>
                <div className="text-[10px] text-slate-500">
                  {salesJourneyResult ? 'محسوبة بمعيار رحلة البيع' : 'محسوبة من بنود التقييم'} — تصبح رسمية بعد حفظك
                </div>
                <div
                  className={`num text-5xl font-black mt-2 ${result.finalScore >= 90 ? 'text-teal-400' : result.finalScore >= 70 ? 'text-amber-400' : 'text-red-400'}`}
                >
                  {result.finalScore}
                </div>
                <div className="text-slate-300 text-xs mt-1">من 100 - {result.level}</div>
              </div>
              <div className="rounded-2xl bg-[#16253f] border border-[#2d4063] p-5 text-center">
                <div className="text-slate-300 text-sm">تأثير النقاط المقترح</div>
                <div className="text-[10px] font-black text-amber-300">
                  لا يتم تطبيقه إلا بعد الاعتماد البشري (Human Approval) بالحفظ
                </div>
                <div
                  className={`num text-5xl font-black mt-2 ${result.doctorPointsImpact >= 0 ? 'text-teal-400' : 'text-red-400'}`}
                >
                  {result.impactLabel}
                </div>
                <div className="text-slate-300 text-xs mt-1">قبل تكرار نفس الخطأ داخل الدورة</div>
              </div>
            </div>

            <div className="rounded-xl bg-[#16253f] border border-[#2d4063] p-4 text-sm text-slate-200 leading-relaxed space-y-2">
              <div>
                <span className="text-slate-400">سبب التأثير:</span> {result.impactReason}
              </div>
              <div>
                <span className="text-slate-400">أهم سبب للخصم:</span>{' '}
                {result.mainNegativeReason || 'لا يوجد'}
              </div>
              <div>
                <span className="text-slate-400">أهم نقطة إيجابية:</span>{' '}
                {result.mainPositiveReason || 'لا يوجد'}
              </div>
              <div>
                <span className="text-slate-400">خصومات إضافية:</span>{' '}
                {result.extraPenalties.length
                  ? result.extraPenalties.map((p) => `${p.label} (${p.points})`).join('، ')
                  : 'لا توجد'}
              </div>
            </div>

            <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 p-4">
              <div className="text-amber-300 font-bold text-sm mb-2">التوصية التدريبية</div>
              <p className="text-slate-100 text-sm leading-relaxed">{finalTraining}</p>
              <textarea
                className="input-dark mt-3 min-h-20"
                value={form.trainingRecommendationManual}
                onChange={(e) =>
                  setForm((f) => ({ ...f, trainingRecommendationManual: e.target.value }))
                }
                placeholder="تعديل التوصية يدويًا عند الحاجة"
              />
            </div>

            <textarea
              className="input-dark min-h-24"
              value={form.reviewerNotes}
              onChange={(e) => setForm((f) => ({ ...f, reviewerNotes: e.target.value }))}
              placeholder="ملاحظات المراجع النهائية"
            />

            {repeatInfo && result.repeatErrorType && (
              <div className="rounded-xl bg-red-500/10 border border-red-500/25 p-3 text-red-200 text-sm">
                تم اكتشاف تكرار داخل الدورة: السابق {repeatInfo.count} مرة، المضاعف المطبق x
                {repeatInfo.multiplier}.
              </div>
            )}

            <button
              type="button"
              onClick={save}
              disabled={saving}
              className="btn-primary w-full justify-center text-base py-4 flex items-center gap-2"
            >
              <Save size={18} />
              {saving ? 'جاري حفظ التقييم...' : 'حفظ التقييم'}
            </button>
          </section>
        </>
      ) : null}

      {selectedReview && (
        <ReviewDetailsModal
          row={selectedReview}
          onClose={closeSelectedReview}
          onEdit={() => {
            // Opening the editor is never "close current review": it moves to the canonical edit
            // route for the same id instead of stripping ?id= (which remounted the form).
            const reviewId = selectedReview.id;
            if (!reviewId) {
              openEdit(selectedReview);
              closeSelectedReview();
              return;
            }
            setSelectedReview(null);
            setSelectedReviewId(null);
            if (editRouteId !== reviewId) navigate(reviewEditPath(reviewId));
            else openEdit(selectedReview);
          }}
          onManagerReview={() => {
            openManagerReview(selectedReview);
            closeSelectedReview();
          }}
          canEdit={canEditReviews}
          canApprove={canApproveReviews}
        />
      )}

      {editingReview && (
        <Modal title="تعديل تقييم المحادثة بالكامل - المدير العام" onClose={closeEditor}>
          <div className="rounded-xl border border-amber-400/25 bg-amber-500/10 p-3 text-sm text-amber-100">
            أي تعديل هنا يعيد احتساب الدرجة وتأثير النقاط من البنود نفسها، ويتم تسجيل سبب التعديل وسجل المراجعة.
          </div>
          {editIsVersioned ? (
            <div className="rounded-xl border border-sky-400/25 bg-sky-500/10 p-3 text-sm text-sky-100">
              هذا تقييم آلي أو نسخة تصحيح سابقة: الحفظ ينشئ نسخة تصحيح جديدة باسمك وتصبح هي التقييم الحالي، والتقييم
              الأصلي يبقى محفوظًا كسجل. بيانات المحادثة والعميل والفرع تُنقل من الدليل الأصلي ولا تُعدَّل هنا.
            </div>
          ) : null}

          <div className="grid gap-3 md:grid-cols-3">
            <Field label="المراجع / من قام بالتقييم">
              <select
                className="input-dark"
                value={editForm.reviewer_id} disabled={editIsVersioned}
                onChange={(e) => {
                  const selected = mergeStaffChoices(staff).find((item) => item.id === e.target.value);
                  setEditForm((f) => ({
                    ...f,
                    reviewer_id: e.target.value,
                    reviewer_name: selected?.name || f.reviewer_name,
                    reviewer_role: selected?.role || f.reviewer_role,
                  }));
                }}
              >
                <option value="">اختيار بالاسم يدويًا</option>
                {mergeStaffChoices(staff).map((item) => (
                  <option key={item.id} value={item.id}>{item.name} — {item.role}</option>
                ))}
              </select>
            </Field>
            <Field label="اسم المراجع الظاهر">
              <input className="input-dark" value={editForm.reviewer_name} disabled={editIsVersioned} onChange={(e) => setEditForm((f) => ({ ...f, reviewer_name: e.target.value }))} />
            </Field>
            <Field label="دور المراجع">
              <input className="input-dark" value={editForm.reviewer_role} disabled={editIsVersioned} onChange={(e) => setEditForm((f) => ({ ...f, reviewer_role: e.target.value }))} />
            </Field>

            <Field label="الدكتور / الموظف">
              <select
                className="input-dark"
                value={editForm.staff_id}
                onChange={(e) => {
                  const selected = mergeStaffChoices(staff).find((item) => item.id === e.target.value);
                  setEditForm((f) => ({
                    ...f,
                    staff_id: e.target.value,
                    staff_name: selected?.name || f.staff_name,
                    staff_role: selected?.role || f.staff_role,
                    // The conversation's source branch never follows the responsible staff's home branch.
                  }));
                }}
              >
                <option value="">اختيار بالاسم يدويًا</option>
                {mergeStaffChoices(staff).map((item) => (
                  <option key={item.id} value={item.id}>{item.name} — {item.branch}</option>
                ))}
              </select>
            </Field>
            <Field label="اسم الدكتور الظاهر">
              {/* Derived from the selected staff id (never typed): the name always belongs to that staff. */}
              <input className="input-dark" value={editForm.staff_name} readOnly disabled />
            </Field>
            <Field label="فرع المحادثة (ثابت)">
              <input className="input-dark" value={editForm.branch} readOnly disabled />
              <div className="mt-1 text-xs text-gray-400">
                فرع المحادثة يبقى كما هو حتى لو تم تغيير الموظف المسؤول لموظف من فرع آخر.
              </div>
            </Field>
            {editingReview?.customer_id ? (
              <div className="md:col-span-3 text-xs font-bold text-teal-200">
                العميل معتمد بهوية ثابتة: الاسم والكود والهاتف لا تُعدَّل من هنا.
              </div>
            ) : null}
            <Field label="اسم العميل">
              <input className="input-dark" value={editForm.customer_name} disabled={editIsVersioned || Boolean(editingReview?.customer_id)} onChange={(e) => setEditForm((f) => ({ ...f, customer_name: e.target.value }))} />
            </Field>
            <Field label="كود العميل">
              <input className="input-dark" value={editForm.customer_code} disabled={editIsVersioned || Boolean(editingReview?.customer_id)} onChange={(e) => setEditForm((f) => ({ ...f, customer_code: e.target.value }))} />
            </Field>
            <Field label="هاتف العميل">
              <input className="input-dark" value={editForm.customer_phone} disabled={editIsVersioned || Boolean(editingReview?.customer_id)} onChange={(e) => setEditForm((f) => ({ ...f, customer_phone: e.target.value }))} />
            </Field>
            <Field label="نوع المحادثة">
              <select className="input-dark" value={editForm.evaluation_kind} disabled={editIsVersioned} onChange={(e) => setEditForm((f) => ({ ...f, evaluation_kind: e.target.value }))}>
                {EVAL_KINDS.map((kind) => <option key={kind} value={kind}>{kind}</option>)}
              </select>
            </Field>
            <Field label="سبب التقييم">
              <select className="input-dark" value={editForm.evaluation_reason} onChange={(e) => setEditForm((f) => ({ ...f, evaluation_reason: e.target.value }))}>
                {EVAL_REASONS.map((reason) => <option key={reason} value={reason}>{reason}</option>)}
              </select>
            </Field>
            <Field label="تاريخ المحادثة">
              <input type="datetime-local" className="input-dark" value={editForm.conversation_date} disabled={editIsVersioned} onChange={(e) => setEditForm((f) => ({ ...f, conversation_date: e.target.value }))} />
            </Field>
            <Field label="رقم الفاتورة">
              <input className="input-dark" value={editForm.invoice_number} disabled={editIsVersioned} onChange={(e) => setEditForm((f) => ({ ...f, invoice_number: e.target.value }))} />
            </Field>
          </div>

          <div className="space-y-3">
            <div className="section-title text-sm">بنود التقييم كاملة</div>
            {REVIEW_CRITERIA.filter((criterion) => !isRetiredCriterion(criterion.key) || editReviewState[criterion.key]?.applies).map((criterion) => {
              const itemState = editReviewState[criterion.key] ?? { applies: criterion.defaultApplies, choice: criterion.defaultChoice, notes: '' };
              return (
                <div key={criterion.key} className={`rounded-xl border p-3 ${itemState.applies ? 'border-teal-500/25 bg-teal-500/5' : 'border-slate-700 bg-slate-900/30'}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-black text-white">{criterion.label}</div>
                      <div className="text-xs text-slate-400">{criterion.hint}</div>
                    </div>
                    <label className="flex items-center gap-2 text-sm text-slate-200">
                      <input
                        type="checkbox"
                        checked={itemState.applies}
                        onChange={(e) => setEditReviewState((current) => ({ ...current, [criterion.key]: { ...current[criterion.key], applies: e.target.checked } }))}
                      />
                      ينطبق
                    </label>
                  </div>
                  {itemState.applies ? (
                    <div className="mt-3 grid gap-3 md:grid-cols-2">
                      <select
                        className="input-dark"
                        value={itemState.choice}
                        onChange={(e) => setEditReviewState((current) => ({ ...current, [criterion.key]: { ...current[criterion.key], choice: e.target.value } }))}
                      >
                        {criterion.choices.map((choice) => (
                          <option key={choice.value} value={choice.value}>{choice.label} - {choice.pointsEarned}/{criterion.maxPoints}</option>
                        ))}
                      </select>
                      <input
                        className="input-dark"
                        value={itemState.notes || ''}
                        onChange={(e) => setEditReviewState((current) => ({ ...current, [criterion.key]: { ...current[criterion.key], notes: e.target.value } }))}
                        placeholder="ملاحظة على البند"
                      />
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>

          <div className="rounded-xl border border-red-500/25 bg-red-500/5 p-4">
            <div className="mb-3 font-black text-red-200">الأخطاء الجسيمة والخصومات الإضافية</div>
            <div className="grid gap-2 md:grid-cols-2">
              {(Object.entries(SEVERE_ERRORS) as Array<[SevereErrorKey, (typeof SEVERE_ERRORS)[SevereErrorKey]]>).map(([key, error]) => (
                <label key={key} className="flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-950/30 p-3 text-sm text-slate-100">
                  <input type="checkbox" checked={editSevereErrors[key]} onChange={(e) => setEditSevereErrors((current) => ({ ...current, [key]: e.target.checked }))} />
                  <span className="flex-1">{error.label}</span>
                  <span className="num font-black text-red-300">{error.points}</span>
                </label>
              ))}
            </div>
          </div>

          {(() => {
            const recalculated = evaluateConversationReview(editReviewState, editSevereErrors, '');
            const repeatMultiplier = Math.max(1, Number(editingReview.repeat_multiplier || 1) || 1);
            const finalImpact = recalculated.doctorPointsImpact < 0
              ? -Math.min(Math.abs(recalculated.doctorPointsImpact) * repeatMultiplier, Math.abs(MAX_CONVERSATION_PENALTY))
              : recalculated.doctorPointsImpact;
            return (
              <div className="grid gap-3 md:grid-cols-3">
                <Metric label="النتيجة بعد التعديل" value={`${recalculated.finalScore}/100`} tone={recalculated.finalScore >= 90 ? 'teal' : recalculated.finalScore >= 70 ? 'amber' : 'red'} />
                <Metric label="تأثير النقاط الجديد" value={finalImpact > 0 ? `+${finalImpact}` : `${finalImpact}`} tone={finalImpact >= 0 ? 'teal' : 'red'} />
                <Metric label="البنود المطبقة" value={`${recalculated.totalApplicableItems}`} tone="blue" />
              </div>
            );
          })()}

          <Field label="ملاحظات المراجع بعد التعديل">
            <textarea className="input-dark min-h-24" value={editForm.reviewer_notes} onChange={(e) => setEditForm((f) => ({ ...f, reviewer_notes: e.target.value }))} />
          </Field>
          <Field label="التوصية التدريبية">
            <textarea className="input-dark min-h-24" value={editForm.training_recommendation} onChange={(e) => setEditForm((f) => ({ ...f, training_recommendation: e.target.value }))} />
          </Field>
          <Field label="سبب تعديل المدير العام — إجباري">
            <textarea
              className="input-dark min-h-20"
              value={editForm.manager_note}
              onChange={(e) => setEditForm((f) => ({ ...f, manager_note: e.target.value }))}
              placeholder="مثال: بعد مراجعة المحادثة تم تصحيح بند فهم طلب العميل واسم المراجع"
            />
          </Field>
          <button
            type="button"
            onClick={async () => {
              if (await saveEdit()) finishEditorClose();
            }}
            disabled={saving}
            className="btn-primary w-full justify-center flex items-center gap-2"
          >
            <ShieldCheck size={18} />
            {saving ? 'جاري حفظ وإعادة احتساب التقييم...' : 'حفظ التعديل الكامل'}
          </button>
        </Modal>
      )}

      {managerReviewTarget && (
        <Modal
          title="تقييم مدير خدمة العملاء / المراجع"
          onClose={() => setManagerReviewTarget(null)}
        >
          <div className="rounded-xl bg-[#16253f] border border-[#2d4063] p-3 text-sm text-slate-200">
            <div>
              المراجع:{' '}
              <b className="text-white">{reviewerDisplayName(managerReviewTarget)}</b>
            </div>
            <div>
              التقييم المرتبط:{' '}
              {managerReviewTarget.staff_name || managerReviewTarget.doctor_name || '-'} -{' '}
              {managerReviewTarget.final_score || managerReviewTarget.total_score || 0}/100
            </div>
          </div>
          <Field label="تقييم المراجع من 100">
            <input
              className="input-dark"
              type="number"
              min={0}
              max={100}
              value={managerForm.score}
              onChange={(e) => setManagerForm((f) => ({ ...f, score: e.target.value }))}
            />
          </Field>
          <Field label="نقاط قوة في تقييم المراجع">
            <textarea
              className="input-dark min-h-20"
              value={managerForm.strengths}
              onChange={(e) => setManagerForm((f) => ({ ...f, strengths: e.target.value }))}
            />
          </Field>
          <Field label="نقاط تحتاج تحسين">
            <textarea
              className="input-dark min-h-20"
              value={managerForm.improvements}
              onChange={(e) => setManagerForm((f) => ({ ...f, improvements: e.target.value }))}
            />
          </Field>
          <Field label="ملاحظات المدير العام">
            <textarea
              className="input-dark min-h-24"
              value={managerForm.notes}
              onChange={(e) => setManagerForm((f) => ({ ...f, notes: e.target.value }))}
            />
          </Field>
          <button
            type="button"
            onClick={saveManagerReview}
            disabled={managerSaving}
            className="btn-primary w-full justify-center flex items-center gap-2"
          >
            <UserCheck size={18} />
            حفظ تقييم المراجع
          </button>
        </Modal>
      )}
    </div>
  );
}

function ReviewDetailsModal({
  row,
  onClose,
  onEdit,
  onManagerReview,
  canEdit,
  canApprove,
}: {
  row: ConversationReviewHistoryRow;
  onClose: () => void;
  onEdit: () => void;
  onManagerReview: () => void;
  canEdit: boolean;
  canApprove: boolean;
}) {
  const items = rowReviewItems(row);
  const raw = normalizeRawScores(row.raw_scores);
  const severe = raw?.severe_errors || {};
  const activeSevere = (Object.entries(SEVERE_ERRORS) as Array<[SevereErrorKey, (typeof SEVERE_ERRORS)[SevereErrorKey]]>)
    .filter(([key]) => Boolean(severe[key]));
  // A superseded/reconciled version opened by its id is lineage, never the official review:
  // it is labelled as such and offers no edit or approval.
  const superseded = row.is_current === false;
  const showEdit = canEdit && !superseded;
  const showApprove = canApprove && !superseded;
  return (
    <Modal title="تفاصيل تقييم المحادثة كاملة" onClose={onClose}>
      <ReviewCanonicalIdentity row={row} />
      {superseded ? (
        <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 p-3 text-sm font-bold text-amber-100">
          هذه نسخة سابقة غير معتمدة من التقييم (تم استبدالها)، ولا تدخل في النتائج أو النقاط.
        </div>
      ) : null}
      <div className="grid md:grid-cols-3 gap-3">
        <Info label="الدكتور / الموظف" value={row.staff_name || row.doctor_name || 'غير محدد'} />
        <Info label="المراجع" value={reviewerDisplayName(row)} />
        <Info label="العميل" value={row.customer_name || 'غير محدد'} />
        <Info label="الفرع" value={row.branch || '-'} />
        <Info label="رقم الفاتورة" value={row.invoice_number || '-'} />
        <Info label="التاريخ" value={formatDateTime(row.conversation_date || row.created_at)} />
        <Info label="النوع" value={conversationReviewKindLabel(row)} />
        <Info label="النتيجة" value={`${scoreOf(row)}/100`} />
        <Info label="تأثير النقاط" value={`${impactOf(row)}`} />
      </div>
      <div className="rounded-xl bg-[#16253f] border border-[#2d4063] p-4 text-sm text-slate-200 leading-relaxed space-y-2">
        <div>
          <span className="text-slate-400">أهم سبب خصم:</span>{' '}
          {row.main_negative_reason || 'لا يوجد'}
        </div>
        <div>
          <span className="text-slate-400">أهم نقطة إيجابية:</span>{' '}
          {row.main_positive_reason || 'لا يوجد'}
        </div>
        <div>
          <span className="text-slate-400">ملاحظات المراجع:</span> {row.reviewer_notes || '-'}
        </div>
        <div>
          <span className="text-slate-400">التوصية التدريبية:</span>{' '}
          {row.training_recommendation || '-'}
        </div>
        {row.manager_review_score && (
          <div>
            <span className="text-slate-400">تقييم المدير للمراجع:</span> {row.manager_review_score}
            /100 - {row.manager_review_notes || ''}
          </div>
        )}
      </div>
      <ReviewItemsTable items={items} />
      {activeSevere.length ? (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4">
          <div className="mb-2 font-black text-red-200">الأخطاء الجسيمة المسجلة</div>
          <div className="grid gap-2 md:grid-cols-2">
            {activeSevere.map(([key, error]) => (
              <div key={key} className="rounded-lg border border-red-400/20 bg-slate-950/30 p-3 text-sm text-slate-100">
                {error.label} <span className="num font-black text-red-300">{error.points}</span>
              </div>
            ))}
          </div>
        </div>
      ) : null}
      {showEdit || showApprove ? (
        <div className="grid md:grid-cols-2 gap-2">
          {showEdit ? (
            <button
              type="button"
              onClick={onEdit}
              className="btn-secondary justify-center flex items-center gap-2"
            >
              <Pencil size={16} />
              تعديل تقييم المحادثة
            </button>
          ) : null}
          {showApprove ? (
            <button
              type="button"
              onClick={onManagerReview}
              className="btn-secondary justify-center flex items-center gap-2"
            >
              <UserCheck size={16} />
              تقييم المراجع
            </button>
          ) : null}
        </div>
      ) : null}
    </Modal>
  );
}

function ReviewItemsTable({ items }: { items: any[] }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-[#2d4063] bg-slate-950/30">
      <table className="w-full min-w-[760px] text-sm">
        <thead className="bg-slate-950 text-slate-50 border-b border-teal-500/30">
          <tr>
            <th className="p-3 text-right font-black">البند</th>
            <th className="p-3 text-right font-black">الحالة</th>
            <th className="p-3 text-right font-black">الاختيار</th>
            <th className="p-3 text-right font-black">النقاط</th>
            <th className="p-3 text-right font-black">ملاحظة</th>
          </tr>
        </thead>
        <tbody>
          {(items || []).map((item: any, index: number) => (
            <tr key={item.key || index} className="border-t border-[#2d4063]/70">
              <td className="p-3 text-white">{item.label || item.key || '-'}</td>
              <td className="p-3">
                {item.applies !== false ? (
                  <span className="badge-success text-xs">ينطبق</span>
                ) : (
                  <span className="badge-muted text-xs">لا ينطبق</span>
                )}
              </td>
              <td className="p-3 text-slate-200">
                {item.selectedOption || item.choice || 'لا ينطبق'}
              </td>
              <td className="p-3 text-slate-200 num">
                {item.pointsEarned != null ? `${item.pointsEarned}/${item.maxPoints ?? ''}` : '-'}
              </td>
              <td className="p-3 text-slate-300">{item.notes || '-'}</td>
            </tr>
          ))}
          {(!items || items.length === 0) && (
            <tr>
              <td colSpan={5} className="p-5 text-center text-slate-300">
                لا توجد بنود تفصيلية محفوظة لهذا التقييم.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function Modal({
  title,
  children,
  onClose,
}: {
  title: string;
  children: React.ReactNode;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[100] bg-slate-950/75 backdrop-blur-sm flex items-start justify-center p-4 overflow-y-auto"
      dir="rtl"
      role="dialog"
      aria-modal="true"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        className="w-full max-w-5xl rounded-3xl border border-teal-500/30 bg-[#0f1b2e] shadow-2xl p-5 space-y-4"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-[#2d4063] pb-3">
          <h2 className="text-white text-xl font-black">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-[#2d4063] p-2 text-slate-200 hover:bg-slate-800"
          >
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="space-y-1 text-sm">
      <span className="text-slate-200 font-semibold">{label}</span>
      {children}
    </label>
  );
}

function ReviewActions({
  row,
  canEdit,
  canApprove,
  onDetails,
  onEdit,
  onManagerReview,
}: {
  row: ConversationReviewHistoryRow;
  canEdit: boolean;
  canApprove: boolean;
  onDetails: (row: ConversationReviewHistoryRow) => void;
  onEdit: (row: ConversationReviewHistoryRow) => void;
  onManagerReview: (row: ConversationReviewHistoryRow) => void;
}) {
  return (
    <div
      className="flex min-w-[132px] flex-col gap-1.5"
      onClick={(event) => event.stopPropagation()}
    >
      <button
        type="button"
        className="inline-flex w-full items-center justify-center gap-1 rounded-lg border border-cyan-400/25 bg-cyan-500/10 px-2 py-1.5 text-[11px] font-black text-cyan-100 hover:bg-cyan-500/20"
        onClick={() => onDetails(row)}
      >
        <Eye size={13} /> التفاصيل
      </button>
      {canEdit || canApprove ? (
        <div className="grid grid-cols-2 gap-1">
          {canEdit ? (
            <button
              type="button"
              title="تعديل التقييم"
              className="inline-flex items-center justify-center gap-1 rounded-lg border border-violet-400/25 bg-violet-500/10 px-1.5 py-1.5 text-[10px] font-black text-violet-100 hover:bg-violet-500/20"
              onClick={() => onEdit(row)}
            >
              <Pencil size={12} /> تعديل
            </button>
          ) : null}
          {canApprove ? (
            <button
              type="button"
              title="تقييم المراجع"
              className="inline-flex items-center justify-center gap-1 rounded-lg border border-amber-400/25 bg-amber-500/10 px-1.5 py-1.5 text-[10px] font-black text-amber-100 hover:bg-amber-500/20"
              onClick={() => onManagerReview(row)}
            >
              <UserCheck size={12} /> المراجع
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-[#2d4063] bg-[#16253f] p-3">
      <div className="text-slate-300 text-xs">{label}</div>
      <div className="text-white font-bold text-sm mt-1">{value}</div>
    </div>
  );
}

function Metric({
  label,
  value,
  tone,
}: {
  label: string;
  value: string | number;
  tone: 'teal' | 'red' | 'amber' | 'blue' | 'slate';
}) {
  const toneClass =
    tone === 'teal'
      ? 'text-teal-300'
      : tone === 'red'
        ? 'text-red-300'
        : tone === 'amber'
          ? 'text-amber-300'
          : tone === 'blue'
            ? 'text-blue-300'
            : 'text-slate-100';
  return (
    <div className="stat-card py-4">
      <div className="text-slate-300 text-xs">{label}</div>
      <div className={`font-black num mt-1 text-xl ${toneClass}`}>{value}</div>
    </div>
  );
}
