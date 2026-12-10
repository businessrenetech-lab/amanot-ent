import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Paperclip, PackagePlus, Printer, Search, Trash2 } from 'lucide-react';
import type { AppSettings, PurchaseOrder, PurchaseAttachment, StockAdjustment, SupplierPayment } from '../../types';
import { openAttachmentUrl } from '../../api/sync';
import { groupByOrder, totalsOf, type OrderGroup } from '../../utils/orderGroups';
import { AddSupplierDetailsModal } from '../inventory/AddSupplierDetailsModal';
import { printOrderList, printOrderReport } from '../../utils/orderReportPrint';

export { groupByOrder };
export type { OrderGroup };

const tk = (n: number) => `৳${Math.round(n).toLocaleString('en-IN')}`;
const units = (po: PurchaseOrder) => po.items.reduce((t, i) => t + (i.quantity || 0), 0);
const fmtDate = (d: string) =>
  new Date(d.length <= 10 ? `${d}T00:00:00` : d.replace(' ', 'T')).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

async function viewAttachment(a: PurchaseAttachment) {
  const win = window.open('', '_blank');
  let href: string | null = null;
  if (a.id) href = await openAttachmentUrl(a.id);
  else if (a.dataUrl) href = URL.createObjectURL(await (await fetch(a.dataUrl)).blob());
  if (win && href) win.location.href = href;
  else if (win) win.document.body.textContent = 'Could not open the challan copy. Check your connection and try again.';
}

const GRID = 'lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1.3fr)_110px_70px_120px_120px_130px]';

interface Props {
  purchaseOrders: PurchaseOrder[];
  stockAdjustments: StockAdjustment[];
  supplierPayments: SupplierPayment[];
  supplierFilter: string;
  onSupplierFilterChange: (id: string) => void;
  suppliers: { id: string; companyName: string }[];
  settings: AppSettings;
  printedBy: string;
  onReceive: () => void;
  onPayOrder: (g: OrderGroup) => void;
  onPayEntry: (po: PurchaseOrder) => void;
  onDelete: (po: PurchaseOrder) => void;
  /** Order nos. with a supplier delivery anywhere; lets adjustment-only orders be listed. */
  deliveredOrderNos?: Set<string>;
}

