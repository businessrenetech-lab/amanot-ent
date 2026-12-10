import React, { useMemo, useState } from 'react';
import { Pencil, Search, Truck, X } from 'lucide-react';
import type { StockAdjustment } from '../../types';
import { AddSupplierDetailsModal } from './AddSupplierDetailsModal';
import { useApp } from '../../context/AppContext';
import { buildStockEntries, STOCK_KIND_LABEL, StockEntry, StockEntryKind } from '../../utils/stockHistory';
import { formatDate } from '../../utils/formatDate';

const C = {
  ink: '#16181D',
  muted: '#6B7280',
  faint: '#9CA3AF',
  line: '#E6E7EA',
  soft: '#F6F7F9',
  accent: '#4F53C8',
  gain: '#067647',
  loss: '#B42318'
};

const KIND_TONE: Record<StockEntryKind, { fg: string; bg: string }> = {
  received: { fg: '#067647', bg: '#ECFDF3' },
  opening: { fg: '#4F53C8', bg: '#EEF0FB' },
  adjustment: { fg: '#3B4049', bg: '#F0F1F3' },
  bulk_edit: { fg: '#B54708', bg: '#FFFAEB' }
};

const timeOf = (iso: string) =>
  /T\d{2}:\d{2}/.test(iso) ? new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '';

/**
 * Every time stock came in or was changed: supplier deliveries (with order no.),
 * opening stock, adjustments and bulk edits. Each entry can be corrected.
 */
