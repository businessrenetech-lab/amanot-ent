import assert from 'node:assert/strict';
import test from 'node:test';
import { planBulkReceipt } from './bulkReceipt';

const p = (id: string, business: 'amanot_electronics' | 'amanot_enterprise', costPrice: number) =>
  ({ id, name: id, business, brand: 'B', category: 'C', sku: id, unit: 'Pcs', costPrice });

test('one delivery per business, selling prices left alone, cost as entered', () => {
  const groups = planBulkReceipt(
    [p('a', 'amanot_electronics', 100), p('b', 'amanot_enterprise', 200), p('c', 'amanot_electronics', 50)],
    { a: 2, b: 1, c: 0 },
    { a: 120 },
    0
  );
  assert.equal(groups.length, 2);
  const el = groups.find((g) => g.business === 'amanot_electronics')!;
  assert.equal(el.items.length, 1); // c had no quantity
  assert.equal(el.items[0].costPrice, 120);
  assert.equal(el.items[0].retailPrice, 0);
  assert.equal(el.total, 240);
});

test('money paid now is shared by value and never exceeds the total', () => {
  const groups = planBulkReceipt(
    [p('a', 'amanot_electronics', 100), p('b', 'amanot_enterprise', 300)],
    { a: 1, b: 1 },
    {},
    1000
  );
  assert.deepEqual(groups.map((g) => g.paid), [100, 300]);
  const half = planBulkReceipt([p('a', 'amanot_electronics', 100), p('b', 'amanot_enterprise', 300)], { a: 1, b: 1 }, {}, 200);
  assert.equal(half.reduce((t, g) => t + g.paid, 0), 200);
});