export const StockOrdersPanel: React.FC<Props> = ({
  purchaseOrders,
  stockAdjustments,
  supplierPayments,
  supplierFilter,
  onSupplierFilterChange,
  suppliers,
  settings,
  printedBy,
  onReceive,
  onPayOrder,
  onPayEntry,
  onDelete,
  deliveredOrderNos
}) => {
  const [query, setQuery] = useState('');
  const [dueOnly, setDueOnly] = useState(false);
  const [openKey, setOpenKey] = useState<string | null>(null);

  const groups = useMemo(() => {
    const scoped = supplierFilter === 'all' ? purchaseOrders : purchaseOrders.filter((p) => p.supplierId === supplierFilter);
    let all = groupByOrder(scoped, stockAdjustments, supplierPayments, deliveredOrderNos);
    // Adjustment-only orders have no supplier, so they only show under "all suppliers"
    if (supplierFilter !== 'all') all = all.filter((g) => !g.noDelivery);
    if (dueOnly) all = all.filter((g) => g.due > 0);
    const q = query.trim().toLowerCase();
    if (!q) return all;
    return all.filter(
      (g) =>
        (g.orderNo || '').toLowerCase().includes(q) ||
        g.entries.some((e) => e.id.toLowerCase().includes(q)) ||
        g.supplierName.toLowerCase().includes(q) ||
        g.lines.some((l) => l.name.toLowerCase().includes(q) || (l.sku || '').toLowerCase().includes(q))
    );
  }, [purchaseOrders, stockAdjustments, supplierPayments, supplierFilter, query, dueOnly, deliveredOrderNos]);

  const totals = totalsOf(groups);
  const exact = query.trim() ? groups.filter((g) => (g.orderNo || '').toLowerCase() === query.trim().toLowerCase()) : [];
  const isOpen = (g: OrderGroup) => openKey === g.key || (exact.length === 1 && exact[0].key === g.key && openKey === null);

  const filterLabel = [
    query.trim() ? `Search “${query.trim()}”` : 'All orders',
    supplierFilter !== 'all' ? suppliers.find((s) => s.id === supplierFilter)?.companyName : '',
    dueOnly ? 'with money due' : ''
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div className="space-y-4">
      <div className="flex flex-col md:flex-row gap-2 md:items-center">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpenKey(null);
            }}
            placeholder="Search by order no., product, SKU or supplier"
            aria-label="Search stock received"
            className="w-full pl-9 pr-3 py-2.5 border border-slate-300 rounded-xl text-sm bg-white"
          />
        </div>
        <select
          value={supplierFilter}
          onChange={(e) => onSupplierFilterChange(e.target.value)}
          aria-label="Filter by supplier"
          className="md:w-60 px-3 py-2.5 border border-slate-300 rounded-xl text-sm bg-white"
        >
          <option value="all">All suppliers</option>
          {suppliers.map((s) => (
            <option key={s.id} value={s.id}>
              {s.companyName}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-2 px-3 py-2.5 border border-slate-300 rounded-xl text-sm bg-white cursor-pointer whitespace-nowrap">
          <input type="checkbox" checked={dueOnly} onChange={(e) => setDueOnly(e.target.checked)} className="accent-[#2E3192]" />
          Due only
        </label>
        <button
          type="button"
          onClick={() => printOrderList(groups, filterLabel, settings, printedBy)}
          disabled={!groups.length}
          className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-800 hover:border-[#2E3192] hover:text-[#2E3192] disabled:opacity-50"
        >
          <Printer className="w-4 h-4" /> Print list
        </button>
      </div>

      {/* Summary of what the search shows */}
      <dl className="bg-white border border-slate-200 rounded-2xl grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 divide-slate-200 [&>div]:border-slate-200 max-lg:[&>div]:border-b lg:divide-x">
        {[
          { label: query.trim() || dueOnly || supplierFilter !== 'all' ? 'Orders found' : 'Orders', value: String(totals.orders), note: `${totals.deliveries} deliveries` },
          { label: 'Units received', value: totals.units.toLocaleString('en-IN'), note: `${groups.reduce((t, g) => t + g.lines.length, 0)} product lines` },
          { label: 'Order value', value: tk(totals.value), note: 'At cost' },
          { label: 'Paid to suppliers', value: tk(totals.paid), note: totals.value ? `${Math.round((totals.paid / totals.value) * 100)}% of value` : '—' },
          { label: 'Due to suppliers', value: tk(totals.due), note: `${groups.filter((g) => g.due > 0).length} orders unpaid`, due: totals.due > 0 }
        ].map((c) => (
          <div key={c.label} className="px-5 py-4">
            <dt className="text-xs text-slate-500">{c.label}</dt>
            <dd className={`mt-1 text-xl font-semibold tabular-nums ${c.due ? 'text-rose-700' : 'text-slate-900'}`}>{c.value}</dd>
            <dd className="text-xs text-slate-500 mt-0.5">{c.note}</dd>
          </div>
        ))}
      </dl>

      {groups.length === 0 ? (
        <div className="bg-white border border-dashed border-slate-300 rounded-2xl py-12 text-center">
          <p className="text-sm font-semibold text-slate-800">
            {query ? `Nothing received under “${query}”.` : dueOnly ? 'No orders with money due.' : 'No stock received yet.'}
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
          <div className={`hidden lg:grid ${GRID} gap-4 px-5 py-2.5 border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500`}>
            <span>Order no.</span>
            <span>Supplier</span>
            <span>Last received</span>
            <span className="text-right">Units</span>
            <span className="text-right">Value</span>
            <span className="text-right">Paid</span>
            <span className="text-right">Due</span>
          </div>
          <ul className="divide-y divide-slate-200">
            {groups.map((g) => {
              const open = isOpen(g);
              return (
                <li key={g.key}>
                  <button
                    type="button"
                    onClick={() => setOpenKey(open ? '' : g.key)}
                    aria-expanded={open}
                    className={`w-full text-left px-5 py-3.5 grid grid-cols-2 ${GRID} gap-x-4 gap-y-1 items-center hover:bg-slate-50 ${open ? 'bg-slate-50' : ''}`}
                  >
                    <span className="flex items-center gap-2 min-w-0 col-span-2 lg:col-span-1">
                      {open ? <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" /> : <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />}
                      <span className="min-w-0">
                        <span className={`block truncate text-sm font-semibold ${g.orderNo ? 'text-slate-900' : 'text-slate-500 italic'}`}>{g.orderNo || 'No order no.'}</span>
                        <span className="block text-xs text-slate-500">
                          {g.noDelivery
                            ? `Stock adjusted only, ${g.adjustedUnits >= 0 ? '+' : ''}${g.adjustedUnits} units`
                            : `${g.entries.length} deliver${g.entries.length === 1 ? 'y' : 'ies'} · ${g.lines.length} product${g.lines.length === 1 ? '' : 's'}`}
                        </span>
                      </span>
                    </span>
                    {g.noDelivery ? (
                      <span className="text-sm truncate">
                        <span className="inline-block px-2 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-800">No supplier delivery</span>
                      </span>
                    ) : (
                      <span className="text-sm text-slate-700 truncate">{g.supplierName}</span>
                    )}
                    <span className="text-sm text-slate-600 text-right lg:text-left">{fmtDate(g.last)}</span>
                    <span className="text-sm tabular-nums text-slate-900 lg:text-right">
                      <span className="lg:hidden text-slate-500">Units </span>
                      {g.units}
                    </span>
                    <span className="text-sm tabular-nums font-semibold text-slate-900 text-right">{tk(g.value)}</span>
                    <span className="text-sm tabular-nums text-slate-700 lg:text-right">
                      <span className="lg:hidden text-slate-500">Paid </span>
                      {tk(g.paid)}
                    </span>
                    <span className="text-right">
                      {g.noDelivery ? (
                        <span className="text-xs text-slate-400">—</span>
                      ) : g.due > 0 ? (
                        <span className="inline-block px-2 py-0.5 rounded-full text-xs font-semibold bg-rose-50 text-rose-700 tabular-nums">{tk(g.due)}</span>
                      ) : (
                        <span className="inline-block px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700">Paid</span>
                      )}
                    </span>
                  </button>

                  {open && <OrderDetail g={g} settings={settings} printedBy={printedBy} onPayOrder={onPayOrder} onPayEntry={onPayEntry} onDelete={onDelete} />}
                </li>
              );
            })}
          </ul>
          {/* Totals */}
          <div className={`grid grid-cols-2 ${GRID} gap-x-4 gap-y-1 px-5 py-3 border-t-2 border-slate-300 bg-slate-50 text-sm font-semibold`}>
            <span className="col-span-2 lg:col-span-1">
              Total · {totals.orders} order{totals.orders === 1 ? '' : 's'}
            </span>
            <span className="hidden lg:block text-slate-500 font-normal">{totals.deliveries} deliveries</span>
            <span className="hidden lg:block" />
            <span className="tabular-nums lg:text-right">
              <span className="lg:hidden text-slate-500 font-normal">Units </span>
              {totals.units}
            </span>
            <span className="tabular-nums text-right">{tk(totals.value)}</span>
            <span className="tabular-nums lg:text-right">
              <span className="lg:hidden text-slate-500 font-normal">Paid </span>
              {tk(totals.paid)}
            </span>
            <span className={`tabular-nums text-right ${totals.due ? 'text-rose-700' : ''}`}>
              <span className="lg:hidden text-slate-500 font-normal">Due </span>
              {tk(totals.due)}
            </span>
          </div>
        </div>
      )}
    </div>
  );
};

const OrderDetail: React.FC<{
  g: OrderGroup;
  settings: AppSettings;
  printedBy: string;
  onPayOrder: (g: OrderGroup) => void;
  onPayEntry: (po: PurchaseOrder) => void;
  onDelete: (po: PurchaseOrder) => void;
}> = ({ g, settings, printedBy, onPayOrder, onPayEntry, onDelete }) => {
  const paidSum = g.payments.reduce((t, p) => t + p.amount, 0);
  const [attaching, setAttaching] = useState(false);
  if (g.noDelivery) {
    return (
      <div className="px-5 pb-5 pt-1 bg-slate-50 space-y-3">
        <div className="flex flex-wrap items-start gap-3 text-sm text-slate-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
          <p className="flex-1 min-w-[240px]">
            Stock was changed under this order no. with a stock adjustment, but no supplier delivery was recorded. There is no supplier,
            cost or amount owed on file, so it is not in the Purchases report or supplier balances.
          </p>
          {g.adjustments.some((a) => a.adjustmentType === 'increase') && (
            <button
              type="button"
              onClick={() => setAttaching(true)}
              className="px-3 py-1.5 rounded-lg bg-[#2E3192] hover:bg-[#25277A] text-white text-xs font-semibold"
            >
              Add supplier details
            </button>
          )}
        </div>
        {attaching && <AddSupplierDetailsModal adjustments={g.adjustments} onClose={() => setAttaching(false)} />}
        <DetailTable
          caption="Stock adjustments under this order no."
          head={['Date', 'Product', 'Change', 'Reason', 'By']}
          right={[2]}
          rows={g.adjustments.map((a) => [
            fmtDate(a.createdAt),
            a.productName,
            <span className={a.adjustmentType === 'increase' ? 'text-emerald-700 font-semibold' : 'text-rose-700 font-semibold'}>
              {a.adjustmentType === 'increase' ? '+' : '−'}
              {a.quantity}
            </span>,
            a.reason,
            a.performedBy
          ])}
          foot={['Net change', '', `${g.adjustedUnits >= 0 ? '+' : ''}${g.adjustedUnits}`, '', '']}
        />
      </div>
    );
  }
  return (
    <div className="px-5 pb-5 pt-1 bg-slate-50 space-y-4">
      <div className="flex flex-wrap items-center gap-2 justify-end">
        <button
          type="button"
          onClick={() => printOrderReport(g, settings, printedBy)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:border-[#2E3192] hover:text-[#2E3192]"
        >
          <Printer className="w-3.5 h-3.5" /> Print order
        </button>
        {g.due > 0 && g.orderNo && (
          <button
            type="button"
            onClick={() => onPayOrder(g)}
            className="px-3 py-1.5 rounded-lg bg-[#2E3192] hover:bg-[#25277A] text-white text-xs font-semibold"
          >
            Pay {tk(g.due)} against order
          </button>
        )}
      </div>

      <DetailTable
        caption={`Products received under ${g.orderNo || g.entries[0].id}`}
        head={['Product', 'SKU', 'Qty', 'Unit cost', 'Total']}
        right={[2, 3, 4]}
        rows={g.lines.map((l) => [
          <>
            {l.name}
            {l.brand && <span className="text-slate-500"> · {l.brand}</span>}
          </>,
          l.sku || '—',
          l.qty,
          tk(l.cost),
          tk(l.value)
        ])}
        foot={['Total', '', g.units, '', tk(g.value)]}
      />

      <DetailTable
        caption="Deliveries"
        head={['Date', 'Entry', 'Received by', 'Units', 'Value', 'Paid', 'Due', '']}
        right={[3, 4, 5, 6, 7]}
        rows={g.entries.map((po) => {
          const due = Math.max(0, po.totalCost - po.paidAmount);
          return [
            fmtDate(po.createdAt),
            po.id,
            po.receivedBy || '—',
            units(po),
            tk(po.totalCost),
            tk(po.paidAmount),
            <span className={due ? 'text-rose-700 font-semibold' : ''}>{tk(due)}</span>,
            <span className="inline-flex items-center gap-1.5">
              {po.challan && (
                <button
                  type="button"
                  onClick={() => viewAttachment(po.challan!)}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:border-[#2E3192] hover:text-[#2E3192]"
                >
                  <Paperclip className="w-3.5 h-3.5" /> Challan
                </button>
              )}
              {due > 0 && (
                <button type="button" onClick={() => onPayEntry(po)} className="px-2 py-1 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:border-[#2E3192] hover:text-[#2E3192]">
                  Pay
                </button>
              )}
              <button
                type="button"
                onClick={() => onDelete(po)}
                aria-label={`Delete entry ${po.id}`}
                className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </span>
          ];
        })}
        foot={['Total', `${g.entries.length} deliveries`, '', g.units, tk(g.value), tk(g.paid), <span className={g.due ? 'text-rose-700' : ''}>{tk(g.due)}</span>, '']}
      />

      {g.payments.length > 0 && (
        <DetailTable
          caption="Payments to supplier against this order"
          head={['Date', 'Voucher', 'Method', 'Account', 'Amount']}
          right={[4]}
          rows={g.payments.map((p) => [fmtDate(p.paymentDate), p.voucherNo || p.id, <span className="capitalize">{p.paymentMethod}</span>, p.accountName, tk(p.amount)])}
          foot={['Total paid', '', '', '', tk(paidSum)]}
        />
      )}

      {g.adjustments.length > 0 && (
        <DetailTable
          caption="Stock adjustments under this order"
          head={['Date', 'Product', 'Reason', 'By', 'Qty']}
          right={[4]}
          rows={g.adjustments.map((a) => [fmtDate(a.createdAt), a.productName, a.reason, a.performedBy, `${a.adjustmentType === 'increase' ? '+' : '−'}${a.quantity}`])}
          foot={['Net change', '', '', '', `${g.adjustedUnits > 0 ? '+' : ''}${g.adjustedUnits}`]}
        />
      )}
    </div>
  );
};

const DetailTable: React.FC<{
  caption: string;
  head: string[];
  right: number[];
  rows: React.ReactNode[][];
  foot: React.ReactNode[];
}> = ({ caption, head, right, rows, foot }) => (
  <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
    <table className="w-full text-sm min-w-[620px]">
      <caption className="text-left px-4 pt-3 pb-1 text-xs font-medium text-slate-500">{caption}</caption>
      <thead>
        <tr className="text-xs text-slate-500 border-b border-slate-200">
          {head.map((h, i) => (
            <th key={i} className={`font-medium px-4 py-2 ${right.includes(i) ? 'text-right' : 'text-left'}`}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {rows.map((r, ri) => (
          <tr key={ri}>
            {r.map((c, ci) => (
              <td key={ci} className={`px-4 py-2 ${right.includes(ci) ? 'text-right tabular-nums' : 'text-slate-800'}`}>
                {c}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr className="border-t-2 border-slate-300 font-semibold bg-slate-50">
          {foot.map((c, i) => (
            <td key={i} className={`px-4 py-2 ${right.includes(i) ? 'text-right tabular-nums' : ''}`}>
              {c}
            </td>
          ))}
        </tr>
      </tfoot>
    </table>
  </div>
);
