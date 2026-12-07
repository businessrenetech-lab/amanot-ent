import type { CustomerReturn, SaleInvoice } from '../types';

/**
 * What a customer return does to its invoice.
 * - Always records the returned value (returnedAmount).
 * - Store credit settles the invoice's own unpaid balance first; `appliedToDue`
 *   is how much of the refund that used, so the customer's due drops by the
 *   same amount and the two never disagree.
 */
export function applyReturnToInvoice(
  inv: SaleInvoice,
  refund: number,
  mode: CustomerReturn['refundMode']
): { invoice: SaleInvoice; appliedToDue: number } {
  const appliedToDue = mode === 'customer_credit' ? Math.min(Math.max(0, inv.dueAmount), Math.max(0, refund)) : 0;
  const dueAmount = inv.dueAmount - appliedToDue;
  const paymentStatus: SaleInvoice['paymentStatus'] = inv.isDraft
    ? inv.paymentStatus
    : dueAmount <= 0
    ? 'paid'
    : inv.paidAmount > 0 || appliedToDue > 0
    ? 'partial'
    : inv.paymentStatus;
  return {
    invoice: { ...inv, returnedAmount: (inv.returnedAmount || 0) + refund, dueAmount, paymentStatus },
    appliedToDue
  };
}

/** Refunds paid out in money (not store credit) come out of an account. */
export const refundLeavesAccount = (mode: CustomerReturn['refundMode']) => mode !== 'customer_credit';
