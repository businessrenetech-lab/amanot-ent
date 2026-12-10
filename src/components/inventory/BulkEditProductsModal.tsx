import React, { useMemo, useState } from 'react';
import { Product, BusinessType } from '../../types';
import { useApp } from '../../context/AppContext';
import { X, Trash2, AlertCircle } from 'lucide-react';
import { planBulkReceipt } from '../../utils/bulkReceipt';
import { getBusinessAccounts } from '../../utils/paymentAccounts';

const C = { ink: '#16181D', muted: '#6B7280', faint: '#9CA3AF', line: '#E6E7EA', soft: '#F6F7F9', gain: '#067647', loss: '#B42318', warn: '#B54708' };

const Row: React.FC<{ label: string; hint?: string; children: React.ReactNode }> = ({ label, hint, children }) => (
  <div className="grid grid-cols-1 sm:grid-cols-[170px_minmax(0,1fr)] gap-x-4 gap-y-1.5 py-3 border-t border-[#E6E7EA] first:border-t-0">
    <div>
      <p className="text-[13px] font-medium text-[#16181D]">{label}</p>
      {hint && <p className="text-[12px] text-[#6B7280] mt-0.5">{hint}</p>}
    </div>
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 items-start">{children}</div>
  </div>
);
const Section: React.FC<{ title: string; note?: string; children: React.ReactNode }> = ({ title, note, children }) => (
  <section>
    <div className="flex items-baseline justify-between gap-3 mb-1">
      <h3 className="text-[12.5px] font-semibold text-[#6B7280]">{title}</h3>
      {note && <span className="text-[12px] text-[#9CA3AF]">{note}</span>}
    </div>
    <div className="rounded-xl border border-[#E6E7EA] px-4">{children}</div>
  </section>
);

type PriceMode = 'none' | 'percent_mrp' | 'fixed_value' | 'adjust_percent';
type StockMode = 'none' | 'receive' | 'set_exact' | 'subtract_stock';

const ADJUST_REASONS = ['Physical count correction', 'Damaged or broken', 'Lost or missing', 'Given as sample or display', 'Entry mistake'];

interface BulkEditProductsModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedProductIds: string[];
  onClearSelection: () => void;
}

/**
 * Edit many products at once. Every rule is previewed per product before it is
 * applied. Stock changes take one of two paths so the books stay right:
 *   receive from supplier → a supplier delivery (stock, cost, supplier balance,
 *     payment, Purchases and Cash flow reports, Stock history)
 *   correct / remove      → a stock adjustment with a reason (Stock history,
 *     Stock adjustments report); no money moves
 */
