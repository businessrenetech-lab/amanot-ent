import { SaleInvoice, InstallmentPlan } from '../types';
import { numberToWordsBDT } from './numberToWords';
import { formatDate } from './formatDate';
import { DEFAULT_BRAND_LOGOS } from '../data/brandLogos';
import {
  AMANOT_ELECTRONICS_ADDRESS,
  AMANAT_ENTERPRISE_ADDRESS,
  AMANAT_ENTERPRISE_PHONE,
  resolveBusinessPhone
} from '../constants/business';
import { paymentModeLabel } from './paymentLabel';

interface Settings {
  amanotElectronicsAddress?: string;
  amanotElectronicsPhone?: string;
  amanotEnterpriseAddress?: string;
  amanotEnterprisePhone?: string;
  showPreparedBy?: boolean;
}

type WholesaleBalance = { previousBalance: number; closingBalance: number };

const esc = (value: unknown): string =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const money = (n: number): string =>
  (n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const clock = (d: Date): string =>
  d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });

/** Time of day the sale was entered, or '' when the stored value is date-only. */
const entryTime = (createdAt?: string): string => {
  const raw = String(createdAt || '').trim();
  if (/T\d{2}:\d{2}/.test(raw)) {
    const parsed = new Date(raw);
    if (!Number.isNaN(parsed.getTime())) return clock(parsed);
  }
  const hm = raw.match(/\s(\d{2}):(\d{2})/);
  if (!hm) return '';
  const d = new Date();
  d.setHours(Number(hm[1]), Number(hm[2]), 0, 0);
  return clock(d);
};

const EMBLEM_SVG = `<svg viewBox="0 0 100 100" aria-hidden="true">
  <circle cx="50" cy="50" r="46" fill="none" stroke="currentColor" stroke-width="5"/>
  <circle cx="50" cy="50" r="38" fill="none" stroke="currentColor" stroke-width="2" stroke-dasharray="4 2"/>
  <path fill="currentColor" d="M 30 50 C 30 35 42 25 58 25 C 70 25 78 32 78 42 L 30 42 C 30 60 42 68 58 68 C 68 68 74 63 76 56 L 86 58 C 82 72 70 80 56 80 C 38 80 30 65 30 50 Z"/>
  <path fill="currentColor" d="M 45 30 L 55 30 L 68 65 L 58 65 L 53 52 L 42 52 L 39 65 L 30 65 Z M 44 44 L 50 44 L 47 35 Z"/>
</svg>`;

