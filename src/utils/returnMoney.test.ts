import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyReturnToInvoice, refundLeavesAccount } from './returnMoney';
import type { SaleInvoice } from '../types';

const inv = { id: 'INV-2026-0001', grandTotal: 10000, paidAmount: 4000, dueAmount: 6000, paymentStatus: 'partial' } as SaleInvoice;

test('store credit reduces the invoice due, capped at what is due', () => {
  const a = applyReturnToInvoice(inv, 2500, 'customer_credit');
  assert.equal(a.appliedToDue, 2500);
  assert.equal(a.invoice.dueAmount, 3500);
  assert.equal(a.invoice.returnedAmount, 2500);
  const b = applyReturnToInvoice(inv, 9000, 'customer_credit');
  assert.equal(b.appliedToDue, 6000);
  assert.equal(b.invoice.dueAmount, 0);
  assert.equal(b.invoice.paymentStatus, 'paid');
});

test('cash refunds leave the due alone and come out of an account', () => {
  const a = applyReturnToInvoice(inv, 2500, 'cash');
  assert.equal(a.appliedToDue, 0);
  assert.equal(a.invoice.dueAmount, 6000);
  assert.equal(refundLeavesAccount('cash'), true);
  assert.equal(refundLeavesAccount('bkash_nagad'), true);
  assert.equal(refundLeavesAccount('customer_credit'), false);
});
