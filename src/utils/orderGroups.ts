import type { BusinessType, PurchaseOrder, StockAdjustment, SupplierPayment } from '../types';

export interface OrderLine {
  productId: string;
  name: string;
  sku?: string;
  brand?: string;
  qty: number;
  cost: number;
  value: number;
}

export interface OrderGroup {
  key: string;
  orderNo: string | null;
  supplierId: string;
  supplierName: string;
  business: BusinessType;
  entries: PurchaseOrder[];
  adjustments: StockAdjustment[];
  payments: SupplierPayment[];
  units: number;
  /** Net units changed by stock adjustments filed under this order. */
  adjustedUnits: number;
  value: number;
  paid: number;
  due: number;
  first: string;
  last: string;
  lines: OrderLine[];
}

const norm = (s?: string) => (s || '').trim().toLowerCase();

/**
 * Group stock entries by supplier + order no. (older entries without an order
 * no. stand alone), attaching the adjustments and payments filed under each.
 */
export function groupByOrder(
  pos: PurchaseOrder[],
  adjustments: StockAdjustment[] = [],
  payments: SupplierPayment[] = []
): OrderGroup[] {
  const map = new Map<string, OrderGroup>();
  const byPo = new Map<string, OrderGroup>();
  const sorted = [...pos].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  for (const po of sorted) {
    const orderNo = po.orderNo?.trim() || null;
    const key = orderNo ? `o:${po.supplierId}:${norm(orderNo)}` : `p:${po.id}`;
    let g = map.get(key);
    if (!g) {
      g = {
        key,
        orderNo,
        supplierId: po.supplierId,
        supplierName: po.supplierName,
        business: po.business,
        entries: [],
        adjustments: [],
        payments: [],
        units: 0,
        adjustedUnits: 0,
        value: 0,
        paid: 0,
        due: 0,
        first: po.createdAt,
        last: po.createdAt,
        lines: []
      };
      map.set(key, g);
    }
    byPo.set(po.id, g);
    g.entries.push(po);
    g.value += po.totalCost;
    g.paid += po.paidAmount;
    g.due += Math.max(0, po.totalCost - po.paidAmount);
    if (po.createdAt < g.first) g.first = po.createdAt;
    if (po.createdAt > g.last) g.last = po.createdAt;
    for (const it of po.items) {
      g.units += it.quantity || 0;
      const lk = it.productId || it.productName;
      let line = g.lines.find((l) => l.productId === lk);
      if (!line) {
        line = { productId: lk, name: it.productName, sku: it.sku, brand: it.brand, qty: 0, cost: it.costPrice, value: 0 };
        g.lines.push(line);
      }
      line.qty += it.quantity;
      line.value += it.totalCost ?? it.quantity * it.costPrice;
      line.cost = line.qty ? line.value / line.qty : it.costPrice;
    }
  }

  // Adjustments match on order no. (any supplier delivering under that number).
  const groups = [...map.values()];
  for (const adj of adjustments) {
    const k = norm(adj.orderNo);
    if (!k) continue;
    const g = groups.find((x) => norm(x.orderNo || undefined) === k && x.business === adj.business) || groups.find((x) => norm(x.orderNo || undefined) === k);
    if (!g) continue;
    g.adjustments.push(adj);
    g.adjustedUnits += adj.adjustmentType === 'increase' ? adj.quantity : -adj.quantity;
  }

  // Payments: through allocations / the single linked entry, else by supplier + order no.
  for (const p of payments) {
    const hit = new Set<OrderGroup>();
    for (const a of p.allocations || []) {
      const g = byPo.get(a.purchaseOrderId);
      if (g) hit.add(g);
    }
    if (!hit.size && p.purchaseOrderId && byPo.get(p.purchaseOrderId)) hit.add(byPo.get(p.purchaseOrderId)!);
    if (!hit.size && p.orderNo) {
      const g = groups.find((x) => x.supplierId === p.supplierId && norm(x.orderNo || undefined) === norm(p.orderNo));
      if (g) hit.add(g);
    }
    hit.forEach((g) => g.payments.push(p));
  }

  return groups.sort((a, b) => b.last.localeCompare(a.last));
}

export interface OrderTotals {
  orders: number;
  deliveries: number;
  units: number;
  value: number;
  paid: number;
  due: number;
}

export function totalsOf(groups: OrderGroup[]): OrderTotals {
  return groups.reduce<OrderTotals>(
    (t, g) => ({
      orders: t.orders + 1,
      deliveries: t.deliveries + g.entries.length,
      units: t.units + g.units,
      value: t.value + g.value,
      paid: t.paid + g.paid,
      due: t.due + g.due
    }),
    { orders: 0, deliveries: 0, units: 0, value: 0, paid: 0, due: 0 }
  );
}
