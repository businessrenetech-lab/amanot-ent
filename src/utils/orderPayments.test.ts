import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allocateToOrder, applyAllocations, orderDue } from './orderPayments';
import type { PurchaseOrder } from '../types';

const po = (id: string, createdAt: string, totalCost: number, paidAmount: number, orderNo = 'ORD-1', supplierId = 's1'): PurchaseOrder => ({
  id, business: 'amanot_electronics', supplierId, supplierName: 'S', items: [], totalCost, paidAmount,
  paymentStatus: paidAmount >= totalCost ? 'paid' : paidAmount ? 'partial' : 'due', createdAt, orderNo
});

const list = [po('b', '2026-12-02', 500, 0), po('a', '2026-12-01', 1000, 400), po('c', '2026-12-01', 900, 0, 'ord-2'), po('d', '2026-12-01', 300, 0, 'ORD-1', 's2')];

test('order due sums only that supplier and order (case-insensitive)', () => {
  assert.equal(orderDue(list, 's1', 'ord-1'), 1100);
});

test('payment fills the oldest delivery first and keeps the rest as advance', () => {
  assert.deepEqual(allocateToOrder(list, 's1', 'ORD-1', 800), [
    { purchaseOrderId: 'a', amount: 600 },
    { purchaseOrderId: 'b', amount: 200 }
  ]);
  assert.deepEqual(allocateToOrder(list, 's1', 'ORD-1', 5000).reduce((t, a) => t + a.amount, 0), 1100);
});

test('allocations apply and reverse cleanly', () => {
  const alloc = allocateToOrder(list, 's1', 'ORD-1', 800);
  const paid = applyAllocations(list, alloc, 1);
  assert.equal(paid.find((p) => p.id === 'a')!.paymentStatus, 'paid');
  assert.equal(paid.find((p) => p.id === 'b')!.paidAmount, 200);
  const back = applyAllocations(paid, alloc, -1);
  assert.deepEqual(back.map((p) => p.paidAmount), list.map((p) => p.paidAmount));
});
