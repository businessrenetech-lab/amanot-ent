import type { PurchaseOrder } from '../types';

export interface OrderAllocation {
  purchaseOrderId: string;
  amount: number;
}

const norm = (s?: string) => (s || '').trim().toLowerCase();

/** Entries (deliveries) of one supplier filed under one order no., oldest first. */
export function entriesForOrder(pos: PurchaseOrder[], supplierId: string, orderNo: string): PurchaseOrder[] {
  const key = norm(orderNo);
  return pos
    .filter((po) => po.supplierId === supplierId && key && norm(po.orderNo) === key)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}

/** What is still owed on an order no. for a supplier. */
export function orderDue(pos: PurchaseOrder[], supplierId: string, orderNo: string): number {
  return entriesForOrder(pos, supplierId, orderNo).reduce((t, po) => t + Math.max(0, po.totalCost - po.paidAmount), 0);
}

/**
 * Split a payment across an order's deliveries, oldest due first.
 * Anything beyond the order's due is left unallocated (an advance to the supplier).
 */
export function allocateToOrder(pos: PurchaseOrder[], supplierId: string, orderNo: string, amount: number): OrderAllocation[] {
  let left = Math.max(0, amount);
  const out: OrderAllocation[] = [];
  for (const po of entriesForOrder(pos, supplierId, orderNo)) {
    if (left <= 0) break;
    const due = Math.max(0, po.totalCost - po.paidAmount);
    if (due <= 0) continue;
    const take = Math.min(due, left);
    out.push({ purchaseOrderId: po.id, amount: take });
    left -= take;
  }
  return out;
}

/** Apply (+1) or reverse (-1) allocations on the purchase orders. */
export function applyAllocations(pos: PurchaseOrder[], allocations: OrderAllocation[], sign: 1 | -1): PurchaseOrder[] {
  if (!allocations.length) return pos;
  const byId = new Map<string, number>();
  for (const a of allocations) byId.set(a.purchaseOrderId, (byId.get(a.purchaseOrderId) || 0) + a.amount);
  return pos.map((po) => {
    const delta = byId.get(po.id);
    if (!delta) return po;
    const paidAmount = Math.max(0, po.paidAmount + sign * delta);
    const paymentStatus: PurchaseOrder['paymentStatus'] = paidAmount >= po.totalCost ? 'paid' : paidAmount > 0 ? 'partial' : 'due';
    return { ...po, paidAmount, paymentStatus };
  });
}
