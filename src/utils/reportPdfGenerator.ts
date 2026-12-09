import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { AppSettings, BusinessType } from '../types';
import {
  AMANOT_ELECTRONICS_ADDRESS,
  AMANAT_ENTERPRISE_ADDRESS,
  AMANAT_ENTERPRISE_PHONE
} from '../constants/business';

export interface ReportSection {
  heading: string;
  tableHeaders: string[];
  tableData: (string | number)[][];
}

export interface ReportPdfOptions {
  title: string;
  subtitle?: string;
  businessScope: 'all' | BusinessType;
  dateFilterText: string;
  generatedBy: string;
  settings: AppSettings;
  summaryMetrics?: Array<{ label: string; value: string }>;
  // Single-table mode
  tableHeaders?: string[];
  tableData?: (string | number)[][];
  // Multi-section mode: each section gets its own heading + table
  sections?: ReportSection[];
  fileName?: string;
  /** Adds "Prepared by / Approved by" lines at the end. Default true. */
  signatures?: boolean;
}

type RGB = [number, number, number];
const INK: RGB = [22, 24, 29];
const BODY: RGB = [55, 65, 81];
const MUTED: RGB = [107, 114, 128];
const FAINT: RGB = [156, 163, 175];
const LINE: RGB = [230, 231, 234];
const ROW_LINE: RGB = [240, 241, 243];
const SOFT: RGB = [246, 247, 249];

const M = 16; // page margin, mm
const PAGE_W = 210;
const CONTENT_W = PAGE_W - M * 2;

/** jsPDF's built-in fonts have no taka sign; print "Tk" instead. */
export const pdfText = (v: string | number): string =>
  String(v ?? '')
    .replace(/৳\s?/g, 'Tk ')
    .replace(/BDT\s/g, 'Tk ')
    .replace(/−/g, '-')
    .replace(/[^\x00-\xFF]/g, '');

const NUMERIC = /^[-+]?\s*(Tk\s*)?[-+]?[\d,]+(\.\d+)?\s*(%|x|pcs|units?)?$/i;
const isNumericCell = (v: string) => v.trim() !== '' && NUMERIC.test(v.trim());
const isTotalRow = (row: string[]) =>
  /^(total|grand total|net\b|net profit|net loss|net sales|net cash|gross profit|money in|money out|balance)/i.test((row[0] || '').trim());

/* ---- Tidy what callers pass in, so every PDF reads the same ---- */
const HEADER_NAMES: Record<string, string> = {
  'invoice #': 'Invoice', 'items qty': 'Items', 'payment mode': 'Paid by', 'grand total': 'Total', 'paid amount': 'Paid',
  'due amount': 'Due', 'po number': 'Order', 'po no': 'Order', 'supplier name': 'Supplier', 'total cost': 'Value',
  'product name': 'Product', 'available stock': 'In stock', 'units sold': 'Units', 'total revenue': 'Sales',
  'gross profit': 'Profit', 'margin %': 'Margin', 'voucher no': 'Voucher', 'title / particulars': 'Expense',
  'recorded by': 'By', 'stock qty': 'Stock', 'cost price': 'Cost', 'retail price': 'Retail', 'total cost valuation': 'Value at cost',
  'return ref & date': 'Return', 'customer name': 'Customer', 'refund mode': 'Refunded by', 'refund amount': 'Refund',
  'ref & date': 'Reference', 'product sku': 'Product', 'brand & category': 'Brand', 'reason / cause': 'Reason',
  'gross sales': 'Sales', 'cogs': 'Cost', 'net profit': 'Profit', 'stock val': 'Stock value', 'wholesale buyer': 'Buyer',
  'net sales': 'Net sales', 'line total': 'Total', 'unit cost': 'Unit cost'
};
const cleanHeader = (h: string) => {
  const base = h.replace(/\s*\((BDT|Tk)\)\s*/gi, '').trim();
  return HEADER_NAMES[base.toLowerCase()] || base;
};
const CODE_NAMES: Record<string, string> = {
  BKASH_NAGAD: 'bKash/Nagad', BKASH: 'bKash', NAGAD: 'Nagad', CUSTOMER_CREDIT: 'Store credit', BANK_TRANSFER: 'Bank',
  'STOCK INCREMENT': 'Added', 'STOCK DECREMENT': 'Removed', 'DAMAGE LOSS': 'Damage', 'POS DIRECT': 'POS', SPLIT: 'Split'
};
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const cleanCell = (raw: string) => {
  let v = raw.trim();
  // 2026-12-07 or 2026-12-07T10:00 -> 7 Dec 2026
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[T ][\d:.]+Z?)?$/.exec(v);
  if (iso) return `${Number(iso[3])} ${MONTHS[Number(iso[2]) - 1]} ${iso[1]}`;
  // "REF (2026-12-07)" -> "REF, 7 Dec 2026"
  v = v.replace(/\s\((\d{4})-(\d{2})-(\d{2})\)$/, (_m, y, mo, d) => `, ${Number(d)} ${MONTHS[Number(mo) - 1]} ${y}`);
  if (CODE_NAMES[v]) return CODE_NAMES[v];
  // SHOUTED_CODES -> Sentence case
  if (/^[A-Z][A-Z_ ]{2,}$/.test(v)) {
    const words = v.replace(/_/g, ' ').toLowerCase();
    return words.charAt(0).toUpperCase() + words.slice(1);
  }
  return v;
};
const toNumber = (v: string) => Number(v.replace(/Tk|,|\s/g, '').replace(/^-?$/, '0')) || 0;
const SUMMABLE = /total|paid|due|amount|value|sales|cost|profit|billed|collected|outstanding|refund|units|qty|items|invoices|payout|net|stock|in\b|out\b|purchases/i;
const NOT_SUMMABLE = /price|margin|%|rate|unit cost|retail|balance|phone|installment|date/i;

