import React, { useState, useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import { AuditConfigModal } from './AuditConfigModal';
import { BusinessType, Expense, PurchaseOrder, SaleInvoice } from '../../types';
import {
  FileText,
  Building2,
  PieChart,
  SlidersHorizontal,
  CheckCircle2,
  Printer,
  ShieldCheck,
  ShoppingBag,
  Package,
  Truck,
  DollarSign,
  Search,
  ChevronDown,
  ChevronRight,
  Filter,
  FileSpreadsheet,
  AlertTriangle,
  Download,
  Calendar
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { generateBrandedReportPDF, ReportSection } from '../../utils/reportPdfGenerator';
import { formatDate } from '../../utils/formatDate';
import { UnifiedStatementView } from './UnifiedStatementView';
import {
  buildStatementEntries,
  buildStatementTotals,
  STATEMENT_TYPE_LABEL,
  statementSummaryRows
} from '../../utils/unifiedStatement';
import { useLessSpecial } from '../../utils/specialDiscountView';
import { SpecialDiscountSwitch } from '../common/SpecialDiscountSwitch';
import {
  RC,
  PERIODS,
  periodText,
  scopeText,
  Segmented,
  DateRange,
  ToolButton,
  ReportRail,
  RailGroup,
  ReportHeader,
  FigureStrip,
  FigureItem,
  StatementRow,
  total,
  taka
} from './reportUi';

type AuditTab = 'profit_loss' | 'sales' | 'product_sales' | 'purchases' | 'expenses' | 'statement' | 'full_report';

export const AuditReportsView: React.FC = () => {
  const { sales, products, expenses, purchaseOrders, customerReturns, activeBusiness, currentUser, auditConfig, settings } = useApp();

  const [isConfigModalOpen, setIsConfigModalOpen] = useState(false);
  const isSuperAdmin = currentUser.role === 'super_admin';

  const [auditTab, setAuditTab] = useState<AuditTab>('profit_loss');
  // Special (referral) discounts come off net sales by default (switchable)
  const [lessSpecial] = useLessSpecial();
  const [categoryFilter, setCategoryFilter] = useState('all');
  const catActive = categoryFilter !== 'all' && (auditTab === 'product_sales' || auditTab === 'purchases');

  // Business Scope Filter (Combined or Separate Branches)
  const businessScope = activeBusiness; // follows the business switch in the top bar

  // Date Filter Range
  const [dateMode, setDateMode] = useState<'today' | 'this_month' | 'this_year' | 'custom' | 'all'>('this_month');
  const [fromDate, setFromDate] = useState<string>(() => {
    const d = new Date();
    d.setDate(1);
    return d.toISOString().split('T')[0];
  });
  const [toDate, setToDate] = useState<string>(() => new Date().toISOString().split('T')[0]);

  const todayStr = useMemo(() => new Date().toISOString().split('T')[0], []);
  const thisMonthPrefix = useMemo(() => new Date().toISOString().substring(0, 7), []);
  const thisYearPrefix = useMemo(() => new Date().toISOString().substring(0, 4), []);

  // Search states inside audit views
  const [salesSearch, setSalesSearch] = useState('');
  const [productSearch, setProductSearch] = useState('');
  const [purchaseSearch, setPurchaseSearch] = useState('');
  const [expenseSearch, setExpenseSearch] = useState('');

  // Expandable inspectors
  const [expandedSaleId, setExpandedSaleId] = useState<string | null>(null);

  // 1. Audited Sales Pool (Filtered according to Super Admin Tax Config, Business Scope & Date Range)
  const auditedSalesList = useMemo(() => {
    let pool = sales.filter((s) => {
      // Drafts are unposted: no stock moved, no money taken. They are never sales.
      if (s.isDraft) return false;

      if (businessScope !== 'all' && s.business !== businessScope) return false;

      const dateStr = s.createdAt.substring(0, 10);
      if (dateMode === 'today' && dateStr !== todayStr) return false;
      if (dateMode === 'this_month' && !dateStr.startsWith(thisMonthPrefix)) return false;
      if (dateMode === 'this_year' && !dateStr.startsWith(thisYearPrefix)) return false;
      if (dateMode === 'custom') {
        if (fromDate && dateStr < fromDate) return false;
        if (toDate && dateStr > toDate) return false;
      }
      return true;
    });

    // Installment filter
    if (!auditConfig.includeInstallmentSales) {
      pool = pool.filter((s) => !s.isInstallment);
    }

    // Category & Brand filter
    if (auditConfig.allowedCategories && auditConfig.allowedCategories.length > 0) {
      pool = pool.filter((s) =>
        s.items.some((i) => auditConfig.allowedCategories.includes(i.category || 'General'))
      );
    }

    if (auditConfig.allowedBrands && auditConfig.allowedBrands.length > 0) {
      pool = pool.filter((s) =>
        s.items.some((i) => auditConfig.allowedBrands.includes(i.brand))
      );
    }

    // Apply Sales Volume Percentage ratio
    const pct = auditConfig.salesPercentageToInclude ?? 50;
    const targetCount = Math.max(1, Math.ceil((pool.length * pct) / 100));
    let sliced = pool.slice(0, targetCount);

    // Apply Sales Count Cap
    const maxCount = auditConfig.maxSalesCountToInclude ?? 20;
    if (maxCount > 0 && sliced.length > maxCount) {
      sliced = sliced.slice(0, maxCount);
    }

    // Search filter
    if (salesSearch.trim()) {
      const q = salesSearch.toLowerCase();
      sliced = sliced.filter(
        (s) =>
          s.id.toLowerCase().includes(q) ||
          s.customerName.toLowerCase().includes(q) ||
          s.customerPhone.includes(q) ||
          s.items.some((i) => i.productName.toLowerCase().includes(q))
      );
    }

    return sliced;
  }, [sales, businessScope, dateMode, todayStr, thisMonthPrefix, thisYearPrefix, fromDate, toDate, auditConfig, salesSearch]);

  // 2. Product-Wise Tax Sales List
  const auditedProductSalesList = useMemo(() => {
    const map: Record<string, {
      id: string;
      name: string;
      brand: string;
      category: string;
      stockQty: number;
      qtySold: number;
      revenue: number;
      cogs: number;
      netProfit: number;
    }> = {};

    // Build from what actually sold, using the invoice line snapshots. Driving this
    // from the sales (rather than from a slice of the catalogue) means every audited
    // sale is counted, including products since deleted or renamed.
    auditedSalesList.forEach((s) => {
      s.items.forEach((item) => {
        const product = products.find((p) => p.id === item.productId);

        if (!map[item.productId]) {
          map[item.productId] = {
            id: item.productId,
            name: item.productName || product?.name || 'Unknown Product',
            brand: item.brand || product?.brand || 'Generic',
            category: item.category || product?.category || 'General',
            stockQty: product?.stockQty ?? 0,
            qtySold: 0,
            revenue: 0,
            cogs: 0,
            netProfit: 0
          };
        }

        map[item.productId].qtySold += item.quantity;
        map[item.productId].revenue += item.total;
        const c = item.costPrice * item.quantity;
        map[item.productId].cogs += c;
        map[item.productId].netProfit += item.total - c;
      });
    });

    // Sales-only report: a product that did not sell has no place in it
    let list = Object.values(map).filter((p) => p.qtySold > 0);

    // Audit scoping by category / brand
    if (auditConfig.allowedCategories && auditConfig.allowedCategories.length > 0) {
      list = list.filter((p) => auditConfig.allowedCategories.includes(p.category || 'General'));
    }

    if (auditConfig.allowedBrands && auditConfig.allowedBrands.length > 0) {
      list = list.filter((p) => auditConfig.allowedBrands.includes(p.brand));
    }

    if (catActive) list = list.filter((p) => (p.category || 'General').toLowerCase() === categoryFilter.toLowerCase());

    if (productSearch.trim()) {
      const q = productSearch.toLowerCase();
      list = list.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.brand.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q)
      );
    }

    list.sort((a, b) => b.revenue - a.revenue || b.qtySold - a.qtySold);

    // Cap LAST, so it keeps the top sellers by revenue instead of an arbitrary
    // slice of the catalogue in storage order.
    const maxProds = auditConfig.maxProductCountToInclude ?? 20;
    if (maxProds > 0 && list.length > maxProds) {
      list = list.slice(0, maxProds);
    }

    return list;
  }, [products, auditedSalesList, businessScope, auditConfig, productSearch, catActive, categoryFilter]);

  // 3. Audited Purchases List
  const auditedPurchaseOrdersList = useMemo(() => {
    let pool = purchaseOrders.filter((po) => {
      if (businessScope !== 'all' && po.business !== businessScope) return false;

      const dateStr = po.createdAt.substring(0, 10);
      if (dateMode === 'today' && dateStr !== todayStr) return false;
      if (dateMode === 'this_month' && !dateStr.startsWith(thisMonthPrefix)) return false;
      if (dateMode === 'this_year' && !dateStr.startsWith(thisYearPrefix)) return false;
      if (dateMode === 'custom') {
        if (fromDate && dateStr < fromDate) return false;
        if (toDate && dateStr > toDate) return false;
      }
      return true;
    });

    const pct = auditConfig.purchasePercentageToInclude ?? 50;
    const targetCount = Math.max(1, Math.ceil((pool.length * pct) / 100));
    let sliced = pool.slice(0, targetCount);

    const maxCount = auditConfig.maxPurchaseCountToInclude ?? 10;
    if (maxCount > 0 && sliced.length > maxCount) {
      sliced = sliced.slice(0, maxCount);
    }

    if (purchaseSearch.trim()) {
      const q = purchaseSearch.toLowerCase();
      sliced = sliced.filter(
        (po) =>
          po.id.toLowerCase().includes(q) ||
          po.supplierName.toLowerCase().includes(q) ||
          po.items.some((i) => i.productName.toLowerCase().includes(q))
      );
    }

    return catActive ? sliced.filter((po) => po.items.some((it) => (it.category || 'General').toLowerCase() === categoryFilter.toLowerCase())) : sliced;
  }, [purchaseOrders, businessScope, dateMode, todayStr, thisMonthPrefix, thisYearPrefix, fromDate, toDate, auditConfig, purchaseSearch, catActive, categoryFilter]);

  /**
   * Every purchased product line across the audited POs, flattened so the report
   * shows what was actually bought rather than a per-PO item count.
   */
  const auditedPurchaseLineItems = useMemo(() => {
    return auditedPurchaseOrdersList.flatMap((po) =>
      po.items.map((item, idx) => ({
        key: `${po.id}_${idx}`,
        poId: po.id,
        date: po.createdAt,
        supplierName: po.supplierName,
        business: po.business,
        paymentStatus: po.paymentStatus,
        productName: item.productName,
        sku: item.sku || '',
        brand: item.brand || '',
        category: item.category || '',
        unit: item.unit || 'Pcs',
        quantity: item.quantity,
        costPrice: item.costPrice,
        totalCost: item.totalCost ?? item.quantity * item.costPrice
      }))
    ).filter((l) => !catActive || (l.category || 'General').toLowerCase() === categoryFilter.toLowerCase());
  }, [auditedPurchaseOrdersList, catActive, categoryFilter]);

  const auditedPurchaseUnits = useMemo(
    () => auditedPurchaseLineItems.reduce((sum, l) => sum + l.quantity, 0),
    [auditedPurchaseLineItems]
  );

  // 4. Audited Expenses List
  const auditedExpensesList = useMemo(() => {
    let pool = expenses.filter((e) => {
      if (businessScope !== 'all' && e.business !== businessScope) return false;

      const dateStr = e.date.substring(0, 10);
      if (dateMode === 'today' && dateStr !== todayStr) return false;
      if (dateMode === 'this_month' && !dateStr.startsWith(thisMonthPrefix)) return false;
      if (dateMode === 'this_year' && !dateStr.startsWith(thisYearPrefix)) return false;
      if (dateMode === 'custom') {
        if (fromDate && dateStr < fromDate) return false;
        if (toDate && dateStr > toDate) return false;
      }
      return true;
    });

    let totalRaw = pool.reduce((acc, e) => acc + e.amount, 0);
    const maxCap = auditConfig.maxMonthlyExpenseCap ?? 100000;

    let processed = pool;
    if (totalRaw > maxCap && totalRaw > 0) {
      const scale = maxCap / totalRaw;
      processed = pool.map((e) => ({ ...e, amount: Math.round(e.amount * scale) }));
    }

    if (expenseSearch.trim()) {
      const q = expenseSearch.toLowerCase();
      processed = processed.filter(
        (e) =>
          e.title.toLowerCase().includes(q) ||
          e.category.toLowerCase().includes(q) ||
          (e.vendorName || '').toLowerCase().includes(q)
      );
    }

    return processed;
  }, [expenses, businessScope, dateMode, todayStr, thisMonthPrefix, thisYearPrefix, fromDate, toDate, auditConfig, expenseSearch]);

  // Financial aggregates for Tax Purpose
  const auditedInvoiceIds = useMemo(() => new Set(auditedSalesList.map((s) => s.id)), [auditedSalesList]);
  const auditedReturnsList = useMemo(() => {
    return customerReturns.filter(
      (r) => (businessScope === 'all' ? true : r.business === businessScope) && auditedInvoiceIds.has(r.invoiceId)
    );
  }, [customerReturns, businessScope, auditedInvoiceIds]);

  const auditGrossSales = auditedSalesList.reduce((acc, s) => acc + s.grandTotal, 0);
  const auditReturnsTotal = auditedReturnsList.reduce((acc, r) => acc + r.totalRefundAmount, 0);
  const auditSpecial = lessSpecial ? auditedSalesList.reduce((acc, s) => acc + (s.specialDiscount || 0), 0) : 0;
  const auditRevenue = auditGrossSales - auditReturnsTotal - auditSpecial;
  const auditCOGS = auditedSalesList.reduce((acc, s) => acc + s.totalCost, 0);
  const profitMultiplier = auditConfig.profitMarginMultiplier ?? 0.8;
  const auditGrossProfit = (auditRevenue - auditCOGS) * profitMultiplier;
  const auditExpensesTotal = auditedExpensesList.reduce((acc, e) => acc + e.amount, 0);
  const auditNetProfit = auditGrossProfit - auditExpensesTotal;
  const auditPurchasesTotal = auditedPurchaseOrdersList.reduce((acc, po) => acc + po.totalCost, 0);

  const getDateFilterLabel = () => periodText(dateMode, fromDate, toDate) + (catActive ? `, ${categoryFilter}` : '');

  const handleExportTaxExcel = () => {
    const salesData = auditedSalesList.map((s) => ({
      TaxInvoiceNo: s.id,
      Date: s.createdAt,
      CustomerName: s.customerName,
      Branch: s.business === 'amanot_electronics' ? 'Amanot Electronics' : 'Amanot Enterprise',
      ReportedTotalBDT: s.grandTotal,
      ReportedPaidBDT: s.paidAmount,
      ReportedCostBDT: s.totalCost,
      PaymentStatus: s.paymentStatus
    }));

    const productData = auditedProductSalesList.map((p) => ({
      ProductName: p.name,
      Brand: p.brand,
      Category: p.category,
      AvailableStock: p.stockQty,
      ReportedUnitsSold: p.qtySold,
      ReportedRevenueBDT: p.revenue,
      ReportedCostBDT: p.cogs,
      ReportedProfitBDT: p.netProfit
    }));

    const purchaseData = auditedPurchaseOrdersList.map((po) => ({
      PurchaseOrderNo: po.id,
      Date: formatDate(po.createdAt),
      Supplier: po.supplierName,
      Branch: po.business === 'amanot_electronics' ? 'Amanot Electronics' : 'Amanot Enterprise',
      ItemLines: po.items.length,
      UnitsPurchased: po.items.reduce((sum, i) => sum + i.quantity, 0),
      ReportedTotalCostBDT: po.totalCost,
      ReportedPaidBDT: po.paidAmount,
      Status: po.paymentStatus
    }));

    // Every purchased product line, one row each
    const purchaseItemData = auditedPurchaseLineItems.map((l) => ({
      PurchaseOrderNo: l.poId,
      Date: formatDate(l.date),
      Supplier: l.supplierName,
      Branch: l.business === 'amanot_electronics' ? 'Amanot Electronics' : 'Amanot Enterprise',
      ProductName: l.productName,
      SKU: l.sku,
      Brand: l.brand,
      Category: l.category,
      Quantity: l.quantity,
      Unit: l.unit,
      UnitCostBDT: l.costPrice,
      LineTotalBDT: l.totalCost,
      PaymentStatus: l.paymentStatus
    }));

    const expenseData = auditedExpensesList.map((e) => ({
      ExpenseTitle: e.title,
      Category: e.category,
      Date: e.date,
      Branch: e.business === 'amanot_electronics' ? 'Amanot Electronics' : 'Amanot Enterprise',
      ReportedAmountBDT: e.amount
    }));

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(salesData), 'Tax_Sales_Audit');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(productData), 'Tax_Product_Wise_Sales');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(purchaseData), 'Tax_Purchases_Audit');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(purchaseItemData), 'Tax_Purchased_Products');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(expenseData), 'Tax_Expenses_Audit');

    XLSX.writeFile(wb, `Tax_Filing_Audit_Report_${businessScope}_${todayStr}.xlsx`);
  };

  const scopeName =
    businessScope === 'all'
      ? 'All Group Branches Combined'
      : businessScope === 'amanot_electronics'
      ? 'Amanot Electronics'
      : 'Amanot Enterprise';

  const branchLabel = (b: BusinessType) =>
    b === 'amanot_electronics' ? 'Amanot Electronics' : 'Amanot Enterprise';

  // Every audit filter's content assembled as titled sections (used by both PDF & Print).
  /** Audited pools shared by the on-screen statement and its PDF/print output. */
  const statementInput = {
    sales: auditedSalesList,
    purchaseOrders: auditedPurchaseOrdersList,
    expenses: auditedExpensesList,
    customerReturns: auditedReturnsList,
    profitMarginMultiplier: auditConfig.profitMarginMultiplier ?? 0.8,
    lessSpecial
  };

  const money = (n: number) => taka(n);

  /** Sections for the full statement (summary first, then every transaction). */
  const buildStatementSections = (): ReportSection[] => {
    const entries = buildStatementEntries(statementInput);
    const t = buildStatementTotals(statementInput);
    return [
      {
        heading: 'Summary',
        tableHeaders: ['', 'Amount'],
        tableData: [
          ...statementSummaryRows(t).map(([label, value]) => [label, money(value)]),
          ['Purchases, not counted in profit', money(t.totalPurchase)]
        ]
      },
      {
        heading: 'Transactions',
        tableHeaders: ['Date', 'Type', 'Reference', 'Details', 'In', 'Out', 'Balance'],
        tableData: [
          ...entries.map((e) => [
            formatDate(e.date),
            STATEMENT_TYPE_LABEL[e.type],
            e.reference,
            e.particulars,
            e.credit > 0 ? money(e.credit) : '',
            e.debit > 0 ? money(e.debit) : '',
            money(e.balance)
          ]),
          ['Total', '', '', `${entries.length} entries`, money(t.totalCredit), money(t.totalDebit), money(t.netMovement)]
        ]
      }
    ];
  };

  const multiplierLabel = `${Math.round((auditConfig.profitMarginMultiplier ?? 0.8) * 100)}%`;
  const auditSections: Record<'profit_loss' | 'sales' | 'product_sales' | 'purchases' | 'purchase_lines' | 'expenses', () => ReportSection> = {
    profit_loss: () => ({
      heading: 'Profit and loss',
      tableHeaders: ['', 'Amount'],
      tableData: [
        ['Sales', money(auditGrossSales)],
        ['Returns refunded', money(-auditReturnsTotal)],
        ...(auditSpecial > 0 ? [['Special discounts', money(-auditSpecial)]] : []),
        ['Net sales', money(auditRevenue)],
        ['Cost of goods sold', money(-auditCOGS)],
        [`Gross profit, counted at ${multiplierLabel}`, money(auditGrossProfit)],
        ['Operating expenses', money(-auditExpensesTotal)],
        ['Net profit (taxable)', money(auditNetProfit)]
      ]
    }),
    sales: () => ({
      heading: 'Sales',
      tableHeaders: ['Invoice', 'Date', 'Customer', 'Branch', 'Total', 'Paid', 'Status'],
      tableData: [
        ...auditedSalesList.map((s) => [
          s.id, formatDate(s.createdAt), s.customerName, branchLabel(s.business),
          money(s.grandTotal), money(s.paidAmount), s.paymentStatus.charAt(0).toUpperCase() + s.paymentStatus.slice(1)
        ]),
        ['Total', `${auditedSalesList.length} invoices`, '', '', money(auditGrossSales), money(total(auditedSalesList.map((s) => s.paidAmount))), '']
      ]
    }),
    product_sales: () => ({
      heading: 'Sales by product',
      tableHeaders: ['Product', 'Brand', 'Category', 'Units', 'Sales', 'Cost', 'Profit'],
      tableData: [
        ...auditedProductSalesList.map((p) => [p.name, p.brand, p.category, String(p.qtySold), money(p.revenue), money(p.cogs), money(p.netProfit)]),
        [
          'Total', '', '',
          String(total(auditedProductSalesList.map((p) => p.qtySold))),
          money(total(auditedProductSalesList.map((p) => p.revenue))),
          money(total(auditedProductSalesList.map((p) => p.cogs))),
          money(total(auditedProductSalesList.map((p) => p.netProfit)))
        ]
      ]
    }),
    purchases: () => ({
      heading: 'Purchases',
      tableHeaders: ['Order', 'Date', 'Supplier', 'Branch', 'Value', 'Paid', 'Status'],
      tableData: [
        ...auditedPurchaseOrdersList.map((po) => [
          po.orderNo || po.id, formatDate(po.createdAt), po.supplierName, branchLabel(po.business),
          money(po.totalCost), money(po.paidAmount), po.paymentStatus.charAt(0).toUpperCase() + po.paymentStatus.slice(1)
        ]),
        ['Total', `${auditedPurchaseOrdersList.length} orders`, '', '', money(auditPurchasesTotal), money(total(auditedPurchaseOrdersList.map((po) => po.paidAmount))), '']
      ]
    }),
    purchase_lines: () => ({
      heading: 'Purchased products',
      tableHeaders: ['Order', 'Date', 'Supplier', 'Product', 'Qty', 'Unit cost', 'Total'],
      tableData: [
        ...auditedPurchaseLineItems.map((l) => [
          auditedPurchaseOrdersList.find((po) => po.id === l.poId)?.orderNo || l.poId,
          formatDate(l.date), l.supplierName, l.productName, String(l.quantity), money(l.costPrice), money(l.totalCost)
        ]),
        ['Total', '', '', '', String(auditedPurchaseUnits), '', money(total(auditedPurchaseLineItems.map((l) => l.totalCost)))]
      ]
    }),
    expenses: () => ({
      heading: 'Expenses',
      tableHeaders: ['Expense', 'Category', 'Date', 'Branch', 'Amount'],
      tableData: [
        ...auditedExpensesList.map((e) => [e.title, e.category, formatDate(e.date), branchLabel(e.business), money(e.amount)]),
        ['Total', `${auditedExpensesList.length} entries`, '', '', money(auditExpensesTotal)]
      ]
    })
  };

  /** Each tab exports its own content; the filing pack bundles everything. */
  const getExportSpec = (): { title: string; fileTag: string; sections: ReportSection[] } => {
    const title = auditTitle;
    const fileTag = title.replace(/[^a-zA-Z0-9]+/g, '_');
    const S = auditSections;
    switch (auditTab) {
      case 'profit_loss':
        return { title, fileTag, sections: [S.profit_loss()] };
      case 'sales':
        return { title, fileTag, sections: [S.sales()] };
      case 'product_sales':
        return { title, fileTag, sections: [S.product_sales()] };
      case 'purchases':
        return { title, fileTag, sections: [S.purchases(), S.purchase_lines()] };
      case 'expenses':
        return { title, fileTag, sections: [S.expenses()] };
      case 'statement':
        return { title, fileTag, sections: buildStatementSections() };
      case 'full_report':
      default:
        return {
          title,
          fileTag,
          sections: [S.profit_loss(), S.sales(), S.product_sales(), S.purchases(), S.purchase_lines(), S.expenses(), ...buildStatementSections()]
        };
    }
  };

  const handleExportTaxPDF = () => {
    const { title, fileTag, sections } = getExportSpec();
    generateBrandedReportPDF({
      title,
      businessScope,
      dateFilterText: getDateFilterLabel(),
      generatedBy: currentUser.name,
      settings,
      summaryMetrics: (auditFigures.length ? auditFigures : mainFigures).map((f) => ({ label: f.label, value: f.value })),
      sections,
      fileName: `Amanot_Audit_${fileTag}_${todayStr}.pdf`
    });
  };

  // Print ALL five audit filters (not just the active tab) via a hidden iframe.
  const handlePrintAll = () => {
    const esc = (v: unknown) =>
      String(v ?? '').replace(/[&<>]/g, (c) => (({ '&': '&amp;', '<': '&lt;', '>': '&gt;' } as Record<string, string>)[c]));
    // Print what is on screen — only the full report prints every section
    const { title: printTitle, sections } = getExportSpec();
    const isNum = (v: unknown) => /^[-−+]?\s*৳?\s*[-−]?[\d,]+(\.\d+)?\s*%?$/.test(String(v ?? '').trim());
    const sectionsHtml = sections
      .map((sec) => {
        const numCols = sec.tableHeaders.map((_, c) => {
          const cells = sec.tableData.map((r) => r[c]).filter((v) => String(v ?? '').trim() !== '');
          return cells.length > 0 && cells.filter(isNum).length / cells.length >= 0.7;
        });
        const rows = sec.tableData.length
          ? sec.tableData
              .map((row) => {
                const total = /^(total|net\b|net profit|net loss|net sales)/i.test(String(row[0] ?? '').trim());
                return `<tr${total ? ' class="t"' : ''}>${row.map((c, i) => `<td${numCols[i] ? ' class="n"' : ''}>${esc(c)}</td>`).join('')}</tr>`;
              })
              .join('')
          : `<tr><td class="empty" colspan="${sec.tableHeaders.length}">Nothing recorded for this period.</td></tr>`;
        return `
        ${sections.length > 1 ? `<h2>${esc(sec.heading)}</h2>` : ''}
        <table>
          <thead><tr>${sec.tableHeaders.map((h, i) => `<th${numCols[i] ? ' class="n"' : ''}>${esc(h)}</th>`).join('')}</tr></thead>
          <tbody>${rows}</tbody>
        </table>`;
      })
      .join('');

    const figs = (auditFigures.length ? auditFigures : mainFigures)
      .map((f) => `<div class="fig"><span>${esc(f.label)}</span><b>${esc(f.value)}</b></div>`)
      .join('');
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(printTitle)}</title>
      <style>
        *{box-sizing:border-box}
        body{font-family:-apple-system,"Segoe UI",Roboto,Arial,sans-serif;color:#16181d;margin:0;font-size:11px}
        .lh{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:1px solid #e6e7ea;padding-bottom:10px}
        .lh b{font-size:14px}.lh span,.lh small{color:#6b7280;display:block;font-size:10px;margin-top:2px}
        .lh .r{text-align:right}
        h1{font-size:20px;margin:18px 0 2px;font-weight:600}
        .meta{color:#6b7280;margin:0 0 14px}
        .figs{display:flex;border-top:1px solid #e6e7ea;border-bottom:1px solid #e6e7ea;margin-bottom:18px}
        .fig{flex:1;padding:8px 12px}.fig:first-child{padding-left:0}.fig+.fig{border-left:1px solid #e6e7ea}
        .fig span{display:block;color:#6b7280;font-size:10px}.fig b{display:block;font-size:15px;margin-top:3px}
        h2{font-size:13px;margin:20px 0 6px;font-weight:600;page-break-after:avoid}
        table{width:100%;border-collapse:collapse;margin-bottom:8px}
        th{color:#6b7280;font-weight:600;font-size:10px;text-align:left;border-bottom:1px solid #d9dbe0;padding:5px 6px}
        td{border-bottom:1px solid #f0f1f3;padding:5px 6px;vertical-align:top}
        td.n,th.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
        tr.t td{font-weight:600;background:#f6f7f9;border-bottom:0}
        td.empty{color:#9ca3af;text-align:center;padding:10px}
        tr{page-break-inside:avoid}
        .sign{display:flex;justify-content:space-between;margin-top:48px;color:#6b7280}
        .sign div{width:44%;border-top:1px solid #9ca3af;padding-top:4px}
        @media print{@page{margin:14mm}}
      </style></head>
      <body>
        <div class="lh">
          <div><b>${esc(businessScope === 'all' ? 'Amanot Group' : scopeName)}</b><span>${esc(settings.amanotElectronicsPhone || '')}</span></div>
          <div class="r"><small>Generated ${esc(new Date().toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }))}</small><small>By ${esc(currentUser.name)}</small></div>
        </div>
        <h1>${esc(printTitle)}</h1>
        <p class="meta">${esc(getDateFilterLabel())}, ${esc(scopeText(businessScope).toLowerCase())}</p>
        <div class="figs">${figs}</div>
        ${sectionsHtml}
        <div class="sign"><div>Prepared by ${esc(currentUser.name)}</div><div>Approved by</div></div>
      </body></html>`;

    const iframe = document.createElement('iframe');
    iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
    document.body.appendChild(iframe);
    const idoc = iframe.contentWindow?.document;
    if (!idoc) {
      document.body.removeChild(iframe);
      return;
    }
    idoc.open();
    idoc.write(html);
    idoc.close();
    setTimeout(() => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } finally {
        setTimeout(() => {
          if (iframe.parentNode) document.body.removeChild(iframe);
        }, 1000);
      }
    }, 300);
  };

  const auditGroups: RailGroup<AuditTab>[] = [
    {
      name: 'Statements',
      items: [
        { id: 'profit_loss', label: 'Profit and loss' },
        { id: 'statement', label: 'Full statement' },
        { id: 'full_report', label: 'Complete filing pack' }
      ]
    },
    {
      name: 'Details',
      items: [
        { id: 'sales', label: 'Sales' },
        { id: 'product_sales', label: 'Sales by product' },
        { id: 'purchases', label: 'Purchases' },
        { id: 'expenses', label: 'Expenses' }
      ]
    }
  ];
  const auditCategoryOptions = (() => {
    const set = new Set<string>();
    sales.forEach((sale) => (businessScope === 'all' || sale.business === businessScope) && sale.items.forEach((i) => i.category && set.add(i.category.trim())));
    purchaseOrders.forEach((po) => (businessScope === 'all' || po.business === businessScope) && po.items.forEach((i) => i.category && set.add(i.category.trim())));
    return [...set].sort((a, b) => a.localeCompare(b));
  })();
  const auditTitle = auditGroups.flatMap((g) => g.items).find((i) => i.id === auditTab)?.label || 'Audit report';
  const multiplierPct = Math.round((auditConfig.profitMarginMultiplier ?? 0.8) * 100);
  const mainFigures: FigureItem[] = [
    { label: 'Sales', value: taka(auditRevenue), sub: `${auditedSalesList.length} invoices` },
    { label: 'Cost of goods', value: taka(auditCOGS) },
    { label: 'Expenses', value: taka(auditExpensesTotal) },
    { label: 'Taxable profit', value: taka(auditNetProfit), tone: auditNetProfit < 0 ? 'loss' : undefined }
  ];
  const auditFigures: FigureItem[] =
    auditTab === 'sales'
      ? [
          { label: 'Sales', value: taka(auditGrossSales) },
          { label: 'Invoices', value: String(auditedSalesList.length) },
          { label: 'Returns', value: taka(auditReturnsTotal) }
        ]
      : auditTab === 'product_sales'
      ? [
          { label: 'Products', value: String(auditedProductSalesList.length) },
          { label: 'Units sold', value: total(auditedProductSalesList.map((p) => p.qtySold)).toLocaleString() },
          { label: 'Sales', value: taka(total(auditedProductSalesList.map((p) => p.revenue))) }
        ]
      : auditTab === 'purchases' && catActive
      ? [
          { label: 'Purchased', value: taka(total(auditedPurchaseLineItems.map((l) => l.totalCost))) },
          { label: 'Orders', value: String(new Set(auditedPurchaseLineItems.map((l) => l.poId)).size) },
          { label: 'Units', value: auditedPurchaseUnits.toLocaleString() }
        ]
      : auditTab === 'purchases'
      ? [
          { label: 'Purchases', value: taka(auditPurchasesTotal) },
          { label: 'Orders', value: String(auditedPurchaseOrdersList.length) },
          { label: 'Units', value: auditedPurchaseUnits.toLocaleString() }
        ]
      : auditTab === 'expenses'
      ? [
          { label: 'Expenses', value: taka(auditExpensesTotal) },
          { label: 'Entries', value: String(auditedExpensesList.length) },
          { label: 'Monthly limit', value: taka(auditConfig.maxMonthlyExpenseCap ?? 100000) }
        ]
      : auditTab === 'statement'
      ? []
      : mainFigures;

  return (
    <div className="rpt pb-12">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <h1 className="text-[22px] font-semibold tracking-tight" style={{ color: RC.ink }}>
          Audit reports
        </h1>
        {isSuperAdmin && (
          <button type="button" onClick={() => setIsConfigModalOpen(true)} className="rpt-btn inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-[13px] font-medium">
            <SlidersHorizontal className="w-4 h-4" aria-hidden />
            Audit rules
          </button>
        )}
      </div>

      <div className="flex flex-col lg:flex-row gap-6 lg:gap-8">
        <ReportRail groups={auditGroups} value={auditTab} onChange={setAuditTab} />

        <div className="flex-1 min-w-0">
          <ReportHeader
            title={auditTitle}
            meta={`${getDateFilterLabel()}, ${scopeText(businessScope).toLowerCase()}`}
            actions={
              <>
                <ToolButton kind="print" onClick={handlePrintAll}>
                  Print
                </ToolButton>
                <ToolButton kind="pdf" onClick={handleExportTaxPDF} primary>
                  Download PDF
                </ToolButton>
              </>
            }
          >
            <Segmented label="Period" value={dateMode} options={PERIODS} onChange={(v) => setDateMode(v)} />
            {dateMode === 'custom' && <DateRange from={fromDate} to={toDate} onFrom={setFromDate} onTo={setToDate} />}
            {(auditTab === 'profit_loss' || auditTab === 'statement' || auditTab === 'full_report') && <SpecialDiscountSwitch />}
            {(auditTab === 'product_sales' || auditTab === 'purchases') && (
              <select aria-label="Category" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} className="rpt-input h-8 px-2.5 text-[13px]">
                <option value="all">All categories</option>
                {auditCategoryOptions.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            )}
          </ReportHeader>

          <p className="-mt-2 mb-5 text-[12.5px] leading-relaxed" style={{ color: RC.muted }}>
            Counts {auditConfig.salesPercentageToInclude ?? 50}% of sales (up to {auditConfig.maxSalesCountToInclude ?? 20}),{' '}
            {auditConfig.purchasePercentageToInclude ?? 50}% of purchases, expenses up to {taka(auditConfig.maxMonthlyExpenseCap ?? 100000)} a month,
            and {multiplierPct}% of gross profit.
            {auditConfig.allowedCategories?.length ? ` Categories: ${auditConfig.allowedCategories.join(', ')}.` : ''}
          </p>

          <FigureStrip items={auditFigures} />

      {auditTab === 'profit_loss' && (
        <section className="rpt-statement overflow-hidden bg-white border rounded-xl" style={{ borderColor: RC.line }}>
          <StatementRow label="Sales" value={auditGrossSales} />
          {auditReturnsTotal > 0 && <StatementRow label="Returns refunded" value={-auditReturnsTotal} indent />}
          {auditSpecial > 0 && <StatementRow label="Special discounts" value={-auditSpecial} indent />}
          <StatementRow label="Net sales" value={auditRevenue} total />
          <StatementRow label="Cost of goods sold" value={-auditCOGS} indent />
          <StatementRow label={`Gross profit, counted at ${multiplierPct}%`} value={auditGrossProfit} total />
          <StatementRow label="Operating expenses" value={-auditExpensesTotal} indent />
          <StatementRow label="Taxable profit" value={auditNetProfit} grand />
        </section>
      )}
      {/* 2. TAX SALES INVOICES AUDIT */}
      {auditTab === 'sales' && (
        <div className="rpt-body space-y-5">
          <div className="rpt-tools flex flex-wrap items-center gap-2">

            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                placeholder="Search tax invoice #, customer..."
                value={salesSearch}
                onChange={(e) => setSalesSearch(e.target.value)}
                className="pl-9 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium w-64 focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-slate-100 font-bold text-slate-700 border-b">
                <tr>
                  <th className="p-3 w-8"></th>
                  <th className="p-3">Invoice</th>
                  <th className="p-3">Customer</th>
                  <th className="p-3">Branch</th>
                  <th className="p-3 text-right">Total</th>
                  <th className="p-3 text-right">Paid</th>
                  <th className="p-3 text-right">Cost</th>
                  <th className="p-3 text-center">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 font-mono">
                {auditedSalesList.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-6 text-center text-slate-500 font-sans text-xs">
                      No sales invoices matched tax audit rules.
                    </td>
                  </tr>
                ) : (
                  auditedSalesList.map((s) => {
                    const isExpanded = expandedSaleId === s.id;
                    return (
                      <React.Fragment key={s.id}>
                        <tr
                          onClick={() => setExpandedSaleId(isExpanded ? null : s.id)}
                          className="hover:bg-slate-50 cursor-pointer transition"
                        >
                          <td className="p-3 text-slate-400">
                            {isExpanded ? <ChevronDown className="w-4 h-4 text-indigo-600" /> : <ChevronRight className="w-4 h-4" />}
                          </td>
                          <td className="p-3 font-sans">
                            <span className="font-bold font-mono text-indigo-700 block">{s.id}</span>
                            <span className="text-[10px] text-slate-400 font-mono">{s.createdAt}</span>
                          </td>
                          <td className="p-3 font-sans">
                            <div className="font-bold text-slate-900">{s.customerName}</div>
                            <div className="text-[10px] text-slate-500">{s.customerPhone}</div>
                          </td>
                          <td className="p-3 font-sans">
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                              {s.business === 'amanot_electronics' ? 'Electronics' : 'Enterprise'}
                            </span>
                          </td>
                          <td className="p-3 text-right font-bold text-slate-900">৳{s.grandTotal.toLocaleString()}</td>
                          <td className="p-3 text-right text-emerald-700 font-bold">৳{s.paidAmount.toLocaleString()}</td>
                          <td className="p-3 text-right text-slate-600">৳{s.totalCost.toLocaleString()}</td>
                          <td className="p-3 text-center font-sans">
                            <span className="bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded font-bold uppercase text-[10px]">
                              {s.paymentStatus}
                            </span>
                          </td>
                        </tr>

                        {isExpanded && (
                          <tr className="bg-indigo-50/50 font-sans">
                            <td colSpan={8} className="p-4 border-t border-b border-indigo-200">
                              <div className="space-y-2">
                                <h4 className="text-xs font-bold text-indigo-900 uppercase">
                                  Items Included in Invoice {s.id}:
                                </h4>
                                <table className="w-full text-left text-[11px] bg-white border border-slate-200 rounded-lg">
                                  <thead className="bg-slate-100 text-slate-700 font-bold border-b">
                                    <tr>
                                      <th className="p-2">Product</th>
                                      <th className="p-2">Brand</th>
                                      <th className="p-2">Category</th>
                                      <th className="p-2 text-center">Qty</th>
                                      <th className="p-2 text-right">Price</th>
                                      <th className="p-2 text-right">Total</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y font-mono">
                                    {s.items.map((item, idx) => (
                                      <tr key={idx}>
                                        <td className="p-2 font-sans font-bold text-slate-900">{item.productName}</td>
                                        <td className="p-2 font-sans text-slate-600">{item.brand}</td>
                                        <td className="p-2 font-sans text-slate-500">{item.category || 'General'}</td>
                                        <td className="p-2 text-center font-bold">{item.quantity}</td>
                                        <td className="p-2 text-right">৳{item.unitPrice.toLocaleString()}</td>
                                        <td className="p-2 text-right font-bold text-slate-900">৳{item.total.toLocaleString()}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 3. PRODUCT-WISE TAX SALES & PROFIT AUDIT */}
      {auditTab === 'product_sales' && (
        <div className="rpt-body space-y-5">
          <div className="rpt-tools flex flex-wrap items-center gap-2">

            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                placeholder="Search product, brand, category..."
                value={productSearch}
                onChange={(e) => setProductSearch(e.target.value)}
                className="pl-9 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium w-64 focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-slate-100 font-bold text-slate-700 border-b">
                <tr>
                  <th className="p-3 text-center">#</th>
                  <th className="p-3">Product</th>
                  <th className="p-3">Brand</th>
                  <th className="p-3 text-center">In stock</th>
                  <th className="p-3 text-center">Units sold</th>
                  <th className="p-3 text-right">Sales</th>
                  <th className="p-3 text-right">Cost</th>
                  <th className="p-3 text-right">Profit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono">
                {auditedProductSalesList.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-6 text-center text-slate-500 font-sans text-xs">
                      No products matched selected categories.
                    </td>
                  </tr>
                ) : (
                  auditedProductSalesList.map((p, idx) => (
                    <tr key={p.id} className="hover:bg-slate-50 transition">
                      <td className="p-3 text-center font-bold text-slate-400">{idx + 1}</td>
                      <td className="p-3 font-sans font-bold text-slate-900">{p.name}</td>
                      <td className="p-3 font-sans">
                        <div>{p.brand}</div>
                        <div className="text-[10px] text-slate-400">{p.category}</div>
                      </td>
                      <td className="p-3 text-center font-bold">
                        <span className="px-2 py-0.5 bg-slate-100 rounded-full text-[10px]">
                          {p.stockQty} pcs
                        </span>
                      </td>
                      <td className="p-3 text-center font-bold text-indigo-700">{p.qtySold}</td>
                      <td className="p-3 text-right font-bold text-slate-900">৳{p.revenue.toLocaleString()}</td>
                      <td className="p-3 text-right text-slate-600">৳{p.cogs.toLocaleString()}</td>
                      <td className="p-3 text-right font-black text-emerald-600">৳{p.netProfit.toLocaleString()}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 4. TAX PURCHASE & PROCUREMENT SHOWINGS */}
      {auditTab === 'purchases' && (
        <div className="rpt-body space-y-5">
          <div className="rpt-tools flex flex-wrap items-center gap-2">

            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                placeholder="Search PO #, supplier..."
                value={purchaseSearch}
                onChange={(e) => setPurchaseSearch(e.target.value)}
                className="pl-9 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium w-64 focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-slate-100 font-bold text-slate-700 border-b">
                <tr>
                  <th className="p-3">Order</th>
                  <th className="p-3">Supplier</th>
                  <th className="p-3 text-center">Items</th>
                  <th className="p-3 text-right">Cost</th>
                  <th className="p-3 text-right">Paid</th>
                  <th className="p-3 text-center">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono">
                {auditedPurchaseOrdersList.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-6 text-center text-slate-500 font-sans text-xs">
                      No purchase orders matched tax ratio rules.
                    </td>
                  </tr>
                ) : (
                  auditedPurchaseOrdersList.map((po) => (
                    <tr key={po.id} className="hover:bg-slate-50 transition">
                      <td className="p-3 font-sans">
                        <span className="font-bold font-mono text-indigo-700 block">{po.id}</span>
                        <span className="text-[10px] text-slate-400 font-mono">{po.createdAt}</span>
                      </td>
                      <td className="p-3 font-sans font-bold text-slate-900">{po.supplierName}</td>
                      <td className="p-3 text-center font-bold">
                        {po.items.reduce((sum, i) => sum + i.quantity, 0)} pcs
                      </td>
                      <td className="p-3 text-right font-bold text-slate-900">৳{po.totalCost.toLocaleString()}</td>
                      <td className="p-3 text-right font-bold text-emerald-700">৳{po.paidAmount.toLocaleString()}</td>
                      <td className="p-3 text-center font-sans">
                        <span className="bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded font-bold uppercase text-[10px]">
                          {po.paymentStatus}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Full purchased-product breakdown across every audited PO */}
          <div className="space-y-2 pt-2">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-t pt-3">
              <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
                <Package className="w-4 h-4 text-indigo-600" />
                Products received ({auditedPurchaseUnits} units)
              </h3>
              <span className="text-[11px] font-bold text-slate-500">
                Every product on every reported PO
              </span>
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-slate-100 font-bold text-slate-700 border-b">
                  <tr>
                    <th className="p-3">Order</th>
                    <th className="p-3">Date</th>
                    <th className="p-3">Supplier</th>
                    <th className="p-3">Product</th>
                    <th className="p-3">Brand</th>
                    <th className="p-3 text-center">Qty</th>
                    <th className="p-3 text-right">Cost</th>
                    <th className="p-3 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {auditedPurchaseLineItems.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="p-6 text-center text-slate-500 text-xs">
                        No purchased products matched the audit filters.
                      </td>
                    </tr>
                  ) : (
                    auditedPurchaseLineItems.map((l) => (
                      <tr key={l.key} className="hover:bg-slate-50 transition">
                        <td className="p-3 font-mono font-bold text-indigo-700 whitespace-nowrap">{l.poId}</td>
                        <td className="p-3 font-mono text-slate-500 whitespace-nowrap">{formatDate(l.date)}</td>
                        <td className="p-3 font-bold text-slate-700">{l.supplierName}</td>
                        <td className="p-3 font-bold text-slate-900">
                          <div>{l.productName}</div>
                          {l.sku && <div className="text-[10px] font-mono text-slate-400">SKU: {l.sku}</div>}
                        </td>
                        <td className="p-3 text-slate-600">
                          {l.brand || '—'}
                          {l.category ? <span className="text-slate-400"> · {l.category}</span> : null}
                        </td>
                        <td className="p-3 text-center font-mono font-bold">
                          {l.quantity} {l.unit}
                        </td>
                        <td className="p-3 text-right font-mono">৳{l.costPrice.toLocaleString()}</td>
                        <td className="p-3 text-right font-mono font-black text-slate-900">
                          ৳{l.totalCost.toLocaleString()}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
                <tfoot className="bg-slate-50 font-bold text-slate-900 border-t">
                  <tr>
                    <td colSpan={5} className="p-3 text-right">Total Purchased:</td>
                    <td className="p-3 text-center font-mono">{auditedPurchaseUnits} pcs</td>
                    <td className="p-3"></td>
                    <td className="p-3 text-right font-mono font-black">
                      ৳{auditedPurchaseLineItems.reduce((s, l) => s + l.totalCost, 0).toLocaleString()}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 6. CONSOLIDATED BANK-STYLE STATEMENT (audited figures) */}
      {auditTab === 'statement' && (
        <div className="rpt-body space-y-5">
          <UnifiedStatementView
            sales={auditedSalesList}
            purchaseOrders={auditedPurchaseOrdersList}
            expenses={auditedExpensesList}
            customerReturns={auditedReturnsList}
            profitMarginMultiplier={auditConfig.profitMarginMultiplier ?? 0.8}
            periodLabel={getDateFilterLabel()}
            adjustedNote={`Reported figures only — gross profit scaled by ${auditConfig.profitMarginMultiplier ?? 0.8}x per audit config.`}
            accent="indigo"
          />
        </div>
      )}

      {/* 7. COMBINED COMPLIANCE DOCUMENT — every section in one export */}
      {auditTab === 'full_report' && (
        <div className="rpt-body space-y-5">


          <div className="space-y-2">
            <h3>What the PDF contains</h3>
            <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
              {[
                { label: 'Profit and loss', count: 'Summary' },
                { label: 'Sales', count: `${auditedSalesList.length} invoices` },
                { label: 'Sales by product', count: `${auditedProductSalesList.length} products` },
                { label: 'Purchases', count: `${auditedPurchaseOrdersList.length} orders` },
                { label: 'Purchased products', count: `${auditedPurchaseLineItems.length} lines` },
                { label: 'Expenses', count: `${auditedExpensesList.length} entries` },
                { label: 'Full statement', count: 'Every transaction' }
              ].map((row) => (
                <div key={row.label} className="flex items-center justify-between px-4 py-2.5">
                  <span className="text-[13.5px]" style={{ color: RC.ink }}>{row.label}</span>
                  <span className="text-[13px] tabular-nums" style={{ color: RC.muted }}>{row.count}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 5. TAX BUSINESS EXPENSE AUDIT */}
      {auditTab === 'expenses' && (
        <div className="rpt-body space-y-5">
          <div className="rpt-tools flex flex-wrap items-center gap-2">

            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                placeholder="Search expense title, category..."
                value={expenseSearch}
                onChange={(e) => setExpenseSearch(e.target.value)}
                className="pl-9 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium w-64 focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-slate-100 font-bold text-slate-700 border-b">
                <tr>
                  <th className="p-3">Voucher</th>
                  <th className="p-3">Expense</th>
                  <th className="p-3">Category</th>
                  <th className="p-3">Vendor</th>
                  <th className="p-3 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono">
                {auditedExpensesList.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-6 text-center text-slate-500 font-sans text-xs">
                      No expense vouchers present.
                    </td>
                  </tr>
                ) : (
                  auditedExpensesList.map((e) => (
                    <tr key={e.id} className="hover:bg-slate-50 transition">
                      <td className="p-3 font-sans">
                        <span className="font-bold font-mono text-indigo-700 block">{e.voucherNo || e.id}</span>
                        <span className="text-[10px] text-slate-400 font-mono">{e.date}</span>
                      </td>
                      <td className="p-3 font-sans font-bold text-slate-900">{e.title}</td>
                      <td className="p-3 font-sans">
                        <span className="px-2 py-0.5 bg-slate-100 rounded text-[10px] font-bold text-slate-700">
                          {e.category}
                        </span>
                      </td>
                      <td className="p-3 font-sans text-slate-600">{e.vendorName || '-'}</td>
                      <td className="p-3 text-right font-black text-rose-600">৳{e.amount.toLocaleString()}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

        </div>
      </div>

      {isConfigModalOpen && <AuditConfigModal onClose={() => setIsConfigModalOpen(false)} />}
    </div>
  );
};
