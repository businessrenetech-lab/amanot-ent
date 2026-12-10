import type { BusinessType, Product, RequisitionItem } from '../types';

export interface BulkReceiptGroup {
  business: BusinessType;
  items: RequisitionItem[];
  total: number;
  paid: number;
}

/**
 * Turns a bulk "receive from supplier" into one delivery per business (a
 * delivery belongs to one business). Each line keeps the product's current
 * selling prices (sent as 0 so the receipt does not overwrite them) and the
 * cost actually paid. Money paid now is shared across the deliveries in
 * proportion to their value, with the rounding left on the last one.
 */
export function planBulkReceipt(
  products: Pick<Product, 'id' | 'name' | 'business' | 'brand' | 'category' | 'sku' | 'unit' | 'costPrice'>[],
  qtyById: Record<string, number>,
  costById: Record<string, number>,
  paidNow: number
): BulkReceiptGroup[] {
  const groups = new Map<BusinessType, BulkReceiptGroup>();
  for (const p of products) {
    const quantity = Math.max(0, Math.round(qtyById[p.id] || 0));
    if (quantity <= 0) continue;
    const costPrice = Math.max(0, costById[p.id] ?? p.costPrice ?? 0);
    const g = groups.get(p.business) || { business: p.business, items: [], total: 0, paid: 0 };
    g.items.push({
      productId: p.id,
      isNewProduct: false,
      productName: p.name,
      brand: p.brand,
      category: p.category,
      sku: p.sku,
      unit: p.unit || 'Pcs',
      quantity,
      costPrice,
      retailPrice: 0,
      wholesalePrice: 0,
      totalCost: quantity * costPrice
    });
    g.total += quantity * costPrice;
    groups.set(p.business, g);
  }
  const list = [...groups.values()];
  const grand = list.reduce((t, g) => t + g.total, 0);
  const pay = Math.max(0, Math.min(paidNow || 0, grand));
  let left = pay;
  list.forEach((g, i) => {
    g.paid = i === list.length - 1 ? left : grand ? Math.round((pay * g.total) / grand) : 0;
    left -= g.paid;
  });
  return list;
}
