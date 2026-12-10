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

test('stock adjusted under an order no. with no supplier delivery is listed as its own order', () => {
  const po = {
    id: 'PO-9', business: 'amanot_electronics', supplierId: 's1', supplierName: 'Electro Mart', orderNo: 'EM-1',
    items: [{ productId: 'p1', productName: 'TV', quantity: 2, costPrice: 100, totalCost: 200 }],
    totalCost: 200, paidAmount: 0, paymentStatus: 'due', createdAt: '2026-12-01'
  } as PurchaseOrder;
  const adj = (id: string, orderNo: string, qty: number) =>
    ({ id, business: 'amanot_electronics', productId: 'p2', productName: 'AC', sku: 'S', brand: 'Gree', category: 'AC',
       adjustmentType: 'increase', quantity: qty, reason: 'Bulk Edit Stock Update', orderNo, performedBy: 'Owner',
       createdAt: '2026-12-02T10:00:00Z' }) as StockAdjustment;
  const delivered = new Set(['em-1', 'other-business-order']);
  const groups = groupByOrder([po], [adj('A1', 'OLD-5', 3), adj('A2', 'old-5 ', 1), adj('A3', 'EM-1', 1), adj('A4', 'OTHER-BUSINESS-ORDER', 9)], [], delivered);

  const orphan = groups.find((g) => g.noDelivery)!;
  assert.equal(groups.filter((g) => g.noDelivery).length, 1); // OTHER-BUSINESS-ORDER has a delivery elsewhere
  assert.equal(orphan.orderNo, 'OLD-5');
  assert.equal(orphan.adjustedUnits, 4);
  assert.equal(orphan.value, 0);
  assert.equal(orphan.lines[0].qty, 4);
  assert.equal(groups.find((g) => g.orderNo === 'EM-1')!.adjustedUnits, 1);
  // Without the delivered list, behaviour is unchanged
  assert.equal(groupByOrder([po], [adj('A1', 'OLD-5', 3)]).some((g) => g.noDelivery), false);
});
