import { readStoredStaffSessionToken, supabase } from '@/lib/supabase';

const ATTENDANCE_COMMAND_MESSAGES: Record<string, string> = {
  invalid_or_expired_staff_session: 'جلسة الدخول انتهت. سجّل الدخول وافتح اليوم مرة تانية.',
  not_authorized_for_attendance_inline_staff: 'حسابك لا يقدر يراجع حضور الموظف ده.',
  not_authorized_for_attendance_approval: 'اعتماد اليوم محتاج صلاحية اعتماد المرتبات.',
  not_authorized_for_attendance_inline_change: 'التعديل ده محتاج صلاحية إدارة حضور الموظف.',
  approved_attendance_cannot_be_rewritten: 'اليوم معتمد بالفعل. افتحه للتصحيح قبل تعديل البصمة أو الشيفت.',
  attendance_inline_route_not_supported: 'الحالة دي تحتاج مراجعة الحضور الكاملة حسب نظام الموظف.',
  attendance_inline_invalid_shift_times: 'راجع وقت بداية الشيفت ونهايته.',
  attendance_inline_existing_permission_range_conflict: 'فيه إذن مسجل في نفس الوقت. راجعه قبل إضافة إذن جديد.',
  attendance_inline_evidence_not_finalizable: 'حساب اليوم لسه غير جاهز للاعتماد. راجع اكتمال الشيفت والمزامنة.',
  attendance_inline_complete_evidence_required: 'فيه دليل حضور ناقص. راجع الدخول والخروج والجدول قبل الاعتماد.',
  payroll_finalized: 'مرتب الدورة مقفول. راجع مسار التسوية قبل تعديل اليوم.',
  attendance_transport_not_configured: 'خدمة اعتماد الحضور غير مفعّلة في النسخة دي.',
};

const ATTENDANCE_RESULT_UNCONFIRMED =
  'نتيجة الحفظ غير مؤكدة. حدّث اليوم وتأكد من حالته قبل إعادة إرسال نفس القرار.';

async function runAttendanceInlineCommand<T>(action: 'shift' | 'permission' | 'approve' | 'punch', staffId: string, date: string, payload: Record<string, unknown>): Promise<T> {
  const token = readStoredStaffSessionToken();
  if (!token) throw new Error('جلسة الدخول غير متاحة. أعد تسجيل الدخول.');
  try {
    let response: Response;
    try {
      response = await fetch('/api/attendance-inline-command', {
        method: 'POST', credentials: 'omit',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action, staffId, date, payload }),
        signal: AbortSignal.timeout(30_000),
      });
    } catch {
      throw new Error(ATTENDANCE_RESULT_UNCONFIRMED);
    }

    const result = await response.json().catch(() => null);
    if (!response.ok) {
      const code = typeof result?.error === 'string' ? result.error : '';
      const message = ATTENDANCE_COMMAND_MESSAGES[code];
      if (message) throw new Error(message);
      if (response.status >= 500) throw new Error(ATTENDANCE_RESULT_UNCONFIRMED);
      throw new Error(code || 'تعذر حفظ قرار الحضور. راجع بيانات اليوم وحاول مرة تانية.');
    }
    if (!result?.data) throw new Error(ATTENDANCE_RESULT_UNCONFIRMED);
    return result.data as T;
  } finally {
    markAttendanceTruthChanged();
  }
}

export type AttendanceResolutionRow = {
  id: string;
  staff_id: string;
  attendance_date: string;
  branch: string | null;
  first_in: string | null;
  last_out: string | null;
  total_hours: number | null;
  late_minutes: number | null;
  early_leave_minutes: number | null;
  status: string | null;
  source: string | null;
  schedule_id: string | null;
  scheduled_start_at: string | null;
  scheduled_end_at: string | null;
  candidate_hours: number | null;
  payroll_eligible_hours: number | null;
  resolution_status: string | null;
  resolution_version: number | null;
  resolution_snapshot: Record<string, unknown> | null;
  approved_at: string | null;
  approved_by_name: string | null;
  approval_note: string | null;
  resolution_origin: string | null;
  review_required: boolean;
  resolved_at: string | null;
  time_off_request_id: string | null;
  policy_version: string | null;
  sync_complete_through: string | null;
};

