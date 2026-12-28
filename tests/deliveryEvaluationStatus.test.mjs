import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deliveryEvaluationStatus } from '../src/lib/payroll/deliveryEvaluationStatus.ts'

test('owner-approved amounts take precedence over a missing or stale percentage, including zero', () => {
  assert.deepEqual(deliveryEvaluationStatus({ id:'approved', monthly_egp:900 }, null), { status:'amount_approved', value:900 })
  assert.deepEqual(deliveryEvaluationStatus({ id:'approved', monthly_egp:0 }, 80), { status:'amount_approved', value:0 })
})
test('percentage approval remains supported and missing evidence stays unapproved', () => {
  assert.deepEqual(deliveryEvaluationStatus(null, 75), { status:'percent_approved', value:75 })
  assert.deepEqual(deliveryEvaluationStatus({ monthly_egp:500 }, null), { status:'unapproved', value:null })
  assert.deepEqual(deliveryEvaluationStatus(null, null), { status:'unapproved', value:null })
})
