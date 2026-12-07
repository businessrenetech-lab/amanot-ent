import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyChange, diffCollection } from './recordSync';

const base = new Map<string, Record<string, unknown>>([
  ['p1', { id: 'p1', name: 'AC', stockQty: 10, retailPrice: 100 }],
  ['p2', { id: 'p2', name: 'TV', stockQty: 5, retailPrice: 50 }]
]);

test('only changed records are sent; running totals as deltas; removed ids as deletes', () => {
  const batch = diffCollection('products', base, [
    { id: 'p1', name: 'AC', stockQty: 9, retailPrice: 120 },
    { id: 'p3', name: 'Fan', stockQty: 2, retailPrice: 10 }
  ]);
  assert.deepEqual(batch.deletes, ['p2']);
  assert.equal(batch.upserts.length, 2);
  const p1 = batch.upserts.find((u) => u.id === 'p1')!;
  assert.deepEqual(p1.add, { stockQty: -1 });
  assert.deepEqual(p1.set, { retailPrice: 120 });
  assert.equal(batch.upserts.find((u) => u.id === 'p3')!.isNew, true);
});

test('unchanged list sends nothing', () => {
  const batch = diffCollection('products', base, [...base.values()]);
  assert.deepEqual(batch, { upserts: [], deletes: [] });
});

test('two counters selling at once both count', () => {
  const stored = { id: 'p1', name: 'AC', stockQty: 10 };
  const a = diffCollection('products', base, [{ id: 'p1', name: 'AC', stockQty: 9, retailPrice: 100 }]).upserts[0];
  const b = diffCollection('products', base, [{ id: 'p1', name: 'AC', stockQty: 8, retailPrice: 100 }]).upserts[0];
  const afterA = applyChange('products', stored, a);
  const afterB = applyChange('products', afterA, b);
  assert.equal(afterB.stockQty, 7); // 10 - 1 - 2
});

test('a field another device changed is kept when this device did not touch it', () => {
  const stored = { id: 'p1', name: 'AC (renamed elsewhere)', stockQty: 10, retailPrice: 100 };
  const change = diffCollection('products', base, [{ id: 'p1', name: 'AC', stockQty: 10, retailPrice: 130 }]).upserts[0];
  const next = applyChange('products', stored, change);
  assert.equal(next.name, 'AC (renamed elsewhere)');
  assert.equal(next.retailPrice, 130);
});

test('a record missing on the server is recreated from the device copy; purchase order status follows payments', () => {
  const doc = { id: 'PO-1', totalCost: 1000, paidAmount: 0, paymentStatus: 'due' };
  assert.deepEqual(applyChange('purchaseOrders', null, { id: 'PO-1', doc }), doc);
  const paid = applyChange('purchaseOrders', doc, { id: 'PO-1', doc, add: { paidAmount: 1000 } });
  assert.equal(paid.paymentStatus, 'paid');
});

test('a field cleared on the device is removed on the server', () => {
  const b = new Map([['s1', { id: 's1', srName: 'Rahim', total: 5 }]]);
  const change = diffCollection('sales', b, [{ id: 's1', total: 5 }]).upserts[0];
  const next = applyChange('sales', { id: 's1', srName: 'Rahim', total: 5 }, change);
  assert.equal('srName' in next, false);
});

import { mergeRemote, reconcileAfterSave } from './recordSync';

test('remote changes come in, but unsaved local edits are kept', () => {
  const base = new Map([
    ['a', { id: 'a', v: 1 }],
    ['b', { id: 'b', v: 1 }]
  ]);
  const local = [{ id: 'a', v: 1 }, { id: 'b', v: 5 /* edited here */ }, { id: 'n', v: 0 /* new here */ }];
  const r = mergeRemote(local, base, [{ id: 'a', v: 2 }, { id: 'b', v: 3 }, { id: 'c', v: 1 }], []);
  const byId = Object.fromEntries(r.list.map((d) => [d.id, d.v]));
  assert.deepEqual(byId, { a: 2, b: 5, c: 1, n: 0 });
  assert.equal(r.base.get('b')!.v, 1); // still the old base, so the local edit is sent as a change
});

test('records deleted elsewhere disappear unless edited here', () => {
  const base = new Map([['a', { id: 'a', v: 1 }], ['b', { id: 'b', v: 1 }]]);
  const r = mergeRemote([{ id: 'a', v: 1 }, { id: 'b', v: 9 }], base, [], ['a', 'b']);
  assert.deepEqual(r.list.map((d) => d.id), ['b']);
});

test('after a save the server copy wins unless the user changed it meanwhile; renamed numbers move', () => {
  const sent = new Map([['x', { id: 'x', stock: 9 }], ['y', { id: 'y', v: 1 }], ['INV-1', { id: 'INV-1', t: 5 }]]);
  const local = [{ id: 'x', stock: 9 }, { id: 'y', v: 2 /* edited again */ }, { id: 'INV-1', t: 5 }];
  const r = reconcileAfterSave(local, sent, [{ id: 'x', stock: 7 }, { id: 'y', v: 1 }, { id: 'INV-1-B', t: 5 }], [{ from: 'INV-1', to: 'INV-1-B' }]);
  assert.deepEqual(r.list, [{ id: 'x', stock: 7 }, { id: 'y', v: 2 }, { id: 'INV-1-B', t: 5 }]);
});