const CASH_MEMO_CSS = `
@import url('https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,400..900&family=Noto+Serif+Bengali:wght@600&display=swap');

.cm-sheet {
  box-sizing: border-box;
  display: flex;
  width: 210mm;
  min-height: 297mm;
  margin: 0 auto;
  padding: 10mm 12mm 10mm;
  background: #ffffff;
}
.cm * { box-sizing: border-box; margin: 0; padding: 0; }
.cm {
  --ink: #14171f;
  --soft: #5b6270;
  --accent: #1f3a93;
  --accent-ink: #ffffff;
  --tint: #eef2fb;
  --rule: #dde1e8;
  flex: 1;
  display: flex;
  flex-direction: column;
  min-width: 0;
  font-family: 'Archivo', 'Arial Narrow', Arial, sans-serif;
  font-size: 10pt;
  line-height: 1.38;
  color: var(--ink);
  text-align: left;
  font-variant-numeric: tabular-nums lining-nums;
  -webkit-print-color-adjust: exact;
  print-color-adjust: exact;
}
/* Enterprise (Haier showroom) prints in its own green so the two shops never mix up */
.cm-ent { --accent: #0d6b55; --tint: #ebf5f1; }

.cm-bismillah {
  font-family: 'Noto Serif Bengali', serif;
  font-size: 8.6pt;
  font-weight: 600;
  text-align: center;
  color: var(--soft);
  margin-bottom: 2.4mm;
}
.cm-headrow {
  display: flex;
  justify-content: space-between;
  align-items: stretch;
  gap: 6mm;
  padding-bottom: 4mm;
  border-bottom: 1.4pt solid var(--accent);
}
.cm-brand { display: flex; align-items: center; gap: 3mm; color: var(--accent); }
.cm-brand svg { width: 13mm; height: 13mm; flex: none; }
.cm-brand h1 {
  font-size: 20pt;
  font-weight: 800;
  font-stretch: 118%;
  line-height: 1;
  letter-spacing: 0.01em;
  white-space: nowrap;
}
.cm-partner { margin-top: 1mm; font-size: 9.6pt; font-weight: 600; color: var(--ink); }
.cm-addr { margin-top: 2.2mm; font-size: 9pt; color: var(--soft); max-width: 105mm; }
.cm-addr + .cm-addr { margin-top: 0.4mm; }
.cm-addr b { color: var(--ink); font-weight: 600; }

.cm-doc {
  flex: none;
  width: 58mm;
  display: flex;
  flex-direction: column;
  border-radius: 2mm;
  overflow: hidden;
  border: 0.6pt solid var(--rule);
}
.cm-doc-title {
  padding: 1.8mm 3mm;
  background: var(--accent);
  color: var(--accent-ink);
  font-size: 10.5pt;
  font-weight: 800;
  font-stretch: 118%;
  letter-spacing: 0.18em;
  text-transform: uppercase;
}
.cm-doc dl {
  flex: 1;
  display: grid;
  grid-template-columns: max-content 1fr;
  column-gap: 3mm;
  row-gap: 0.8mm;
  padding: 2.2mm 3mm;
  background: var(--tint);
  font-size: 9pt;
}
.cm-doc dt { color: var(--soft); }
.cm-doc dd { text-align: right; font-weight: 600; white-space: nowrap; }
.cm-doc dd.cm-strong { font-size: 10.5pt; font-weight: 800; color: var(--accent); }

.cm-meta {
  display: grid;
  grid-template-columns: 1fr 58mm;
  column-gap: 6mm;
  margin: 4mm 0;
}
.cm-label {
  display: block;
  margin-bottom: 1mm;
  font-size: 8pt;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--accent);
}
.cm-cust-name { font-size: 12pt; font-weight: 700; line-height: 1.2; }
.cm-cust-line { font-size: 9.4pt; color: var(--soft); overflow-wrap: anywhere; }
.cm-cust-line b { color: var(--ink); font-weight: 600; }
.cm-dl {
  display: grid;
  grid-template-columns: max-content 1fr;
  column-gap: 3mm;
  row-gap: 0.8mm;
  align-content: start;
  font-size: 9.2pt;
}
.cm-dl dt { color: var(--soft); }
.cm-dl dd { text-align: right; font-weight: 600; overflow-wrap: anywhere; }

.cm-items { width: 100%; border-collapse: separate; border-spacing: 0; }
.cm-items th {
  padding: 2mm 1.8mm;
  background: var(--accent);
  color: var(--accent-ink);
  font-size: 8.8pt;
  font-weight: 700;
  text-align: left;
  white-space: nowrap;
}
.cm-items th:first-child { border-top-left-radius: 1.5mm; }
.cm-items th:last-child { border-top-right-radius: 1.5mm; }
.cm-items td {
  padding: 2.1mm 1.8mm;
  border-bottom: 0.5pt solid var(--rule);
  vertical-align: top;
}
.cm-items tbody tr:nth-child(even) td { background: #fafbfc; }
.cm-items .cm-num { text-align: right; white-space: nowrap; }
.cm-items .cm-mid { text-align: center; }
.cm-items td.cm-mid { color: var(--soft); }
.cm-items td.cm-brandcell { font-weight: 700; text-transform: uppercase; color: var(--accent); }
.cm-items td.cm-amount { font-weight: 700; }
.cm-desc { font-weight: 600; }
.cm-sub { margin-top: 0.5mm; font-size: 8.6pt; color: var(--soft); }

.cm-sum {
  display: grid;
  grid-template-columns: 1fr 76mm;
  gap: 6mm;
  align-items: start;
  margin-top: 3mm;
}
.cm-words {
  padding: 2.4mm 3mm;
  border-radius: 1.5mm;
  background: var(--tint);
  font-size: 9.4pt;
  font-weight: 600;
}
.cm-words small { display: block; margin-bottom: 0.6mm; }
.cm-totals { width: 100%; border-collapse: separate; border-spacing: 0; }
.cm-totals td { padding: 1mm 2.4mm; }
.cm-totals td:first-child { color: var(--soft); }
.cm-totals td:last-child { text-align: right; white-space: nowrap; font-weight: 600; }
.cm-totals tr.cm-grand td {
  padding: 2.2mm 2.4mm;
  background: var(--accent);
  color: var(--accent-ink);
  font-size: 11.6pt;
  font-weight: 800;
}
.cm-totals tr.cm-grand td:first-child { border-radius: 1.5mm 0 0 1.5mm; }
.cm-totals tr.cm-grand td:last-child { border-radius: 0 1.5mm 1.5mm 0; }
.cm-totals tr.cm-paid td { padding-top: 1.8mm; color: var(--ink); font-weight: 700; }
.cm-totals tr.cm-due td { font-size: 11pt; font-weight: 800; color: #b42318; border-top: 0.6pt solid var(--rule); padding-top: 1.6mm; }
.cm-totals tr.cm-clear td { font-weight: 700; color: #067647; border-top: 0.6pt solid var(--rule); padding-top: 1.6mm; }
.cm-totals tr.cm-split td { padding-top: 0; font-size: 8.6pt; font-weight: 400; color: var(--soft); }
.cm-totals tr.cm-split td:first-child { padding-left: 5mm; }

.cm-block { margin-top: 4mm; break-inside: avoid; page-break-inside: avoid; }
.cm-block h2 {
  display: flex;
  justify-content: space-between;
  gap: 4.8mm;
  padding-bottom: 1mm;
  border-bottom: 1pt solid var(--accent);
  font-size: 9.8pt;
  font-weight: 800;
  color: var(--accent);
}
.cm-block h2 span { font-weight: 500; color: var(--soft); }
.cm-mini { width: 100%; border-collapse: collapse; font-size: 9.2pt; }
.cm-mini th, .cm-mini td {
  padding: 1.1mm 1.8mm;
  border-bottom: 0.5pt solid var(--rule);
  text-align: left;
}
.cm-mini th { font-weight: 700; color: var(--soft); }
.cm-mini .cm-num { text-align: right; white-space: nowrap; }
.cm-mini tr.cm-strong-row td { font-weight: 800; }
.cm-facts {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 2.4mm;
  padding: 1.6mm 1.8mm;
  background: var(--tint);
  font-size: 9.2pt;
}
.cm-facts small { display: block; font-size: 8pt; color: var(--soft); }
.cm-facts b { font-weight: 700; }

/* Left blank for the shop's hand-applied PAID seal. */
.cm-stamps { flex: 1; min-height: 30mm; margin-bottom: 4mm; }

.cm-nb { font-size: 9pt; color: var(--soft); }
.cm-sign {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: 11.9mm;
  margin-top: 12mm;
}
.cm-sign div { flex: 0 1 54mm; text-align: center; border-top: 0.6pt solid var(--ink); }
.cm-sign span { display: block; padding-top: 1.4mm; font-size: 9pt; font-weight: 700; }
.cm-logos {
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 16mm;
  margin-top: 5mm;
  padding-top: 3mm;
  border-top: 0.5pt solid var(--rule);
}
.cm-logos img { height: 11mm; width: auto; }
.cm-logos b { font-size: 15pt; font-weight: 800; letter-spacing: 0.08em; }
.cm-printed { margin-top: 1.6mm; text-align: center; font-size: 7.5pt; color: var(--soft); }

@media print {
  .cm-sheet { width: auto; min-height: 272mm; margin: 0; padding: 0; }
}
`;