export type AttendanceImpactRow = {
  id: string;
  staff_id: string;
  attendance_date: string;
  event_type: string;
  source_resolution_id: string;
  source_time_off_request_id: string | null;
  policy_version: string | null;
  points_impact: number;
  incentive_impact: number;
  payroll_units_impact: number;
  monetary_impact: number;
  impact_status: string;
  evidence_snapshot: Record<string, unknown>;
  reversal_of: string | null;
  created_at: string;
  created_by?: string | null;
};

export async function listAttendanceResolutionQueue(args: {
  start: string;
  end: string;
  branch?: string | null;
  status?: string | null;
  triage?: 'all' | 'manager' | 'system';
  limit?: number;
}): Promise<AttendanceResolutionRow[]> {
  const { data, error } = await supabase.rpc('get_attendance_resolution_queue_v4', {
    p_start: args.start,
    p_end: args.end,
    p_branch: args.branch && args.branch !== 'الكل' ? args.branch : null,
    p_status: args.status || null,
    p_triage: args.triage || 'all',
    p_limit: args.limit ?? 300,
  });
  if (error) throw new Error(error.message);
  return (data || []) as AttendanceResolutionRow[];
}

export async function materializeAttendanceRange(args: {
  start: string;
  end: string;
  branch?: string | null;
}): Promise<Record<string, unknown>> {
  const { data, error } = await supabase.rpc('materialize_attendance_range_v2', {
    p_start: args.start,
    p_end: args.end,
    p_branch: args.branch && args.branch !== 'الكل' ? args.branch : null,
  });
  markAttendanceTruthChanged();
  if (error) throw new Error(error.message);
  return (data || {}) as Record<string, unknown>;
}

export async function approveAttendanceResolution(args: {
  staffId: string;
  date: string;
  payrollEligibleHours?: number | null;
  requireCompleteEvidence?: boolean;
  note: string;
}): Promise<AttendanceResolutionRow> {
  return runAttendanceInlineCommand<AttendanceResolutionRow>('approve', args.staffId, args.date, {
    hours: args.payrollEligibleHours ?? null, note: args.note, completeEvidence: args.requireCompleteEvidence ?? false,
  });
}

export async function listAttendanceImpactLedger(args: {
  staffId?: string | null;
  start?: string | null;
  end?: string | null;
  limit?: number;
} = {}): Promise<AttendanceImpactRow[]> {
  const { data, error } = await supabase.rpc('get_attendance_impact_ledger_v2', {
    p_staff_id: args.staffId || null,
    p_start: args.start || null,
    p_end: args.end || null,
    p_limit: args.limit ?? 300,
  });
  if (error) throw new Error(error.message);
  return (data || []) as AttendanceImpactRow[];
}

export async function reopenAttendanceResolution(args: {
  staffId: string;
  date: string;
  note: string;
}): Promise<AttendanceResolutionRow> {
  const { data, error } = await supabase.rpc('reopen_attendance_resolution_v1', {
    p_staff_id: args.staffId,
    p_attendance_date: args.date,
    p_note: args.note,
  });
  markAttendanceTruthChanged();
  if (error) throw new Error(error.message);
  return data as AttendanceResolutionRow;
}

export type AttendanceExceptionLane = 'manager' | 'system';
export type AttendanceReviewTriageCode = 'waiting' | 'auto' | 'manager' | 'system_repair' | string;
export type AttendanceReviewPriorityCode = 'P1' | 'P2' | 'P3' | 'former_staff';