const businessHeader = (scope: 'all' | BusinessType, settings: AppSettings) => {
  if (scope === 'amanot_electronics') {
    return {
      name: 'Amanot Electronics',
      contact: [settings.amanotElectronicsPhone, settings.amanotElectronicsAddress || AMANOT_ELECTRONICS_ADDRESS].filter(Boolean).join('   ')
    };
  }
  if (scope === 'amanot_enterprise') {
    return { name: 'Amanot Enterprise', contact: [AMANAT_ENTERPRISE_PHONE, AMANAT_ENTERPRISE_ADDRESS].filter(Boolean).join('   ') };
  }
  return {
    name: 'Amanot Group',
    contact: 'Amanot Electronics and Amanot Enterprise'
  };
};

const scopeLabel = (scope: 'all' | BusinessType) =>
  scope === 'amanot_electronics' ? 'Amanot Electronics' : scope === 'amanot_enterprise' ? 'Amanot Enterprise' : 'Both businesses';

export const generateBrandedReportPDF = (options: ReportPdfOptions) => {
  const {
    title,
    businessScope,
    dateFilterText,
    generatedBy,
    settings,
    summaryMetrics = [],
    tableHeaders,
    tableData,
    sections,
    fileName,
    signatures = true
  } = options;

  const renderSections: ReportSection[] =
    sections && sections.length > 0
      ? sections
      : [{ heading: '', tableHeaders: tableHeaders || [], tableData: tableData || [] }];

  const doc = new jsPDF('p', 'mm', 'a4');
  const pageH = doc.internal.pageSize.height;
  const biz = businessHeader(businessScope, settings);
  const generatedAt = new Date().toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

  const color = (c: RGB) => doc.setTextColor(c[0], c[1], c[2]);
  const font = (size: number, style: 'normal' | 'bold' = 'normal') => {
    doc.setFont('helvetica', style);
    doc.setFontSize(size);
  };
  const rule = (y: number, c: RGB = LINE, w = 0.2) => {
    doc.setDrawColor(c[0], c[1], c[2]);
    doc.setLineWidth(w);
    doc.line(M, y, PAGE_W - M, y);
  };

  /* ---- Letterhead ---- */
  let y = 18;
  font(12, 'bold');
  color(INK);
  doc.text(pdfText(biz.name), M, y);
  font(8);
  color(MUTED);
  doc.text(pdfText(biz.contact), M, y + 5, { maxWidth: CONTENT_W - 60 });
  doc.text(`Generated ${generatedAt}`, PAGE_W - M, y, { align: 'right' });
  doc.text(pdfText(`By ${generatedBy}`), PAGE_W - M, y + 5, { align: 'right' });
  y += 11;
  rule(y);

  /* ---- Title ---- */
  y += 11;
  font(17, 'bold');
  color(INK);
  doc.text(pdfText(title), M, y);
  y += 6;
  font(9);
  color(MUTED);
  doc.text(pdfText(`${dateFilterText}, ${scopeLabel(businessScope).toLowerCase()}`), M, y);
  y += 8;

  /* ---- Key figures: plain columns, hairline dividers, no boxes ---- */
  const metrics = summaryMetrics.slice(0, 4);
  if (metrics.length > 0) {
    const colW = CONTENT_W / metrics.length;
    rule(y);
    metrics.forEach((m, i) => {
      const x = M + i * colW;
      if (i > 0) {
        doc.setDrawColor(LINE[0], LINE[1], LINE[2]);
        doc.line(x, y + 3, x, y + 15);
      }
      const pad = i === 0 ? 0 : 4;
      font(7.5);
      color(MUTED);
      doc.text(pdfText(m.label), x + pad, y + 6.5);
      font(12, 'bold');
      color(INK);
      doc.text(pdfText(m.value), x + pad, y + 13, { maxWidth: colW - pad - 2 });
    });
    y += 18;
    rule(y);
    y += 8;
  }

  /* ---- Sections ---- */
  renderSections.forEach((section, sIdx) => {
    const head = section.tableHeaders.map((h) => cleanHeader(pdfText(h)));
    const body = (section.tableData || []).map((r) => r.map((c) => cleanCell(pdfText(c))));

    if (section.heading) {
      if (sIdx > 0) y += 4;
      if (y + 20 > pageH - 22) {
        doc.addPage();
        y = 20;
      }
      font(10.5, 'bold');
      color(INK);
      doc.text(pdfText(section.heading), M, y);
      y += 4;
    }

    if (body.length === 0) {
      font(8.5);
      color(FAINT);
      doc.text('Nothing recorded for this period.', M, y + 4);
      y += 10;
      return;
    }

    // Right-align columns that hold numbers or money
    const numericCols = head.map((_, c) => {
      const cells = body.map((r) => r[c] || '').filter((v) => v.trim() !== '');
      return cells.length > 0 && cells.filter(isNumericCell).length / cells.length >= 0.7;
    });
    // Add a total row when the caller didn't, summing money and count columns
    const hasTotal = body.some((r) => isTotalRow(r));
    if (!hasTotal && body.length > 1 && head.length > 2 && !numericCols[0]) {
      const sums = head.map((h, c) => (c > 0 && numericCols[c] && SUMMABLE.test(h) && !NOT_SUMMABLE.test(h) ? c : -1));
      if (sums.some((c) => c > 0)) {
        const money = (c: number) => body.some((r) => /Tk/.test(r[c] || ''));
        body.push(
          head.map((_, c) => {
            if (c === 0) return 'Total';
            if (sums[c] < 0) return '';
            const t = body.reduce((acc, r) => acc + toNumber(r[c] || ''), 0);
            const txt = Math.abs(Math.round(t)).toLocaleString('en-US');
            return money(c) ? `${t < 0 ? '-' : ''}Tk ${txt}` : `${t < 0 ? '-' : ''}${txt}`;
          })
        );
      }
    }

    // Numbers and dates never break across lines
    const DATE = /^\d{1,2} [A-Z][a-z]{2} \d{4}$|^\d{2}\/\d{2}\/\d{4}$/;
    const dateCols = head.map((_, c) => {
      const cells = body.map((r) => r[c] || '').filter((v) => v.trim() !== '');
      return cells.length > 0 && cells.filter((v) => DATE.test(v.trim())).length / cells.length >= 0.7;
    });
    const columnStyles: Record<number, { halign?: 'right'; cellWidth?: 'wrap' }> = {};
    numericCols.forEach((n, c) => {
      if (n) columnStyles[c] = { halign: 'right', cellWidth: 'wrap' };
      else if (dateCols[c]) columnStyles[c] = { cellWidth: 'wrap' };
    });

    autoTable(doc, {
      startY: y,
      head: [head],
      body,
      theme: 'plain',
      margin: { left: M, right: M, top: 18, bottom: 20 },
      styles: {
        font: 'helvetica',
        fontSize: 8,
        textColor: BODY,
        cellPadding: { top: 2.2, bottom: 2.2, left: 2, right: 2 },
        overflow: 'linebreak',
        valign: 'top'
      },
      headStyles: {
        fontStyle: 'bold',
        fontSize: 7.5,
        textColor: MUTED,
        fillColor: false as unknown as RGB
      },
      columnStyles,
      didParseCell: (data) => {
        if (data.section === 'head' && numericCols[data.column.index]) data.cell.styles.halign = 'right';
        if (data.section === 'body' && isTotalRow(data.row.raw as string[])) {
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.textColor = INK;
          data.cell.styles.fillColor = SOFT;
        }
      },
      didDrawCell: (data) => {
        const { cell } = data;
        const c = data.section === 'head' ? LINE : ROW_LINE;
        doc.setDrawColor(c[0], c[1], c[2]);
        doc.setLineWidth(data.section === 'head' ? 0.3 : 0.15);
        doc.line(cell.x, cell.y + cell.height, cell.x + cell.width, cell.y + cell.height);
      }
    });

    y = ((doc as any).lastAutoTable?.finalY || y) + 6;
  });

  /* ---- Sign-off ---- */
  if (signatures) {
    let sigY = y + 18;
    if (sigY + 12 > pageH - 20) {
      doc.addPage();
      sigY = 40;
    }
    doc.setDrawColor(FAINT[0], FAINT[1], FAINT[2]);
    doc.setLineWidth(0.25);
    doc.line(M, sigY, M + 55, sigY);
    doc.line(PAGE_W - M - 55, sigY, PAGE_W - M, sigY);
    font(8);
    color(MUTED);
    doc.text(pdfText(`Prepared by ${generatedBy}`), M, sigY + 5);
    doc.text('Approved by', PAGE_W - M - 55, sigY + 5);
  }

  /* ---- Footer on every page, with the real page count ---- */
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    rule(pageH - 13, LINE, 0.2);
    font(7.5);
    color(FAINT);
    doc.text(pdfText(`${biz.name}, ${title}`), M, pageH - 8);
    doc.text(`Page ${p} of ${pages}`, PAGE_W - M, pageH - 8, { align: 'right' });
  }

  const cleanTitle = title.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '');
  doc.save(fileName || `Amanot_${cleanTitle}_${new Date().toISOString().slice(0, 10)}.pdf`);
};