/**
 * Builds the A4 cash memo. One template feeds the on-screen preview, the
 * direct print and the new-tab PDF export, so they can never drift apart.
 */
export function buildCashMemo(
  invoice: SaleInvoice,
  settings?: Settings,
  installmentPlan?: InstallmentPlan,
  wholesale?: WholesaleBalance
): { css: string; html: string } {
  const isElectronics = invoice.business === 'amanot_electronics';
  const brandTitle = isElectronics ? 'AMANAT ELECTRONICS' : 'AMANAT ENTERPRISE';
  const partnerTitle = isElectronics
    ? 'Channel partner of Electro Mart Limited'
    : 'Authorized Haier & Electronics Outlet';
  const brandAddress = isElectronics
    ? settings?.amanotElectronicsAddress || AMANOT_ELECTRONICS_ADDRESS
    : AMANAT_ENTERPRISE_ADDRESS;
  const brandPhone = isElectronics
    ? resolveBusinessPhone(settings?.amanotElectronicsPhone)
    : AMANAT_ENTERPRISE_PHONE;

  const hasSchedule = !!(installmentPlan && installmentPlan.schedule && installmentPlan.schedule.length);
  const title = invoice.isDraft ? 'Draft Memo' : wholesale || hasSchedule ? 'Invoice' : 'Cash Memo';
  const time = entryTime(invoice.createdAt);
  const splits = invoice.paymentSplits && invoice.paymentSplits.length > 1 ? invoice.paymentSplits : [];
  const paymentText = splits.length ? 'Split payment' : paymentModeLabel(invoice.paymentMode);
  const installationTotal =
    invoice.installationFeeTotal ??
    invoice.items.reduce((sum, it) => sum + (it.installationFee || 0) + (it.extraPipingFee || 0), 0);

  const itemRows = invoice.items
    .map((item, idx) => {
      const serial = (item as any).serialNo || (item as any).chassisNo;
      const showModel =
        item.model && !item.productName.toLowerCase().includes(String(item.model).toLowerCase());
      const fees = item.includeInstallationFee && (item.installationFee || item.extraPipingFee);
      const sub = [
        showModel ? `Model: ${esc(item.model)}` : '',
        serial ? `S/N: ${esc(serial)}` : '',
        fees
          ? `Installation ${money(item.installationFee || 0)}${
              item.extraPipingFt
                ? `, extra piping ${esc(item.extraPipingFt)} ft ${money(item.extraPipingFee || 0)}`
                : ''
            }`
          : ''
      ].filter(Boolean);
      return `
        <tr>
          <td class="cm-mid">${idx + 1}</td>
          <td class="cm-brandcell">${esc(item.brand)}</td>
          <td>
            <div class="cm-desc">${esc(item.productName)}</div>
            ${sub.length ? `<div class="cm-sub">${sub.join(' &nbsp;|&nbsp; ')}</div>` : ''}
          </td>
          <td class="cm-num">${money(item.quantity)}</td>
          <td class="cm-num">${money(item.unitPrice)}</td>
          <td class="cm-num cm-amount">${money(item.quantity * item.unitPrice)}</td>
        </tr>`;
    })
    .join('');

  const balance = Math.max(0, invoice.grandTotal - (invoice.isDraft ? 0 : invoice.paidAmount));
  const splitRows = splits
    .map(
      (s) =>
        `<tr class="cm-split"><td>${esc(paymentModeLabel(s.paymentMode))}</td><td>${money(s.amount)}</td></tr>`
    )
    .join('');

  const wholesaleHtml = wholesale
    ? `
    <section class="cm-block">
      <h2>Wholesale account &ndash; balance brought forward</h2>
      <table class="cm-mini">
        <tbody>
          <tr><td>Previous Balance (B/F)</td><td class="cm-num">${money(wholesale.previousBalance)}</td></tr>
          <tr><td>This Invoice Total</td><td class="cm-num">${money(invoice.grandTotal)}</td></tr>
          <tr><td>Payment Received</td><td class="cm-num">${money(invoice.paidAmount)}</td></tr>
          <tr class="cm-strong-row"><td>Closing Balance (Total Due)</td><td class="cm-num">${money(wholesale.closingBalance)}</td></tr>
        </tbody>
      </table>
    </section>`
    : '';

  const statusText = (s: { status: string; paidDate?: string }) =>
    s.status === 'paid'
      ? `Paid${s.paidDate ? ` (${formatDate(s.paidDate)})` : ''}`
      : s.status === 'overdue'
      ? 'Overdue'
      : s.status === 'partial'
      ? 'Partial'
      : 'Due';

  const scheduleHtml =
    hasSchedule && installmentPlan
      ? `
    <section class="cm-block">
      <h2>Installment payment schedule <span>${installmentPlan.paidInstallments} of ${installmentPlan.totalInstallments} paid</span></h2>
      <div class="cm-facts">
        <div><small>Total payable</small><b>${money(installmentPlan.totalAmount)}</b></div>
        <div><small>Down payment</small><b>${money(installmentPlan.downPayment)}</b></div>
        <div><small>Financed</small><b>${money(installmentPlan.financedAmount)}</b></div>
        <div><small>Monthly &times; ${installmentPlan.totalInstallments}</small><b>${money(installmentPlan.monthlyEmi)}</b></div>
      </div>
      <table class="cm-mini">
        <thead>
          <tr><th>No.</th><th>Due Date</th><th class="cm-num">Amount</th><th>Status</th></tr>
        </thead>
        <tbody>
          ${installmentPlan.schedule
            .map(
              (s) => `
          <tr>
            <td>${s.installmentNo}</td>
            <td>${formatDate(s.dueDate)}</td>
            <td class="cm-num">${money(s.amount)}</td>
            <td>${esc(statusText(s))}</td>
          </tr>`
            )
            .join('')}
        </tbody>
      </table>
    </section>`
      : '';

  // Electronics prints its three brands; Enterprise (Haier exclusive showroom) prints Haier only.
  const logos = (
    isElectronics
      ? [
          { key: 'konka', name: 'KONKA' },
          { key: 'gree', name: 'GREE' },
          { key: 'haiko', name: 'HAIKO' }
        ]
      : [{ key: 'haier', name: 'HAIER' }]
  )
    .map(({ key, name }) =>
      DEFAULT_BRAND_LOGOS[key] ? `<img src="${DEFAULT_BRAND_LOGOS[key]}" alt="${name}" />` : `<b>${name}</b>`
    )
    .join('');

  const now = new Date();

  const html = `
<div class="cm${isElectronics ? '' : ' cm-ent'}">
  <header class="cm-head">
    <p class="cm-bismillah">বিসমিল্লাহির রাহমানির রাহিম</p>
    <div class="cm-headrow">
      <div>
        <div class="cm-brand">${EMBLEM_SVG}<div><h1>${brandTitle}</h1><p class="cm-partner">${esc(partnerTitle)}</p></div></div>
        <p class="cm-addr">${esc(brandAddress)}</p>
        <p class="cm-addr">Contact: <b>${esc(brandPhone)}</b></p>
      </div>
      <div class="cm-doc">
        <div class="cm-doc-title">${title}</div>
        <dl>
          <dt>Invoice no.</dt><dd class="cm-strong">${esc(invoice.id)}</dd>
          <dt>Date</dt><dd>${formatDate(invoice.createdAt)}</dd>
          ${time ? `<dt>Time</dt><dd>${time}</dd>` : ''}
        </dl>
      </div>
    </div>
  </header>

  <section class="cm-meta">
    <div>
      <span class="cm-label">Bill to</span>
      <p class="cm-cust-name">${esc(invoice.customerName)}</p>
      <p class="cm-cust-line">${esc(invoice.customerAddress || 'Showroom counter purchase')}</p>
      <p class="cm-cust-line">Mobile: <b>${esc(invoice.customerPhone)}</b></p>
    </div>
    <dl class="cm-dl">
      ${settings?.showPreparedBy ? `<dt>Prepared by</dt><dd>${esc(invoice.createdByStaffName || 'Authorized staff')}</dd>` : ''}
      ${invoice.srName ? `<dt>SR</dt><dd>${esc(invoice.srName)}</dd>` : ''}
      ${
        invoice.isDraft
          ? ''
          : `<dt>Payment</dt><dd>${esc(paymentText)}${
              invoice.customerPaymentNumber ? ` (${esc(invoice.customerPaymentNumber)})` : ''
            }</dd>`
      }
    </dl>
  </section>

  <table class="cm-items">
    <thead>
      <tr>
        <th class="cm-mid" style="width:9.5mm">SL</th>
        <th style="width:25mm">Brand Name</th>
        <th>Product Description</th>
        <th class="cm-num" style="width:14.3mm">Qty</th>
        <th class="cm-num" style="width:26.2mm">Unit Price</th>
        <th class="cm-num" style="width:29.8mm">Amount</th>
      </tr>
    </thead>
    <tbody>${itemRows}</tbody>
  </table>

  <section class="cm-sum">
    <p class="cm-words"><small class="cm-label">In words</small>${esc(numberToWordsBDT(invoice.grandTotal))}</p>
    <table class="cm-totals">
      <tbody>
        <tr><td>Subtotal</td><td>${money(invoice.subtotal)}</td></tr>
        ${invoice.discountTotal > 0 ? `<tr><td>Discount</td><td>&minus;${money(invoice.discountTotal)}</td></tr>` : ''}
        ${installationTotal > 0 ? `<tr><td>Installation</td><td>${money(installationTotal)}</td></tr>` : ''}
        <tr class="cm-grand"><td>Net payable</td><td>Tk ${money(invoice.grandTotal)}</td></tr>
        <tr class="cm-paid"><td>Paid</td><td>${money(invoice.isDraft ? 0 : invoice.paidAmount)}</td></tr>
        ${splitRows}
        ${
          balance > 0
            ? `<tr class="cm-due"><td>Balance due</td><td>${money(balance)}</td></tr>`
            : `<tr class="cm-clear"><td>Fully paid</td><td>0.00</td></tr>`
        }
      </tbody>
    </table>
  </section>

  ${wholesaleHtml}
  ${scheduleHtml}

  <div class="cm-stamps" aria-hidden="true"></div>

  <footer class="cm-foot">
    <p class="cm-nb">Goods once sold are not returnable or exchangeable.</p>
    <div class="cm-sign">
      <div><span>Customer signature</span></div>
      <div><span>For ${brandTitle}</span></div>
    </div>
    <div class="cm-logos">${logos}</div>
    <p class="cm-printed">Printed ${formatDate(now)} ${clock(now)}</p>
  </footer>
</div>`;

  return { css: CASH_MEMO_CSS, html };
}

