import React, { useState } from 'react';
import { Product, BusinessType } from '../../types';
import { useApp } from '../../context/AppContext';
import { X, Trash2, AlertCircle } from 'lucide-react';

const Row: React.FC<{ label: string; hint?: string; children: React.ReactNode }> = ({ label, hint, children }) => (
  <div className="grid grid-cols-1 sm:grid-cols-[180px_minmax(0,1fr)] gap-x-4 gap-y-1.5 py-3 border-t border-[#E6E7EA] first:border-t-0">
    <div>
      <p className="text-[13px] font-medium text-[#16181D]">{label}</p>
      {hint && <p className="text-[12px] text-[#6B7280] mt-0.5">{hint}</p>}
    </div>
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 items-start">{children}</div>
  </div>
);
const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section>
    <h3 className="text-[12.5px] font-semibold text-[#6B7280] mb-1">{title}</h3>
    <div className="rounded-xl border border-[#E6E7EA] px-4">{children}</div>
  </section>
);

interface BulkEditProductsModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedProductIds: string[];
  onClearSelection: () => void;
}

export const BulkEditProductsModal: React.FC<BulkEditProductsModalProps> = ({
  isOpen,
  onClose,
  selectedProductIds,
  onClearSelection
}) => {
  const { products, bulkUpdateProducts, bulkDeleteProducts, brands, categories } = useApp();

  // Selected products
  const selectedProducts = products.filter((p) => selectedProductIds.includes(p.id));

  // Edit fields toggles & state
  const [updateCostPriceMode, setUpdateCostPriceMode] = useState<'none' | 'percent_mrp' | 'fixed_value' | 'adjust_percent'>('none');
  const [costPriceValue, setCostPriceValue] = useState<number>(10); // default 10% less than MRP

  const [updateRetailPriceMode, setUpdateRetailPriceMode] = useState<'none' | 'fixed_value' | 'adjust_percent'>('none');
  const [retailPriceValue, setRetailPriceValue] = useState<number>(0);

  const [updateWholesalePriceMode, setUpdateWholesalePriceMode] = useState<'none' | 'percent_mrp' | 'fixed_value' | 'adjust_percent'>('none');
  const [wholesalePriceValue, setWholesalePriceValue] = useState<number>(2); // default 2% less than MRP

  const [updateBrand, setUpdateBrand] = useState<string>('keep');
  const [updateCategory, setUpdateCategory] = useState<string>('keep');
  const [updateBusiness, setUpdateBusiness] = useState<string>('keep');

  const [stockOrderNo, setStockOrderNo] = useState('');
  const [updateStockMode, setUpdateStockMode] = useState<'none' | 'set_exact' | 'add_stock' | 'subtract_stock'>('none');
  const [stockValue, setStockValue] = useState<number>(0);

  const [updateWarranty, setUpdateWarranty] = useState<string>('');
  const [shouldUpdateWarranty, setShouldUpdateWarranty] = useState<boolean>(false);

  const [updateInstallCharge, setUpdateInstallCharge] = useState<number | ''>('');
  const [shouldUpdateInstallCharge, setShouldUpdateInstallCharge] = useState<boolean>(false);

  const [updateExtraPipingFee, setUpdateExtraPipingFee] = useState<number | ''>('');
  const [shouldUpdateExtraPipingFee, setShouldUpdateExtraPipingFee] = useState<boolean>(false);

  const [updateFeaturedMode, setUpdateFeaturedMode] = useState<'keep' | 'enable' | 'disable'>('keep');

  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [formError, setFormError] = useState('');

  if (!isOpen) return null;

  /**
   * Dry-run the same patch logic so the operator sees the consequences before
   * committing: how many products end up priced at or below cost, and how much
   * stock the batch moves.
   */
  const previewImpact = () => {
    const safePrice = (value: number) => Math.max(0, Math.round(value));
    let belowCost = 0;
    let stockDelta = 0;
    let stockChanged = 0;

    selectedProducts.forEach((product) => {
      let retail = product.retailPrice;
      if (updateRetailPriceMode === 'fixed_value' && retailPriceValue > 0) retail = safePrice(retailPriceValue);
      else if (updateRetailPriceMode === 'adjust_percent' && retailPriceValue !== 0)
        retail = safePrice(product.retailPrice * (1 + retailPriceValue / 100));

      let cost = product.costPrice;
      if (updateCostPriceMode === 'percent_mrp') cost = safePrice(retail * (1 - costPriceValue / 100));
      else if (updateCostPriceMode === 'fixed_value' && costPriceValue > 0) cost = safePrice(costPriceValue);
      else if (updateCostPriceMode === 'adjust_percent' && costPriceValue !== 0)
        cost = safePrice(product.costPrice * (1 + costPriceValue / 100));

      if (retail > 0 && cost >= retail) belowCost += 1;

      let nextStock = product.stockQty;
      if (updateStockMode === 'set_exact') nextStock = Math.max(0, stockValue);
      else if (updateStockMode === 'add_stock') nextStock = Math.max(0, product.stockQty + stockValue);
      else if (updateStockMode === 'subtract_stock') nextStock = Math.max(0, product.stockQty - stockValue);

      if (nextStock !== product.stockQty) {
        stockChanged += 1;
        stockDelta += nextStock - product.stockQty;
      }
    });

    return { belowCost, stockDelta, stockChanged };
  };

  const impact = previewImpact();

  // Plain-language list of what Apply will do (shown in the footer)
  const tk = (n: number) => `৳${Math.round(n).toLocaleString()}`;
  const priceText = (mode: string, v: number) =>
    mode === 'percent_mrp' ? `retail price less ${v}%` : mode === 'fixed_value' ? tk(v) : `${v >= 0 ? '+' : ''}${v}%`;
  const pending: string[] = [
    updateRetailPriceMode !== 'none' ? `Retail price ${priceText(updateRetailPriceMode, retailPriceValue)}` : '',
    updateCostPriceMode !== 'none' ? `Cost price ${priceText(updateCostPriceMode, costPriceValue)}` : '',
    updateWholesalePriceMode !== 'none' ? `Wholesale price ${priceText(updateWholesalePriceMode, wholesalePriceValue)}` : '',
    updateBusiness !== 'keep' ? `Business: ${updateBusiness === 'amanot_electronics' ? 'Amanot Electronics' : 'Amanot Enterprise'}` : '',
    updateBrand !== 'keep' ? `Brand: ${updateBrand}` : '',
    updateCategory !== 'keep' ? `Category: ${updateCategory}` : '',
    updateStockMode !== 'none'
      ? `Stock ${updateStockMode === 'set_exact' ? `set to ${stockValue}` : updateStockMode === 'add_stock' ? `+${stockValue}` : `−${stockValue}`}`
      : '',
    shouldUpdateInstallCharge && updateInstallCharge !== '' ? `Installation fee ${tk(Number(updateInstallCharge))}` : '',
    shouldUpdateExtraPipingFee && updateExtraPipingFee !== '' ? `Extra piping ${tk(Number(updateExtraPipingFee))}/ft` : '',
    shouldUpdateWarranty && updateWarranty.trim() ? `Warranty: ${updateWarranty.trim()}` : '',
    updateFeaturedMode !== 'keep' ? (updateFeaturedMode === 'enable' ? 'Show on website' : 'Hide from website') : ''
  ].filter(Boolean);

  const handleApplyBulkEdits = (e: React.FormEvent) => {
    e.preventDefault();

    if (impact.stockChanged > 0 && !stockOrderNo.trim()) {
      setFormError('Enter the order no. this stock change belongs to.');
      return;
    }
    if (pending.length === 0) {
      setFormError('Choose at least one change to apply.');
      return;
    }

    if (impact.belowCost > 0) {
      const ok = window.confirm(
        `${impact.belowCost} of ${selectedProducts.length} product(s) would end up priced at or below cost — ` +
          `every sale of those would book a loss.\n\nApply anyway?`
      );
      if (!ok) return;
    }

    bulkUpdateProducts(selectedProductIds, (product) => {
      const patch: Partial<Product> = {};
      // A price is never negative, whatever percentage was typed
      const safePrice = (value: number) => Math.max(0, Math.round(value));

      // 1. Retail Price update
      let newRetail = product.retailPrice;
      if (updateRetailPriceMode === 'fixed_value' && retailPriceValue > 0) {
        newRetail = safePrice(retailPriceValue);
        patch.retailPrice = newRetail;
      } else if (updateRetailPriceMode === 'adjust_percent' && retailPriceValue !== 0) {
        newRetail = safePrice(product.retailPrice * (1 + retailPriceValue / 100));
        patch.retailPrice = newRetail;
      }

      // 2. Cost Price update
      if (updateCostPriceMode === 'percent_mrp') {
        // e.g. Cost = MRP - X%
        patch.costPrice = safePrice(newRetail * (1 - costPriceValue / 100));
      } else if (updateCostPriceMode === 'fixed_value' && costPriceValue > 0) {
        patch.costPrice = safePrice(costPriceValue);
      } else if (updateCostPriceMode === 'adjust_percent' && costPriceValue !== 0) {
        patch.costPrice = safePrice(product.costPrice * (1 + costPriceValue / 100));
      }

      // 3. Wholesale Price update
      if (updateWholesalePriceMode === 'percent_mrp') {
        // e.g. Wholesale = MRP - X%
        patch.wholesalePrice = safePrice(newRetail * (1 - wholesalePriceValue / 100));
      } else if (updateWholesalePriceMode === 'fixed_value' && wholesalePriceValue > 0) {
        patch.wholesalePrice = safePrice(wholesalePriceValue);
      } else if (updateWholesalePriceMode === 'adjust_percent' && wholesalePriceValue !== 0) {
        patch.wholesalePrice = safePrice(product.wholesalePrice * (1 + wholesalePriceValue / 100));
      }

      // 4. Brand, Category, Business Scope
      if (updateBrand !== 'keep') {
        patch.brand = updateBrand;
      }
      if (updateCategory !== 'keep') {
        patch.category = updateCategory;
      }
      if (updateBusiness !== 'keep') {
        patch.business = updateBusiness as BusinessType;
      }

      // 5. Stock Level
      if (updateStockMode === 'set_exact') {
        patch.stockQty = Math.max(0, stockValue);
      } else if (updateStockMode === 'add_stock') {
        patch.stockQty = Math.max(0, product.stockQty + stockValue);
      } else if (updateStockMode === 'subtract_stock') {
        patch.stockQty = Math.max(0, product.stockQty - stockValue);
      }

      // 6. Warranty
      if (shouldUpdateWarranty && updateWarranty.trim()) {
        patch.warranty = updateWarranty.trim();
      }

      // 7. Installation Fees
      if (shouldUpdateInstallCharge && updateInstallCharge !== '') {
        patch.installationCharge = Number(updateInstallCharge);
      }
      if (shouldUpdateExtraPipingFee && updateExtraPipingFee !== '') {
        patch.extraPipingFeePerFt = Number(updateExtraPipingFee);
      }

      // 8. Website Visibility
      if (updateFeaturedMode === 'enable') {
        patch.isFeaturedOnWebsite = true;
      } else if (updateFeaturedMode === 'disable') {
        patch.isFeaturedOnWebsite = false;
      }

      return patch;
    }, { orderNo: stockOrderNo.trim() || undefined, stockReason: impact.stockChanged > 0 ? `Bulk edit under order ${stockOrderNo.trim()}` : undefined });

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
  const names = selectedProducts.map((p) => p.name);

  return (
    <div
      className="modal-overlay fixed inset-0 z-50 bg-[#0B0D12]/50 flex items-center justify-center p-2 sm:p-4"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div role="dialog" aria-modal="true" aria-label="Edit selected products" className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[calc(94*var(--zvh))] flex flex-col overflow-hidden">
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

        <form onSubmit={handleApplyBulkEdits} className="flex-1 min-h-0 flex flex-col">
          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
            <p className="text-[12.5px] text-[#6B7280]">Only the fields you change are updated. Everything else stays as it is.</p>

            <Section title="Prices">
              <Row label="Retail price">
                <select aria-label="Retail price" value={updateRetailPriceMode} onChange={(e) => setUpdateRetailPriceMode(e.target.value as any)} className={field}>
                  <option value="none">No change</option>
                  <option value="fixed_value">Set to an amount</option>
                  <option value="adjust_percent">Raise or lower by %</option>
                </select>
                {updateRetailPriceMode !== 'none' && (
                  <input type="number" aria-label="Retail price value" value={retailPriceValue === 0 ? '' : retailPriceValue} onChange={(e) => setRetailPriceValue(Number(e.target.value))} placeholder={updateRetailPriceMode === 'fixed_value' ? 'Amount in ৳' : '% (use − to lower)'} className={field} />
                )}
              </Row>
              <Row label="Cost price">
                <select aria-label="Cost price" value={updateCostPriceMode} onChange={(e) => setUpdateCostPriceMode(e.target.value as any)} className={field}>
                  <option value="none">No change</option>
                  <option value="percent_mrp">Retail price less %</option>
                  <option value="fixed_value">Set to an amount</option>
                  <option value="adjust_percent">Raise or lower by %</option>
                </select>
                {updateCostPriceMode !== 'none' && (
                  <input type="number" aria-label="Cost price value" value={costPriceValue === 0 ? '' : costPriceValue} onChange={(e) => setCostPriceValue(Number(e.target.value))} placeholder={updateCostPriceMode === 'fixed_value' ? 'Amount in ৳' : '%'} className={field} />
                )}
              </Row>
              <Row label="Wholesale price">
                <select aria-label="Wholesale price" value={updateWholesalePriceMode} onChange={(e) => setUpdateWholesalePriceMode(e.target.value as any)} className={field}>
                  <option value="none">No change</option>
                  <option value="percent_mrp">Retail price less %</option>
                  <option value="fixed_value">Set to an amount</option>
                  <option value="adjust_percent">Raise or lower by %</option>
                </select>
                {updateWholesalePriceMode !== 'none' && (
                  <input type="number" aria-label="Wholesale price value" value={wholesalePriceValue === 0 ? '' : wholesalePriceValue} onChange={(e) => setWholesalePriceValue(Number(e.target.value))} placeholder={updateWholesalePriceMode === 'fixed_value' ? 'Amount in ৳' : '%'} className={field} />
                )}
              </Row>
            </Section>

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

            <Section title="Stock">
              <Row label="Stock quantity" hint={updateStockMode !== 'none' ? 'Logged in Stock history under the order no.' : undefined}>
                <select aria-label="Stock quantity" value={updateStockMode} onChange={(e) => setUpdateStockMode(e.target.value as any)} className={field}>
                  <option value="none">No change</option>
                  <option value="set_exact">Set to</option>
                  <option value="add_stock">Add</option>
                  <option value="subtract_stock">Take away</option>
                </select>
                {updateStockMode !== 'none' && (
                  <input type="number" min={0} aria-label="Stock amount" value={stockValue === 0 ? '' : stockValue} onChange={(e) => setStockValue(Number(e.target.value))} placeholder="Units" className={field} />
                )}
                {updateStockMode !== 'none' && (
                  <input
                    id="bulk-order-no"
                    type="text"
                    required
                    aria-label="Order no."
                    value={stockOrderNo}
                    onChange={(e) => {
                      setStockOrderNo(e.target.value);
                      setFormError('');
                    }}
                    placeholder="Order / challan no. (required)"
                    className={`${field} sm:col-span-2`}
                  />
                )}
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
          <div className="border-t border-[#E6E7EA] px-5 py-3 space-y-2.5 bg-white">
            {pending.length > 0 ? (
              <p className="text-[12.5px] text-[#3B4049]">
                <span className="font-medium text-[#16181D]">Will change: </span>
                {pending.join(', ')}
              </p>
            ) : (
              <p className="text-[12.5px] text-[#6B7280]">No changes chosen yet.</p>
            )}
            {impact.belowCost > 0 && (
              <p className="text-[12.5px] text-[#B42318] flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4 shrink-0" />
                {impact.belowCost} product{impact.belowCost === 1 ? '' : 's'} would be priced at or below cost.
              </p>
            )}
            {impact.stockChanged > 0 && (
              <p className="text-[12.5px] text-[#6B7280]">
                Stock changes on {impact.stockChanged} product{impact.stockChanged === 1 ? '' : 's'}, net {impact.stockDelta >= 0 ? '+' : ''}
                {impact.stockDelta} units.
              </p>
            )}
            {formError && <p className="text-[12.5px] text-[#B42318]">{formError}</p>}
            <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2">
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
                  Apply to {selectedProductIds.length} product{selectedProductIds.length === 1 ? '' : 's'}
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
