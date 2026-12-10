import assert from 'node:assert/strict';
import test from 'node:test';
import { saleValue, specialDiscountByAccount } from './specialDiscountView';

const base = { isDraft: false, paymentStatus: 'paid' as const };

test('a sale paid into one account charges its special discount to that account', () => {
  const out = specialDiscountByAccount([
    { ...base, accountId: 'cash', paidAmount: 52490, specialDiscount: 9448 }
  ]);
  assert.deepEqual(out, { cash: 9448 });
  // The example from the shop: 52,490 collected, 43,042 left after the payout
  assert.equal(52490 - out.cash, 43042);
});

test('a split payment shares the special discount in proportion', () => {
  const out = specialDiscountByAccount([
    {
      ...base,
      accountId: 'cash',
      paidAmount: 10000,
      specialDiscount: 1000,
      paymentSplits: [
        { accountId: 'cash', amount: 7500 } as never,
        { accountId: 'bkash', amount: 2500 } as never
      ]
    }
  ]);
  assert.equal(out.cash, 750);
  assert.equal(out.bkash, 250);
});

test('drafts and sales without a special discount are ignored', () => {
  const out = specialDiscountByAccount([
    { ...base, isDraft: true, paymentStatus: 'draft', accountId: 'cash', paidAmount: 0, specialDiscount: 500 },
    { ...base, accountId: 'cash', paidAmount: 9000, specialDiscount: 0 }
  ]);
  assert.deepEqual(out, {});
});

test('sale value follows the switch', () => {
  assert.equal(saleValue({ grandTotal: 52490, specialDiscount: 9448 }, true), 43042);
  assert.equal(saleValue({ grandTotal: 52490, specialDiscount: 9448 }, false), 52490);
});