export type AttendanceExceptionRow = {
  id: string;
  staff_id: string;
  staff_name: string;
  branch: string | null;
  staff_branch: string | null;
  staff_active: boolean;
  attendance_date: string;
  resolution_status: string | null;
  triage_code: AttendanceReviewTriageCode;
  queue_lane: AttendanceExceptionLane;
  review_lane: string | null;
  action_required: boolean;
  employee_fault: boolean;
  issue_group: string;
  issue_label: string;
  raw_events: number;
  first_in: string | null;
  last_out: string | null;
  late_minutes: number;
  early_leave_minutes: number;
  candidate_hours: number | null;
  payroll_eligible_hours: number | null;
  status: string | null;
  resolution_origin: string | null;
  policy_version: string | null;
  schedule_id: string | null;
  scheduled_start_at: string | null;
  scheduled_end_at: string | null;
  priority_code: AttendanceReviewPriorityCode | null;
  sort_rank: number | null;
  age_days: number | null;
  age_bucket: string | null;
  priority_reason: string | null;
};

export type AttendanceDiagnosticSummaryV1 = {
  total_cases: number;
  manager_cases: number;
  system_cases: number;
  auto_resolvable_cases?: number;
  manager_required_active_staff?: number;
  manager_required_former_staff?: number;
  manager_p1_active_staff?: number;
  manager_p2_active_staff?: number;
  manager_p3_active_staff?: number;
  system_repair_cases?: number;
  waiting_cases?: number;
  causes: Array<{
    code: string;
    label: string;
    owner: 'manager' | 'system' | string;
    cases: number;
  }>;
  generated_at: string;
};

export type AttendanceCommandCenterBundleV1 = {
  rows: AttendanceExceptionRow[];
  summary: AttendanceDiagnosticSummaryV1;
  generated_at: string;
};

const attendanceCommandCenterInFlight = new Map<string, Promise<AttendanceCommandCenterBundleV1>>();
// Bumped by every attendance mutation in this service: a read issued after a change must never join a request
// that started before it (it would show the pre-change queue). In-flight sharing only; nothing is cached.
let attendanceTruthEpoch = 0;
function markAttendanceTruthChanged() {
  attendanceTruthEpoch += 1;
}

