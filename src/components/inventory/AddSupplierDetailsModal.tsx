import React, { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import type { RequisitionItem, StockAdjustment } from '../../types';
import { getBusinessAccounts } from '../../utils/paymentAccounts';

const tk = (n: number) => `৳${Math.round(n).toLocaleString('en-IN')}`;

/**
 * Stock that came in through an adjustment (or an old bulk edit) has no
 * supplier, cost or amount owed on record. This fills those in: it records a
 * supplier delivery for the same units (without adding stock again), adds what
 * is unpaid to the supplier's balance, and records any payment from an account.
 */
export const AddSupplierDetailsModal: React.FC<{ adjustments: StockAdjustment[]; onClose: () => void }> = ({ adjustments, onClose }) => {
  const { products, suppliers, accounts, processBulkProductEntry } = useApp();

  const incoming = adjustments.filter((a) => a.adjustmentType === 'increase' && !a.convertedToPoId);
  const business = incoming[0]?.business;
  const lines = useMemo(() => {
    const map = new Map<string, { productId: string; name: string; brand: string; category: string; sku: string; qty: number }>();
    for (const a of incoming) {
      const l = map.get(a.productId) || { productId: a.productId, name: a.productName, brand: a.brand, category: a.category, sku: a.sku, qty: 0 };
      l.qty += a.quantity;
      map.set(a.productId, l);
    }
    return [...map.values()];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adjustments]);

  const firstOrderNo = incoming.find((a) => a.orderNo)?.orderNo || '';
  const earliest = incoming.map((a) => a.createdAt.slice(0, 10)).sort()[0] || new Date().toISOString().slice(0, 10);

  const [supplierId, setSupplierId] = useState('');
  const [orderNo, setOrderNo] = useState(firstOrderNo);
  const [receivedOn, setReceivedOn] = useState(earliest);
  const [costById, setCostById] = useState<Record<string, number>>(() =>
    Object.fromEntries(lines.map((l) => [l.productId, products.find((p) => p.id === l.productId)?.costPrice || 0]))
  );
  const [paid, setPaid] = useState(0);
  const [accountId, setAccountId] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const total = lines.reduce((t, l) => t + l.qty * (costById[l.productId] || 0), 0);
  const owed = Math.max(0, total - paid);
  const payAccounts = business ? getBusinessAccounts(accounts, business).filter((a) => a.type !== 'cheque') : [];

  const save = () => {
    setError('');
    if (!incoming.length || !business) return setError('There is no incoming stock here to add supplier details to.');
    if (!supplierId) return setError('Choose the supplier this stock came from.');
    if (!orderNo.trim()) return setError('Enter the supplier order or challan no.');
    if (lines.some((l) => !(costById[l.productId] > 0))) return setError('Enter the cost price for every product.');
    if (paid < 0 || paid > total) return setError(`Paid now must be between ৳0 and ${tk(total)}.`);
    if (paid > 0 && !accountId) return setError('Choose the account the payment came from.');
    const acc = accounts.find((a) => a.id === accountId);
    const items: RequisitionItem[] = lines.map((l) => ({
      productId: l.productId,
      productName: l.name,
      brand: l.brand,
      category: l.category,
      sku: l.sku,
      unit: products.find((p) => p.id === l.productId)?.unit || 'Pcs',
      quantity: l.qty,
      costPrice: costById[l.productId],
      retailPrice: 0,
      wholesalePrice: 0,
      totalCost: l.qty * costById[l.productId]
    }));
    processBulkProductEntry({
      business,
      supplierId,
      orderNo: orderNo.trim(),
      items,
      paidAmount: paid,
      accountId: accountId || undefined,
      paymentMethod: acc?.type === 'bank' ? 'bank' : acc?.type === 'mfs' ? 'mfs' : 'cash',
      notes: `Supplier details added later for stock entered by adjustment (${incoming.map((a) => a.id).join(', ')})`,
      fromAdjustmentIds: incoming.map((a) => a.id),
      receivedOn
    });
    onClose();
  };

  const field = 'w-full h-9 px-3 rounded-lg border border-[#E6E7EA] bg-white text-[13px] text-[#16181D] focus:outline-none focus:ring-2 focus:ring-[#4F53C8]/30';
  const label = 'block text-[12.5px] font-medium text-[#16181D] mb-1';

  return (
    <div className="modal-overlay fixed inset-0 z-50 bg-[#0B0D12]/50 flex items-center justify-center p-3" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Add supplier details" className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[calc(92*var(--zvh))] flex flex-col overflow-hidden">
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-[#E6E7EA]">
          <div>
            <h2 className="text-[16px] font-semibold text-[#16181D]">Add supplier details</h2>
            <p className="text-[12.5px] text-[#6B7280] mt-0.5">
              These units are already in stock. This records who supplied them and what they cost. Stock will not change.
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="w-9 h-9 inline-flex items-center justify-center rounded-lg text-[#6B7280] hover:bg-[#F6F7F9] shrink-0">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className={label} htmlFor="asd-supplier">Supplier</label>
              <select id="asd-supplier" value={supplierId} onChange={(e) => { setSupplierId(e.target.value); setError(''); }} className={field}>
                <option value="">Choose supplier…</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>{s.companyName}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={label} htmlFor="asd-order">Order / challan no.</label>
              <input id="asd-order" value={orderNo} onChange={(e) => { setOrderNo(e.target.value); setError(''); }} className={field} placeholder="Required" />
            </div>
            <div>
              <label className={label} htmlFor="asd-date">Received on</label>
              <input id="asd-date" type="date" value={receivedOn} onChange={(e) => setReceivedOn(e.target.value)} className={field} />
            </div>
          </div>

          <div className="rounded-xl border border-[#E6E7EA] overflow-hidden">
            <table className="w-full text-[13px]">
              <thead className="bg-[#F6F7F9] text-[#6B7280]">
                <tr>
                  <th className="text-left font-medium px-3 py-2">Product</th>
                  <th className="text-right font-medium px-3 py-2">Units</th>
                  <th className="text-right font-medium px-3 py-2">Cost each</th>
                  <th className="text-right font-medium px-3 py-2">Total</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.productId} className="border-t border-[#E6E7EA]">
                    <td className="px-3 py-2 text-[#16181D]">{l.name}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{l.qty}</td>
                    <td className="px-3 py-2 text-right">
                      <input
                        type="number"
                        min={0}
                        aria-label={`Cost each for ${l.name}`}
                        value={costById[l.productId] || ''}
                        onChange={(e) => setCostById((m) => ({ ...m, [l.productId]: Number(e.target.value) }))}
                        className="w-28 h-8 px-2 rounded-md border border-[#E6E7EA] text-right tabular-nums"
                      />
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{tk(l.qty * (costById[l.productId] || 0))}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-[#E6E7EA] font-semibold">
                  <td className="px-3 py-2">Total</td>
                  <td className="px-3 py-2 text-right tabular-nums">{lines.reduce((t, l) => t + l.qty, 0)}</td>
                  <td />
                  <td className="px-3 py-2 text-right tabular-nums">{tk(total)}</td>
                </tr>
              </tfoot>
            </table>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={label} htmlFor="asd-paid">Paid to supplier now</label>
              <input id="asd-paid" type="number" min={0} value={paid || ''} onChange={(e) => setPaid(Number(e.target.value))} className={field} placeholder="৳0 (all on credit)" />
            </div>
            {paid > 0 && (
              <div>
                <label className={label} htmlFor="asd-acc">Paid from</label>
                <select id="asd-acc" value={accountId} onChange={(e) => setAccountId(e.target.value)} className={field}>
                  <option value="">Choose account…</option>
                  {payAccounts.map((a) => (
                    <option key={a.id} value={a.id}>{a.accountName}</option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </div>

        <div className="border-t border-[#E6E7EA] px-5 py-3 space-y-2">
          <p className="text-[12.5px] text-[#3B4049]">
            Records a supplier delivery of {tk(total)}
            {paid > 0 ? `, a payment of ${tk(paid)}` : ''}
            {owed > 0 ? ` and adds ${tk(owed)} to what you owe the supplier` : ''}. It then shows in Suppliers, Purchases and Cash flow.
          </p>
          {paid > 0 && accountId && (accounts.find((x) => x.id === accountId)?.currentBalance ?? 0) < paid && (
            <p className="text-[12.5px] text-[#B54708]">
              {accounts.find((x) => x.id === accountId)?.accountName} only has {tk(accounts.find((x) => x.id === accountId)?.currentBalance ?? 0)}. It will go negative.
            </p>
          )}
          {error && <p className="text-[12.5px] text-[#B42318]">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="h-9 px-3.5 rounded-lg border border-[#E6E7EA] text-[13px] text-[#16181D] hover:bg-[#F6F7F9]">Cancel</button>
            <button type="button" onClick={save} className="h-9 px-4 rounded-lg text-[13px] font-medium text-white bg-[#2E3192] hover:bg-[#25277A]">Save supplier details</button>
          </div>
        </div>
      </div>
    </div>
  );
};
