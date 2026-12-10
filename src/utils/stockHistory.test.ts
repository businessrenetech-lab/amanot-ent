import assert from 'node:assert/strict';
import { groupByOrder } from './orderGroups';
import test from 'node:test';
import { buildStockEntries } from './stockHistory';
import type { PurchaseOrder, StockAdjustment } from '../types';

const po = {
  id: 'PO-1', business: 'amanot_electronics', supplierId: 's1', supplierName: 'Electro Mart', orderNo: 'EM-55',
  items: [
    { productId: 'p1', productName: 'TV', brand: 'Konka', category: 'TV', quantity: 5, costPrice: 40000, totalCost: 200000 },
    { productId: 'p2', productName: 'AC', brand: 'Gree', category: 'AC', quantity: 2, costPrice: 60000, totalCost: 120000 }
  ],
  totalCost: 320000, paidAmount: 0, paymentStatus: 'due', createdAt: '2026-12-01', receivedBy: 'Owner'
} as PurchaseOrder;

const adj = (id: string, type: 'increase' | 'decrease', qty: number, reason: string, at: string) =>
  ({ id, business: 'amanot_electronics', productId: 'p1', productName: 'TV', sku: 'S', brand: 'Konka', category: 'TV',
     adjustmentType: type, quantity: qty, reason, performedBy: 'Owner', createdAt: at }) as StockAdjustment;

test('supplier deliveries and adjustments become one dated list, newest first', () => {
  const rows = buildStockEntries([po], [
    adj('ADJ-1', 'decrease', 1, 'Physical count', '2026-12-05T10:00:00Z'),
    adj('ADJ-BULK-1-1', 'increase', 3, 'Bulk Edit Stock Update', '2026-12-03T10:00:00Z'),
    adj('ADJ-2', 'increase', 4, 'Opening stock', '2026-11-20T10:00:00Z')
  ]);
  assert.deepEqual(rows.map((r) => [r.kind, r.qty]), [
    ['adjustment', -1],
    ['bulk_edit', 3],
    ['received', 5],
    ['received', 2],
    ['opening', 4]
  ]);
  const received = rows.find((r) => r.kind === 'received')!;
  assert.equal(received.orderNo, 'EM-55');
  assert.equal(received.supplierName, 'Electro Mart');
  assert.deepEqual(received.source, { type: 'po', poId: 'PO-1', line: 0 });
});

test('an adjustment that had supplier details added is shown once, as the delivery', () => {
  const adj = {
    id: 'ADJ-BULK-1', business: 'amanot_electronics', productId: 'p1', productName: 'AC', sku: 'S', brand: 'Gree', category: 'AC',
    adjustmentType: 'increase', quantity: 4, reason: 'Bulk edit', orderNo: 'OLD-1', performedBy: 'Owner',
    createdAt: '2026-12-01T10:00:00Z', convertedToPoId: 'PO-7'
  } as StockAdjustment;
  const po = {
    id: 'PO-7', business: 'amanot_electronics', supplierId: 's1', supplierName: 'Electro Mart', orderNo: 'OLD-1',
    items: [{ productId: 'p1', productName: 'AC', quantity: 4, costPrice: 50000, totalCost: 200000 }],
    totalCost: 200000, paidAmount: 0, paymentStatus: 'due', createdAt: '2026-12-01'
  } as PurchaseOrder;
  const rows = buildStockEntries([po], [adj]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].kind, 'received');
  assert.equal(rows.reduce((t, r) => t + r.qty, 0), 4);
  const groups = groupByOrder([po], [adj], [], new Set(['old-1']));
  assert.equal(groups.length, 1);
  assert.equal(groups[0].adjustedUnits, 0);
});
