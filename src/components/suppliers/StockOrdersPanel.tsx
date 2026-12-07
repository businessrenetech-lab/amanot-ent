import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Paperclip, PackagePlus, Search, Trash2 } from 'lucide-react';
import type { PurchaseOrder, PurchaseAttachment } from '../../types';
import { openAttachmentUrl } from '../../api/sync';

const tk = (n: number) => `৳${Math.round(n).toLocaleString('en-IN')}`;
const units = (po: PurchaseOrder) => po.items.reduce((t, i) => t + (i.quantity || 0), 0);
const fmtDate = (d: string) =>
  new Date(d.length <= 10 ? `${d}T00:00:00` : d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export interface OrderGroup {
  key: string;
  orderNo: string | null;
  supplierNames: string[];
  entries: PurchaseOrder[];
  units: number;
  value: number;
  paid: number;
  first: string;
  last: string;
  lines: { productId: string; name: string; sku?: string; brand?: string; qty: number; cost: number; value: number }[];
}

/** Group stock entries by the supplier's order number (older entries without one stand alone). */
export function groupByOrder(pos: PurchaseOrder[]): OrderGroup[] {
  const map = new Map<string, OrderGroup>();
  for (const po of pos) {
    const orderNo = po.orderNo?.trim() || null;
    const key = orderNo ? `o:${orderNo.toLowerCase()}` : `p:${po.id}`;
    let g = map.get(key);
    if (!g) {
      g = { key, orderNo, supplierNames: [], entries: [], units: 0, value: 0, paid: 0, first: po.createdAt, last: po.createdAt, lines: [] };
      map.set(key, g);
    }
    g.entries.push(po);
    if (!g.supplierNames.includes(po.supplierName)) g.supplierNames.push(po.supplierName);
    g.units += units(po);
    g.value += po.totalCost;
    g.paid += po.paidAmount;
    if (po.createdAt < g.first) g.first = po.createdAt;
    if (po.createdAt > g.last) g.last = po.createdAt;
    for (const it of po.items) {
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
  return [...map.values()].sort((a, b) => b.last.localeCompare(a.last));
}

async function viewAttachment(a: PurchaseAttachment) {
  const win = window.open('', '_blank');
  let href: string | null = null;
  if (a.id) href = await openAttachmentUrl(a.id);
  else if (a.dataUrl) href = URL.createObjectURL(await (await fetch(a.dataUrl)).blob());
  if (win && href) win.location.href = href;
  else if (win) {
    win.document.body.textContent = 'Could not open the challan copy. Check your connection and try again.';
  }
}

interface Props {
  purchaseOrders: PurchaseOrder[];
  supplierFilter: string;
  onSupplierFilterChange: (id: string) => void;
  suppliers: { id: string; companyName: string }[];
  onReceive: () => void;
  onPayDue: (po: PurchaseOrder) => void;
  onDelete: (po: PurchaseOrder) => void;
}

export const StockOrdersPanel: React.FC<Props> = ({
  purchaseOrders,
  supplierFilter,
  onSupplierFilterChange,
  suppliers,
  onReceive,
  onPayDue,
  onDelete
}) => {
  const [query, setQuery] = useState('');
  const [openKey, setOpenKey] = useState<string | null>(null);

  const groups = useMemo(() => {
    const scoped = supplierFilter === 'all' ? purchaseOrders : purchaseOrders.filter((p) => p.supplierId === supplierFilter);
    const all = groupByOrder(scoped);
    const q = query.trim().toLowerCase();
    if (!q) return all;
    return all.filter(
      (g) =>
        (g.orderNo || '').toLowerCase().includes(q) ||
        g.entries.some((e) => e.id.toLowerCase().includes(q)) ||
        g.supplierNames.some((n) => n.toLowerCase().includes(q)) ||
        g.lines.some((l) => l.name.toLowerCase().includes(q) || (l.sku || '').toLowerCase().includes(q))
    );
  }, [purchaseOrders, supplierFilter, query]);

  // An exact order-number hit opens straight away.
  const exact = query.trim() ? groups.find((g) => (g.orderNo || '').toLowerCase() === query.trim().toLowerCase()) : undefined;
  const isOpen = (g: OrderGroup) => openKey === g.key || exact?.key === g.key;

  return (
    <div className="space-y-4">
      <div className="flex flex-col md:flex-row gap-2 md:items-center">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by order no., product, SKU or supplier"
            aria-label="Search stock received"
            className="w-full pl-9 pr-3 py-2.5 border border-slate-300 rounded-xl text-sm bg-white"
          />
        </div>
        <select
          value={supplierFilter}
          onChange={(e) => onSupplierFilterChange(e.target.value)}
          aria-label="Filter by supplier"
          className="md:w-64 px-3 py-2.5 border border-slate-300 rounded-xl text-sm bg-white"
        >
          <option value="all">All suppliers</option>
          {suppliers.map((s) => (
            <option key={s.id} value={s.id}>
              {s.companyName}
            </option>
          ))}
        </select>
      </div>

      {groups.length === 0 ? (
        <div className="bg-white border border-dashed border-slate-300 rounded-2xl py-12 text-center">
          <p className="text-sm font-semibold text-slate-800">
            {query ? `Nothing received under “${query}”.` : 'No stock received yet.'}
          </p>
          <p className="text-sm text-slate-500 mt-1">Every delivery is filed under the supplier's order number.</p>
          <button
            type="button"
            onClick={onReceive}
            className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#2E3192] hover:bg-[#25277A] text-white text-sm font-semibold"
          >
            <PackagePlus className="w-4 h-4" /> Receive stock
          </button>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="hidden lg:grid grid-cols-[minmax(0,1.6fr)_minmax(0,1.4fr)_110px_90px_130px_130px] gap-4 px-5 py-2.5 border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
            <span>Order no.</span>
            <span>Supplier</span>
            <span>Last received</span>
            <span className="text-right">Units</span>
            <span className="text-right">Value</span>
            <span className="text-right">Owed</span>
          </div>
          <ul className="divide-y divide-slate-200">
            {groups.map((g) => {
              const open = isOpen(g);
              const owed = Math.max(0, g.value - g.paid);
              return (
                <li key={g.key}>
                  <button
                    type="button"
                    onClick={() => setOpenKey(open ? null : g.key)}
                    aria-expanded={open}
                    className={`w-full text-left px-5 py-3.5 grid grid-cols-2 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1.4fr)_110px_90px_130px_130px] gap-x-4 gap-y-1 items-center hover:bg-slate-50 ${
                      open ? 'bg-slate-50' : ''
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0 col-span-2 lg:col-span-1">
                      {open ? <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" /> : <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />}
                      <span className="min-w-0">
                        <span className={`block truncate text-sm font-semibold ${g.orderNo ? 'text-slate-900' : 'text-slate-500 italic'}`}>
                          {g.orderNo || 'No order no.'}
                        </span>
                        <span className="block text-xs text-slate-500">
                          {g.entries.length} deliver{g.entries.length === 1 ? 'y' : 'ies'} · {g.lines.length} product{g.lines.length === 1 ? '' : 's'}
                        </span>
                      </span>
                    </span>
                    <span className="text-sm text-slate-700 truncate">{g.supplierNames.join(', ')}</span>
                    <span className="text-sm text-slate-600 text-right lg:text-left">{fmtDate(g.last)}</span>
                    <span className="text-sm tabular-nums text-slate-900 lg:text-right">
                      <span className="lg:hidden text-slate-500">Units </span>
                      {g.units}
                    </span>
                    <span className="text-sm tabular-nums font-semibold text-slate-900 text-right">{tk(g.value)}</span>
                    <span className="text-right col-span-2 lg:col-span-1">
                      {owed > 0 ? (
                        <span className="inline-block px-2 py-0.5 rounded-full text-xs font-semibold bg-rose-50 text-rose-700 tabular-nums">{tk(owed)} due</span>
                      ) : (
                        <span className="inline-block px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700">Paid</span>
                      )}
                    </span>
                  </button>

                  {open && (
                    <div className="px-5 pb-5 pt-1 bg-slate-50 space-y-4">
                      <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
                        <table className="w-full text-sm min-w-[560px]">
                          <caption className="text-left px-4 pt-3 pb-1 text-xs font-medium text-slate-500">
                            Products received under {g.orderNo || g.entries[0].id}
                          </caption>
                          <thead>
                            <tr className="text-xs text-slate-500 border-b border-slate-200">
                              <th className="text-left font-medium px-4 py-2">Product</th>
                              <th className="text-left font-medium px-4 py-2">SKU</th>
                              <th className="text-right font-medium px-4 py-2">Qty</th>
                              <th className="text-right font-medium px-4 py-2">Unit cost</th>
                              <th className="text-right font-medium px-4 py-2">Total</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {g.lines.map((l) => (
                              <tr key={l.productId}>
                                <td className="px-4 py-2 text-slate-900">
                                  {l.name}
                                  {l.brand && <span className="text-slate-500"> · {l.brand}</span>}
                                </td>
                                <td className="px-4 py-2 text-slate-600">{l.sku || '—'}</td>
                                <td className="px-4 py-2 text-right tabular-nums font-semibold">{l.qty}</td>
                                <td className="px-4 py-2 text-right tabular-nums">{tk(l.cost)}</td>
                                <td className="px-4 py-2 text-right tabular-nums">{tk(l.value)}</td>
                              </tr>
                            ))}
                          </tbody>
                          <tfoot>
                            <tr className="border-t border-slate-200 font-semibold">
                              <td className="px-4 py-2" colSpan={2}>
                                Total
                              </td>
                              <td className="px-4 py-2 text-right tabular-nums">{g.units}</td>
                              <td />
                              <td className="px-4 py-2 text-right tabular-nums">{tk(g.value)}</td>
                            </tr>
                          </tfoot>
                        </table>
                      </div>

                      <div>
                        <p className="text-xs font-medium text-slate-500 mb-2">Deliveries</p>
                        <ul className="space-y-2">
                          {g.entries.map((po) => {
                            const due = Math.max(0, po.totalCost - po.paidAmount);
                            return (
                              <li key={po.id} className="bg-white border border-slate-200 rounded-xl px-4 py-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
                                <span className="font-semibold text-slate-900">{fmtDate(po.createdAt)}</span>
                                <span className="text-slate-500">Entry {po.id}</span>
                                <span className="text-slate-700">{po.supplierName}</span>
                                <span className="tabular-nums text-slate-700">{units(po)} units</span>
                                <span className="tabular-nums font-semibold text-slate-900">{tk(po.totalCost)}</span>
                                {po.receivedBy && <span className="text-slate-500">Received by {po.receivedBy}</span>}
                                <span className="flex items-center gap-2 ml-auto">
                                  {po.challan && (
                                    <button
                                      type="button"
                                      onClick={() => viewAttachment(po.challan!)}
                                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:border-[#2E3192] hover:text-[#2E3192]"
                                    >
                                      <Paperclip className="w-3.5 h-3.5" /> Challan
                                    </button>
                                  )}
                                  {due > 0 && (
                                    <button
                                      type="button"
                                      onClick={() => onPayDue(po)}
                                      className="px-2.5 py-1 rounded-lg bg-[#2E3192] hover:bg-[#25277A] text-white text-xs font-semibold"
                                    >
                                      Pay {tk(due)}
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => onDelete(po)}
                                    aria-label={`Delete entry ${po.id}`}
                                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                </span>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
};
