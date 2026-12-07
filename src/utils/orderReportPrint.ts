import type { AppSettings } from '../types';
import type { OrderGroup } from './orderGroups';
import { totalsOf } from './orderGroups';
import { AMANOT_ELECTRONICS_ADDRESS, AMANOT_PHONE, AMANAT_ENTERPRISE_ADDRESS, AMANAT_ENTERPRISE_PHONE } from '../constants/business';

const esc = (v: unknown) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const tk = (n: number) => `৳${Math.round(n).toLocaleString('en-IN')}`;
const day = (d: string) =>
  new Date(d.length <= 10 ? `${d}T00:00:00` : d.replace(' ', 'T')).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });

function header(settings: Partial<AppSettings> | undefined, business: 'all' | OrderGroup['business']) {
  if (business === 'amanot_enterprise')
    return { name: 'Amanat Enterprise', address: settings?.amanotEnterpriseAddress || AMANAT_ENTERPRISE_ADDRESS, phone: settings?.amanotEnterprisePhone || AMANAT_ENTERPRISE_PHONE };
  if (business === 'amanot_electronics')
    return { name: 'Amanat Electronics', address: settings?.amanotElectronicsAddress || AMANOT_ELECTRONICS_ADDRESS, phone: settings?.amanotElectronicsPhone || AMANOT_PHONE };
  return { name: 'Amanat Group', address: 'Feni', phone: '' };
}

