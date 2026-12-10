import React, { useEffect, useRef, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { SaleInvoice } from '../../types';
import { Printer, FileDown, X } from 'lucide-react';
import { buildCashMemo, exportCustomerInvoicePDF, printCashMemo } from '../../utils/invoicePdfExport';
import { buildClassicMemo, exportClassicInvoicePDF, printClassicMemo } from '../../utils/posMemoClassic';

type MemoStyle = 'classic' | 'color';
const STYLE_KEY = 'amanat_invoice_style';
import { formatDate } from '../../utils/formatDate';

interface BrandedReceiptModalProps {
  invoice?: SaleInvoice;
  onClose?: () => void;
}

const C = {
  ink: '#16181D',
  muted: '#6B7280',
  line: '#E6E7EA',
  soft: '#F6F7F9',
  primary: '#2E3192',
  gain: '#067647',
  loss: '#B42318'
};

const taka = (n: number) => `৳${Math.round(n || 0).toLocaleString()}`;

/**
 * Customer invoice window. One coloured A4 template (vector, not a screenshot)
 * drives the preview, the print and the PDF, so all three always match.
 */
export const BrandedReceiptModal: React.FC<BrandedReceiptModalProps> = ({ invoice: propInvoice, onClose: propOnClose }) => {
  const { settings, activeReceiptInvoice, setActiveReceiptInvoice, installmentPlans, customers } = useApp();

  const invoice = propInvoice || activeReceiptInvoice;
  const onClose = propOnClose || (() => setActiveReceiptInvoice(null));

  // Shrink the A4 preview to fit the window (an A4 sheet is 210mm ≈ 794px wide).
  // Two versions: the original POS memo and the colour invoice (last choice remembered)
  const [style, setStyleState] = useState<MemoStyle>(() => {
    try {
      return localStorage.getItem(STYLE_KEY) === 'color' ? 'color' : 'classic';
    } catch {
      return 'classic';
    }
  });
  const setStyle = (v: MemoStyle) => {
    setStyleState(v);
    try {
      localStorage.setItem(STYLE_KEY, v);
    } catch {
      /* ignore */
    }
  };
  const previewRef = useRef<HTMLDivElement>(null);
  const [previewZoom, setPreviewZoom] = useState(1);
  useEffect(() => {
    const el = previewRef.current;
    if (!el) return;
    const fit = () => {
      const cs = getComputedStyle(el);
      const room = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - 2;
      setPreviewZoom(Math.min(1, room / 794));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [invoice, style]);

  // Esc closes the window
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!invoice) return null;

  const isElectronics = invoice.business === 'amanot_electronics';

  const installmentPlan = invoice.isInstallment
    ? installmentPlans.find((p) => p.id === invoice.installmentPlanId || p.invoiceId === invoice.id)
    : undefined;

  // Wholesale "Balance Brought Forward" summary (previous due → this invoice → closing)
  const isWholesale = invoice.saleType === 'wholesale';
  const wholesaleCustomer = isWholesale ? customers.find((c) => c.id === invoice.customerId) : undefined;
  const closingBalance = wholesaleCustomer ? Math.max(0, Math.round(wholesaleCustomer.currentDue || 0)) : invoice.dueAmount;
  const previousBalance = Math.max(0, Math.round(closingBalance - (invoice.dueAmount || 0)));
  const wholesaleBalance = isWholesale ? { previousBalance, closingBalance } : undefined;

  const memo =
    style === 'classic'
      ? buildClassicMemo(invoice, settings, installmentPlan, wholesaleBalance)
      : buildCashMemo(invoice, settings, installmentPlan, wholesaleBalance);
  const doPrint = () =>
    style === 'classic'
      ? printClassicMemo(invoice, settings, installmentPlan, wholesaleBalance)
      : printCashMemo(invoice, settings, installmentPlan, wholesaleBalance);
  const doPdf = () =>
    style === 'classic'
      ? exportClassicInvoicePDF(invoice, settings, installmentPlan, wholesaleBalance)
      : exportCustomerInvoicePDF(invoice, settings, installmentPlan, wholesaleBalance);

  // Same balance the printed invoice shows
  const due = Math.max(0, invoice.grandTotal - (invoice.isDraft ? 0 : invoice.paidAmount));
  const status = invoice.isDraft
    ? { label: 'Draft', color: C.muted, bg: '#F0F1F3' }
    : due > 0
    ? { label: `${taka(due)} due`, color: C.loss, bg: '#FEF3F2' }
    : { label: 'Paid', color: C.gain, bg: '#ECFDF3' };

  const btn = 'inline-flex items-center justify-center gap-2 h-9 px-3.5 rounded-lg text-[13px] font-medium whitespace-nowrap transition-colors';

  return (
    <div
      className="modal-overlay fixed inset-0 z-50 flex items-center justify-center bg-[#0B0D12]/60 p-2 sm:p-5"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Invoice ${invoice.id}`}
        className="bg-white rounded-2xl shadow-2xl w-full max-w-[960px] max-h-[calc(94*var(--zvh))] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-5 py-3.5 border-b" style={{ borderColor: C.line }}>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-[16px] font-semibold tracking-tight" style={{ color: C.ink }}>
                Invoice {invoice.id}
              </h2>
              <span className="text-[12px] font-medium px-2 py-0.5 rounded-full" style={{ color: status.color, background: status.bg }}>
                {status.label}
              </span>
            </div>
            <p className="text-[12.5px] mt-0.5 truncate" style={{ color: C.muted }}>
              {invoice.customerName}, {formatDate(invoice.createdAt)}, {taka(invoice.grandTotal)}, {isElectronics ? 'Amanat Electronics' : 'Amanat Enterprise'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div role="radiogroup" aria-label="Invoice version" className="inline-flex p-0.5 rounded-lg border" style={{ borderColor: C.line, background: C.soft }}>
              {([
                ['classic', 'POS memo'],
                ['color', 'Colour invoice']
              ] as const).map(([v, label]) => (
                <button
                  key={v}
                  type="button"
                  role="radio"
                  aria-checked={style === v}
                  onClick={() => setStyle(v)}
                  className="h-8 px-3 rounded-md text-[12.5px] font-medium"
                  style={style === v ? { background: '#fff', color: C.ink, boxShadow: '0 1px 2px rgba(16,24,40,.08)' } : { color: C.muted }}
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={doPrint}
              className={`${btn} border bg-white hover:bg-[#F6F7F9]`}
              style={{ borderColor: C.line, color: C.ink }}
            >
              <Printer className="w-4 h-4" /> Print
            </button>
            <button
              type="button"
              onClick={doPdf}
              className={`${btn} text-white bg-[#2E3192] hover:bg-[#25277A]`}
              title="Opens the invoice in a new tab. Choose Save as PDF in the print window."
            >
              <FileDown className="w-4 h-4" /> Save as PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="ml-1 w-9 h-9 inline-flex items-center justify-center rounded-lg hover:bg-[#F6F7F9]"
              style={{ color: C.muted }}
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* A4 preview: the same template the print and PDF use */}
        <div ref={previewRef} className="flex-1 overflow-y-auto p-3 sm:p-6" style={{ background: C.soft }}>
          <div
            style={{ zoom: previewZoom, boxShadow: '0 1px 2px rgba(16,24,40,.06), 0 8px 24px rgba(16,24,40,.08)' }}
            className="w-fit mx-auto rounded-sm overflow-hidden"
          >
            <style key={style}>{memo.css}</style>
            <div id="printable-receipt" className="cm-sheet" dangerouslySetInnerHTML={{ __html: memo.html }} />
          </div>
        </div>
      </div>
    </div>
  );
};