export const StockHistoryPanel: React.FC<{ productFilter?: { id: string; name: string } | null; onClearProduct?: () => void }> = ({
  productFilter,
  onClearProduct
}) => {
  const { purchaseOrders, stockAdjustments, activeBusiness, currentUser } = useApp();
  const [kind, setKind] = useState<'all' | StockEntryKind>('all');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<StockEntry | null>(null);
  const [attaching, setAttaching] = useState<StockAdjustment[] | null>(null);

  /** The adjustment plus any others still without a supplier under the same order no. */
  const openAttach = (e: StockEntry) => {
    if (e.source.type !== 'adj') return;
    const id = e.source.id;
    const adj = stockAdjustments.find((a) => a.id === id);
    if (!adj) return;
    const k = (adj.orderNo || '').trim().toLowerCase();
    const group = k
      ? stockAdjustments.filter(
          (a) => a.business === adj.business && a.adjustmentType === 'increase' && !a.convertedToPoId && (a.orderNo || '').trim().toLowerCase() === k
        )
      : [adj];
    setAttaching(group);
  };

  const canEdit = currentUser.role === 'super_admin' || !!currentUser.permissions?.canManageInventory;

  const entries = useMemo(() => buildStockEntries(purchaseOrders, stockAdjustments), [purchaseOrders, stockAdjustments]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return entries.filter((e) => {
      if (activeBusiness !== 'all' && e.business !== activeBusiness) return false;
      if (productFilter && e.productId !== productFilter.id) return false;
      if (kind !== 'all' && e.kind !== kind) return false;
      if (!q) return true;
      return [e.productName, e.brand, e.category, e.orderNo, e.supplierName, e.reason, e.by]
        .some((v) => (v || '').toLowerCase().includes(q));
    });
  }, [entries, activeBusiness, productFilter, kind, search]);

  const totalIn = visible.reduce((t, e) => t + (e.qty > 0 ? e.qty : 0), 0);
  const totalOut = visible.reduce((t, e) => t + (e.qty < 0 ? -e.qty : 0), 0);

  const kinds: ('all' | StockEntryKind)[] = ['all', 'received', 'opening', 'adjustment', 'bulk_edit'];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2" style={{ color: C.faint }} />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search product, order no., supplier or person"
            className="w-full h-9 pl-9 pr-3 rounded-lg border bg-white text-[13px] focus:outline-none focus:ring-2 focus:ring-[#4F53C8]/30"
            style={{ borderColor: C.line, color: C.ink }}
          />
        </div>
        <div role="radiogroup" aria-label="Entry type" className="inline-flex items-center rounded-lg p-0.5" style={{ background: '#F0F1F3' }}>
          {kinds.map((k) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={kind === k}
              onClick={() => setKind(k)}
              className="px-2.5 h-8 rounded-md text-[12.5px] whitespace-nowrap"
              style={kind === k ? { background: '#fff', color: C.ink, fontWeight: 500, boxShadow: '0 1px 2px rgba(16,24,40,.08)' } : { color: C.muted }}
            >
              {k === 'all' ? 'All' : STOCK_KIND_LABEL[k]}
            </button>
          ))}
        </div>
      </div>

      {productFilter && (
        <div className="flex items-center gap-2 text-[13px]" style={{ color: C.ink }}>
          <span>
            Showing <b className="font-semibold">{productFilter.name}</b>
          </span>
          <button type="button" onClick={onClearProduct} className="inline-flex items-center gap-1 px-2 h-7 rounded-md hover:bg-white" style={{ color: C.muted }}>
            <X className="w-3.5 h-3.5" /> Show all products
          </button>
        </div>
      )}

      <div className="bg-white border rounded-xl overflow-hidden" style={{ borderColor: C.line }}>
        <div className="flex flex-wrap gap-x-6 gap-y-1 px-4 py-2.5 border-b text-[12.5px]" style={{ borderColor: C.line, color: C.muted }}>
          <span>{visible.length} entries</span>
          <span>
            In <b style={{ color: C.gain }}>+{totalIn.toLocaleString()}</b>
          </span>
          <span>
            Out <b style={{ color: C.loss }}>−{totalOut.toLocaleString()}</b>
          </span>
        </div>

        {visible.length === 0 ? (
          <p className="px-4 py-10 text-center text-[13px]" style={{ color: C.muted }}>
            No stock entries match. Stock received with Receive stock, adjustments and bulk edits appear here.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px] border-collapse">
              <thead>
                <tr style={{ color: C.muted }}>
                  <th className="px-4 py-2.5 font-medium">When</th>
                  <th className="px-3 py-2.5 font-medium">Product</th>
                  <th className="px-3 py-2.5 font-medium">How</th>
                  <th className="px-3 py-2.5 font-medium text-right">Qty</th>
                  <th className="px-3 py-2.5 font-medium">Order no. / reason</th>
                  <th className="px-3 py-2.5 font-medium">By</th>
                  {canEdit && <th className="px-3 py-2.5" />}
                </tr>
              </thead>
              <tbody>
                {visible.map((e) => (
                  <tr key={e.key} className="border-t align-top" style={{ borderColor: C.line, color: C.ink }}>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      {formatDate(e.date)}
                      {timeOf(e.date) && <span className="block text-[11.5px]" style={{ color: C.faint }}>{timeOf(e.date)}</span>}
                    </td>
                    <td className="px-3 py-2.5 min-w-[200px]">
                      <span className="font-medium">{e.productName}</span>
                      <span className="block text-[11.5px]" style={{ color: C.muted }}>
                        {[e.brand, e.category].filter(Boolean).join(', ')}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <span className="text-[12px] font-medium px-2 py-0.5 rounded-full" style={{ color: KIND_TONE[e.kind].fg, background: KIND_TONE[e.kind].bg }}>
                        {STOCK_KIND_LABEL[e.kind]}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right font-semibold tabular-nums whitespace-nowrap" style={{ color: e.qty < 0 ? C.loss : C.gain }}>
                      {e.qty > 0 ? '+' : '−'}
                      {Math.abs(e.qty).toLocaleString()}
                    </td>
                    <td className="px-3 py-2.5 min-w-[180px]">
                      {e.orderNo && <span className="font-medium">{e.orderNo}</span>}
                      {e.supplierName && <span className="block text-[11.5px]" style={{ color: C.muted }}>{e.supplierName}{e.unitCost ? `, ৳${e.unitCost.toLocaleString()} each` : ''}</span>}
                      {e.kind !== 'received' && e.reason && <span className="block text-[11.5px]" style={{ color: C.muted }}>{e.reason}</span>}
                      {e.kind !== 'received' && e.qty > 0 && (
                        <span className="block text-[11.5px]" style={{ color: '#B54708' }}>No supplier or cost on record</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap" style={{ color: C.muted }}>{e.by || '—'}</td>
                    {canEdit && (
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        {e.source.type === 'adj' && e.qty > 0 && (
                          <button
                            type="button"
                            onClick={() => openAttach(e)}
                            title="Add supplier, cost and payment"
                            className="h-8 px-2 mr-1 inline-flex items-center gap-1 rounded-md text-[12px] font-medium border hover:bg-[#F6F7F9]"
                            style={{ color: '#2E3192', borderColor: C.line }}
                          >
                            <Truck className="w-3.5 h-3.5" /> Add supplier
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setEditing(e)}
                          aria-label={`Edit stock entry for ${e.productName}`}
                          className="w-8 h-8 inline-flex items-center justify-center rounded-md hover:bg-[#F6F7F9]"
                          style={{ color: C.muted }}
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {editing && <EditStockEntryModal entry={editing} onClose={() => setEditing(null)} />}
      {attaching && <AddSupplierDetailsModal adjustments={attaching} onClose={() => setAttaching(null)} />}
    </div>
  );
};

const EditStockEntryModal: React.FC<{ entry: StockEntry; onClose: () => void }> = ({ entry, onClose }) => {
  const { purchaseOrders, stockAdjustments, updatePurchaseLine, updateStockAdjustment } = useApp();
  const isPo = entry.source.type === 'po';
  const po = entry.source.type === 'po' ? purchaseOrders.find((p) => p.id === (entry.source as { poId: string }).poId) : undefined;
  const adj = entry.source.type === 'adj' ? stockAdjustments.find((a) => a.id === (entry.source as { id: string }).id) : undefined;

  const [qty, setQty] = useState(String(Math.abs(entry.qty)));
  const [direction, setDirection] = useState<'increase' | 'decrease'>(entry.qty < 0 ? 'decrease' : 'increase');
  const [cost, setCost] = useState(String(entry.unitCost ?? ''));
  const [orderNo, setOrderNo] = useState(entry.orderNo || '');
  const [date, setDate] = useState((po?.createdAt || '').slice(0, 10));
  const [reason, setReason] = useState(adj?.reason || '');
  const [error, setError] = useState('');

  const n = Number(qty);
  const newSigned = isPo ? n : direction === 'increase' ? n : -n;
  const stockChange = Number.isFinite(n) ? newSigned - entry.qty : 0;

  const save = () => {
    if (!Number.isFinite(n) || n < 0 || !Number.isInteger(n)) {
      setError('Enter a whole number of units.');
      return;
    }
    if (entry.source.type === 'po') {
      const c = Number(cost);
      if (!Number.isFinite(c) || c < 0) {
        setError('Enter a valid cost price.');
        return;
      }
      if (!orderNo.trim()) {
        setError('The order number cannot be empty.');
        return;
      }
      updatePurchaseLine(entry.source.poId, entry.source.line, { quantity: n, costPrice: c }, { orderNo, createdAt: date || undefined });
    } else {
      if (!reason.trim()) {
        setError('Give a reason for this entry.');
        return;
      }
      updateStockAdjustment(entry.source.id, { quantity: n, adjustmentType: direction, reason: reason.trim(), orderNo });
    }
    onClose();
  };

  const field = 'w-full h-9 px-3 rounded-lg border bg-white text-[13px] focus:outline-none focus:ring-2 focus:ring-[#4F53C8]/30';

  return (
    <div className="modal-overlay fixed inset-0 z-50 flex items-center justify-center bg-[#0B0D12]/50 p-3" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Edit stock entry" className="bg-white rounded-2xl shadow-2xl w-full max-w-md">
        <div className="flex items-start justify-between gap-3 px-5 pt-4 pb-3 border-b" style={{ borderColor: C.line }}>
          <div>
            <h3 className="text-[15px] font-semibold" style={{ color: C.ink }}>Edit stock entry</h3>
            <p className="text-[12.5px] mt-0.5" style={{ color: C.muted }}>
              {entry.productName}, {STOCK_KIND_LABEL[entry.kind].toLowerCase()} on {formatDate(entry.date)}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="w-8 h-8 inline-flex items-center justify-center rounded-md hover:bg-[#F6F7F9]" style={{ color: C.muted }}>
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-4 space-y-3 text-[13px]" style={{ color: C.ink }}>
          {!isPo && (
            <div role="radiogroup" aria-label="Direction" className="inline-flex rounded-lg p-0.5" style={{ background: '#F0F1F3' }}>
              {(['increase', 'decrease'] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  role="radio"
                  aria-checked={direction === d}
                  onClick={() => setDirection(d)}
                  className="px-3 h-8 rounded-md"
                  style={direction === d ? { background: '#fff', fontWeight: 500, boxShadow: '0 1px 2px rgba(16,24,40,.08)' } : { color: C.muted }}
                >
                  {d === 'increase' ? 'Stock in' : 'Stock out'}
                </button>
              ))}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="block mb-1" style={{ color: C.muted }}>Quantity</span>
              <input type="number" min={0} step={1} value={qty} onChange={(e) => setQty(e.target.value)} className={field} style={{ borderColor: C.line }} />
            </label>
            {isPo ? (
              <label className="block">
                <span className="block mb-1" style={{ color: C.muted }}>Cost price each (৳)</span>
                <input type="number" min={0} value={cost} onChange={(e) => setCost(e.target.value)} className={field} style={{ borderColor: C.line }} />
              </label>
            ) : (
              <label className="block">
                <span className="block mb-1" style={{ color: C.muted }}>Order no. (optional)</span>
                <input type="text" value={orderNo} onChange={(e) => setOrderNo(e.target.value)} className={field} style={{ borderColor: C.line }} />
              </label>
            )}
          </div>

          {isPo ? (
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="block mb-1" style={{ color: C.muted }}>Order no.</span>
                <input type="text" value={orderNo} onChange={(e) => setOrderNo(e.target.value)} className={field} style={{ borderColor: C.line }} />
              </label>
              <label className="block">
                <span className="block mb-1" style={{ color: C.muted }}>Received on</span>
                <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={field} style={{ borderColor: C.line }} />
              </label>
            </div>
          ) : (
            <label className="block">
              <span className="block mb-1" style={{ color: C.muted }}>Reason</span>
              <input type="text" value={reason} onChange={(e) => setReason(e.target.value)} className={field} style={{ borderColor: C.line }} />
            </label>
          )}

          <p className="rounded-lg px-3 py-2 text-[12.5px]" style={{ background: C.soft, color: C.muted }}>
            {stockChange === 0
              ? 'Stock on hand will not change.'
              : `Stock on hand will ${stockChange > 0 ? 'go up' : 'go down'} by ${Math.abs(stockChange)}.`}
            {isPo && po ? ' The order total and what you owe the supplier are updated to match.' : ''}
          </p>
          {error && <p className="text-[12.5px]" style={{ color: C.loss }}>{error}</p>}
        </div>

        <div className="flex justify-end gap-2 px-5 pb-4">
          <button type="button" onClick={onClose} className="h-9 px-3.5 rounded-lg border text-[13px] hover:bg-[#F6F7F9]" style={{ borderColor: C.line, color: C.ink }}>
            Cancel
          </button>
          <button type="button" onClick={save} className="h-9 px-3.5 rounded-lg text-[13px] font-medium text-white bg-[#2E3192] hover:bg-[#25277A]">
            Save changes
          </button>
        </div>
      </div>
    </div>
  );
};