function page(title: string, body: string, settings: Partial<AppSettings> | undefined, business: 'all' | OrderGroup['business'], by: string) {
  const h = header(settings, business);
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>
  @page { size: A4; margin: 14mm 12mm; }
  * { box-sizing: border-box; }
  body { font: 12px/1.45 -apple-system, "Segoe UI", Roboto, Arial, sans-serif; color: #16181D; margin: 0; }
  .bar { position: sticky; top: 0; display: flex; justify-content: flex-end; gap: 8px; padding: 10px 16px; background: #F6F7F9; border-bottom: 1px solid #E6E7EA; }
  .bar button { font: 600 13px system-ui; padding: 8px 14px; border-radius: 8px; border: 1px solid #2E3192; background: #2E3192; color: #fff; cursor: pointer; }
  .sheet { max-width: 186mm; margin: 0 auto; padding: 16px 0 24px; }
  header { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #16181D; padding-bottom: 8px; }
  header h1 { margin: 0; font-size: 20px; }
  header p { margin: 2px 0 0; color: #4B5563; }
  h2 { font-size: 15px; margin: 16px 0 6px; }
  h3 { font-size: 12.5px; margin: 16px 0 6px; }
  .meta { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px 16px; margin: 10px 0; }
  .meta div span { display: block; color: #6B7280; font-size: 10.5px; }
  .cards { display: grid; grid-template-columns: repeat(5, 1fr); border: 1px solid #D1D5DB; border-radius: 6px; margin: 10px 0; }
  .cards div { padding: 8px 10px; border-left: 1px solid #D1D5DB; }
  .cards div:first-child { border-left: 0; }
  .cards span { display: block; font-size: 10.5px; color: #6B7280; }
  .cards b { font-size: 14px; }
  table { width: 100%; border-collapse: collapse; }
  th, td { padding: 5px 6px; border-bottom: 1px solid #E5E7EB; text-align: left; vertical-align: top; }
  th { font-size: 10.5px; color: #4B5563; font-weight: 600; border-bottom: 1px solid #9CA3AF; }
  .r { text-align: right; white-space: nowrap; }
  tfoot td { font-weight: 700; border-top: 1.5px solid #16181D; border-bottom: 0; }
  .due { color: #B91C1C; }
  .muted { color: #6B7280; }
  .sign { display: flex; justify-content: space-between; margin-top: 48px; }
  .sign div { width: 40%; border-top: 1px solid #16181D; padding-top: 4px; text-align: center; font-size: 11px; }
  footer { margin-top: 18px; color: #6B7280; font-size: 10px; }
  @media print { .bar { display: none; } .sheet { padding: 0; } }
</style></head><body>
<div class="bar"><button onclick="window.print()">Print / Save as PDF</button></div>
<div class="sheet">
<header><div><h1>${esc(h.name)}</h1><p>${esc(h.address)}${h.phone ? ` · ${esc(h.phone)}` : ''}</p></div><div style="text-align:right"><b>${esc(title)}</b><p>Printed ${esc(day(new Date().toISOString()))}</p></div></header>
${body}
<footer>Printed by ${esc(by)} from Amanat ERP.</footer>
</div>
<script>window.addEventListener('load',()=>setTimeout(()=>window.print(),300));</script>
</body></html>`;
}

function open(html: string) {
  const win = window.open('', '_blank');
  if (!win) {
    alert('Pop-up blocked. Allow pop-ups for this site to print the order report.');
    return;
  }
  win.document.write(html);
  win.document.close();
}

/** One order: products received, deliveries, adjustments and payments. */
export function printOrderReport(g: OrderGroup, settings: Partial<AppSettings> | undefined, printedBy: string) {
  const title = `Order ${g.orderNo || g.entries[0]?.id}`;
  const lines = g.lines
    .map(
      (l, i) => `<tr><td>${i + 1}</td><td>${esc(l.name)}${l.brand ? ` <span class="muted">· ${esc(l.brand)}</span>` : ''}</td><td>${esc(l.sku || '—')}</td><td class="r">${l.qty}</td><td class="r">${tk(l.cost)}</td><td class="r">${tk(l.value)}</td></tr>`
    )
    .join('');
  const deliveries = g.entries
    .map((po) => {
      const due = Math.max(0, po.totalCost - po.paidAmount);
      const units = po.items.reduce((t, i) => t + i.quantity, 0);
      return `<tr><td>${esc(day(po.createdAt))}</td><td>${esc(po.id)}</td><td>${esc(po.receivedBy || '—')}</td><td>${po.challan ? 'Yes' : '—'}</td><td class="r">${units}</td><td class="r">${tk(po.totalCost)}</td><td class="r">${tk(po.paidAmount)}</td><td class="r ${due ? 'due' : ''}">${tk(due)}</td></tr>`;
    })
    .join('');
  const adjustments = g.adjustments.length
    ? `<h3>Stock adjustments under this order</h3><table><thead><tr><th>Date</th><th>Product</th><th>Reason</th><th>By</th><th class="r">Qty</th></tr></thead><tbody>${g.adjustments
        .map(
          (a) => `<tr><td>${esc(day(a.createdAt))}</td><td>${esc(a.productName)}</td><td>${esc(a.reason)}</td><td>${esc(a.performedBy)}</td><td class="r">${a.adjustmentType === 'increase' ? '+' : '−'}${a.quantity}</td></tr>`
        )
        .join('')}</tbody><tfoot><tr><td colspan="4">Net change</td><td class="r">${g.adjustedUnits > 0 ? '+' : ''}${g.adjustedUnits}</td></tr></tfoot></table>`
    : '';
  const paidSum = g.payments.reduce((t, p) => t + p.amount, 0);
  const payments = g.payments.length
    ? `<h3>Payments to supplier against this order</h3><table><thead><tr><th>Date</th><th>Voucher</th><th>Method</th><th>Account</th><th class="r">Amount</th></tr></thead><tbody>${g.payments
        .map(
          (p) => `<tr><td>${esc(day(p.paymentDate))}</td><td>${esc(p.voucherNo || p.id)}</td><td style="text-transform:capitalize">${esc(p.paymentMethod)}${p.chequeNo ? ` #${esc(p.chequeNo)}` : ''}</td><td>${esc(p.accountName)}</td><td class="r">${tk(p.amount)}</td></tr>`
        )
        .join('')}</tbody><tfoot><tr><td colspan="4">Total paid</td><td class="r">${tk(paidSum)}</td></tr></tfoot></table>`
    : '';
  const body = `
<div class="meta">
  <div><span>Order no.</span><b>${esc(g.orderNo || 'No order no.')}</b></div>
  <div><span>Supplier</span>${esc(g.supplierName)}</div>
  <div><span>Received</span>${esc(day(g.first))}${g.first !== g.last ? ` – ${esc(day(g.last))}` : ''}</div>
</div>
<div class="cards">
  <div><span>Deliveries</span><b>${g.entries.length}</b></div>
  <div><span>Units received</span><b>${g.units}</b></div>
  <div><span>Order value</span><b>${tk(g.value)}</b></div>
  <div><span>Paid</span><b>${tk(g.paid)}</b></div>
  <div><span>Due to supplier</span><b class="${g.due ? 'due' : ''}">${tk(g.due)}</b></div>
</div>
<h3>Products received</h3>
<table><thead><tr><th>#</th><th>Product</th><th>SKU</th><th class="r">Qty</th><th class="r">Unit cost</th><th class="r">Total</th></tr></thead>
<tbody>${lines}</tbody>
<tfoot><tr><td colspan="3">Total</td><td class="r">${g.units}</td><td></td><td class="r">${tk(g.value)}</td></tr></tfoot></table>
<h3>Deliveries</h3>
<table><thead><tr><th>Date</th><th>Entry</th><th>Received by</th><th>Challan</th><th class="r">Units</th><th class="r">Value</th><th class="r">Paid</th><th class="r">Due</th></tr></thead>
<tbody>${deliveries}</tbody>
<tfoot><tr><td colspan="4">Total</td><td class="r">${g.units}</td><td class="r">${tk(g.value)}</td><td class="r">${tk(g.paid)}</td><td class="r ${g.due ? 'due' : ''}">${tk(g.due)}</td></tr></tfoot></table>
${adjustments}
${payments}
<div class="sign"><div>Received by</div><div>Authorised signature</div></div>`;
  open(page(title, body, settings, g.business, printedBy));
}

/** A list of orders (e.g. the current search), with totals. */
export function printOrderList(groups: OrderGroup[], filterLabel: string, settings: Partial<AppSettings> | undefined, printedBy: string) {
  const t = totalsOf(groups);
  const businesses = new Set(groups.map((g) => g.business));
  const business = businesses.size === 1 ? [...businesses][0] : 'all';
  const rows = groups
    .map(
      (g) => `<tr><td><b>${esc(g.orderNo || 'No order no.')}</b></td><td>${esc(g.supplierName)}</td><td>${esc(day(g.first))}${g.first !== g.last ? ` – ${esc(day(g.last))}` : ''}</td><td class="r">${g.entries.length}</td><td class="r">${g.units}</td><td class="r">${tk(g.value)}</td><td class="r">${tk(g.paid)}</td><td class="r ${g.due ? 'due' : ''}">${tk(g.due)}</td></tr>`
    )
    .join('');
  const body = `
<div class="meta"><div><span>Showing</span>${esc(filterLabel)}</div></div>
<div class="cards">
  <div><span>Orders</span><b>${t.orders}</b></div>
  <div><span>Units received</span><b>${t.units}</b></div>
  <div><span>Value</span><b>${tk(t.value)}</b></div>
  <div><span>Paid</span><b>${tk(t.paid)}</b></div>
  <div><span>Due to suppliers</span><b class="${t.due ? 'due' : ''}">${tk(t.due)}</b></div>
</div>
<table><thead><tr><th>Order no.</th><th>Supplier</th><th>Received</th><th class="r">Deliveries</th><th class="r">Units</th><th class="r">Value</th><th class="r">Paid</th><th class="r">Due</th></tr></thead>
<tbody>${rows}</tbody>
<tfoot><tr><td colspan="3">Total (${t.orders} orders)</td><td class="r">${t.deliveries}</td><td class="r">${t.units}</td><td class="r">${tk(t.value)}</td><td class="r">${tk(t.paid)}</td><td class="r ${t.due ? 'due' : ''}">${tk(t.due)}</td></tr></tfoot></table>`;
  open(page('Stock received by order no.', body, settings, business, printedBy));
}
