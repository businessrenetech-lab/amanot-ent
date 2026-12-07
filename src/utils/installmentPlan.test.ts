import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildInstallmentPlan } from './installmentPlan';

test('schedule covers exactly the amount due, last month takes the rounding', () => {
  const p = buildInstallmentPlan({ planId: 'x', invoiceId: 'INV-2026-0001', business: 'amanot_electronics', customerId: 'c', customerName: 'C', customerPhone: '0', grandTotal: 10000, downPayment: 0, dueAmount: 10000, months: 3, now: new Date(2026, 0, 10) });
  assert.deepEqual(p.schedule.map((s) => s.amount), [3334, 3334, 3332]);
  assert.equal(p.schedule.reduce((t, s) => t + s.amount, 0), 10000);
  assert.equal(p.invoiceId, 'INV-2026-0001');
  assert.equal(p.status, 'active');
});