function cashMemoDocument(
  invoice: SaleInvoice,
  settings: Settings | undefined,
  installmentPlan: InstallmentPlan | undefined,
  wholesale: WholesaleBalance | undefined,
  autoPrint: boolean
): string {
  const memo = buildCashMemo(invoice, settings, installmentPlan, wholesale);
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>Invoice_${esc(invoice.id)}</title>
  <style>
    ${memo.css}
    html, body { margin: 0; padding: 0; }
    body { background: #e5e7eb; padding: 8mm 0; }
    .cm-sheet { box-shadow: 0 1mm 5mm rgba(0, 0, 0, 0.18); }
    @page { size: A4 portrait; margin: 12mm 12mm 11mm; }
    @media print {
      body { background: #ffffff; padding: 0; }
      .cm-sheet { box-shadow: none; }
    }
  </style>
</head>
<body>
  <div class="cm-sheet">${memo.html}</div>
  <script>
    // Printable height of an A4 page inside the @page margins (297 - 12 - 11 - 4mm slack).
    window.fitMemo = function () {
      var sheet = document.querySelector('.cm-sheet');
      var memo = document.querySelector('.cm');
      if (!sheet || !memo) return;
      memo.style.zoom = '';
      sheet.style.minHeight = '0';
      // A zoomed flex child gets stretched by the un-zoomed height, so drop the stretch while fitting.
      sheet.style.display = 'block';
      var limit = (270 * 96) / 25.4;
      var cs = getComputedStyle(sheet);
      var pad = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
      var used = function () { return sheet.getBoundingClientRect().height - pad; };
      if (used() <= limit) { sheet.style.minHeight = ''; sheet.style.display = ''; return; }
      // Shrinking reflows the text wider, so search for the largest zoom that fits.
      var lo = 0.45, hi = 1;
      for (var i = 0; i < 10; i++) {
        var mid = (lo + hi) / 2;
        memo.style.zoom = String(mid);
        if (used() <= limit) lo = mid; else hi = mid;
      }
      memo.style.zoom = String(lo);
    };
    window.addEventListener('beforeprint', window.fitMemo);
    window.onload = function () {
      var go = function () {
        window.fitMemo();
        ${autoPrint ? 'setTimeout(function () { window.print(); }, 200);' : ''}
      };
      if (document.fonts && document.fonts.ready) { document.fonts.ready.then(go, go); } else { go(); }
    };
  </script>
</body>
</html>`;
}

/** Opens the A4 cash memo in a new tab and invokes the browser print dialog (Save as PDF). */
export function exportCustomerInvoicePDF(
  invoice: SaleInvoice,
  settings?: Settings,
  installmentPlan?: InstallmentPlan,
  wholesale?: WholesaleBalance
) {
  const win = window.open('', '_blank');
  if (win) {
    win.document.write(cashMemoDocument(invoice, settings, installmentPlan, wholesale, true));
    win.document.close();
  } else {
    alert('Pop-up blocked! Please allow pop-ups for this site to print/export PDF.');
  }
}

/** Prints the A4 cash memo straight from the current page through a hidden frame. */
export function printCashMemo(
  invoice: SaleInvoice,
  settings?: Settings,
  installmentPlan?: InstallmentPlan,
  wholesale?: WholesaleBalance
) {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
  frame.onload = () => {
    const win = frame.contentWindow;
    if (!win) return;
    const go = () => {
      (win as Window & { fitMemo?: () => void }).fitMemo?.();
      win.onafterprint = () => frame.remove();
      win.focus();
      win.print();
    };
    const fonts = win.document.fonts;
    if (fonts && fonts.ready) fonts.ready.then(() => setTimeout(go, 150), go);
    else go();
  };
  frame.srcdoc = cashMemoDocument(invoice, settings, installmentPlan, wholesale, false);
  document.body.appendChild(frame);
}
