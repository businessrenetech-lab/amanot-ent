import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupByOrder, totalsOf } from './orderGroups';
import type { PurchaseOrder, StockAdjustment, SupplierPayment } from '../types';

const po = (
  id: string,
  orderNo: string | undefined,
  supplierId: string,
  qty: number,
  cost: number,
  paid = 0,
  createdAt = '2026-12-01'
): PurchaseOrder => ({
  id,
  business: 'amanot_electronics',
  supplierId,
  supplierName: supplierId.toUpperCase(),
  createdAt,
  orderNo,
  items: [{ productId: 'p1', productName: 'AC', quantity: qty, costPrice: cost, totalCost: qty * cost }],
  totalCost: qty * cost,
  paidAmount: paid,
  paymentStatus: paid ? 'partial' : 'due'
});

const list = [
  po('a', 'ORD-1', 's1', 2, 100),
  po('b', 'ord-1', 's1', 3, 100, 100, '2026-12-03'),
  po('c', 'ORD-1', 's2', 1, 50),
  po('d', undefined, 's1', 1, 10)
];

test('deliveries of one supplier + order merge; the same no. from another supplier stays apart', () => {
  const g = groupByOrder(list);
  assert.equal(g.length, 3);
  const ord = g.find((x) => x.supplierId === 's1' && x.orderNo)!;
  assert.equal(ord.orderNo, 'ORD-1'); // first spelling wins
  assert.equal(ord.entries.length, 2);
  assert.equal(ord.units, 5);
  assert.equal(ord.value, 500);
  assert.equal(ord.paid, 100);
  assert.equal(ord.due, 400);
  assert.equal(ord.lines.length, 1);
  assert.equal(ord.lines[0].qty, 5);
});

test('adjustments and payments attach to their order', () => {
  const adj = { id: 'x', business: 'amanot_electronics', productId: 'p1', productName: 'AC', sku: '', brand: '', category: '', adjustmentType: 'decrease', quantity: 1, reason: 'Damaged', orderNo: 'ord-1', performedBy: 'A', createdAt: '2026-12-04' } as StockAdjustment;
  const pay = { id: 'y', supplierId: 's1', supplierName: 'S1', business: 'amanot_electronics', orderNo: 'ORD-1', allocations: [{ purchaseOrderId: 'a', amount: 200 }], amount: 200, paymentDate: '2026-12-05', paymentMethod: 'cash', accountId: 'c', accountName: 'Cash', recordedBy: 'A', createdAt: '' } as SupplierPayment;
  const ord = groupByOrder(list, [adj], [pay]).find((x) => x.supplierId === 's1' && x.orderNo)!;
  assert.equal(ord.adjustedUnits, -1);
  assert.equal(ord.payments.length, 1);
});

test('totals add up across orders', () => {
  const t = totalsOf(groupByOrder(list));
  assert.deepEqual(t, { orders: 3, deliveries: 4, units: 7, value: 560, paid: 100, due: 460 });
});