export const BulkEditProductsModal: React.FC<BulkEditProductsModalProps> = ({ isOpen, onClose, selectedProductIds, onClearSelection }) => {
  const { products, suppliers, accounts, bulkUpdateProducts, bulkDeleteProducts, processBulkProductEntry, brands, categories } = useApp();

  const selectedProducts = useMemo(() => products.filter((p) => selectedProductIds.includes(p.id)), [products, selectedProductIds]);

  // Prices
  const [costMode, setCostMode] = useState<PriceMode>('none');
  const [costValue, setCostValue] = useState<number>(0);
  const [retailMode, setRetailMode] = useState<Exclude<PriceMode, 'percent_mrp'>>('none');
  const [retailValue, setRetailValue] = useState<number>(0);
  const [wholesaleMode, setWholesaleMode] = useState<PriceMode>('none');
  const [wholesaleValue, setWholesaleValue] = useState<number>(0);

  // Details
  const [updateBrand, setUpdateBrand] = useState<string>('keep');
  const [updateCategory, setUpdateCategory] = useState<string>('keep');
  const [updateBusiness, setUpdateBusiness] = useState<string>('keep');

  // Stock
  const [stockMode, setStockMode] = useState<StockMode>('none');
  const [stockValue, setStockValue] = useState<number>(0);
  const [orderNo, setOrderNo] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [qtyById, setQtyById] = useState<Record<string, number>>({});
  const [costById, setCostById] = useState<Record<string, number>>({});
  const [paidNow, setPaidNow] = useState<number>(0);
  const [payAccountId, setPayAccountId] = useState('');
  const [adjustReason, setAdjustReason] = useState('');

  // Service and website
  const [updateWarranty, setUpdateWarranty] = useState<string>('');
  const [shouldUpdateWarranty, setShouldUpdateWarranty] = useState<boolean>(false);
  const [updateInstallCharge, setUpdateInstallCharge] = useState<number | ''>('');
  const [shouldUpdateInstallCharge, setShouldUpdateInstallCharge] = useState<boolean>(false);
  const [updateExtraPipingFee, setUpdateExtraPipingFee] = useState<number | ''>('');
  const [shouldUpdateExtraPipingFee, setShouldUpdateExtraPipingFee] = useState<boolean>(false);
  const [updateFeaturedMode, setUpdateFeaturedMode] = useState<'keep' | 'enable' | 'disable'>('keep');

  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [acceptBelowCost, setAcceptBelowCost] = useState(false);
  const [formError, setFormError] = useState('');

  if (!isOpen) return null;

  const safePrice = (value: number) => Math.max(0, Math.round(value));
  const receiving = stockMode === 'receive';
  const qtyOf = (p: Product) => (qtyById[p.id] !== undefined ? qtyById[p.id] : stockValue);
  const receiveCostOf = (p: Product, fallback: number) => (costById[p.id] !== undefined ? costById[p.id] : fallback);

  /** The one place price and stock rules are worked out: preview and save both use it. */
  const nextFor = (p: Product) => {
    let retail = p.retailPrice;
    if (retailMode === 'fixed_value' && retailValue > 0) retail = safePrice(retailValue);
    else if (retailMode === 'adjust_percent' && retailValue !== 0) retail = safePrice(p.retailPrice * (1 + retailValue / 100));

    let cost = p.costPrice;
    if (costMode === 'percent_mrp') cost = safePrice(retail * (1 - costValue / 100));
    else if (costMode === 'fixed_value' && costValue > 0) cost = safePrice(costValue);
    else if (costMode === 'adjust_percent' && costValue !== 0) cost = safePrice(p.costPrice * (1 + costValue / 100));

    let wholesale = p.wholesalePrice;
    if (wholesaleMode === 'percent_mrp') wholesale = safePrice(retail * (1 - wholesaleValue / 100));
    else if (wholesaleMode === 'fixed_value' && wholesaleValue > 0) wholesale = safePrice(wholesaleValue);
    else if (wholesaleMode === 'adjust_percent' && wholesaleValue !== 0) wholesale = safePrice(p.wholesalePrice * (1 + wholesaleValue / 100));

    // A supplier receipt sets the cost to what was paid on it
    if (receiving && qtyOf(p) > 0) cost = safePrice(receiveCostOf(p, cost));

    let stock = p.stockQty;
    if (stockMode === 'set_exact') stock = Math.max(0, stockValue);
    else if (receiving) stock = p.stockQty + Math.max(0, Math.round(qtyOf(p) || 0));
    else if (stockMode === 'subtract_stock') stock = Math.max(0, p.stockQty - stockValue);

    return { retail, cost, wholesale, stock, belowCost: retail > 0 && cost >= retail };
  };

  const rows = selectedProducts.map((p) => ({ p, n: nextFor(p) }));
  const belowCost = rows.filter((r) => r.n.belowCost).length;
  const stockChanged = rows.filter((r) => r.n.stock !== r.p.stockQty).length;
  const stockDelta = rows.reduce((t, r) => t + (r.n.stock - r.p.stockQty), 0);

  // Supplier receipt plan (one delivery per business)
  const receiptGroups = receiving
    ? planBulkReceipt(
        selectedProducts,
        Object.fromEntries(selectedProducts.map((p) => [p.id, qtyOf(p)])),
        Object.fromEntries(selectedProducts.map((p) => [p.id, receiveCostOf(p, nextFor({ ...p, costPrice: p.costPrice }).cost)])),
        paidNow
      )
    : [];
  const receiptTotal = receiptGroups.reduce((t, g) => t + g.total, 0);
  const receiptBusinesses = Array.from(new Set<BusinessType>(selectedProducts.map((p) => p.business)));
  const payAccounts = getBusinessAccounts(accounts, receiptBusinesses.length === 1 ? receiptBusinesses[0] : 'all').filter((a) => a.type !== 'cheque');
  const supplier = suppliers.find((s) => s.id === supplierId);

  // Plain-language list of what Apply will do
  const tk = (n: number) => `৳${Math.round(n).toLocaleString()}`;
  const priceText = (mode: string, v: number) =>
    mode === 'percent_mrp' ? `retail price less ${v}%` : mode === 'fixed_value' ? tk(v) : `${v >= 0 ? '+' : ''}${v}%`;
  const pending: string[] = [
    retailMode !== 'none' ? `Retail price ${priceText(retailMode, retailValue)}` : '',
    costMode !== 'none' ? `Cost price ${priceText(costMode, costValue)}` : '',
    wholesaleMode !== 'none' ? `Wholesale price ${priceText(wholesaleMode, wholesaleValue)}` : '',
    updateBusiness !== 'keep' ? `Business: ${updateBusiness === 'amanot_electronics' ? 'Amanot Electronics' : 'Amanot Enterprise'}` : '',
    updateBrand !== 'keep' ? `Brand: ${updateBrand}` : '',
    updateCategory !== 'keep' ? `Category: ${updateCategory}` : '',
    receiving && receiptTotal > 0 ? `Receive ${stockDelta} units from ${supplier?.companyName || 'supplier'} (${tk(receiptTotal)})` : '',
    stockMode === 'set_exact' ? `Stock corrected to ${stockValue}` : '',
    stockMode === 'subtract_stock' ? `Stock −${stockValue}` : '',
    shouldUpdateInstallCharge && updateInstallCharge !== '' ? `Installation fee ${tk(Number(updateInstallCharge))}` : '',
    shouldUpdateExtraPipingFee && updateExtraPipingFee !== '' ? `Extra piping ${tk(Number(updateExtraPipingFee))}/ft` : '',
    shouldUpdateWarranty && updateWarranty.trim() ? `Warranty: ${updateWarranty.trim()}` : '',
    updateFeaturedMode !== 'keep' ? (updateFeaturedMode === 'enable' ? 'Show on website' : 'Hide from website') : ''
  ].filter(Boolean);

  const productPatchWanted =
    retailMode !== 'none' ||
    costMode !== 'none' ||
    wholesaleMode !== 'none' ||
    updateBrand !== 'keep' ||
    updateCategory !== 'keep' ||
    updateBusiness !== 'keep' ||
    stockMode === 'set_exact' ||
    stockMode === 'subtract_stock' ||
    (shouldUpdateWarranty && !!updateWarranty.trim()) ||
    (shouldUpdateInstallCharge && updateInstallCharge !== '') ||
    (shouldUpdateExtraPipingFee && updateExtraPipingFee !== '') ||
    updateFeaturedMode !== 'keep';

  const handleApply = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (pending.length === 0) return setFormError('Choose at least one change to apply.');

    if (receiving) {
      if (!supplierId) return setFormError('Choose the supplier this stock came from.');
      if (!orderNo.trim()) return setFormError('Enter the supplier order or challan no.');
      if (receiptGroups.length === 0) return setFormError('Enter how many units arrived.');
      if (rows.some((r) => !Number.isInteger(qtyOf(r.p) || 0) || (qtyOf(r.p) || 0) < 0)) return setFormError('Quantities must be whole numbers.');
      if (receiptGroups.some((g) => g.items.some((i) => i.costPrice <= 0))) return setFormError('Enter the cost price for every product received.');
      if (paidNow > 0 && !payAccountId) return setFormError('Choose the account the payment came from.');
      if (updateBusiness !== 'keep') return setFormError('Change the business and receive stock in two separate steps.');
      if (receiptGroups.length > 1)
        return setFormError('These products belong to both businesses. Receive each business’s products separately, as each delivery belongs to one business.');
    }
    if ((stockMode === 'set_exact' || stockMode === 'subtract_stock') && stockChanged > 0 && !adjustReason.trim())
      return setFormError('Give a reason for the stock correction.');
    if (belowCost > 0 && !acceptBelowCost) return setFormError('Tick the box to confirm selling some products at or below cost.');

    // 1. Product fields (and stock corrections, logged as adjustments)
    if (productPatchWanted) {
      bulkUpdateProducts(
        selectedProductIds,
        (product) => {
          const n = nextFor(product);
          const patch: Partial<Product> = {};
          if (n.retail !== product.retailPrice) patch.retailPrice = n.retail;
          if (n.wholesale !== product.wholesalePrice) patch.wholesalePrice = n.wholesale;
          // On a receipt the delivery sets the cost; otherwise the price rule does
          if (!receiving && n.cost !== product.costPrice) patch.costPrice = n.cost;
          if (receiving && costMode !== 'none' && qtyOf(product) <= 0 && n.cost !== product.costPrice) patch.costPrice = n.cost;
          if (updateBrand !== 'keep') patch.brand = updateBrand;
          if (updateCategory !== 'keep') patch.category = updateCategory;
          if (updateBusiness !== 'keep') patch.business = updateBusiness as BusinessType;
          if ((stockMode === 'set_exact' || stockMode === 'subtract_stock') && n.stock !== product.stockQty) patch.stockQty = n.stock;
          if (shouldUpdateWarranty && updateWarranty.trim()) patch.warranty = updateWarranty.trim();
          if (shouldUpdateInstallCharge && updateInstallCharge !== '') patch.installationCharge = Number(updateInstallCharge);
          if (shouldUpdateExtraPipingFee && updateExtraPipingFee !== '') patch.extraPipingFeePerFt = Number(updateExtraPipingFee);
          if (updateFeaturedMode === 'enable') patch.isFeaturedOnWebsite = true;
          else if (updateFeaturedMode === 'disable') patch.isFeaturedOnWebsite = false;
          return patch;
        },
        { orderNo: orderNo.trim() || undefined, stockReason: adjustReason.trim() || undefined }
      );
    }

    // 2. Supplier receipt: same path as Receive stock
    if (receiving) {
      const acc = accounts.find((a) => a.id === payAccountId);
      const method = acc?.type === 'bank' ? 'bank' : acc?.type === 'mfs' ? 'mfs' : 'cash';
      receiptGroups.forEach((g) =>
        processBulkProductEntry({
          business: g.business,
          supplierId,
          orderNo: orderNo.trim(),
          items: g.items,
          paidAmount: g.paid,
          accountId: payAccountId || undefined,
          paymentMethod: method,
          notes: `Received through bulk edit (${g.items.length} product${g.items.length === 1 ? '' : 's'})`
        })
      );
    }

    onClose();
    onClearSelection();
  };

  const handleConfirmBulkDelete = () => {
    bulkDeleteProducts(selectedProductIds);
    setShowDeleteConfirm(false);
    onClose();
    onClearSelection();
  };

  const field =
    'w-full h-9 px-3 rounded-lg border border-[#E6E7EA] bg-white text-[13px] text-[#16181D] focus:outline-none focus:ring-2 focus:ring-[#4F53C8]/30';
  const cellInput = 'w-24 h-8 px-2 rounded-md border border-[#E6E7EA] bg-white text-[13px] text-right tabular-nums focus:outline-none focus:ring-2 focus:ring-[#4F53C8]/30';
  const names = selectedProducts.map((p) => p.name);
  const changed = (a: number, b: number) => a !== b;
  const anyPriceRule = retailMode !== 'none' || costMode !== 'none' || wholesaleMode !== 'none' || receiving;
  const showPreview = anyPriceRule || stockMode !== 'none';

  return (
    <div className="modal-overlay fixed inset-0 z-50 bg-[#0B0D12]/50 flex items-center justify-center p-2 sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Edit selected products" className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl max-h-[calc(94*var(--zvh))] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-[#E6E7EA]">
          <div className="min-w-0">
            <h2 className="text-[16px] font-semibold tracking-tight text-[#16181D]">
              Edit {selectedProducts.length} product{selectedProducts.length === 1 ? '' : 's'}
            </h2>
            <p className="text-[12.5px] text-[#6B7280] mt-0.5 truncate" title={names.join(', ')}>
              {names.slice(0, 3).join(', ')}
              {names.length > 3 ? ` and ${names.length - 3} more` : ''}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="w-9 h-9 inline-flex items-center justify-center rounded-lg text-[#6B7280] hover:bg-[#F6F7F9] shrink-0">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleApply} className="flex-1 min-h-0 flex flex-col">
          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
            <p className="text-[12.5px] text-[#6B7280]">Only the fields you change are updated. Everything else stays as it is.</p>

            <Section title="Prices">
              <Row label="Retail price">
                <select aria-label="Retail price" value={retailMode} onChange={(e) => setRetailMode(e.target.value as any)} className={field}>
                  <option value="none">No change</option>
                  <option value="fixed_value">Set to an amount</option>
                  <option value="adjust_percent">Raise or lower by %</option>
                </select>
                {retailMode !== 'none' && (
                  <input type="number" aria-label="Retail price value" value={retailValue || ''} onChange={(e) => setRetailValue(Number(e.target.value))} placeholder={retailMode === 'fixed_value' ? 'Amount in ৳' : '% (use − to lower)'} className={field} />
                )}
              </Row>
              <Row label="Cost price" hint={receiving ? 'Products you receive below take the cost on the receipt.' : undefined}>
                <select aria-label="Cost price" value={costMode} onChange={(e) => setCostMode(e.target.value as any)} className={field}>
                  <option value="none">No change</option>
                  <option value="percent_mrp">Retail price less %</option>
                  <option value="fixed_value">Set to an amount</option>
                  <option value="adjust_percent">Raise or lower by %</option>
                </select>
                {costMode !== 'none' && (
                  <input type="number" aria-label="Cost price value" value={costValue || ''} onChange={(e) => setCostValue(Number(e.target.value))} placeholder={costMode === 'fixed_value' ? 'Amount in ৳' : '%'} className={field} />
                )}
              </Row>
              <Row label="Wholesale price">
                <select aria-label="Wholesale price" value={wholesaleMode} onChange={(e) => setWholesaleMode(e.target.value as any)} className={field}>
                  <option value="none">No change</option>
                  <option value="percent_mrp">Retail price less %</option>
                  <option value="fixed_value">Set to an amount</option>
                  <option value="adjust_percent">Raise or lower by %</option>
                </select>
                {wholesaleMode !== 'none' && (
                  <input type="number" aria-label="Wholesale price value" value={wholesaleValue || ''} onChange={(e) => setWholesaleValue(Number(e.target.value))} placeholder={wholesaleMode === 'fixed_value' ? 'Amount in ৳' : '%'} className={field} />
                )}
              </Row>
            </Section>

            <Section title="Stock">
              <Row
                label="Stock"
                hint={
                  receiving
                    ? 'Recorded as a supplier delivery, the same as Receive stock.'
                    : stockMode !== 'none'
                    ? 'Recorded as a stock correction. No money moves.'
                    : undefined
                }
              >
                <select
                  aria-label="Stock"
                  value={stockMode}
                  onChange={(e) => {
                    setStockMode(e.target.value as StockMode);
                    setFormError('');
                  }}
                  className={field}
                >
                  <option value="none">No change</option>
                  <option value="receive">Receive from supplier</option>
                  <option value="set_exact">Correct count to</option>
                  <option value="subtract_stock">Remove units</option>
                </select>
                {stockMode !== 'none' && (
                  <input
                    type="number"
                    min={0}
                    aria-label={receiving ? 'Units received for each product' : 'Units'}
                    value={stockValue || ''}
                    onChange={(e) => {
                      setStockValue(Number(e.target.value));
                      setQtyById({});
                    }}
                    placeholder={receiving ? 'Units each (change per product below)' : 'Units'}
                    className={field}
                  />
                )}
              </Row>

              {receiving && (
                <>
                  <Row label="Supplier" hint="Required">
                    <select
                      aria-label="Supplier"
                      value={supplierId}
                      onChange={(e) => {
                        setSupplierId(e.target.value);
                        setFormError('');
                      }}
                      className={`${field} ${supplierId ? '' : 'border-[#F5B44A]'}`}
                    >
                      <option value="">Choose supplier…</option>
                      {suppliers.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.companyName}
                        </option>
                      ))}
                    </select>
                    <input type="text" aria-label="Order or challan no." value={orderNo} onChange={(e) => {
                        setOrderNo(e.target.value);
                        setFormError('');
                      }} placeholder="Order / challan no. (required)" className={field} />
                  </Row>
                  <Row label="Paid now" hint={receiptTotal > 0 ? `Total ${tk(receiptTotal)}. The rest is added to what you owe the supplier.` : undefined}>
                    <input type="number" min={0} aria-label="Paid now" value={paidNow || ''} onChange={(e) => setPaidNow(Number(e.target.value))} placeholder="৳0 (all on credit)" className={field} />
                    {paidNow > 0 && (
                      <select aria-label="Paid from account" value={payAccountId} onChange={(e) => setPayAccountId(e.target.value)} className={field}>
                        <option value="">Paid from…</option>
                        {payAccounts.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.accountName}
                          </option>
                        ))}
                      </select>
                    )}
                  </Row>
                </>
              )}

              {(stockMode === 'set_exact' || stockMode === 'subtract_stock') && (
                <Row label="Reason" hint="Required">
                  <select aria-label="Reason" value={ADJUST_REASONS.includes(adjustReason) ? adjustReason : adjustReason ? 'other' : ''} onChange={(e) => {
                      setAdjustReason(e.target.value === 'other' ? ' ' : e.target.value);
                      setFormError('');
                    }} className={field}>
                    <option value="">Choose reason…</option>
                    {ADJUST_REASONS.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                    <option value="other">Other…</option>
                  </select>
                  {adjustReason && !ADJUST_REASONS.includes(adjustReason) ? (
                    <input type="text" aria-label="Other reason" value={adjustReason.trimStart()} onChange={(e) => setAdjustReason(e.target.value || ' ')} placeholder="Describe the reason" className={field} />
                  ) : (
                    <input type="text" aria-label="Order no. (optional)" value={orderNo} onChange={(e) => setOrderNo(e.target.value)} placeholder="Order no. (optional)" className={field} />
                  )}
                </Row>
              )}
            </Section>

            {showPreview && rows.length > 0 && (
              <Section title={receiving ? 'Receipt and preview' : 'Preview'} note={receiving ? 'Edit units and cost per product' : 'Current → new'}>
                <div className="-mx-4 overflow-x-auto max-h-72 overflow-y-auto">
                  <table className="w-full text-[12.5px] border-collapse">
                    <thead className="sticky top-0 bg-white">
                      <tr className="text-[#6B7280]">
                        <th className="text-left font-medium px-4 py-2">Product</th>
                        <th className="text-right font-medium px-2 py-2">Retail</th>
                        <th className="text-right font-medium px-2 py-2">Wholesale</th>
                        <th className="text-right font-medium px-2 py-2">{receiving ? 'Cost each' : 'Cost'}</th>
                        {receiving && <th className="text-right font-medium px-2 py-2">Units in</th>}
                        <th className="text-right font-medium px-4 py-2">Stock</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map(({ p, n }) => (
                        <tr key={p.id} className="border-t border-[#E6E7EA]" style={n.belowCost ? { background: '#FEF3F2' } : undefined}>
                          <td className="px-4 py-2 min-w-[180px] text-[#16181D]">
                            <span className="line-clamp-1" title={p.name}>{p.name}</span>
                            {n.belowCost && <span className="block text-[11.5px]" style={{ color: C.loss }}>At or below cost</span>}
                          </td>
                          {[
                            [p.retailPrice, n.retail],
                            [p.wholesalePrice, n.wholesale]
                          ].map(([a, b], i) => (
                            <td key={i} className="px-2 py-2 text-right tabular-nums whitespace-nowrap">
                              {changed(a, b) ? (
                                <>
                                  <span style={{ color: C.faint }} className="line-through mr-1">{tk(a)}</span>
                                  <span className="font-medium text-[#16181D]">{tk(b)}</span>
                                </>
                              ) : (
                                <span style={{ color: C.muted }}>{tk(a)}</span>
                              )}
                            </td>
                          ))}
                          <td className="px-2 py-2 text-right tabular-nums whitespace-nowrap">
                            {receiving ? (
                              <input
                                type="number"
                                min={0}
                                aria-label={`Cost each for ${p.name}`}
                                value={costById[p.id] ?? n.cost}
                                onChange={(e) => setCostById((m) => ({ ...m, [p.id]: Number(e.target.value) }))}
                                className={cellInput}
                              />
                            ) : changed(p.costPrice, n.cost) ? (
                              <>
                                <span style={{ color: C.faint }} className="line-through mr-1">{tk(p.costPrice)}</span>
                                <span className="font-medium text-[#16181D]">{tk(n.cost)}</span>
                              </>
                            ) : (
                              <span style={{ color: C.muted }}>{tk(p.costPrice)}</span>
                            )}
                          </td>
                          {receiving && (
                            <td className="px-2 py-2 text-right">
                              <input
                                type="number"
                                min={0}
                                aria-label={`Units received for ${p.name}`}
                                value={qtyOf(p) || ''}
                                onChange={(e) => setQtyById((m) => ({ ...m, [p.id]: Number(e.target.value) }))}
                                placeholder="0"
                                className={cellInput}
                              />
                            </td>
                          )}
                          <td className="px-4 py-2 text-right tabular-nums whitespace-nowrap">
                            {changed(p.stockQty, n.stock) ? (
                              <>
                                <span style={{ color: C.faint }} className="mr-1">{p.stockQty} →</span>
                                <span className="font-medium" style={{ color: n.stock > p.stockQty ? C.gain : C.loss }}>{n.stock}</span>
                              </>
                            ) : (
                              <span style={{ color: C.muted }}>{p.stockQty}</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Section>
            )}

            <Section title="Details">
              <Row label="Business">
                <select aria-label="Business" value={updateBusiness} onChange={(e) => setUpdateBusiness(e.target.value)} className={field}>
                  <option value="keep">No change</option>
                  <option value="amanot_electronics">Amanot Electronics</option>
                  <option value="amanot_enterprise">Amanot Enterprise</option>
                </select>
              </Row>
              <Row label="Brand">
                <select aria-label="Brand" value={updateBrand} onChange={(e) => setUpdateBrand(e.target.value)} className={field}>
                  <option value="keep">No change</option>
                  {brands.map((b) => (
                    <option key={b} value={b}>{b}</option>
                  ))}
                </select>
              </Row>
              <Row label="Category">
                <select aria-label="Category" value={updateCategory} onChange={(e) => setUpdateCategory(e.target.value)} className={field}>
                  <option value="keep">No change</option>
                  {categories.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </Row>
            </Section>

            <Section title="Service and website">
              <Row label="Installation fee">
                <label className="inline-flex items-center gap-2 h-9 text-[13px] text-[#3B4049]">
                  <input type="checkbox" checked={shouldUpdateInstallCharge} onChange={(e) => setShouldUpdateInstallCharge(e.target.checked)} className="w-4 h-4" />
                  Change
                </label>
                {shouldUpdateInstallCharge && (
                  <input type="number" aria-label="Installation fee" value={updateInstallCharge} onChange={(e) => setUpdateInstallCharge(e.target.value === '' ? '' : Number(e.target.value))} placeholder="৳, e.g. 3500" className={field} />
                )}
              </Row>
              <Row label="Extra piping, per ft">
                <label className="inline-flex items-center gap-2 h-9 text-[13px] text-[#3B4049]">
                  <input type="checkbox" checked={shouldUpdateExtraPipingFee} onChange={(e) => setShouldUpdateExtraPipingFee(e.target.checked)} className="w-4 h-4" />
                  Change
                </label>
                {shouldUpdateExtraPipingFee && (
                  <input type="number" aria-label="Extra piping fee" value={updateExtraPipingFee} onChange={(e) => setUpdateExtraPipingFee(e.target.value === '' ? '' : Number(e.target.value))} placeholder="৳, e.g. 630" className={field} />
                )}
              </Row>
              <Row label="Warranty">
                <label className="inline-flex items-center gap-2 h-9 text-[13px] text-[#3B4049]">
                  <input type="checkbox" checked={shouldUpdateWarranty} onChange={(e) => setShouldUpdateWarranty(e.target.checked)} className="w-4 h-4" />
                  Change
                </label>
                {shouldUpdateWarranty && (
                  <input type="text" aria-label="Warranty" value={updateWarranty} onChange={(e) => setUpdateWarranty(e.target.value)} placeholder="e.g. 10 years compressor" className={field} />
                )}
              </Row>
              <Row label="Website">
                <select aria-label="Website" value={updateFeaturedMode} onChange={(e) => setUpdateFeaturedMode(e.target.value as any)} className={field}>
                  <option value="keep">No change</option>
                  <option value="enable">Show on website</option>
                  <option value="disable">Hide from website</option>
                </select>
              </Row>
            </Section>
          </div>

          {/* Footer: what will happen, then the actions */}
          <div className="border-t border-[#E6E7EA] px-5 py-3 space-y-2 bg-white">
            {pending.length > 0 ? (
              <p className="text-[12.5px] text-[#3B4049]">
                <span className="font-medium text-[#16181D]">Will change: </span>
                {pending.join(', ')}
              </p>
            ) : (
              <p className="text-[12.5px] text-[#6B7280]">No changes chosen yet.</p>
            )}
            {stockChanged > 0 && (
              <p className="text-[12.5px] text-[#6B7280]">
                Stock changes on {stockChanged} product{stockChanged === 1 ? '' : 's'}, net {stockDelta >= 0 ? '+' : ''}
                {stockDelta} units.
                {receiving && receiptBusinesses.length > 1 ? ' Select products from one business to receive stock.' : ''}
              </p>
            )}
            {belowCost > 0 && (
              <label className="flex items-center gap-2 text-[12.5px]" style={{ color: C.loss }}>
                <input type="checkbox" checked={acceptBelowCost} onChange={(e) => setAcceptBelowCost(e.target.checked)} className="w-4 h-4" />
                <AlertCircle className="w-4 h-4 shrink-0" />
                {belowCost} product{belowCost === 1 ? '' : 's'} would sell at or below cost. Tick to confirm.
              </label>
            )}
            {formError && <p className="text-[12.5px]" style={{ color: C.loss }}>{formError}</p>}
            <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => setShowDeleteConfirm(true)}
                className="h-9 px-3 rounded-lg text-[13px] text-[#B42318] hover:bg-[#FEF3F2] inline-flex items-center justify-center gap-1.5"
              >
                <Trash2 className="w-4 h-4" /> Delete {selectedProductIds.length} product{selectedProductIds.length === 1 ? '' : 's'}
              </button>
              <div className="flex gap-2">
                <button type="button" onClick={onClose} className="flex-1 sm:flex-none h-9 px-3.5 rounded-lg border border-[#E6E7EA] text-[13px] text-[#16181D] hover:bg-[#F6F7F9]">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={pending.length === 0}
                  className="flex-1 sm:flex-none h-9 px-4 rounded-lg text-[13px] font-medium text-white bg-[#2E3192] hover:bg-[#25277A] disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {receiving ? 'Apply and receive stock' : `Apply to ${selectedProductIds.length} product${selectedProductIds.length === 1 ? '' : 's'}`}
                </button>
              </div>
            </div>
          </div>
        </form>
      </div>

      {showDeleteConfirm && (
        <div className="modal-overlay fixed inset-0 z-60 bg-[#0B0D12]/60 flex items-center justify-center p-4">
          <div role="alertdialog" aria-modal="true" aria-label="Delete products" className="bg-white rounded-2xl p-5 max-w-sm w-full shadow-2xl space-y-3">
            <h3 className="text-[15px] font-semibold text-[#16181D]">
              Delete {selectedProductIds.length} product{selectedProductIds.length === 1 ? '' : 's'}?
            </h3>
            <p className="text-[13px] text-[#6B7280]">They are removed from inventory, the POS and the website. This cannot be undone.</p>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setShowDeleteConfirm(false)} className="h-9 px-3.5 rounded-lg border border-[#E6E7EA] text-[13px] text-[#16181D] hover:bg-[#F6F7F9]">
                Cancel
              </button>
              <button type="button" onClick={handleConfirmBulkDelete} className="h-9 px-3.5 rounded-lg text-[13px] font-medium text-white bg-[#B42318] hover:bg-[#912018]">
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
