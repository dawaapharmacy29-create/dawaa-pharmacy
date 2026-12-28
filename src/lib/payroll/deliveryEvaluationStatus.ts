type Display = { status: 'amount_approved' | 'percent_approved' | 'unapproved'; value: number | null }

export function deliveryEvaluationStatus(ownerApproval: unknown, percent: unknown): Display {
  if (ownerApproval && typeof ownerApproval === 'object' && !Array.isArray(ownerApproval)) {
    const approval = ownerApproval as Record<string, unknown>
    if (approval.id && approval.monthly_egp != null && Number.isFinite(Number(approval.monthly_egp))) {
      return { status: 'amount_approved', value: Number(approval.monthly_egp) }
    }
  }
  if (percent != null && percent !== '' && Number.isFinite(Number(percent))) {
    return { status: 'percent_approved', value: Number(percent) }
  }
  return { status: 'unapproved', value: null }
}