function mapNullableNumber(value: unknown): number | null {
  if (value == null || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function mapAttendanceExceptionRow(row: Record<string, unknown>): AttendanceExceptionRow {
  const priorityCode = row.priority_code == null ? null : String(row.priority_code);
  return {
    id: String(row.resolution_id || ''),
    staff_id: String(row.staff_id || ''),
    staff_name: String(row.staff_name || row.staff_id || 'غير محدد'),
    branch: row.branch == null ? null : String(row.branch),
    staff_branch: row.staff_branch == null ? null : String(row.staff_branch),
    staff_active: row.staff_active == null ? true : Boolean(row.staff_active),
    attendance_date: String(row.attendance_date || ''),
    resolution_status: row.resolution_status == null ? null : String(row.resolution_status),
    triage_code: String(row.triage_code || (row.queue_lane === 'manager' ? 'manager' : 'system_repair')),
    queue_lane: (row.queue_lane === 'system' ? 'system' : 'manager') as AttendanceExceptionLane,
    review_lane: row.review_lane == null ? null : String(row.review_lane),
    action_required: Boolean(row.action_required),
    employee_fault: Boolean(row.employee_fault),
    issue_group: String(row.issue_group || 'other'),
    issue_label: String(row.issue_label || row.resolution_status || 'حالة تحتاج مراجعة'),
    raw_events: Number(row.raw_events || 0),
    first_in: row.first_in == null ? null : String(row.first_in),
    last_out: row.last_out == null ? null : String(row.last_out),
    late_minutes: Number(row.late_minutes || 0),
    early_leave_minutes: Number(row.early_leave_minutes || 0),
    candidate_hours: row.candidate_hours == null ? null : Number(row.candidate_hours),
    payroll_eligible_hours: row.payroll_eligible_hours == null ? null : Number(row.payroll_eligible_hours),
    status: row.status == null ? null : String(row.status),
    resolution_origin: row.resolution_origin == null ? null : String(row.resolution_origin),
    policy_version: row.policy_version == null ? null : String(row.policy_version),
    schedule_id: row.schedule_id == null ? null : String(row.schedule_id),
    scheduled_start_at: row.scheduled_start_at == null ? null : String(row.scheduled_start_at),
    scheduled_end_at: row.scheduled_end_at == null ? null : String(row.scheduled_end_at),
    priority_code: priorityCode === 'P1' || priorityCode === 'P2' || priorityCode === 'P3' || priorityCode === 'former_staff'
      ? priorityCode
      : null,
    sort_rank: mapNullableNumber(row.sort_rank),
    age_days: mapNullableNumber(row.age_days),
    age_bucket: row.age_bucket == null ? null : String(row.age_bucket),
    priority_reason: row.priority_reason == null ? null : String(row.priority_reason),
  };
}

export function isFormerAttendanceReviewRow(row: AttendanceExceptionRow): boolean {
  return row.staff_active === false || row.priority_code === 'former_staff';
}

export function compareAttendanceReviewPriority(a: AttendanceExceptionRow, b: AttendanceExceptionRow): number {
  const laneRank = (row: AttendanceExceptionRow) => {
    if (row.queue_lane !== 'manager') return 2;
    return isFormerAttendanceReviewRow(row) ? 1 : 0;
  };
  const laneDiff = laneRank(a) - laneRank(b);
  if (laneDiff !== 0) return laneDiff;

  const sortDiff = (a.sort_rank ?? 999) - (b.sort_rank ?? 999);
  if (sortDiff !== 0) return sortDiff;

  const ageDiff = (b.age_days ?? 0) - (a.age_days ?? 0);
  if (ageDiff !== 0) return ageDiff;

  const dateDiff = a.attendance_date.localeCompare(b.attendance_date);
  if (dateDiff !== 0) return dateDiff;

  const branchDiff = (a.staff_branch || a.branch || '').localeCompare(b.staff_branch || b.branch || '');
  if (branchDiff !== 0) return branchDiff;
  return a.staff_name.localeCompare(b.staff_name);
}

export async function getAttendanceCommandCenterBundleV1(args: {
  start: string;
  end: string;
  branch?: string | null;
}): Promise<AttendanceCommandCenterBundleV1> {
  const branch = args.branch && args.branch !== 'الكل' ? args.branch : null;
  const key = `${args.start}:${args.end}:${branch || 'all'}:${attendanceTruthEpoch}`;
  const existing = attendanceCommandCenterInFlight.get(key);
  if (existing) return existing;

  const request = (async () => {
    const { data, error } = await supabase.rpc('get_attendance_command_center_bundle_v1', {
      p_start: args.start,
      p_end: args.end,
      p_branch: branch,
      p_limit: 1000,
    });
    if (error) throw new Error(error.message);

    const payload = (data || {}) as Record<string, unknown>;
    const generatedAt = String(payload.generated_at || new Date().toISOString());
    const rows = Array.isArray(payload.rows)
      ? (payload.rows as Array<Record<string, unknown>>).map(mapAttendanceExceptionRow)
      : [];
    const rawSummary = payload.summary && typeof payload.summary === 'object'
      ? payload.summary as Record<string, unknown>
      : {};
    const rawCauses = Array.isArray(rawSummary.causes)
      ? rawSummary.causes as Array<Record<string, unknown>>
      : [];

    return {
      rows,
      summary: {
        total_cases: Number(rawSummary.total_cases || 0),
        manager_cases: Number(rawSummary.manager_cases || 0),
        system_cases: Number(rawSummary.system_cases || 0),
        auto_resolvable_cases: Number(rawSummary.auto_resolvable_cases || 0),
        manager_required_active_staff: Number(rawSummary.manager_required_active_staff || 0),
        manager_required_former_staff: Number(rawSummary.manager_required_former_staff || 0),
        manager_p1_active_staff: Number(rawSummary.manager_p1_active_staff || 0),
        manager_p2_active_staff: Number(rawSummary.manager_p2_active_staff || 0),
        manager_p3_active_staff: Number(rawSummary.manager_p3_active_staff || 0),
        system_repair_cases: Number(rawSummary.system_repair_cases || 0),
        waiting_cases: Number(rawSummary.waiting_cases || 0),
        causes: rawCauses.map((cause) => ({
          code: String(cause.code || ''),
          label: String(cause.label || cause.code || 'غير محدد'),
          owner: String(cause.owner || 'system'),
          cases: Number(cause.cases || 0),
        })),
        generated_at: generatedAt,
      },
      generated_at: generatedAt,
    };
  })();

  attendanceCommandCenterInFlight.set(key, request);
  try {
    return await request;
  } finally {
    if (attendanceCommandCenterInFlight.get(key) === request) {
      attendanceCommandCenterInFlight.delete(key);
    }
  }
}

export async function listAttendanceExceptionInbox(args: {
  start: string;
  end: string;
  branch?: string | null;
  lane?: AttendanceExceptionLane | 'all';
  limit?: number;
}): Promise<AttendanceExceptionRow[]> {
  const bundle = await getAttendanceCommandCenterBundleV1(args);
  const lane = args.lane || 'manager';
  const rows = lane === 'all'
    ? bundle.rows
    : bundle.rows.filter((row) => row.queue_lane === lane);
  return [...rows]
    .sort(compareAttendanceReviewPriority)
    .slice(0, Math.max(1, Math.min(args.limit ?? 300, 1000)));
}

export type AttendanceDiagnosticAction = {
  id: string;
  label: string;
};

export type AttendanceCaseDiagnosticV1 = {
  staff_id: string;
  staff_name: string;
  branch: string | null;
  date: string;
  root_cause_code: string;
  title: string;
  diagnosis: string;
  blocking_reason: string;
  owner: 'manager' | 'system' | 'schedule' | 'sync' | 'timeoff' | string;
  confidence: number;
  auto_fix_available: boolean;
  suggested_actions: AttendanceDiagnosticAction[];
  evidence: Record<string, unknown>;
  engine_version: string;
  generated_at: string;
};

export async function getAttendanceCaseDiagnosticV1(
  staffId: string,
  date: string
): Promise<AttendanceCaseDiagnosticV1> {
  const { data, error } = await supabase.rpc('attendance_case_diagnostic_v1', {
    p_staff_id: staffId,
    p_date: date,
  });
  if (error) throw new Error(error.message);
  return data as AttendanceCaseDiagnosticV1;
}

export async function getAttendanceDiagnosticSummaryV1(args: {
  start: string;
  end: string;
  branch?: string | null;
}): Promise<AttendanceDiagnosticSummaryV1> {
  const bundle = await getAttendanceCommandCenterBundleV1(args);
  return bundle.summary;
}

export type MissingPunchContextV1 = {
  staff_id: string;
  staff_name: string;
  branch: string | null;
  attendance_date: string;
  missing_type: 'check_in' | 'check_out';
  month_cycle: string;
  allowance_limit: number;
  used_before: number;
  occurrence_no: number;
  remaining_free_before: number;
  penalty_eligible: boolean;
  penalty_amount: number;
  can_apply_deduction: boolean;
  existing_incident_id: string | null;
  manual_punch_id: string | null;
  deduction_transaction_id: string | null;
};

export async function getMissingPunchContextV1(args: {
  staffId: string;
  date: string;
  missingType: 'check_in' | 'check_out';
}): Promise<MissingPunchContextV1> {
  const { data, error } = await supabase.rpc('missing_punch_context_v1', {
    p_staff_id: args.staffId,
    p_date: args.date,
    p_missing_type: args.missingType,
  });
  if (error) throw new Error(error.message);
  return data as MissingPunchContextV1;
}

export async function resolveMissingPunchIncidentV1(args: {
  staffId: string;
  date: string;
  missingType: 'check_in' | 'check_out';
  recordedAt?: string | null;
  reason?: string | null;
  applyDeduction?: boolean;
}): Promise<Record<string, unknown>> {
  return runAttendanceInlineCommand<Record<string, unknown>>('punch', args.staffId, args.date, {
    missingType: args.missingType, recordedAt: args.recordedAt || null, note: args.reason || '', applyDeduction: Boolean(args.applyDeduction),
  });
}

export type MissingPunchHistoryRowV1 = {
  id: string;
  attendance_date: string;
  missing_type: 'check_in' | 'check_out';
  month_cycle: string;
  occurrence_no: number;
  penalty_eligible: boolean;
  penalty_amount: number;
  manual_punch_id: string | null;
  deduction_transaction_id: string | null;
  reason: string | null;
  created_at: string;
};

export async function listStaffMissingPunchHistoryV1(
  staffId: string,
  limit = 50
): Promise<MissingPunchHistoryRowV1[]> {
  const { data, error } = await supabase.rpc('list_staff_missing_punch_history_v1', {
    p_staff_id: staffId,
    p_limit: limit,
  });
  if (error) throw new Error(error.message);
  return (data || []) as MissingPunchHistoryRowV1[];
}

export type AttendancePolicyCatalog = {
  policies: Array<Record<string, unknown>>;
  assignments: Array<Record<string, unknown>>;
};

export async function getAttendancePolicyCatalog(): Promise<AttendancePolicyCatalog> {
  const { data, error } = await supabase.rpc('list_attendance_policy_catalog_v2');
  if (error) throw new Error(error.message);
  const payload = (data || {}) as Record<string, unknown>;
  return {
    policies: Array.isArray(payload.policies) ? payload.policies as Array<Record<string, unknown>> : [],
    assignments: Array.isArray(payload.assignments) ? payload.assignments as Array<Record<string, unknown>> : [],
  };
}

export async function resolveAttendancePolicy(staffId: string, date: string): Promise<Record<string, unknown>> {
  const { data, error } = await supabase.rpc('resolve_attendance_policy_v2', {
    p_staff_id: staffId,
    p_date: date,
  });
  if (error) throw new Error(error.message);
  return (data || {}) as Record<string, unknown>;
}

export async function decideAttendanceDeductionV2(
  transactionId: string,
  decision: 'approve' | 'reject',
  note?: string | null
): Promise<Record<string, unknown>> {
  const { data, error } = await supabase.rpc('attendance_deduction_review_decide_v2', {
    p_transaction_id: transactionId,
    p_decision: decision,
    p_note: note || null,
  });
  markAttendanceTruthChanged();
  if (error) throw new Error(error.message);
  return (data || {}) as Record<string, unknown>;
}

export async function adjustAttendanceDeductionV2(args: {
  transactionId: string;
  newPoints?: number | null;
  multiplier?: number | null;
  reason: string;
}): Promise<Record<string, unknown>> {
  const { data, error } = await supabase.rpc('attendance_deduction_adjust_v2', {
    p_transaction_id: args.transactionId,
    p_new_points: args.newPoints ?? null,
    p_multiplier: args.multiplier ?? null,
    p_reason: args.reason,
  });
  markAttendanceTruthChanged();
  if (error) throw new Error(error.message);
  return (data || {}) as Record<string, unknown>;
}

/** Live, bounded staff/day read. Missing data is never evidence of absence. */
export async function getAttendanceDayEvidence(staffId: string, date: string): Promise<AttendanceResolutionRow> {
  const records = await listAttendanceResolutionQueue({ start: date, end: date, limit: 1000 });
  const day = records.find((record) => record.staff_id === staffId && record.attendance_date === date);
  if (!day) throw new Error('تعذر التحقق من سجل اليوم بعد الحفظ');
  return day;
}

export async function resolveDatedAttendanceShift(args: { staffId: string; date: string; start: string; end: string; note: string }) {
  const data = await runAttendanceInlineCommand<{ success: boolean }>('shift', args.staffId, args.date, {
    start: args.start, end: args.end, note: args.note,
  });
  if (data?.success !== true) throw new Error('لم يتم تأكيد حفظ الشيفت');
  return data;
}

export async function resolveAttendancePermission(args: { staffId: string; date: string; start: string; end: string; note: string }) {
  return runAttendanceInlineCommand<{
    success: boolean; approved: boolean; request: import('@/lib/timeOffService').StaffTimeOffRequest;
    preflight?: { blockers: Array<{ label: string }> }; day?: AttendanceResolutionRow;
  }>('permission', args.staffId, args.date, { start: args.start, end: args.end, note: args.note });
}
