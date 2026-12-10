import type { BusinessType, PurchaseOrder, StockAdjustment } from '../types';

export type StockEntryKind = 'received' | 'opening' | 'adjustment' | 'bulk_edit';

export const STOCK_KIND_LABEL: Record<StockEntryKind, string> = {
  received: 'From supplier',
  opening: 'Opening stock',
  adjustment: 'Adjustment',
  bulk_edit: 'Bulk edit'
};

export interface StockEntry {
  key: string;
  /** ISO date or date-time, as stored. */
  date: string;
  business: BusinessType;
  productId: string;
  productName: string;
  brand: string;
  category: string;
  kind: StockEntryKind;
  /** Signed: positive came in, negative went out. */
  qty: number;
  /** Supplier order no. (or PO number) the entry is filed under. */
  orderNo?: string;
  supplierName?: string;
  unitCost?: number;
  reason?: string;
  notes?: string;
  by?: string;
  source: { type: 'po'; poId: string; line: number } | { type: 'adj'; id: string };
}

const adjKind = (a: StockAdjustment): StockEntryKind =>
  a.reason === 'Opening stock'
    ? 'opening'
    : a.id.startsWith('ADJ-BULK') || /bulk/i.test(a.reason || '')
    ? 'bulk_edit'
    : 'adjustment';

/** Every stock movement in (and adjustment out), newest first. */
export function buildStockEntries(purchaseOrders: PurchaseOrder[], adjustments: StockAdjustment[]): StockEntry[] {
  const rows: StockEntry[] = [];
  for (const po of purchaseOrders) {
    po.items.forEach((it, line) => {
      rows.push({
        key: `po_${po.id}_${line}`,
        date: po.createdAt,
        business: po.business,
        productId: it.productId,
        productName: it.productName,
        brand: it.brand || '',
        category: it.category || '',
        kind: 'received',
        qty: it.quantity,
        orderNo: po.orderNo || po.id,
        supplierName: po.supplierName,
        unitCost: it.costPrice,
        notes: po.notes,
        by: po.receivedBy,
        source: { type: 'po', poId: po.id, line }
      });
    });
  }
  for (const a of adjustments) {
    // Replaced by the supplier delivery created from it; that row shows the units
    if (a.convertedToPoId) continue;
    rows.push({
      key: `adj_${a.id}`,
      date: a.createdAt,
      business: a.business,
      productId: a.productId,
      productName: a.productName,
      brand: a.brand || '',
      category: a.category || '',
      kind: adjKind(a),
      qty: a.adjustmentType === 'increase' ? a.quantity : -a.quantity,
      orderNo: a.orderNo,
      reason: a.reason,
      notes: a.notes,
      by: a.performedBy,
      source: { type: 'adj', id: a.id }
    });
  }
  return rows.sort((x, y) => (y.date || '').localeCompare(x.date || '') || x.key.localeCompare(y.key));
}
