import React, { useState, useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import { useLessSpecial } from '../../utils/specialDiscountView';
import { SpecialDiscountSwitch } from '../common/SpecialDiscountSwitch';
import { BusinessType, Expense, PurchaseOrder, SaleInvoice } from '../../types';
import {
  BarChart3,
  TrendingUp,
  DollarSign,
  Package,
  Layers,
  Building2,
  FileSpreadsheet,
  PieChart,
  ArrowUpRight,
  ArrowDownRight,
  ShieldAlert,
  Calendar,
  CreditCard,
  Receipt,
  FileText,
  Printer,
  Download,
  Users,
  Briefcase,
  Search,
  ChevronDown,
  ChevronRight,
  Filter,
  ShoppingBag,
  ShoppingCart,
  Truck,
  Eye,
  X,
  Tag,
  RotateCcw,
  SlidersHorizontal,
  AlertTriangle
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { generateBrandedReportPDF, ReportPdfOptions } from '../../utils/reportPdfGenerator';
import { buildStatementEntries, buildStatementTotals, STATEMENT_TYPE_LABEL, statementSummaryRows } from '../../utils/unifiedStatement';
import { formatDate } from '../../utils/formatDate';
import { paymentModeLabel, splitBreakdownText } from '../../utils/paymentLabel';
import { UnifiedStatementView } from './UnifiedStatementView';
import {
  RC,
  PERIODS,
  PeriodMode,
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

const CATEGORY_REPORTS = new Set<string>(['product_profit', 'category_sales', 'stocks', 'purchases', 'stock_adjustments', 'customer_returns']);

type ReportType =
  | 'profit_loss'
  | 'customer_returns'
  | 'stock_adjustments'
  | 'sales'
  | 'product_profit'
  | 'purchases'
  | 'expenses'
  | 'cash_flow'
  | 'installment_ledger'
  | 'receivables'
  | 'stocks'
  | 'category_sales'
  | 'referral_sales'
  | 'sr_sales'
  | 'wholesale_sales'
  | 'statement';


export const GlobalReportsView: React.FC = () => {
  const {
    sales,
    products,
    expenses,
    suppliers,
    purchaseOrders,
    installmentPlans,
    customers,
    customerReturns,
    stockAdjustments,
    damageLogs,
    activeBusiness,
    settings,
    currentUser
  } = useApp();

  const [selectedReportType, setSelectedReportType] = useState<ReportType>('profit_loss');
  // Special (referral) discounts: deducted from sales and cash by default, switchable
  const [lessSpecial] = useLessSpecial();
  // Category filter: only applies to reports built from products or line items
  const [categoryFilter, setCategoryFilter] = useState('all');
  const catActive = categoryFilter !== 'all' && CATEGORY_REPORTS.has(selectedReportType);
  const inCat = (category?: string) => !catActive || (category || 'General').trim().toLowerCase() === categoryFilter.toLowerCase();

  const businessScope = activeBusiness; // follows the business switch in the top bar

  // Date Filter Range
  const [dateMode, setDateMode] = useState<'today' | 'this_week' | 'this_month' | 'this_quarter' | 'this_year' | 'custom' | 'all'>('this_month');
  const [fromDate, setFromDate] = useState<string>(() => {
    const d = new Date();
    d.setDate(1);
    return d.toISOString().split('T')[0];
  });
  const [toDate, setToDate] = useState<string>(() => new Date().toISOString().split('T')[0]);

  // Search & Filter States
  const [salesSearch, setSalesSearch] = useState('');
  const [salesStatusFilter, setSalesStatusFilter] = useState<'all' | 'paid' | 'partial' | 'due'>('all');
  const [salesTypeFilter, setSalesTypeFilter] = useState<'all' | 'pos' | 'installment'>('all');
  
  const [purchasesSearch, setPurchasesSearch] = useState('');
  const [purchasesStatusFilter, setPurchasesStatusFilter] = useState<'all' | 'paid' | 'partial' | 'due'>('all');

  const [productSearch, setProductSearch] = useState('');
  
  const [expenseSearch, setExpenseSearch] = useState('');
  const [expenseCatFilter, setExpenseCatFilter] = useState<string>('all');

  // Expandable inspection rows
  const [expandedSaleId, setExpandedSaleId] = useState<string | null>(null);
  const [expandedPoId, setExpandedPoId] = useState<string | null>(null);
  const [selectedExpenseVoucher, setSelectedExpenseVoucher] = useState<Expense | null>(null);

  // Date Calculators
  const todayStr = useMemo(() => new Date().toISOString().split('T')[0], []);

  const thisMonthPrefix = useMemo(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }, []);

  const thisYearPrefix = useMemo(() => {
    const d = new Date();
    return `${d.getFullYear()}`;
  }, []);

  // Filter raw collections by Business Scope and Date
  const filteredSales = useMemo(() => {
    return sales.filter((s) => {
      // Drafts are unposted: no stock moved, no money taken. They are never sales.
      if (s.isDraft) return false;

      if (businessScope !== 'all' && s.business !== businessScope) return false;

      if (dateMode === 'today' && s.createdAt !== todayStr) return false;
      if (dateMode === 'this_month' && !s.createdAt.startsWith(thisMonthPrefix)) return false;
      if (dateMode === 'this_year' && !s.createdAt.startsWith(thisYearPrefix)) return false;
      if (dateMode === 'custom') {
        if (fromDate && s.createdAt < fromDate) return false;
        if (toDate && s.createdAt > toDate) return false;
      }
      return true;
    });
  }, [sales, businessScope, dateMode, todayStr, thisMonthPrefix, thisYearPrefix, fromDate, toDate]);

  // Search/Filter Sales Invoices
  const auditedSalesList = useMemo(() => {
    return filteredSales.filter((s) => {
      if (salesStatusFilter !== 'all' && s.paymentStatus !== salesStatusFilter) return false;
      if (salesTypeFilter === 'pos' && s.isInstallment) return false;
      if (salesTypeFilter === 'installment' && !s.isInstallment) return false;

      if (salesSearch.trim()) {
        const q = salesSearch.toLowerCase();
        const matchesId = s.id.toLowerCase().includes(q);
        const matchesCustomer = s.customerName.toLowerCase().includes(q) || s.customerPhone.includes(q);
        const matchesStaff = (s.createdByStaffName || '').toLowerCase().includes(q);
        const matchesItem = s.items.some((i) => i.productName.toLowerCase().includes(q) || i.brand.toLowerCase().includes(q));
        if (!matchesId && !matchesCustomer && !matchesStaff && !matchesItem) return false;
      }
      return true;
    });
  }, [filteredSales, salesStatusFilter, salesTypeFilter, salesSearch]);

  // Wholesale-only sales for the dedicated wholesale report (respects search + status)
  const wholesaleSalesList = useMemo(() => {
    return filteredSales.filter((s) => {
      if (s.saleType !== 'wholesale') return false;
      if (salesStatusFilter !== 'all' && s.paymentStatus !== salesStatusFilter) return false;
      if (salesSearch.trim()) {
        const q = salesSearch.toLowerCase();
        const matchesId = s.id.toLowerCase().includes(q);
        const matchesCustomer = s.customerName.toLowerCase().includes(q) || s.customerPhone.includes(q);
        const matchesItem = s.items.some((i) => i.productName.toLowerCase().includes(q) || i.brand.toLowerCase().includes(q));
        if (!matchesId && !matchesCustomer && !matchesItem) return false;
      }
      return true;
    });
  }, [filteredSales, salesStatusFilter, salesSearch]);

  // Wholesale sales rolled up per buyer (invoice count, billed, paid, outstanding)
  const wholesaleCustomerSummary = useMemo(() => {
    const map = new Map<
      string,
      { customerId: string; name: string; phone: string; invoices: number; billed: number; paid: number; due: number }
    >();
    wholesaleSalesList.forEach((s) => {
      const key = s.customerId || s.customerPhone || s.customerName;
      const row =
        map.get(key) || { customerId: key, name: s.customerName, phone: s.customerPhone, invoices: 0, billed: 0, paid: 0, due: 0 };
      row.invoices += 1;
      row.billed += s.grandTotal;
      row.paid += s.paidAmount;
      row.due += s.dueAmount;
      map.set(key, row);
    });
    return Array.from(map.values()).sort((a, b) => b.billed - a.billed);
  }, [wholesaleSalesList]);

  const filteredExpenses = useMemo(() => {
    return expenses.filter((e) => {
      if (businessScope !== 'all' && e.business !== businessScope) return false;

      if (dateMode === 'today' && e.date !== todayStr) return false;
      if (dateMode === 'this_month' && !e.date.startsWith(thisMonthPrefix)) return false;
      if (dateMode === 'this_year' && !e.date.startsWith(thisYearPrefix)) return false;
      if (dateMode === 'custom') {
        if (fromDate && e.date < fromDate) return false;
        if (toDate && e.date > toDate) return false;
      }
      return true;
    });
  }, [expenses, businessScope, dateMode, todayStr, thisMonthPrefix, thisYearPrefix, fromDate, toDate]);

  const auditedExpensesList = useMemo(() => {
    return filteredExpenses.filter((e) => {
      if (expenseCatFilter !== 'all' && e.category !== expenseCatFilter) return false;
      if (expenseSearch.trim()) {
        const q = expenseSearch.toLowerCase();
        const matchesTitle = e.title.toLowerCase().includes(q);
        const matchesVendor = (e.vendorName || '').toLowerCase().includes(q);
        const matchesVoucher = (e.voucherNo || '').toLowerCase().includes(q);
        const matchesRecorder = (e.recordedBy || '').toLowerCase().includes(q);
        if (!matchesTitle && !matchesVendor && !matchesVoucher && !matchesRecorder) return false;
      }
      return true;
    });
  }, [filteredExpenses, expenseCatFilter, expenseSearch]);

  const filteredPurchaseOrders = useMemo(() => {
    return purchaseOrders.filter((po) => {
      if (businessScope !== 'all' && po.business !== businessScope) return false;

      if (dateMode === 'today' && po.createdAt !== todayStr) return false;
      if (dateMode === 'this_month' && !po.createdAt.startsWith(thisMonthPrefix)) return false;
      if (dateMode === 'this_year' && !po.createdAt.startsWith(thisYearPrefix)) return false;
      if (dateMode === 'custom') {
        if (fromDate && po.createdAt < fromDate) return false;
        if (toDate && po.createdAt > toDate) return false;
      }
      return true;
    });
  }, [purchaseOrders, businessScope, dateMode, todayStr, thisMonthPrefix, thisYearPrefix, fromDate, toDate]);

  const auditedPurchaseOrdersList = useMemo(() => {
    return filteredPurchaseOrders.filter((po) => {
      if (purchasesStatusFilter !== 'all' && po.paymentStatus !== purchasesStatusFilter) return false;
      if (purchasesSearch.trim()) {
        const q = purchasesSearch.toLowerCase();
        const matchesId = po.id.toLowerCase().includes(q);
        const matchesSupplier = po.supplierName.toLowerCase().includes(q);
        const matchesProduct = po.items.some((i) => i.productName.toLowerCase().includes(q));
        if (!matchesId && !matchesSupplier && !matchesProduct) return false;
      }
      return !catActive || po.items.some((it) => inCat(it.category));
    });
  }, [filteredPurchaseOrders, purchasesStatusFilter, purchasesSearch, catActive, categoryFilter]);

  /**
   * Every purchased product line across the filtered POs, flattened so the report
   * lists what was actually bought instead of only per-PO totals.
   */
  const purchaseLineItems = useMemo(() => {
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
    ).filter((l) => inCat(l.category));
  }, [auditedPurchaseOrdersList, catActive, categoryFilter]);

  const purchasedUnitsTotal = useMemo(
    () => purchaseLineItems.reduce((sum, l) => sum + l.quantity, 0),
    [purchaseLineItems]
  );

  const filteredProducts = useMemo(() => {
    return products.filter((p) => (businessScope === 'all' ? true : p.business === businessScope) && inCat(p.category));
  }, [products, businessScope, catActive, categoryFilter]);

  const filteredCustomerReturns = useMemo(() => {
    return customerReturns.filter((r) => {
      if (businessScope !== 'all' && r.business !== businessScope) return false;

      const dateStr = r.createdAt.substring(0, 10);
      if (dateMode === 'today' && dateStr !== todayStr) return false;
      if (dateMode === 'this_month' && !dateStr.startsWith(thisMonthPrefix)) return false;
      if (dateMode === 'this_year' && !dateStr.startsWith(thisYearPrefix)) return false;
      if (dateMode === 'custom') {
        if (fromDate && dateStr < fromDate) return false;
        if (toDate && dateStr > toDate) return false;
      }
      return !catActive || r.items.some((it) => inCat(it.category));
    });
  }, [customerReturns, businessScope, dateMode, todayStr, thisMonthPrefix, thisYearPrefix, fromDate, toDate, catActive, categoryFilter]);

  const totalCustomerReturnsAmount = useMemo(() => {
    return filteredCustomerReturns.reduce((acc, r) => acc + r.totalRefundAmount, 0);
  }, [filteredCustomerReturns]);

  const filteredStockAdjustments = useMemo(() => {
    return (stockAdjustments || []).filter((sa) => {
      // Now recorded as a supplier delivery (shown under Purchases)
      if (sa.convertedToPoId) return false;
      if (businessScope !== 'all' && sa.business !== businessScope) return false;

      const dateStr = sa.createdAt.substring(0, 10);
      if (dateMode === 'today' && dateStr !== todayStr) return false;
      if (dateMode === 'this_month' && !dateStr.startsWith(thisMonthPrefix)) return false;
      if (dateMode === 'this_year' && !dateStr.startsWith(thisYearPrefix)) return false;
      if (dateMode === 'custom') {
        if (fromDate && dateStr < fromDate) return false;
        if (toDate && dateStr > toDate) return false;
      }
      return inCat(sa.category);
    });
  }, [stockAdjustments, businessScope, dateMode, todayStr, thisMonthPrefix, thisYearPrefix, fromDate, toDate, catActive, categoryFilter]);

  const filteredDamageLogs = useMemo(() => {
    return (damageLogs || []).filter((dl) => {
      if (businessScope !== 'all' && dl.business !== businessScope) return false;

      const dateStr = dl.createdAt.substring(0, 10);
      if (dateMode === 'today' && dateStr !== todayStr) return false;
      if (dateMode === 'this_month' && !dateStr.startsWith(thisMonthPrefix)) return false;
      if (dateMode === 'this_year' && !dateStr.startsWith(thisYearPrefix)) return false;
      if (dateMode === 'custom') {
        if (fromDate && dateStr < fromDate) return false;
        if (toDate && dateStr > toDate) return false;
      }
      return inCat(dl.category);
    });
  }, [damageLogs, businessScope, dateMode, todayStr, thisMonthPrefix, thisYearPrefix, fromDate, toDate, catActive, categoryFilter]);

  const totalDamageLossAmount = useMemo(() => {
    return filteredDamageLogs.reduce((acc, dl) => acc + dl.totalLoss, 0);
  }, [filteredDamageLogs]);

  // Key Accounting Calculations
  const grossInvoicedRevenue = filteredSales.reduce((acc, s) => acc + s.subtotal, 0);
  const totalDiscountsAllowed = filteredSales.reduce((acc, s) => acc + s.discountTotal, 0);
  const grossSalesGrandTotal = filteredSales.reduce((acc, s) => acc + s.grandTotal, 0);
  // Referral (special discount) payouts are a real cost of sale, not a customer discount.
  // With the switch on they come off net sales; off, they show as a cost line.
  // Net profit is the same either way.
  const totalReferralExpense = filteredSales.reduce((acc, s) => acc + (s.specialDiscount || 0), 0);
  const specialInSales = lessSpecial ? totalReferralExpense : 0;
  const netRevenue = grossSalesGrandTotal - totalCustomerReturnsAmount - specialInSales;
  const totalCOGS = filteredSales.reduce((acc, s) => acc + s.totalCost, 0);
  const grossProfit = netRevenue - totalCOGS;

  const totalOperatingExpenses = filteredExpenses.reduce((acc, e) => acc + e.amount, 0);
  const netOperatingProfit =
    grossProfit - totalOperatingExpenses - totalDamageLossAmount - (totalReferralExpense - specialInSales);

  // Filtered Installment Schedule EMI Collections in selected Period (mapped by paidDate)
  const filteredInstallmentCollections = useMemo(() => {
    const list: {
      planId: string;
      invoiceId: string;
      business: BusinessType;
      customerName: string;
      customerPhone: string;
      installmentNo: number;
      amountPaid: number;
      paidDate: string;
      paymentMode: string;
      accountName: string;
      dueDate: string;
    }[] = [];

    installmentPlans.forEach((plan) => {
      if (businessScope !== 'all' && plan.business !== businessScope) return;

      plan.schedule.forEach((s) => {
        // Partial collections are real money in the drawer — report them alongside full ones
        if ((s.status === 'paid' || s.status === 'partial') && s.paidDate && (s.paidAmount || s.amount) > 0) {
          let matchesDate = true;
          if (dateMode === 'today' && s.paidDate !== todayStr) matchesDate = false;
          if (dateMode === 'this_month' && !s.paidDate.startsWith(thisMonthPrefix)) matchesDate = false;
          if (dateMode === 'this_year' && !s.paidDate.startsWith(thisYearPrefix)) matchesDate = false;
          if (dateMode === 'custom') {
            if (fromDate && s.paidDate < fromDate) matchesDate = false;
            if (toDate && s.paidDate > toDate) matchesDate = false;
          }

          if (matchesDate) {
            list.push({
              planId: plan.id,
              invoiceId: plan.invoiceId,
              business: plan.business,
              customerName: plan.customerName,
              customerPhone: plan.customerPhone,
              installmentNo: s.installmentNo,
              amountPaid: s.paidAmount || s.amount,
              paidDate: s.paidDate,
              paymentMode: s.paymentMode || 'cash',
              accountName: s.accountName || 'Unassigned',
              dueDate: s.dueDate
            });
          }
        }
      });
    });

    return list.sort((a, b) => b.paidDate.localeCompare(a.paidDate));
  }, [installmentPlans, businessScope, dateMode, todayStr, thisMonthPrefix, thisYearPrefix, fromDate, toDate]);

  // ===== Referral (special discount) split =====
  // The customer always paid the full grandTotal; the SP amount is a referral
  // payout we absorb, so net/actual sales = grandTotal - specialDiscount.
  const referralSales = useMemo(
    () => filteredSales.filter((s) => (s.specialDiscount || 0) > 0),
    [filteredSales]
  );

  const regularSales = useMemo(
    () => filteredSales.filter((s) => (s.specialDiscount || 0) <= 0),
    [filteredSales]
  );

  const referralTotals = useMemo(() => {
    const regularRevenue = regularSales.reduce((sum, s) => sum + s.grandTotal, 0);
    const referralGross = referralSales.reduce((sum, s) => sum + s.grandTotal, 0);
    const referralExpense = referralSales.reduce((sum, s) => sum + (s.specialDiscount || 0), 0);
    return {
      regularRevenue,
      referralGross,
      referralExpense,
      referralNet: referralGross - referralExpense,
      grossRevenue: regularRevenue + referralGross,
      netRevenue: regularRevenue + referralGross - referralExpense
    };
  }, [regularSales, referralSales]);

  /** Referral payouts grouped by who earned them. */
  const referralByPerson = useMemo(() => {
    const map: Record<string, { name: string; invoiceCount: number; gross: number; payout: number }> = {};
    referralSales.forEach((s) => {
      const name = s.referralName?.trim() || 'Unnamed Referral';
      if (!map[name]) map[name] = { name, invoiceCount: 0, gross: 0, payout: 0 };
      map[name].invoiceCount += 1;
      map[name].gross += s.grandTotal;
      map[name].payout += s.specialDiscount || 0;
    });
    return Object.values(map).sort((a, b) => b.payout - a.payout);
  }, [referralSales]);

  /** Sales credited to each SR (sales representative) in the period. */
  const salesBySr = useMemo(() => {
    const map: Record<string, { name: string; invoices: number; units: number; gross: number; net: number; collected: number }> = {};
    filteredSales.forEach((s) => {
      const name = s.srName?.trim() || 'No SR chosen';
      if (!map[name]) map[name] = { name, invoices: 0, units: 0, gross: 0, net: 0, collected: 0 };
      const r = map[name];
      r.invoices += 1;
      r.units += s.items.reduce((t, i) => t + i.quantity, 0);
      r.gross += s.grandTotal;
      r.net += s.grandTotal - (lessSpecial ? s.specialDiscount || 0 : 0) - (s.returnedAmount || 0);
      r.collected += s.paidAmount || 0;
    });
    return Object.values(map).sort((a, b) => b.net - a.net);
  }, [filteredSales, lessSpecial]);

  const periodEmiCollectionTotal = useMemo(() => {
    return filteredInstallmentCollections.reduce((sum, item) => sum + item.amountPaid, 0);
  }, [filteredInstallmentCollections]);

  const periodDownPaymentTotal = useMemo(() => {
    return filteredSales
      .filter((s) => s.isInstallment)
      .reduce((sum, s) => sum + s.paidAmount, 0);
  }, [filteredSales]);

  const periodPosCashTotal = useMemo(() => {
    return filteredSales
      .filter((s) => !s.isInstallment)
      .reduce((sum, s) => sum + s.paidAmount, 0);
  }, [filteredSales]);

  // Realized Cash Flow
  const totalCashInflow = periodPosCashTotal + periodDownPaymentTotal + periodEmiCollectionTotal;
  const totalStockProcurementOutflow = filteredPurchaseOrders.reduce((acc, po) => acc + po.paidAmount, 0);
  // Special discounts are paid out of the money collected (switchable)
  const specialPaidOut = lessSpecial ? totalReferralExpense : 0;
  const totalCashOutflow = totalStockProcurementOutflow + totalOperatingExpenses + specialPaidOut;
  const netCashFlow = totalCashInflow - totalCashOutflow;

  // Receivables & Installment Portfolio Assets
  const totalOutstandingDues = filteredSales.reduce((acc, s) => acc + s.dueAmount, 0);
  const totalFinancedEmiBalance = installmentPlans.reduce((acc, plan) => {
    if (businessScope !== 'all' && plan.business !== businessScope) return acc;
    return acc + (plan.financedAmount - (plan.paidInstallments * plan.monthlyEmi));
  }, 0);

  const totalOverdueEmiAmount = useMemo(() => {
    let sum = 0;
    installmentPlans.forEach((plan) => {
      if (businessScope !== 'all' && plan.business !== businessScope) return;
      plan.schedule.forEach((s) => {
        if (s.status === 'overdue') {
          sum += s.amount;
        }
      });
    });
    return sum;
  }, [installmentPlans, businessScope]);

  // Category Breakdown Detailed Report
  const categorySalesDetailedList = useMemo(() => {
    const map: Record<string, {
      category: string;
      unitsSold: number;
      invoiceCount: number;
      grossRevenue: number;
      cogs: number;
      netProfit: number;
      profitMarginPct: number;
      availableStockQty: number;
      availableStockValue: number;
    }> = {};

    // Map stock availability from filteredProducts
    filteredProducts.forEach((p) => {
      const cat = p.category || 'General';
      if (!map[cat]) {
        map[cat] = {
          category: cat,
          unitsSold: 0,
          invoiceCount: 0,
          grossRevenue: 0,
          cogs: 0,
          netProfit: 0,
          profitMarginPct: 0,
          availableStockQty: 0,
          availableStockValue: 0
        };
      }
      map[cat].availableStockQty += p.stockQty;
      map[cat].availableStockValue += p.stockQty * p.costPrice;
    });

    // Process sales
    filteredSales.forEach((s) => {
      const categoriesInSale = new Set<string>();
      s.items.forEach((item) => {
        const cat = item.category || 'General';
        if (!map[cat]) {
          map[cat] = {
            category: cat,
            unitsSold: 0,
            invoiceCount: 0,
            grossRevenue: 0,
            cogs: 0,
            netProfit: 0,
            profitMarginPct: 0,
            availableStockQty: 0,
            availableStockValue: 0
          };
        }
        map[cat].unitsSold += item.quantity;
        map[cat].grossRevenue += item.total;
        const itemCost = item.costPrice * item.quantity;
        map[cat].cogs += itemCost;
        categoriesInSale.add(cat);
      });

      categoriesInSale.forEach((cat) => {
        if (map[cat]) map[cat].invoiceCount += 1;
      });
    });

    // Calculate profit & margins — categories with no sales are left out
    const list = Object.values(map)
      .filter((item) => item.unitsSold > 0)
      .map((item) => {
      const netProfit = item.grossRevenue - item.cogs;
      const profitMarginPct = item.grossRevenue > 0 ? (netProfit / item.grossRevenue) * 100 : 0;
      return {
        ...item,
        netProfit,
        profitMarginPct
      };
    });

    return list.filter((c) => inCat(c.category)).sort((a, b) => b.grossRevenue - a.grossRevenue || b.unitsSold - a.unitsSold);
  }, [filteredProducts, filteredSales, catActive, categoryFilter]);

  // Product Profitability & Sales Audit List
  const productProfitList = useMemo(() => {
    const map: Record<string, { id: string; name: string; brand: string; category: string; stockQty: number; qty: number; rev: number; cost: number; profit: number }> = {};
    
    // First map all filtered products to show full stock overview
    filteredProducts.forEach((p) => {
      map[p.id] = {
        id: p.id,
        name: p.name,
        brand: p.brand,
        category: p.category,
        stockQty: p.stockQty,
        qty: 0,
        rev: 0,
        cost: 0,
        profit: 0
      };
    });

    // Accumulate sales
    filteredSales.forEach((s) => {
      s.items.forEach((item) => {
        if (!map[item.productId]) {
          map[item.productId] = {
            id: item.productId,
            name: item.productName,
            brand: item.brand,
            category: item.category || 'General',
            stockQty: 0,
            qty: 0,
            rev: 0,
            cost: 0,
            profit: 0
          };
        }
        map[item.productId].qty += item.quantity;
        map[item.productId].rev += item.total;
        const c = item.costPrice * item.quantity;
        map[item.productId].cost += c;
        map[item.productId].profit += item.total - c;
      });
    });

    // Sales reporting lists sold products only — never pad it with zero-sales stock
    let list = Object.values(map).filter((p) => p.qty > 0);
    if (productSearch.trim()) {
      const q = productSearch.toLowerCase();
      list = list.filter((p) => p.name.toLowerCase().includes(q) || p.brand.toLowerCase().includes(q) || p.category.toLowerCase().includes(q));
    }

    return list.filter((p) => inCat(p.category)).sort((a, b) => b.rev - a.rev || b.qty - a.qty);
  }, [filteredProducts, filteredSales, productSearch, catActive, categoryFilter]);

  const handleExportExcel = () => {
    // 1. Sales Invoices
    const salesData = auditedSalesList.map((s) => ({
      InvoiceNo: s.id,
      Date: formatDate(s.createdAt),
      Business: s.business === 'amanot_electronics' ? 'Amanot Electronics' : 'Amanot Enterprise',
      Customer: s.customerName,
      Phone: s.customerPhone,
      Type: s.isInstallment ? 'Installment' : 'POS Direct',
      SubtotalBDT: s.subtotal,
      DiscountBDT: s.discountTotal,
      GrandTotalBDT: s.grandTotal,
      ReferralName: s.referralName || '',
      SpecialDiscountBDT: s.specialDiscount || 0,
      NetSalesAfterReferralBDT: s.grandTotal - (s.specialDiscount || 0),
      PaidAmountBDT: s.paidAmount,
      DueAmountBDT: s.dueAmount,
      TotalCostBDT: s.totalCost,
      GrossMarginBDT: s.grandTotal - s.totalCost,
      PaymentMode: s.paymentSplits && s.paymentSplits.length > 1 ? 'split' : s.paymentMode,
      PaymentBreakdown: s.paymentSplits && s.paymentSplits.length > 1 ? splitBreakdownText(s.paymentSplits) : '',
      PaymentStatus: s.paymentStatus,
      Staff: s.createdByStaffName
    }));

    // 2. Product Sales
    const productSalesData = productProfitList.map((p) => ({
      ProductName: p.name,
      Brand: p.brand,
      Category: p.category,
      CurrentStock: p.stockQty,
      UnitsSold: p.qty,
      GrossRevenueBDT: p.rev,
      CostOfGoodsSoldBDT: p.cost,
      NetProfitBDT: p.profit,
      ProfitMarginPct: p.rev ? `${((p.profit / p.rev) * 100).toFixed(1)}%` : '0%'
    }));

    // 3. Purchase Orders
    const purchaseData = auditedPurchaseOrdersList.map((po) => ({
      PurchaseOrderNo: po.id,
      Date: formatDate(po.createdAt),
      Business: po.business === 'amanot_electronics' ? 'Amanot Electronics' : 'Amanot Enterprise',
      Supplier: po.supplierName,
      ItemLines: po.items.length,
      ItemsCount: po.items.reduce((sum, i) => sum + i.quantity, 0),
      TotalCostBDT: po.totalCost,
      PaidAmountBDT: po.paidAmount,
      BalanceDueBDT: po.totalCost - po.paidAmount,
      PaymentStatus: po.paymentStatus
    }));

    // 4a. Every purchased product line, one row each
    const purchaseItemData = purchaseLineItems.map((l) => ({
      PurchaseOrderNo: l.poId,
      Date: formatDate(l.date),
      Business: l.business === 'amanot_electronics' ? 'Amanot Electronics' : 'Amanot Enterprise',
      Supplier: l.supplierName,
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

    // 4. Expenses
    const expenseData = auditedExpensesList.map((e) => ({
      VoucherNo: e.voucherNo || e.id,
      Date: formatDate(e.date),
      Business: e.business === 'amanot_electronics' ? 'Amanot Electronics' : 'Amanot Enterprise',
      Category: e.category,
      Title: e.title,
      VendorName: e.vendorName || '-',
      PaymentMode: e.paymentMode || 'cash',
      RecordedBy: e.recordedBy,
      AmountBDT: e.amount
    }));

    // 5. Installment Collections
    const instData = filteredInstallmentCollections.map((c) => ({
      PaidDate: c.paidDate,
      Customer: c.customerName,
      Phone: c.customerPhone,
      InvoiceNo: c.invoiceId,
      PlanId: c.planId,
      InstallmentNo: `Installment #${c.installmentNo}`,
      DueDate: c.dueDate,
      AmountPaidBDT: c.amountPaid,
      PaymentMode: c.paymentMode,
      DepositedTo: c.accountName,
      Business: c.business === 'amanot_electronics' ? 'Amanot Electronics' : 'Amanot Enterprise'
    }));

    // 6. Category Wise Sales Report
    const categoryExportData = categorySalesDetailedList.map((c) => ({
      CategoryName: c.category,
      UnitsSold: c.unitsSold,
      InvoicesCount: c.invoiceCount,
      GrossRevenueBDT: c.grossRevenue,
      CostOfGoodsSoldBDT: c.cogs,
      NetProfitBDT: c.netProfit,
      ProfitMarginPct: `${c.profitMarginPct.toFixed(1)}%`,
      AvailableStockQty: c.availableStockQty,
      AvailableStockValueBDT: c.availableStockValue
    }));

    // 8. Actual sales (regular, no referral) vs sales carrying a referral payout
    const regularSalesData = regularSales.map((s) => ({
      InvoiceNo: s.id,
      Date: formatDate(s.createdAt),
      Business: s.business === 'amanot_electronics' ? 'Amanot Electronics' : 'Amanot Enterprise',
      Customer: s.customerName,
      Phone: s.customerPhone,
      ActualSalesBDT: s.grandTotal,
      PaidAmountBDT: s.paidAmount,
      DueAmountBDT: s.dueAmount,
      PaymentStatus: s.paymentStatus
    }));

    const referralSalesData = referralSales.map((s) => ({
      InvoiceNo: s.id,
      Date: formatDate(s.createdAt),
      Business: s.business === 'amanot_electronics' ? 'Amanot Electronics' : 'Amanot Enterprise',
      Customer: s.customerName,
      Phone: s.customerPhone,
      ReferralName: s.referralName || 'Unnamed',
      GrossSalesBDT: s.grandTotal,
      SpecialDiscountBDT: s.specialDiscount || 0,
      SpecialDiscountPct: s.specialDiscountMode === 'percent' ? `${s.specialDiscountRate}%` : '',
      NetSalesBDT: s.grandTotal - (s.specialDiscount || 0),
      PaymentStatus: s.paymentStatus
    }));

    // 7. Customer Returns
    const customerReturnsData = filteredCustomerReturns.map((r) => ({
      ReturnID: r.id,
      Date: formatDate(r.createdAt),
      InvoiceID: r.invoiceId,
      Business: r.business === 'amanot_electronics' ? 'Amanot Electronics' : 'Amanot Enterprise',
      CustomerName: r.customerName,
      CustomerPhone: r.customerPhone,
      ReturnedItems: r.items.map(i => `${i.productName} (x${i.quantity})`).join(', '),
      RefundAmountBDT: r.totalRefundAmount,
      RefundMode: r.refundMode,
      Reason: r.reason,
      Notes: r.notes || '-',
      RecordedBy: r.createdBy
    }));

    // 9. Wholesale sales (invoices + per-buyer rollup)
    const wholesaleInvoiceData = wholesaleSalesList.map((s) => ({
      InvoiceNo: s.id,
      Date: formatDate(s.createdAt),
      Business: s.business === 'amanot_electronics' ? 'Amanot Electronics' : 'Amanot Enterprise',
      Customer: s.customerName,
      Phone: s.customerPhone,
      ItemsQty: s.items.reduce((a, i) => a + i.quantity, 0),
      GrandTotalBDT: s.grandTotal,
      PaidAmountBDT: s.paidAmount,
      DueAmountBDT: s.dueAmount,
      PaymentStatus: s.paymentStatus,
      Staff: s.createdByStaffName
    }));
    const wholesaleBuyerData = wholesaleCustomerSummary.map((c) => ({
      Buyer: c.name,
      Phone: c.phone,
      Invoices: c.invoices,
      BilledBDT: c.billed,
      PaidBDT: c.paid,
      OutstandingBDT: c.due
    }));

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(salesData), 'Sales_Audit_Report');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(wholesaleInvoiceData), 'Wholesale_Invoices');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(wholesaleBuyerData), 'Wholesale_By_Buyer');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(customerReturnsData), 'Customer_Returns_Log');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(categoryExportData), 'Category_Wise_Sales');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(productSalesData), 'Product_Wise_Sales');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(purchaseData), 'Purchase_Orders_Audit');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(purchaseItemData), 'Purchased_Products_Detail');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(expenseData), 'Expenses_Audit');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(instData), 'Installment_Collections');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(regularSalesData), 'Actual_Sales_Regular');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(referralSalesData), 'Sales_With_Referral');

    XLSX.writeFile(wb, `Audit_Report_${dateMode}_${new Date().toISOString().split('T')[0]}.xlsx`);
  };

  const SPECIAL_REPORTS = new Set(['profit_loss', 'cash_flow', 'sales', 'sr_sales', 'statement']);
  const getDateFilterLabel = () =>
    periodText(dateMode, fromDate, toDate) +
    (catActive ? `, ${categoryFilter}` : '') +
    (SPECIAL_REPORTS.has(selectedReportType) && totalReferralExpense > 0
      ? lessSpecial
        ? ', after special discounts'
        : ', before special discounts'
      : '');

  const handleExportPDF = () => {
    const money = (n: number) => taka(n);
    const base = {
      businessScope,
      dateFilterText: getDateFilterLabel(),
      generatedBy: currentUser.name,
      settings,
      fileName: `Amanot_${reportTitle.replace(/[^a-zA-Z0-9]+/g, '_')}_${todayStr}.pdf`
    };
    // Every report PDF uses the on-screen title and the same key figures as the screen.
    const brandedPdf = (o: Omit<ReportPdfOptions, 'title'> & { title?: string }) =>
      generateBrandedReportPDF({
        ...o,
        fileName: base.fileName,
        title: reportTitle,
        subtitle: undefined,
        summaryMetrics: figures.map((f) => ({ label: f.label, value: f.value }))
      });
    const periodText = getDateFilterLabel();
    const scopeName =
      businessScope === 'all'
        ? 'All Businesses Combined'
        : businessScope === 'amanot_electronics'
        ? 'Amanot Electronics'
        : 'Amanot Enterprise';

    if (selectedReportType === 'profit_loss') {
      brandedPdf({
        title: 'Formal Income Statement (Profit & Loss Audit)',
        subtitle: `Scope: ${scopeName}`,
        businessScope,
        dateFilterText: periodText,
        generatedBy: currentUser.name,
        settings,
        summaryMetrics: [
          { label: 'Net Revenue', value: `BDT ${netRevenue.toLocaleString()}` },
          { label: 'Gross Operating Profit', value: `BDT ${grossProfit.toLocaleString()}` },
          { label: 'Operating Expenses', value: `BDT ${totalOperatingExpenses.toLocaleString()}` },
          { label: 'Net Operating Profit', value: `BDT ${netOperatingProfit.toLocaleString()}` }
        ],
        tableHeaders: ['', 'Amount'],
        tableData: profitLossRows,
        fileName: `Amanot_Profit_Loss_${businessScope}_${todayStr}.pdf`
      });
    } else if (selectedReportType === 'sr_sales') {
      brandedPdf({
        title: 'Sales by SR (Sales Representative)',
        subtitle: `Scope: ${scopeName}`,
        businessScope,
        dateFilterText: periodText,
        generatedBy: currentUser.name,
        settings,
        summaryMetrics: [
          { label: 'SRs', value: String(salesBySr.filter((r) => r.name !== 'No SR chosen').length) },
          { label: 'Invoices', value: String(salesBySr.reduce((t, r) => t + r.invoices, 0)) },
          { label: 'Net Sales', value: `BDT ${salesBySr.reduce((t, r) => t + r.net, 0).toLocaleString()}` }
        ],
        tableHeaders: ['SR', 'Invoices', 'Units', 'Net Sales (BDT)', 'Collected (BDT)'],
        tableData: salesBySr.map((r) => [r.name, String(r.invoices), String(r.units), r.net.toLocaleString(), r.collected.toLocaleString()]),
        fileName: `Amanot_Sales_by_SR_${businessScope}_${todayStr}.pdf`
      });
    } else if (selectedReportType === 'customer_returns') {
      brandedPdf({
        title: 'Customer Sales Returns & Refunds Log Report',
        subtitle: `Total Returns: ${filteredCustomerReturns.length}`,
        businessScope,
        dateFilterText: periodText,
        generatedBy: currentUser.name,
        settings,
        summaryMetrics: [
          { label: 'Total Returns', value: `${filteredCustomerReturns.length} Entries` },
          { label: 'Total Refunds', value: `BDT ${totalCustomerReturnsAmount.toLocaleString()}` }
        ],
        tableHeaders: ['Return Ref & Date', 'Invoice #', 'Branch', 'Customer Name', 'Refund Mode', 'Refund Amount (BDT)', 'Reason'],
        tableData: filteredCustomerReturns.map((r) => [
          `${r.id} (${r.createdAt.substring(0, 10)})`,
          r.invoiceId,
          r.business === 'amanot_electronics' ? 'Electronics' : 'Enterprise',
          `${r.customerName} (${r.customerPhone})`,
          r.refundMode.toUpperCase(),
          r.totalRefundAmount.toLocaleString(),
          r.reason
        ]),
        fileName: `Amanot_Customer_Returns_${todayStr}.pdf`
      });
    } else if (selectedReportType === 'stock_adjustments') {
      brandedPdf({
        title: 'Stock Adjustments & Damage Loss Audit Report',
        subtitle: `Adjustments: ${filteredStockAdjustments.length} | Damages: ${filteredDamageLogs.length}`,
        businessScope,
        dateFilterText: periodText,
        generatedBy: currentUser.name,
        settings,
        summaryMetrics: [
          { label: 'Stock Adjustments', value: `${filteredStockAdjustments.length} Records` },
          { label: 'Damage Loss Entries', value: `${filteredDamageLogs.length} Records` },
          { label: 'Total Damage Loss BDT', value: `BDT ${totalDamageLossAmount.toLocaleString()}` }
        ],
        tableHeaders: ['Ref & Date', 'Branch', 'Product SKU', 'Brand & Category', 'Type', 'Qty', 'Value (BDT)', 'Reason / Cause', 'By'],
        tableData: [
          ...filteredStockAdjustments.map((sa) => {
            const p = products.find((x) => x.id === sa.productId);
            const val = (p?.costPrice || 0) * sa.quantity;
            return [
              `${sa.id} (${sa.createdAt.substring(0, 10)})`,
              sa.business === 'amanot_electronics' ? 'Electronics' : 'Enterprise',
              `${sa.productName} [${sa.sku}]`,
              `${sa.brand} - ${sa.category}`,
              `STOCK ${sa.adjustmentType.toUpperCase()}`,
              sa.quantity.toString(),
              val.toLocaleString(),
              sa.reason,
              sa.performedBy
            ];
          }),
          ...filteredDamageLogs.map((dl) => [
            `${dl.id} (${dl.createdAt.substring(0, 10)})`,
            dl.business === 'amanot_electronics' ? 'Electronics' : 'Enterprise',
            `${dl.productName} [${dl.sku}]`,
            `${dl.brand} - ${dl.category}`,
            'DAMAGE LOSS',
            dl.quantity.toString(),
            dl.totalLoss.toLocaleString(),
            dl.cause,
            dl.reportedBy
          ])
        ],
        fileName: `Amanot_Stock_Adjustments_Damage_${todayStr}.pdf`
      });
    } else if (selectedReportType === 'category_sales') {
      brandedPdf({
        title: 'Product Category Wise Sales Performance Report',
        subtitle: `Active Categories: ${categorySalesDetailedList.length}`,
        businessScope,
        dateFilterText: periodText,
        generatedBy: currentUser.name,
        settings,
        tableHeaders: ['Category', 'Units Sold', 'Gross Sales (BDT)', 'COGS (BDT)', 'Net Profit (BDT)', 'Margin %', 'Stock Qty', 'Stock Val (BDT)'],
        tableData: categorySalesDetailedList.map((c) => [
          c.category,
          c.unitsSold.toString(),
          c.grossRevenue.toLocaleString(),
          c.cogs.toLocaleString(),
          c.netProfit.toLocaleString(),
          `${c.profitMarginPct.toFixed(1)}%`,
          c.availableStockQty.toString(),
          c.availableStockValue.toLocaleString()
        ]),
        fileName: `Amanot_Category_Sales_${todayStr}.pdf`
      });
    } else if (selectedReportType === 'sales') {
      brandedPdf({
        title: 'Detailed Sales & Invoicing Audit Report',
        subtitle: `Total Invoices: ${auditedSalesList.length}`,
        businessScope,
        dateFilterText: periodText,
        generatedBy: currentUser.name,
        settings,
        summaryMetrics: [
          { label: 'Total Invoices', value: `${auditedSalesList.length} Invoices` },
          { label: 'Gross Sales', value: `BDT ${auditedSalesList.reduce((acc, s) => acc + s.grandTotal, 0).toLocaleString()}` },
          { label: 'Total Collected', value: `BDT ${auditedSalesList.reduce((acc, s) => acc + s.paidAmount, 0).toLocaleString()}` },
          { label: 'Total Due', value: `BDT ${auditedSalesList.reduce((acc, s) => acc + s.dueAmount, 0).toLocaleString()}` }
        ],
        tableHeaders: ['Invoice #', 'Date', 'Branch', 'Customer', 'Items Qty', 'Payment Mode', 'Grand Total (BDT)', 'Paid (BDT)', 'Due (BDT)', 'Status'],
        tableData: auditedSalesList.map((s) => [
          s.id,
          s.createdAt.substring(0, 10),
          s.business === 'amanot_electronics' ? 'Electronics' : 'Enterprise',
          `${s.customerName} (${s.customerPhone})`,
          s.items.reduce((a, i) => a + i.quantity, 0).toString(),
          s.paymentSplits && s.paymentSplits.length > 1
            ? splitBreakdownText(s.paymentSplits)
            : s.paymentMode.toUpperCase(),
          s.grandTotal.toLocaleString(),
          s.paidAmount.toLocaleString(),
          s.dueAmount.toLocaleString(),
          s.paymentStatus.toUpperCase()
        ]),
        fileName: `Amanot_Sales_Audit_${todayStr}.pdf`
      });
    } else if (selectedReportType === 'wholesale_sales') {
      brandedPdf({
        title: 'Wholesale Sales & Buyer Outstanding Report',
        subtitle: `Wholesale Invoices: ${wholesaleSalesList.length} | Buyers: ${wholesaleCustomerSummary.length}`,
        businessScope,
        dateFilterText: periodText,
        generatedBy: currentUser.name,
        settings,
        summaryMetrics: [
          { label: 'Wholesale Invoices', value: `${wholesaleSalesList.length} Invoices` },
          { label: 'Gross Wholesale Sales', value: `BDT ${wholesaleSalesList.reduce((a, s) => a + s.grandTotal, 0).toLocaleString()}` },
          { label: 'Collected', value: `BDT ${wholesaleSalesList.reduce((a, s) => a + s.paidAmount, 0).toLocaleString()}` },
          { label: 'Outstanding Due', value: `BDT ${wholesaleSalesList.reduce((a, s) => a + s.dueAmount, 0).toLocaleString()}` }
        ],
        tableHeaders: ['Wholesale Buyer', 'Phone', 'Invoices', 'Billed (BDT)', 'Paid (BDT)', 'Outstanding (BDT)'],
        tableData: wholesaleCustomerSummary.map((c) => [
          c.name,
          c.phone,
          c.invoices.toString(),
          c.billed.toLocaleString(),
          c.paid.toLocaleString(),
          c.due.toLocaleString()
        ]),
        fileName: `Amanot_Wholesale_Sales_${todayStr}.pdf`
      });
    } else if (selectedReportType === 'product_profit') {
      brandedPdf({
        title: 'Product-Wise Sales & Gross Profitability Audit',
        subtitle: `Audited Products: ${productProfitList.length}`,
        businessScope,
        dateFilterText: periodText,
        generatedBy: currentUser.name,
        settings,
        tableHeaders: ['Product Name', 'Brand', 'Category', 'Available Stock', 'Units Sold', 'Total Revenue (BDT)', 'Total Cost (BDT)', 'Gross Profit (BDT)', 'Margin %'],
        tableData: productProfitList.map((p) => [
          p.name,
          p.brand,
          p.category,
          p.stockQty.toString(),
          p.qty.toString(),
          p.rev.toLocaleString(),
          p.cost.toLocaleString(),
          p.profit.toLocaleString(),
          p.rev ? `${((p.profit / p.rev) * 100).toFixed(1)}%` : '0%'
        ]),
        fileName: `Amanot_Product_Profit_${todayStr}.pdf`
      });
    } else if (selectedReportType === 'purchases') {
      brandedPdf({
        title: 'Purchase Orders & Supplier Procurement Audit',
        subtitle: `Total Orders: ${auditedPurchaseOrdersList.length}`,
        businessScope,
        dateFilterText: periodText,
        generatedBy: currentUser.name,
        settings,
        // `sections` replaces tableHeaders/tableData, so the PO summary is a section too
        sections: [
          {
            heading: 'Purchase Orders Summary',
            tableHeaders: ['PO Number', 'Supplier Name', 'Date', 'Branch', 'Total Cost (BDT)', 'Paid Amount (BDT)', 'Due Amount (BDT)', 'Status'],
            tableData: auditedPurchaseOrdersList.map((po) => [
              po.id,
              po.supplierName,
              formatDate(po.createdAt),
              po.business === 'amanot_electronics' ? 'Electronics' : 'Enterprise',
              po.totalCost.toLocaleString(),
              po.paidAmount.toLocaleString(),
              (po.totalCost - po.paidAmount).toLocaleString(),
              po.paymentStatus.toUpperCase()
            ])
          },
          {
            heading: 'Purchased Product Details (all POs)',
            tableHeaders: ['PO No', 'Date', 'Supplier', 'Product', 'Brand', 'Qty', 'Unit Cost', 'Line Total'],
            tableData: purchaseLineItems.map((l) => [
              l.poId,
              formatDate(l.date),
              l.supplierName,
              l.productName,
              l.brand || '-',
              String(l.quantity),
              l.costPrice.toLocaleString(),
              l.totalCost.toLocaleString()
            ])
          }
        ],
        fileName: `Amanot_Purchase_Orders_${todayStr}.pdf`
      });
    } else if (selectedReportType === 'expenses') {
      brandedPdf({
        title: 'Business Expense Voucher Audit Log',
        subtitle: `Total Expense Vouchers: ${auditedExpensesList.length}`,
        businessScope,
        dateFilterText: periodText,
        generatedBy: currentUser.name,
        settings,
        tableHeaders: ['Voucher No', 'Date', 'Branch', 'Category', 'Title / Particulars', 'Vendor', 'Amount (BDT)', 'Recorded By'],
        tableData: auditedExpensesList.map((e) => [
          e.voucherNo || e.id,
          e.date,
          e.business === 'amanot_electronics' ? 'Electronics' : 'Enterprise',
          e.category,
          e.title,
          e.vendorName || 'N/A',
          e.amount.toLocaleString(),
          e.recordedBy
        ]),
        fileName: `Amanot_Expenses_Audit_${todayStr}.pdf`
      });
    } else if (selectedReportType === 'stocks') {
      brandedPdf({
        title: 'Inventory Stock Valuation & Quantity Audit Report',
        subtitle: `Total Products in Stock: ${filteredProducts.length}`,
        businessScope,
        dateFilterText: periodText,
        generatedBy: currentUser.name,
        settings,
        summaryMetrics: [
          { label: 'Total Products', value: `${filteredProducts.length} Items` },
          { label: 'Total Stock Units', value: `${filteredProducts.reduce((acc, p) => acc + p.stockQty, 0)} Units` },
          { label: 'Stock Cost Valuation', value: `BDT ${filteredProducts.reduce((acc, p) => acc + p.stockQty * p.costPrice, 0).toLocaleString()}` },
          { label: 'Stock Retail Valuation', value: `BDT ${filteredProducts.reduce((acc, p) => acc + p.stockQty * p.retailPrice, 0).toLocaleString()}` }
        ],
        tableHeaders: ['Product Name', 'SKU', 'Brand', 'Category', 'Branch', 'Stock Qty', 'Cost Price (BDT)', 'Retail Price (BDT)', 'Total Cost Valuation (BDT)'],
        tableData: filteredProducts.map((p) => [
          p.name,
          p.sku,
          p.brand,
          p.category,
          p.business === 'amanot_electronics' ? 'Electronics' : 'Enterprise',
          `${p.stockQty} ${p.unit}`,
          p.costPrice.toLocaleString(),
          p.retailPrice.toLocaleString(),
          (p.stockQty * p.costPrice).toLocaleString()
        ]),
        fileName: `Amanot_Stock_Valuation_${todayStr}.pdf`
      });
    } else if (selectedReportType === 'cash_flow') {
      brandedPdf({
        ...base,
        tableHeaders: ['', 'Amount'],
        tableData: [
          ['Cash sales', money(periodPosCashTotal)],
          ['Installment down payments', money(periodDownPaymentTotal)],
          ['Installments collected', money(periodEmiCollectionTotal)],
          ['Total money in', money(totalCashInflow)],
          ['Paid to suppliers', money(-totalStockProcurementOutflow)],
          ['Expenses paid', money(-totalOperatingExpenses)],
          ...(specialPaidOut > 0 ? [['Special discounts paid', money(-specialPaidOut)]] : []),
          ['Total money out', money(-totalCashOutflow)],
          ['Net cash', money(netCashFlow)]
        ]
      });
    } else if (selectedReportType === 'receivables') {
      const owing = customers.filter((c) => c.currentDue > 0).sort((a, b) => b.currentDue - a.currentDue);
      brandedPdf({
        ...base,
        tableHeaders: ['Customer', 'Phone', 'Purchases', 'Due'],
        tableData: [
          ...owing.map((c) => [c.name, c.phone, money(c.totalPurchases), money(c.currentDue)]),
          ['Total', '', money(total(owing.map((c) => c.totalPurchases))), money(total(owing.map((c) => c.currentDue)))]
        ]
      });
    } else if (selectedReportType === 'installment_ledger') {
      brandedPdf({
        ...base,
        tableHeaders: ['Paid on', 'Invoice', 'Customer', 'Installment', 'Paid by', 'Amount'],
        tableData: [
          ...filteredInstallmentCollections.map((c) => [
            formatDate(c.paidDate),
            c.invoiceId,
            c.customerName,
            `#${c.installmentNo}`,
            paymentModeLabel(c.paymentMode as any),
            money(c.amountPaid)
          ]),
          ['Total', '', '', '', '', money(periodEmiCollectionTotal)]
        ]
      });
    } else if (selectedReportType === 'referral_sales') {
      brandedPdf({
        ...base,
        tableHeaders: ['Referral', 'Invoices', 'Sales', 'Payout', 'Net'],
        tableData: [
          ...referralByPerson.map((r) => [r.name, String(r.invoiceCount), money(r.gross), money(r.payout), money(r.gross - r.payout)]),
          [
            'Total',
            String(total(referralByPerson.map((r) => r.invoiceCount))),
            money(referralTotals.referralGross),
            money(referralTotals.referralExpense),
            money(referralTotals.referralNet)
          ]
        ]
      });
    } else if (selectedReportType === 'statement') {
      const input = {
        sales: filteredSales,
        purchaseOrders: filteredPurchaseOrders,
        expenses: filteredExpenses,
        customerReturns: filteredCustomerReturns,
        damageLogs: filteredDamageLogs,
        lessSpecial
      };
      const entries = buildStatementEntries(input);
      const t = buildStatementTotals(input);
      brandedPdf({
        ...base,
        sections: [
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
                e.credit ? money(e.credit) : '',
                e.debit ? money(e.debit) : '',
                money(e.balance)
              ]),
              ['Total', '', '', '', money(t.totalCredit), money(t.totalDebit), money(t.netMovement)]
            ]
          }
        ]
      });
    }
  };

  const reportGroups: RailGroup<ReportType>[] = [
    {
      name: 'Summary',
      items: [
        { id: 'profit_loss', label: 'Profit and loss' },
        { id: 'cash_flow', label: 'Cash flow' },
        { id: 'statement', label: 'Full statement' }
      ]
    },
    {
      name: 'Sales',
      items: [
        { id: 'sales', label: 'Sales' },
        { id: 'product_profit', label: 'Sales by product' },
        { id: 'category_sales', label: 'Sales by category' },
        { id: 'sr_sales', label: 'Sales by SR' },
        { id: 'referral_sales', label: 'Referral sales' },
        { id: 'wholesale_sales', label: 'Wholesale' },
        { id: 'customer_returns', label: 'Returns' }
      ]
    },
    {
      name: 'Money owed',
      items: [
        { id: 'receivables', label: 'Customer dues' },
        { id: 'installment_ledger', label: 'Installments' }
      ]
    },
    {
      name: 'Stock and costs',
      items: [
        { id: 'stocks', label: 'Stock value' },
        { id: 'purchases', label: 'Purchases' },
        { id: 'stock_adjustments', label: 'Stock adjustments' },
        { id: 'expenses', label: 'Expenses' }
      ]
    }
  ];
  const categoryOptions = (() => {
    const set = new Set<string>();
    products.forEach((p) => (businessScope === 'all' || p.business === businessScope) && p.category && set.add(p.category.trim()));
    sales.forEach((sale) => (businessScope === 'all' || sale.business === businessScope) && sale.items.forEach((i) => i.category && set.add(i.category.trim())));
    purchaseOrders.forEach((po) => (businessScope === 'all' || po.business === businessScope) && po.items.forEach((i) => i.category && set.add(i.category.trim())));
    return [...set].sort((a, b) => a.localeCompare(b));
  })();
  const showCategory = CATEGORY_REPORTS.has(selectedReportType);
  const reportTitle = reportGroups.flatMap((g) => g.items).find((i) => i.id === selectedReportType)?.label || 'Report';
  const periodLabel = periodText(dateMode, fromDate, toDate) + (catActive ? `, ${categoryFilter}` : '');
  const pct = (part: number, whole: number) => (whole ? `${((part / whole) * 100).toFixed(1)}% of net sales` : undefined);

  const figures: FigureItem[] = (() => {
    switch (selectedReportType) {
      case 'profit_loss':
        return [
          { label: 'Net sales', value: taka(netRevenue) },
          { label: 'Gross profit', value: taka(grossProfit), sub: pct(grossProfit, netRevenue) },
          { label: 'Expenses', value: taka(totalOperatingExpenses) },
          { label: 'Net profit', value: taka(netOperatingProfit), tone: netOperatingProfit < 0 ? 'loss' : 'gain', sub: pct(netOperatingProfit, netRevenue) }
        ];
      case 'cash_flow':
        return [
          { label: 'Money in', value: taka(totalCashInflow) },
          { label: 'Money out', value: taka(totalCashOutflow) },
          { label: 'Net cash', value: taka(netCashFlow), tone: netCashFlow < 0 ? 'loss' : 'gain' }
        ];
      case 'sales':
        return [
          (() => {
            const gross = total(auditedSalesList.map((s) => s.grandTotal));
            const sp = total(auditedSalesList.map((s) => s.specialDiscount || 0));
            return lessSpecial && sp > 0
              ? { label: 'Sales', value: taka(gross - sp), sub: `${auditedSalesList.length} invoices, after ${taka(sp)} special discounts` }
              : { label: 'Sales', value: taka(gross), sub: `${auditedSalesList.length} invoices` };
          })(),
          { label: 'Collected', value: taka(total(auditedSalesList.map((s) => s.paidAmount))) },
          { label: 'Still due', value: taka(total(auditedSalesList.map((s) => s.dueAmount))) },
          { label: 'Cost of goods', value: taka(total(auditedSalesList.map((s) => s.totalCost))) }
        ];
      case 'product_profit':
        return [
          { label: 'Units sold', value: total(productProfitList.map((p) => p.qty)).toLocaleString() },
          { label: 'Sales', value: taka(total(productProfitList.map((p) => p.rev))) },
          { label: 'Cost', value: taka(total(productProfitList.map((p) => p.cost))) },
          { label: 'Profit', value: taka(total(productProfitList.map((p) => p.profit))) }
        ];
      case 'category_sales':
        return [
          { label: 'Units sold', value: total(categorySalesDetailedList.map((c) => c.unitsSold)).toLocaleString(), sub: `${categorySalesDetailedList.length} categories` },
          { label: 'Sales', value: taka(total(categorySalesDetailedList.map((c) => c.grossRevenue))) },
          { label: 'Cost', value: taka(total(categorySalesDetailedList.map((c) => c.cogs))) },
          { label: 'Profit', value: taka(total(categorySalesDetailedList.map((c) => c.netProfit))) }
        ];
      case 'sr_sales':
        return [
          { label: 'SRs', value: String(salesBySr.filter((r) => r.name !== 'No SR chosen').length) },
          { label: 'Invoices', value: total(salesBySr.map((r) => r.invoices)).toLocaleString() },
          { label: 'Net sales', value: taka(total(salesBySr.map((r) => r.net))) },
          { label: 'Collected', value: taka(total(salesBySr.map((r) => r.collected))) }
        ];
      case 'referral_sales':
        return [
          { label: 'Regular sales', value: taka(referralTotals.regularRevenue), sub: `${regularSales.length} invoices` },
          { label: 'Sales with referral', value: taka(referralTotals.referralGross), sub: `${referralSales.length} invoices` },
          { label: 'Referral payouts', value: taka(referralTotals.referralExpense) },
          { label: 'Net after payouts', value: taka(referralTotals.netRevenue) }
        ];
      case 'wholesale_sales':
        return [
          { label: 'Sales', value: taka(total(wholesaleSalesList.map((s) => s.grandTotal))), sub: `${wholesaleSalesList.length} invoices` },
          { label: 'Collected', value: taka(total(wholesaleSalesList.map((s) => s.paidAmount))) },
          { label: 'Still due', value: taka(total(wholesaleSalesList.map((s) => s.dueAmount))) },
          { label: 'Buyers', value: String(wholesaleCustomerSummary.length) }
        ];
      case 'customer_returns':
        return [
          { label: 'Returns', value: String(filteredCustomerReturns.length) },
          { label: 'Refunded', value: taka(totalCustomerReturnsAmount) }
        ];
      case 'receivables':
        return [
          { label: 'Customers owe', value: taka(total(customers.map((c) => (c.currentDue > 0 ? c.currentDue : 0)))) },
          { label: 'Customers with dues', value: String(customers.filter((c) => c.currentDue > 0).length) },
          { label: 'Installment balance', value: taka(totalFinancedEmiBalance) }
        ];
      case 'installment_ledger':
        return [
          { label: 'Installments collected', value: taka(periodEmiCollectionTotal), sub: `${filteredInstallmentCollections.length} payments` },
          { label: 'Down payments', value: taka(periodDownPaymentTotal) },
          { label: 'Balance outstanding', value: taka(totalFinancedEmiBalance) },
          { label: 'Overdue', value: taka(totalOverdueEmiAmount), tone: totalOverdueEmiAmount > 0 ? 'loss' : undefined }
        ];
      case 'stocks':
        return [
          { label: 'Products', value: filteredProducts.length.toLocaleString() },
          { label: 'Units in stock', value: total(filteredProducts.map((p) => p.stockQty)).toLocaleString() },
          { label: 'Value at cost', value: taka(total(filteredProducts.map((p) => p.stockQty * p.costPrice))) },
          { label: 'Value at retail', value: taka(total(filteredProducts.map((p) => p.stockQty * p.retailPrice))) }
        ];
      case 'purchases':
        if (catActive)
          return [
            { label: 'Orders', value: String(new Set(purchaseLineItems.map((l) => l.poId)).size) },
            { label: 'Purchased', value: taka(total(purchaseLineItems.map((l) => l.totalCost))) },
            { label: 'Units', value: total(purchaseLineItems.map((l) => l.quantity)).toLocaleString() }
          ];
        return [
          { label: 'Orders', value: auditedPurchaseOrdersList.length.toLocaleString() },
          { label: 'Purchased', value: taka(total(auditedPurchaseOrdersList.map((po) => po.totalCost))) },
          { label: 'Paid', value: taka(total(auditedPurchaseOrdersList.map((po) => po.paidAmount))) },
          { label: 'Due to suppliers', value: taka(total(auditedPurchaseOrdersList.map((po) => po.totalCost - po.paidAmount))) }
        ];
      case 'stock_adjustments':
        return [
          { label: 'Adjustments', value: String(filteredStockAdjustments.length) },
          { label: 'Damaged items', value: String(filteredDamageLogs.length) },
          { label: 'Damage loss', value: taka(totalDamageLossAmount), tone: totalDamageLossAmount > 0 ? 'loss' : undefined }
        ];
      case 'expenses': {
        const byCat: Record<string, number> = {};
        auditedExpensesList.forEach((e) => (byCat[e.category] = (byCat[e.category] || 0) + e.amount));
        const top = Object.entries(byCat).sort((a, b) => b[1] - a[1])[0];
        return [
          { label: 'Expenses', value: taka(total(auditedExpensesList.map((e) => e.amount))) },
          { label: 'Entries', value: String(auditedExpensesList.length) },
          { label: 'Largest category', value: top ? top[0] : 'None', sub: top ? taka(top[1]) : undefined }
        ];
      }
      default:
        return [];
    }
  })();

  // Operating expenses grouped by category for the profit and loss statement (screen + PDF)
  const expenseByCategory = (Object.entries(
    filteredExpenses.reduce<Record<string, number>>((m, e) => ((m[e.category] = (m[e.category] || 0) + e.amount), m), {})
  ) as [string, number][]).sort((a, b) => b[1] - a[1]);
  const profitLossRows: string[][] = [
    ['Sales before discounts', taka(grossSalesGrandTotal + totalDiscountsAllowed)],
    ['Discounts given', taka(-totalDiscountsAllowed)],
    ...(specialInSales > 0 ? [['Special discounts', taka(-specialInSales)]] : []),
    ['Returns refunded', taka(-totalCustomerReturnsAmount)],
    ['Net sales', taka(netRevenue)],
    ['Cost of goods sold', taka(-totalCOGS)],
    ['Gross profit', taka(grossProfit)],
    ...expenseByCategory.map(([cat, amt]) => [cat, taka(-amt)]),
    ...(totalDamageLossAmount > 0 ? [['Damaged stock', taka(-totalDamageLossAmount)]] : []),
    ...(totalReferralExpense - specialInSales > 0 ? [['Referral payouts', taka(-(totalReferralExpense - specialInSales))]] : []),
    ['Net profit', taka(netOperatingProfit)]
  ];


  return (
    <div className="rpt pb-12">
      <h1 className="text-[22px] font-semibold tracking-tight mb-6" style={{ color: RC.ink }}>
        Reports
      </h1>

      <div className="flex flex-col lg:flex-row gap-6 lg:gap-8">
        <ReportRail groups={reportGroups} value={selectedReportType} onChange={setSelectedReportType} />

        <div className="flex-1 min-w-0">
          <ReportHeader
            title={reportTitle}
            meta={`${periodText(dateMode, fromDate, toDate)}, ${scopeText(businessScope).toLowerCase()}${catActive ? `, ${categoryFilter}` : ''}`}
            actions={
              <>
                <ToolButton kind="excel" onClick={handleExportExcel}>
                  Excel
                </ToolButton>
                <ToolButton kind="pdf" onClick={handleExportPDF} primary>
                  Download PDF
                </ToolButton>
              </>
            }
          >
            <Segmented label="Period" value={dateMode as PeriodMode} options={PERIODS} onChange={(v) => setDateMode(v)} />
            {dateMode === 'custom' && <DateRange from={fromDate} to={toDate} onFrom={setFromDate} onTo={setToDate} />}
            {SPECIAL_REPORTS.has(selectedReportType) && <SpecialDiscountSwitch />}
            {showCategory && (
              <select aria-label="Category" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} className="rpt-input h-8 px-2.5 text-[13px]">
                <option value="all">All categories</option>
                {categoryOptions.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            )}
          </ReportHeader>

          <FigureStrip items={figures} />

      {selectedReportType === 'profit_loss' && (
        <section className="rpt-statement overflow-hidden bg-white border rounded-xl" style={{ borderColor: RC.line }}>
          <StatementRow label="Sales before discounts" value={grossSalesGrandTotal + totalDiscountsAllowed} />
          <StatementRow label="Discounts given" value={-totalDiscountsAllowed} indent />
          {specialInSales > 0 && <StatementRow label="Special discounts" value={-specialInSales} indent />}
          <StatementRow label="Returns refunded" value={-totalCustomerReturnsAmount} indent />
          <StatementRow label="Net sales" value={netRevenue} total />
          <StatementRow label="Cost of goods sold" value={-totalCOGS} indent />
          <StatementRow label="Gross profit" value={grossProfit} total note={netRevenue ? `${((grossProfit / netRevenue) * 100).toFixed(1)}%` : undefined} />
          {expenseByCategory.length === 0 ? (
            <StatementRow label="Operating expenses" value={0} indent />
          ) : (
            expenseByCategory.map(([cat, amt]) => <StatementRow key={cat} label={cat} value={-amt} indent />)
          )}
          {totalDamageLossAmount > 0 && <StatementRow label="Damaged stock" value={-totalDamageLossAmount} indent />}
          {totalReferralExpense - specialInSales > 0 && <StatementRow label="Referral payouts" value={-(totalReferralExpense - specialInSales)} indent />}
          <StatementRow label="Net profit" value={netOperatingProfit} grand note={netRevenue ? `${((netOperatingProfit / netRevenue) * 100).toFixed(1)}%` : undefined} />
        </section>
      )}
      {/* CUSTOMER SALES RETURNS LOG REPORT */}
      {selectedReportType === 'customer_returns' && (
        <div className="rpt-body space-y-5">

          {/* Table of returns */}
          {filteredCustomerReturns.length === 0 ? (
            <div className="p-8 text-center bg-slate-50 rounded-2xl border border-dashed border-slate-200">
              <RotateCcw className="w-8 h-8 text-slate-400 mx-auto mb-2 opacity-50" />
              <p className="text-slate-600 font-bold text-sm">No Customer Returns Logged</p>
              <p className="text-slate-400 text-xs mt-1">
                There are no sales returns recorded for the selected audit period and business branch.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto border border-slate-200 rounded-2xl">
              <div className="overflow-x-auto">
<table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-900 text-white font-bold uppercase tracking-wider text-[11px]">
                    <th className="p-3">Return</th>
                    <th className="p-3">Invoice #</th>
                    <th className="p-3">Branch</th>
                    <th className="p-3">Customer</th>
                    <th className="p-3">Items</th>
                    <th className="p-3">Refund</th>
                    <th className="p-3">Refunded by</th>
                    <th className="p-3">Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-medium text-slate-800">
                  {filteredCustomerReturns.map((ret) => (
                    <tr key={ret.id} className="hover:bg-slate-50/80 transition">
                      <td className="p-3">
                        <span className="font-extrabold text-slate-900 block font-mono">{ret.id}</span>
                        <span className="text-[10px] text-slate-500">
                          {new Date(ret.createdAt).toLocaleString('en-GB', {
                            dateStyle: 'medium',
                            timeStyle: 'short'
                          })}
                        </span>
                      </td>

                      <td className="p-3">
                        <span className="font-bold text-blue-700 font-mono">{ret.invoiceId}</span>
                      </td>

                      <td className="p-3">
                        <span
                          className={`inline-block px-2 py-0.5 rounded text-[10px] font-extrabold uppercase ${
                            ret.business === 'amanot_electronics'
                              ? 'bg-blue-100 text-blue-800'
                              : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          {ret.business === 'amanot_electronics' ? 'Electronics' : 'Enterprise'}
                        </span>
                      </td>

                      <td className="p-3">
                        <span className="font-bold text-slate-900 block">{ret.customerName}</span>
                        <span className="text-[10px] text-slate-500 font-mono">{ret.customerPhone}</span>
                      </td>

                      <td className="p-3 max-w-xs">
                        <div className="space-y-1">
                          {ret.items.map((it, idx) => (
                            <div key={idx} className="flex items-center justify-between gap-2 text-[11px] bg-slate-50 p-1.5 rounded border border-slate-100">
                              <span className="font-semibold text-slate-900 truncate">
                                {it.productName} <strong className="text-blue-600">(x{it.quantity})</strong>
                              </span>
                              <span
                                className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase ${
                                  it.condition === 'good_restock'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-rose-100 text-rose-800'
                                }`}
                              >
                                {it.condition === 'good_restock' ? 'Restocked' : 'Damaged'}
                              </span>
                            </div>
                          ))}
                        </div>
                      </td>

                      <td className="p-3">
                        <span className="font-black text-rose-700 font-mono text-sm">
                          ৳{ret.totalRefundAmount.toLocaleString()}
                        </span>
                      </td>

                      <td className="p-3">
                        <span className="px-2 py-1 rounded-lg bg-slate-100 text-slate-800 font-bold text-[10px] uppercase border border-slate-200">
                          {ret.refundMode === 'cash'
                            ? 'Cash Refund'
                            : ret.refundMode === 'bkash_nagad'
                            ? 'bKash/Nagad'
                            : ret.refundMode === 'customer_credit'
                            ? 'Store Credit'
                            : 'Bank Transfer'}
                        </span>
                      </td>

                      <td className="p-3">
                        <span className="text-slate-900 font-semibold block">{ret.reason}</span>
                        <span className="text-[10px] text-slate-500 block">By: {ret.createdBy}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
          </div>
            </div>
          )}
        </div>
      )}

      {/* 3. STOCK ADJUSTMENTS & DAMAGE LOSS AUDIT REPORT */}
      {selectedReportType === 'stock_adjustments' && (
        <div className="rpt-body space-y-5">

          {/* Combined Table of Stock Adjustments & Damage Logs */}
          {filteredStockAdjustments.length === 0 && filteredDamageLogs.length === 0 ? (
            <div className="p-8 text-center bg-slate-50 rounded-2xl border border-dashed border-slate-200">
              <AlertTriangle className="w-8 h-8 text-slate-400 mx-auto mb-2 opacity-50" />
              <p className="text-slate-600 font-bold text-sm">No Stock Adjustments or Damage Losses Logged</p>
              <p className="text-slate-400 text-xs mt-1">
                There are no manual quantity adjustments or breakage losses recorded for the selected period.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto border border-slate-200 rounded-2xl">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-900 text-white font-bold uppercase tracking-wider text-[11px]">
                    <th className="p-3">Reference</th>
                    <th className="p-3">Branch</th>
                    <th className="p-3">Product</th>
                    <th className="p-3 text-center">Brand</th>
                    <th className="p-3 text-center">Type</th>
                    <th className="p-3 text-center">Qty</th>
                    <th className="p-3 text-right">Value</th>
                    <th className="p-3">Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-medium text-slate-800">
                  {/* Stock Adjustments Rows */}
                  {filteredStockAdjustments.map((sa) => {
                    const prod = products.find((x) => x.id === sa.productId);
                    const val = (prod?.costPrice || 0) * sa.quantity;

                    return (
                      <tr key={sa.id} className="hover:bg-slate-50/80 transition">
                        <td className="p-3">
                          <span className="font-extrabold text-slate-900 block font-mono">{sa.id}</span>
                          <span className="text-[10px] text-slate-500 font-mono">
                            {sa.createdAt.substring(0, 10)}
                          </span>
                        </td>

                        <td className="p-3">
                          <span
                            className={`inline-block px-2 py-0.5 rounded text-[10px] font-extrabold uppercase ${
                              sa.business === 'amanot_electronics'
                                ? 'bg-blue-100 text-blue-800'
                                : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            {sa.business === 'amanot_electronics' ? 'Electronics' : 'Enterprise'}
                          </span>
                        </td>

                        <td className="p-3">
                          <span className="font-bold text-slate-900 block">{sa.productName}</span>
                          <span className="text-[10px] font-mono text-slate-500">SKU: {sa.sku}</span>
                        </td>

                        <td className="p-3 text-center">
                          <span className="text-slate-700 font-semibold">{sa.brand}</span>
                          <span className="text-[10px] text-slate-400 block">{sa.category}</span>
                        </td>

                        <td className="p-3 text-center">
                          <span
                            className={`inline-block px-2 py-0.5 rounded text-[10px] font-black uppercase ${
                              sa.adjustmentType === 'increment'
                                ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                : 'bg-amber-100 text-amber-800 border border-amber-300'
                            }`}
                          >
                            {sa.adjustmentType === 'increment' ? 'Added' : 'Removed'}
                          </span>
                        </td>

                        <td className="p-3 text-center font-mono font-bold text-slate-900">
                          {sa.quantity}
                        </td>

                        <td className="p-3 text-right font-mono font-bold text-slate-800">
                          ৳{val.toLocaleString()}
                        </td>

                        <td className="p-3">
                          <span className="text-slate-900 font-semibold block">{sa.reason}</span>
                          <span className="text-[10px] text-slate-500 block">By: {sa.performedBy}</span>
                        </td>
                      </tr>
                    );
                  })}

                  {/* Damage Logs Rows */}
                  {filteredDamageLogs.map((dl) => (
                    <tr key={dl.id} className="bg-rose-50/40 hover:bg-rose-50/80 transition">
                      <td className="p-3">
                        <span className="font-extrabold text-rose-900 block font-mono">{dl.id}</span>
                        <span className="text-[10px] text-rose-700 font-mono">
                          {dl.createdAt.substring(0, 10)}
                        </span>
                      </td>

                      <td className="p-3">
                        <span
                          className={`inline-block px-2 py-0.5 rounded text-[10px] font-extrabold uppercase ${
                            dl.business === 'amanot_electronics'
                              ? 'bg-blue-100 text-blue-800'
                              : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          {dl.business === 'amanot_electronics' ? 'Electronics' : 'Enterprise'}
                        </span>
                      </td>

                      <td className="p-3">
                        <span className="font-bold text-slate-900 block">{dl.productName}</span>
                        <span className="text-[10px] font-mono text-slate-500">SKU: {dl.sku}</span>
                      </td>

                      <td className="p-3 text-center">
                        <span className="text-slate-700 font-semibold">{dl.brand}</span>
                        <span className="text-[10px] text-slate-400 block">{dl.category}</span>
                      </td>

                      <td className="p-3 text-center">
                        <span className="inline-block px-2 py-0.5 rounded text-[10px] font-black uppercase bg-rose-200 text-rose-900 border border-rose-300">
                          Damage
                        </span>
                      </td>

                      <td className="p-3 text-center font-mono font-bold text-rose-900">
                        {dl.quantity}
                      </td>

                      <td className="p-3 text-right font-mono font-black text-rose-700">
                        -৳{dl.totalLoss.toLocaleString()}
                      </td>

                      <td className="p-3">
                        <span className="text-rose-900 font-semibold block">{dl.cause}</span>
                        <span className="text-[10px] text-rose-700 block">Reported By: {dl.reportedBy}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 4. DETAILED SALES AUDIT REPORT */}
      {selectedReportType === 'sales' && (
        <div className="rpt-body space-y-5">
          <div className="rpt-tools flex flex-wrap items-center gap-2">

            {/* Controls */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  placeholder="Search Invoice #, Customer, Phone..."
                  value={salesSearch}
                  onChange={(e) => setSalesSearch(e.target.value)}
                  className="pl-9 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium w-72 focus:bg-white focus:outline-none"
                />
              </div>

              <select
                value={salesStatusFilter}
                onChange={(e) => setSalesStatusFilter(e.target.value as any)}
                className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700"
              >
                <option value="all">All Payment Status</option>
                <option value="paid">Paid</option>
                <option value="partial">Partially Paid</option>
                <option value="due">Unpaid / Full Due</option>
              </select>

              <select
                value={salesTypeFilter}
                onChange={(e) => setSalesTypeFilter(e.target.value as any)}
                className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700"
              >
                <option value="all">All Sale Types</option>
                <option value="pos">Direct POS Sales</option>
                <option value="installment">Installment Sales</option>
              </select>
            </div>
          </div>


          {/* Table */}
          {auditedSalesList.length === 0 ? (
            <div className="text-center py-8 text-slate-500 text-xs border border-dashed border-slate-200 rounded-xl">
              No sales invoices match your search or filter criteria.
            </div>
          ) : (
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-slate-100 font-bold text-slate-700 border-b">
                  <tr>
                    <th className="p-3 w-8"></th>
                    <th className="p-3">Invoice</th>
                    <th className="p-3">Customer</th>
                    <th className="p-3">Branch</th>
                    <th className="p-3 text-center">Type</th>
                    <th className="p-3 text-right">Subtotal</th>
                    <th className="p-3 text-right">Discount</th>
                    <th className="p-3 text-right">Total</th>
                    <th className="p-3 text-right">Paid</th>
                    <th className="p-3 text-right">Due</th>
                    <th className="p-3 text-center">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {auditedSalesList.map((s) => {
                    const isExpanded = expandedSaleId === s.id;
                    return (
                      <React.Fragment key={s.id}>
                        <tr
                          onClick={() => setExpandedSaleId(isExpanded ? null : s.id)}
                          className="hover:bg-slate-50 cursor-pointer transition-colors"
                        >
                          <td className="p-3 text-slate-400">
                            {isExpanded ? <ChevronDown className="w-4 h-4 text-purple-600" /> : <ChevronRight className="w-4 h-4" />}
                          </td>
                          <td className="p-3">
                            <span className="font-bold font-mono text-purple-700 block">{s.id}</span>
                            <span className="text-[10px] text-slate-400 font-mono">{formatDate(s.createdAt)}</span>
                          </td>
                          <td className="p-3">
                            <div className="font-bold text-slate-900">{s.customerName}</div>
                            <div className="text-[10px] text-slate-500 font-mono">{s.customerPhone}</div>
                          </td>
                          <td className="p-3">
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                              {s.business === 'amanot_electronics' ? 'Electronics' : 'Enterprise'}
                            </span>
                          </td>
                          <td className="p-3 text-center">
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${s.isInstallment ? 'bg-purple-100 text-purple-800' : 'bg-blue-100 text-blue-800'}`}>
                              {s.isInstallment ? 'Installment' : 'Direct POS'}
                            </span>
                          </td>
                          <td className="p-3 text-right font-mono text-slate-600">৳{s.subtotal.toLocaleString()}</td>
                          <td className="p-3 text-right font-mono text-rose-600">-৳{s.discountTotal.toLocaleString()}</td>
                          <td className="p-3 text-right font-mono font-bold text-slate-900">৳{s.grandTotal.toLocaleString()}</td>
                          <td className="p-3 text-right font-mono font-bold text-emerald-700">৳{s.paidAmount.toLocaleString()}</td>
                          <td className="p-3 text-right font-mono font-bold text-rose-600">৳{s.dueAmount.toLocaleString()}</td>
                          <td className="p-3 text-center">
                            <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                              s.paymentStatus === 'paid' ? 'bg-emerald-100 text-emerald-800' : s.paymentStatus === 'partial' ? 'bg-amber-100 text-amber-800' : 'bg-rose-100 text-rose-800'
                            }`}>
                              {s.paymentStatus}
                            </span>
                          </td>
                        </tr>

                        {/* Expandable Line Item Inspector */}
                        {isExpanded && (
                          <tr className="bg-purple-50/50">
                            <td colSpan={11} className="p-4 border-t border-b border-purple-200">
                              <div className="space-y-3">
                                <div className="flex justify-between items-center">
                                  <h4 className="text-xs font-bold text-purple-900 uppercase tracking-wider flex items-center gap-1.5">
                                    <Package className="w-3.5 h-3.5" /> Line Items & Cost Margin Breakdown for {s.id}
                                  </h4>
                                  <span className="text-[11px] text-slate-500">
                                    Staff: <strong className="text-slate-800">{s.createdByStaffName || 'Admin'}</strong> | Payment:{' '}
                                    <strong className="text-slate-800">
                                      {s.paymentSplits && s.paymentSplits.length > 1
                                        ? splitBreakdownText(s.paymentSplits)
                                        : paymentModeLabel(s.paymentMode)}
                                    </strong>
                                  </span>
                                </div>

                                <table className="w-full text-left text-[11px] bg-white border border-slate-200 rounded-lg">
                                  <thead className="bg-slate-100 text-slate-700 font-bold border-b">
                                    <tr>
                                      <th className="p-2">Product</th>
                                      <th className="p-2">Brand</th>
                                      <th className="p-2 text-center">Qty</th>
                                      <th className="p-2 text-right">Price</th>
                                      <th className="p-2 text-right">Total</th>
                                      <th className="p-2 text-right">Cost</th>
                                      <th className="p-2 text-right">Margin</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100 font-mono">
                                    {s.items.map((item, idx) => {
                                      const lineCost = item.costPrice * item.quantity;
                                      const lineMargin = item.total - lineCost;
                                      return (
                                        <tr key={idx} className="hover:bg-slate-50">
                                          <td className="p-2 font-sans font-bold text-slate-900">{item.productName}</td>
                                          <td className="p-2 font-sans text-slate-600">{item.brand}</td>
                                          <td className="p-2 text-center font-bold">{item.quantity}</td>
                                          <td className="p-2 text-right">৳{item.unitPrice.toLocaleString()}</td>
                                          <td className="p-2 text-right font-bold text-slate-900">৳{item.total.toLocaleString()}</td>
                                          <td className="p-2 text-right text-slate-500">৳{item.costPrice.toLocaleString()}</td>
                                          <td className="p-2 text-right font-bold text-emerald-700">৳{lineMargin.toLocaleString()}</td>
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* WHOLESALE SALES & BUYER DUES */}
      {selectedReportType === 'wholesale_sales' && (
        <div className="rpt-body space-y-5">
          <div className="rpt-tools flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  placeholder="Search Invoice #, Buyer, Phone..."
                  value={salesSearch}
                  onChange={(e) => setSalesSearch(e.target.value)}
                  className="pl-9 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium w-72 focus:bg-white focus:outline-none"
                />
              </div>
              <select
                value={salesStatusFilter}
                onChange={(e) => setSalesStatusFilter(e.target.value as any)}
                className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700"
              >
                <option value="all">All Payment Status</option>
                <option value="paid">Paid</option>
                <option value="partial">Partially Paid</option>
                <option value="due">Unpaid / Full Due</option>
              </select>
            </div>
          </div>


          {wholesaleSalesList.length === 0 ? (
            <div className="text-center py-8 text-slate-500 text-xs border border-dashed border-slate-200 rounded-xl">
              No wholesale invoices match your search or filter criteria for this period.
            </div>
          ) : (
            <>
              {/* Per-Buyer Rollup */}
              <div>
                <h3 className="text-xs font-black text-slate-700 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                  By buyer
                </h3>
                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-slate-100 font-bold text-slate-700 border-b">
                      <tr>
                        <th className="p-3">Buyer</th>
                        <th className="p-3">Phone</th>
                        <th className="p-3 text-center">Invoices</th>
                        <th className="p-3 text-right">Billed</th>
                        <th className="p-3 text-right">Paid</th>
                        <th className="p-3 text-right">Outstanding</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {wholesaleCustomerSummary.map((c) => (
                        <tr key={c.customerId} className="hover:bg-slate-50">
                          <td className="p-3 font-bold text-slate-900">{c.name}</td>
                          <td className="p-3 font-mono text-slate-500">{c.phone}</td>
                          <td className="p-3 text-center font-bold">{c.invoices}</td>
                          <td className="p-3 text-right font-mono font-bold text-slate-900">৳{c.billed.toLocaleString()}</td>
                          <td className="p-3 text-right font-mono text-emerald-700">৳{c.paid.toLocaleString()}</td>
                          <td className={`p-3 text-right font-mono font-bold ${c.due > 0 ? 'text-rose-600' : 'text-slate-400'}`}>৳{c.due.toLocaleString()}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="bg-slate-50 border-t-2 border-slate-300 font-bold">
                      <tr>
                        <td className="p-3" colSpan={2}>Total</td>
                        <td className="p-3 text-center">{wholesaleCustomerSummary.reduce((a, c) => a + c.invoices, 0)}</td>
                        <td className="p-3 text-right font-mono text-slate-900">৳{wholesaleCustomerSummary.reduce((a, c) => a + c.billed, 0).toLocaleString()}</td>
                        <td className="p-3 text-right font-mono text-emerald-700">৳{wholesaleCustomerSummary.reduce((a, c) => a + c.paid, 0).toLocaleString()}</td>
                        <td className="p-3 text-right font-mono text-rose-600">৳{wholesaleCustomerSummary.reduce((a, c) => a + c.due, 0).toLocaleString()}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>

              {/* Wholesale Invoice Detail */}
              <div>
                <h3 className="text-xs font-black text-slate-700 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                  Invoices
                </h3>
                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-slate-100 font-bold text-slate-700 border-b">
                      <tr>
                        <th className="p-3 w-8"></th>
                        <th className="p-3">Invoice</th>
                        <th className="p-3">Buyer</th>
                        <th className="p-3">Branch</th>
                        <th className="p-3 text-right">Total</th>
                        <th className="p-3 text-right">Paid</th>
                        <th className="p-3 text-right">Due</th>
                        <th className="p-3 text-center">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {wholesaleSalesList.map((s) => {
                        const isExpanded = expandedSaleId === s.id;
                        return (
                          <React.Fragment key={s.id}>
                            <tr
                              onClick={() => setExpandedSaleId(isExpanded ? null : s.id)}
                              className="hover:bg-slate-50 cursor-pointer transition-colors"
                            >
                              <td className="p-3 text-slate-400">
                                {isExpanded ? <ChevronDown className="w-4 h-4 text-indigo-600" /> : <ChevronRight className="w-4 h-4" />}
                              </td>
                              <td className="p-3">
                                <span className="font-bold font-mono text-indigo-700 block">{s.id}</span>
                                <span className="text-[10px] text-slate-400 font-mono">{formatDate(s.createdAt)}</span>
                              </td>
                              <td className="p-3">
                                <div className="font-bold text-slate-900">{s.customerName}</div>
                                <div className="text-[10px] text-slate-500 font-mono">{s.customerPhone}</div>
                              </td>
                              <td className="p-3">
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                                  {s.business === 'amanot_electronics' ? 'Electronics' : 'Enterprise'}
                                </span>
                              </td>
                              <td className="p-3 text-right font-mono font-bold text-slate-900">৳{s.grandTotal.toLocaleString()}</td>
                              <td className="p-3 text-right font-mono font-bold text-emerald-700">৳{s.paidAmount.toLocaleString()}</td>
                              <td className="p-3 text-right font-mono font-bold text-rose-600">৳{s.dueAmount.toLocaleString()}</td>
                              <td className="p-3 text-center">
                                <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                                  s.paymentStatus === 'paid' ? 'bg-emerald-100 text-emerald-800' : s.paymentStatus === 'partial' ? 'bg-amber-100 text-amber-800' : 'bg-rose-100 text-rose-800'
                                }`}>
                                  {s.paymentStatus}
                                </span>
                              </td>
                            </tr>
                            {isExpanded && (
                              <tr className="bg-indigo-50/50">
                                <td colSpan={8} className="p-4 border-t border-b border-indigo-200">
                                  <table className="w-full text-left text-[11px] bg-white border border-slate-200 rounded-lg">
                                    <thead className="bg-slate-100 text-slate-700 font-bold border-b">
                                      <tr>
                                        <th className="p-2">Product</th>
                                        <th className="p-2">Brand</th>
                                        <th className="p-2 text-center">Qty</th>
                                        <th className="p-2 text-right">Price</th>
                                        <th className="p-2 text-right">Total</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 font-mono">
                                      {s.items.map((item, idx) => (
                                        <tr key={idx} className="hover:bg-slate-50">
                                          <td className="p-2 font-sans font-bold text-slate-900">{item.productName}</td>
                                          <td className="p-2 font-sans text-slate-600">{item.brand}</td>
                                          <td className="p-2 text-center font-bold">{item.quantity}</td>
                                          <td className="p-2 text-right">৳{item.unitPrice.toLocaleString()}</td>
                                          <td className="p-2 text-right font-bold text-slate-900">৳{item.total.toLocaleString()}</td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* 3. PRODUCT-WISE SALES AUDIT */}
      {selectedReportType === 'product_profit' && (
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
                  <th className="p-3 text-right">Margin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono">
                {productProfitList.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="p-6 text-center text-slate-500 text-xs">
                      No products matched your search.
                    </td>
                  </tr>
                ) : (
                  productProfitList.map((p, idx) => {
                    const marginPct = p.rev > 0 ? ((p.profit / p.rev) * 100).toFixed(1) : '0';
                    return (
                      <tr key={p.id || idx} className="hover:bg-slate-50 transition-colors">
                        <td className="p-3 text-center font-bold text-slate-400">{idx + 1}</td>
                        <td className="p-3 font-sans font-bold text-slate-900">{p.name}</td>
                        <td className="p-3 font-sans">
                          <div>{p.brand}</div>
                          <div className="text-[10px] text-slate-400">{p.category}</div>
                        </td>
                        <td className="p-3 text-center font-bold">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] ${p.stockQty > 5 ? 'bg-slate-100 text-slate-800' : 'bg-amber-100 text-amber-900 font-black'}`}>
                            {p.stockQty} pcs
                          </span>
                        </td>
                        <td className="p-3 text-center font-bold text-purple-700">{p.qty}</td>
                        <td className="p-3 text-right font-bold text-slate-900">৳{p.rev.toLocaleString()}</td>
                        <td className="p-3 text-right text-slate-600">৳{p.cost.toLocaleString()}</td>
                        <td className="p-3 text-right font-black text-emerald-600">৳{p.profit.toLocaleString()}</td>
                        <td className="p-3 text-right font-bold text-purple-700">{marginPct}%</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 4. PURCHASE & PROCUREMENT AUDIT */}
      {selectedReportType === 'purchases' && (
        <div className="rpt-body space-y-5">
          <div className="rpt-tools flex flex-wrap items-center gap-2">

            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  placeholder="Search PO #, Supplier Name..."
                  value={purchasesSearch}
                  onChange={(e) => setPurchasesSearch(e.target.value)}
                  className="pl-9 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium w-72 focus:bg-white focus:outline-none"
                />
              </div>

              <select
                value={purchasesStatusFilter}
                onChange={(e) => setPurchasesStatusFilter(e.target.value as any)}
                className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700"
              >
                <option value="all">All Payment Status</option>
                <option value="paid">Paid</option>
                <option value="partial">Partially Paid</option>
                <option value="due">Unpaid / Full Due</option>
              </select>
            </div>
          </div>


          {auditedPurchaseOrdersList.length === 0 ? (
            <div className="text-center py-8 text-slate-500 text-xs border border-dashed border-slate-200 rounded-xl">
              No purchase orders found matching the filter.
            </div>
          ) : (
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-slate-100 font-bold text-slate-700 border-b">
                  <tr>
                    <th className="p-3 w-8"></th>
                    <th className="p-3">Order</th>
                    <th className="p-3">Supplier</th>
                    <th className="p-3">Branch</th>
                    <th className="p-3 text-center">Items</th>
                    <th className="p-3 text-right">Order value</th>
                    <th className="p-3 text-right">Paid</th>
                    <th className="p-3 text-right">Due</th>
                    <th className="p-3 text-center">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 font-mono">
                  {auditedPurchaseOrdersList.map((po) => {
                    const isExpanded = expandedPoId === po.id;
                    const payableDue = po.totalCost - po.paidAmount;
                    return (
                      <React.Fragment key={po.id}>
                        <tr
                          onClick={() => setExpandedPoId(isExpanded ? null : po.id)}
                          className="hover:bg-slate-50 cursor-pointer transition-colors"
                        >
                          <td className="p-3 text-slate-400">
                            {isExpanded ? <ChevronDown className="w-4 h-4 text-purple-600" /> : <ChevronRight className="w-4 h-4" />}
                          </td>
                          <td className="p-3">
                            <span className="font-bold text-purple-700 block">{po.id}</span>
                            <span className="text-[10px] text-slate-400">{formatDate(po.createdAt)}</span>
                          </td>
                          <td className="p-3 font-sans font-bold text-slate-900">{po.supplierName}</td>
                          <td className="p-3 font-sans">
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                              {po.business === 'amanot_electronics' ? 'Electronics' : 'Enterprise'}
                            </span>
                          </td>
                          <td className="p-3 text-center font-bold text-slate-800">
                            {po.items.reduce((sum, i) => sum + i.quantity, 0)} pcs
                          </td>
                          <td className="p-3 text-right font-bold text-slate-900">৳{po.totalCost.toLocaleString()}</td>
                          <td className="p-3 text-right font-bold text-emerald-700">৳{po.paidAmount.toLocaleString()}</td>
                          <td className="p-3 text-right font-bold text-rose-600">৳{payableDue.toLocaleString()}</td>
                          <td className="p-3 text-center">
                            <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                              po.paymentStatus === 'paid' ? 'bg-emerald-100 text-emerald-800' : po.paymentStatus === 'partial' ? 'bg-amber-100 text-amber-800' : 'bg-rose-100 text-rose-800'
                            }`}>
                              {po.paymentStatus}
                            </span>
                          </td>
                        </tr>

                        {/* Expandable PO Line Items */}
                        {isExpanded && (
                          <tr className="bg-purple-50/50">
                            <td colSpan={9} className="p-4 border-t border-b border-purple-200">
                              <div className="space-y-2">
                                <h4 className="text-xs font-bold text-purple-900 uppercase tracking-wider flex items-center gap-1.5">
                                  <Truck className="w-3.5 h-3.5" /> Items Ordered in Purchase Order {po.id}
                                </h4>
                                <table className="w-full text-left text-[11px] bg-white border border-slate-200 rounded-lg">
                                  <thead className="bg-slate-100 text-slate-700 font-bold border-b">
                                    <tr>
                                      <th className="p-2">Product</th>
                                      <th className="p-2 text-center">Quantity</th>
                                      <th className="p-2 text-right">Cost</th>
                                      <th className="p-2 text-right">Line total</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100 font-mono">
                                    {po.items.map((item, idx) => (
                                      <tr key={idx} className="hover:bg-slate-50">
                                        <td className="p-2 font-sans font-bold text-slate-900">{item.productName}</td>
                                        <td className="p-2 text-center font-bold">{item.quantity}</td>
                                        <td className="p-2 text-right">৳{item.costPrice.toLocaleString()}</td>
                                        <td className="p-2 text-right font-bold text-slate-900">৳{item.totalCost.toLocaleString()}</td>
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
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Full purchased-product breakdown across every PO in range */}
          <div className="space-y-2 pt-2">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-t pt-3">
              <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
                <Package className="w-4 h-4 text-purple-600" />
                Products received ({purchasedUnitsTotal} units)
              </h3>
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
                  {purchaseLineItems.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="p-6 text-center text-slate-500 text-xs">
                        No purchased products in this date range.
                      </td>
                    </tr>
                  ) : (
                    purchaseLineItems.map((l) => (
                      <tr key={l.key} className="hover:bg-slate-50 transition">
                        <td className="p-3 font-mono font-bold text-purple-700 whitespace-nowrap">{l.poId}</td>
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
                    <td className="p-3 text-center font-mono">{purchasedUnitsTotal} pcs</td>
                    <td className="p-3"></td>
                    <td className="p-3 text-right font-mono font-black">
                      ৳{purchaseLineItems.reduce((s, l) => s + l.totalCost, 0).toLocaleString()}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 5. BUSINESS EXPENSE AUDIT REPORT */}
      {selectedReportType === 'expenses' && (
        <div className="rpt-body space-y-5">
          <div className="rpt-tools flex flex-wrap items-center gap-2">

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  placeholder="Search Title, Vendor, Voucher #..."
                  value={expenseSearch}
                  onChange={(e) => setExpenseSearch(e.target.value)}
                  className="pl-9 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium w-72 focus:bg-white focus:outline-none"
                />
              </div>

              <select
                value={expenseCatFilter}
                onChange={(e) => setExpenseCatFilter(e.target.value)}
                className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700"
              >
                <option value="all">All Expense Categories</option>
                <option value="Shop Rent">Shop Rent</option>
                <option value="Electricity & Utility">Electricity & Utility</option>
                <option value="Staff Salary">Staff Salary</option>
                <option value="Transport & Freight">Transport & Freight</option>
                <option value="Entertainment & Tea">Entertainment & Tea</option>
                <option value="Marketing & Promo">Marketing & Promo</option>
                <option value="Other">Other</option>
              </select>
            </div>
          </div>


          {/* Table */}
          {auditedExpensesList.length === 0 ? (
            <div className="text-center py-8 text-slate-500 text-xs border border-dashed border-slate-200 rounded-xl">
              No operating expenses match your search or filter.
            </div>
          ) : (
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-slate-100 font-bold text-slate-700 border-b">
                  <tr>
                    <th className="p-3">Date</th>
                    <th className="p-3">Voucher</th>
                    <th className="p-3">Category</th>
                    <th className="p-3">Expense</th>
                    <th className="p-3">Branch</th>
                    <th className="p-3">Paid by</th>
                    <th className="p-3">By</th>
                    <th className="p-3 text-right">Amount</th>
                    <th className="p-3 text-center">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono">
                  {auditedExpensesList.map((exp) => (
                    <tr key={exp.id} className="hover:bg-slate-50 transition-colors">
                      <td className="p-3 text-slate-600">{formatDate(exp.date)}</td>
                      <td className="p-3 font-bold text-purple-700">{exp.voucherNo || exp.id}</td>
                      <td className="p-3 font-sans">
                        <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-800 font-bold text-[10px] border border-slate-200">
                          {exp.category}
                        </span>
                      </td>
                      <td className="p-3 font-sans font-bold text-slate-900">
                        <div>{exp.title}</div>
                        {exp.vendorName && <div className="text-[10px] text-slate-400 font-normal">Vendor: {exp.vendorName}</div>}
                      </td>
                      <td className="p-3 font-sans">
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                          {exp.business === 'amanot_electronics' ? 'Electronics' : 'Enterprise'}
                        </span>
                      </td>
                      <td className="p-3 font-sans capitalize">{exp.paymentMode || 'cash'}</td>
                      <td className="p-3 font-sans text-slate-600">{exp.recordedBy || 'Admin'}</td>
                      <td className="p-3 text-right font-black text-rose-600 font-mono text-sm">৳{exp.amount.toLocaleString()}</td>
                      <td className="p-3 text-center">
                        <button
                          onClick={() => setSelectedExpenseVoucher(exp)}
                          className="px-2 py-1 bg-purple-50 text-purple-700 hover:bg-purple-100 rounded text-[10px] font-bold border border-purple-200"
                        >
                          View
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* EXPENSE VOUCHER AUDIT MODAL */}
      {selectedExpenseVoucher && (
        <div className="modal-overlay fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6 space-y-4 border border-slate-200">
            <div className="flex justify-between items-center border-b pb-3">
              <h3 className="font-black text-slate-900 text-sm flex items-center gap-1.5">
                Expense voucher
              </h3>
              <button
                onClick={() => setSelectedExpenseVoucher(null)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-1">
                <div className="flex justify-between font-mono">
                  <span className="text-slate-500">Voucher No:</span>
                  <span className="font-bold text-purple-700">{selectedExpenseVoucher.voucherNo || selectedExpenseVoucher.id}</span>
                </div>
                <div className="flex justify-between font-mono">
                  <span className="text-slate-500">Date:</span>
                  <span className="font-bold text-slate-800">{formatDate(selectedExpenseVoucher.date)}</span>
                </div>
                <div className="flex justify-between font-mono">
                  <span className="text-slate-500">Business Branch:</span>
                  <span className="font-bold text-slate-800">{selectedExpenseVoucher.business === 'amanot_electronics' ? 'Amanot Electronics' : 'Amanot Enterprise'}</span>
                </div>
              </div>

              <div className="space-y-1">
                <span className="text-slate-500 text-[10px] uppercase font-bold">Category</span>
                <p className="font-bold text-slate-900 bg-purple-50 text-purple-900 p-2 rounded-lg border border-purple-200">
                  {selectedExpenseVoucher.category}
                </p>
              </div>

              <div className="space-y-1">
                <span className="text-slate-500 text-[10px] uppercase font-bold">Expense Title & Vendor</span>
                <p className="font-bold text-slate-900 text-sm">{selectedExpenseVoucher.title}</p>
                {selectedExpenseVoucher.vendorName && <p className="text-slate-600 text-xs">Payee Vendor: {selectedExpenseVoucher.vendorName}</p>}
              </div>

              <div className="flex justify-between items-center bg-rose-50 p-3 rounded-xl border border-rose-200">
                <span className="font-bold text-rose-900 text-xs">Voucher Amount Paid:</span>
                <span className="font-mono font-black text-xl text-rose-600">৳{selectedExpenseVoucher.amount.toLocaleString()}</span>
              </div>

              {selectedExpenseVoucher.notes && (
                <div className="space-y-1">
                  <span className="text-slate-500 text-[10px] uppercase font-bold">Audit Remarks / Notes</span>
                  <p className="text-slate-700 bg-slate-50 p-2 rounded-lg border border-slate-200 text-xs">{selectedExpenseVoucher.notes}</p>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 border-t pt-3">
              <button
                onClick={() => window.print()}
                className="px-3 py-1.5 bg-slate-900 text-white rounded-xl font-bold text-xs flex items-center gap-1 hover:bg-slate-800"
              >
                <Printer className="w-3.5 h-3.5" /> Print Voucher
              </button>
              <button
                onClick={() => setSelectedExpenseVoucher(null)}
                className="px-3 py-1.5 bg-slate-200 text-slate-800 rounded-xl font-bold text-xs hover:bg-slate-300"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 6. INSTALLMENT COLLECTIONS & EMI LEDGER */}
      {selectedReportType === 'installment_ledger' && (
        <div className="rpt-body space-y-5">


          {/* Collection Log Table */}
          <div className="space-y-3">
            <h3 className="text-sm font-bold text-slate-800 flex items-center justify-between">
              <span>Payments</span>
              <span className="text-xs text-slate-500 font-normal">
                Total: ৳{periodEmiCollectionTotal.toLocaleString()}
              </span>
            </h3>

            {filteredInstallmentCollections.length === 0 ? (
              <div className="text-center py-8 bg-slate-50 rounded-xl border border-dashed border-slate-300">
                <Receipt className="w-8 h-8 text-slate-400 mx-auto mb-2" />
                <p className="text-xs font-bold text-slate-600">No installment payments collected in this selected date range.</p>
                <p className="text-[11px] text-slate-400 mt-1">Try selecting a broader date range or "All Time".</p>
              </div>
            ) : (
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-slate-100 font-bold text-slate-700 border-b">
                    <tr>
                      <th className="p-3">Paid Date</th>
                      <th className="p-3">Customer</th>
                      <th className="p-3">Invoice</th>
                      <th className="p-3">Installment</th>
                      <th className="p-3">Due Date</th>
                      <th className="p-3">Paid by</th>
                      <th className="p-3">Account</th>
                      <th className="p-3 text-right">Collected</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {filteredInstallmentCollections.map((c, idx) => (
                      <tr key={`${c.planId}_${c.installmentNo}_${idx}`} className="hover:bg-slate-50 transition-colors">
                        <td className="p-3 font-mono text-slate-600 font-bold">{formatDate(c.paidDate)}</td>
                        <td className="p-3 font-medium text-slate-900">
                          <div>{c.customerName}</div>
                          <div className="text-[10px] text-slate-400">{c.customerPhone}</div>
                        </td>
                        <td className="p-3 font-mono text-xs text-purple-700 font-bold">
                          <div>{c.invoiceId}</div>
                          <div className="text-[10px] text-slate-400">Plan: {c.planId}</div>
                        </td>
                        <td className="p-3">
                          <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-bold text-[10px]">
                            Installment #{c.installmentNo}
                          </span>
                        </td>
                        <td className="p-3 font-mono text-slate-500">{c.dueDate}</td>
                        <td className="p-3">
                          <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 text-[10px] font-bold uppercase border border-emerald-200">
                            {c.paymentMode.replace('_', ' ')}
                          </span>
                        </td>
                        <td className="p-3 font-bold text-slate-700">
                          {c.accountName === 'Unassigned' ? (
                            <span className="text-[10px] font-bold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full">
                              Unassigned
                            </span>
                          ) : (
                            <span className="text-[11px]">{c.accountName}</span>
                          )}
                        </td>
                        <td className="p-3 text-right font-mono text-sm font-black text-emerald-700">
                          ৳{c.amountPaid.toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-slate-50 font-bold text-slate-900 border-t">
                    <tr>
                      <td colSpan={7} className="p-3 text-right font-bold">Total Installment Cash Collected:</td>
                      <td className="p-3 text-right font-mono text-sm text-emerald-700 font-black">
                        ৳{periodEmiCollectionTotal.toLocaleString()}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 14. CONSOLIDATED BANK-STYLE STATEMENT */}
      {selectedReportType === 'statement' && (
        <div className="rpt-body space-y-5">
          <UnifiedStatementView
            sales={filteredSales}
            purchaseOrders={filteredPurchaseOrders}
            expenses={filteredExpenses}
            customerReturns={filteredCustomerReturns}
            damageLogs={filteredDamageLogs}
            periodLabel={dateMode.replace('_', ' ').toUpperCase()}
            accent="purple"
          />
        </div>
      )}

      {/* 16. SALES BY SR */}
      {selectedReportType === 'sr_sales' && (
        <div className="rpt-body space-y-5">
          {salesBySr.length === 0 ? (
            <div className="text-center py-10 bg-slate-50 rounded-xl border border-dashed border-slate-300">
              <p className="text-sm font-semibold text-slate-700">No sales in this period.</p>
              <p className="text-xs text-slate-500 mt-1">Add SR names in Settings, then choose one for each sale at the POS.</p>
            </div>
          ) : (
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left text-sm border-collapse">
                <thead className="bg-slate-50 text-xs font-semibold text-slate-600 border-b">
                  <tr>
                    <th className="p-3">SR</th>
                    <th className="p-3 text-right">Invoices</th>
                    <th className="p-3 text-right">Units sold</th>
                    <th className="p-3 text-right">Sales</th>
                    <th className="p-3 text-right">Net sales</th>
                    <th className="p-3 text-right">Collected</th>
                    <th className="p-3 text-right">Share</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {(() => {
                    const totalNet = salesBySr.reduce((t, r) => t + r.net, 0) || 1;
                    return salesBySr.map((r) => (
                      <tr key={r.name} className="hover:bg-slate-50">
                        <td className={`p-3 font-semibold ${r.name === 'No SR chosen' ? 'text-slate-500 italic' : 'text-slate-900'}`}>{r.name}</td>
                        <td className="p-3 text-right tabular-nums font-semibold">{r.invoices}</td>
                        <td className="p-3 text-right tabular-nums">{r.units}</td>
                        <td className="p-3 text-right tabular-nums">৳{r.gross.toLocaleString()}</td>
                        <td className="p-3 text-right tabular-nums font-semibold">৳{r.net.toLocaleString()}</td>
                        <td className="p-3 text-right tabular-nums">৳{r.collected.toLocaleString()}</td>
                        <td className="p-3 text-right tabular-nums text-slate-600">{Math.round((r.net / totalNet) * 100)}%</td>
                      </tr>
                    ));
                  })()}
                </tbody>
                <tfoot className="bg-slate-50 font-semibold border-t">
                  <tr>
                    <td className="p-3">Total</td>
                    <td className="p-3 text-right tabular-nums">{salesBySr.reduce((t, r) => t + r.invoices, 0)}</td>
                    <td className="p-3 text-right tabular-nums">{salesBySr.reduce((t, r) => t + r.units, 0)}</td>
                    <td className="p-3 text-right tabular-nums">৳{salesBySr.reduce((t, r) => t + r.gross, 0).toLocaleString()}</td>
                    <td className="p-3 text-right tabular-nums">৳{salesBySr.reduce((t, r) => t + r.net, 0).toLocaleString()}</td>
                    <td className="p-3 text-right tabular-nums">৳{salesBySr.reduce((t, r) => t + r.collected, 0).toLocaleString()}</td>
                    <td className="p-3 text-right">100%</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 13. REFERRAL (SP DISCOUNT) SALES */}
      {selectedReportType === 'referral_sales' && (
        <div className="rpt-body space-y-5">


          {/* Referral payouts by person */}
          {referralByPerson.length > 0 && (
            <div className="space-y-3">
              <h3 className="text-sm font-bold text-slate-800">By referral</h3>
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-slate-100 font-bold text-slate-700 border-b">
                    <tr>
                      <th className="p-3">Referral</th>
                      <th className="p-3 text-center">Invoices</th>
                      <th className="p-3 text-right">Sales</th>
                      <th className="p-3 text-right">Payout</th>
                      <th className="p-3 text-right">Net</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {referralByPerson.map((r) => (
                      <tr key={r.name} className="hover:bg-slate-50 transition-colors">
                        <td className="p-3 font-bold text-slate-900">{r.name}</td>
                        <td className="p-3 text-center font-mono font-bold text-slate-600">{r.invoiceCount}</td>
                        <td className="p-3 text-right font-mono font-bold text-slate-800">৳{r.gross.toLocaleString()}</td>
                        <td className="p-3 text-right font-mono font-black text-rose-700">৳{r.payout.toLocaleString()}</td>
                        <td className="p-3 text-right font-mono font-black text-emerald-700">
                          ৳{(r.gross - r.payout).toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Itemized referral invoices */}
          <div className="space-y-3">
            <h3 className="text-sm font-bold text-slate-800 flex items-center justify-between">
              <span>Invoices with referral</span>
              <span className="text-xs text-slate-500 font-normal">
                Net: ৳{referralTotals.referralNet.toLocaleString()}
              </span>
            </h3>

            {referralSales.length === 0 ? (
              <div className="text-center py-8 bg-slate-50 rounded-xl border border-dashed border-slate-300">
                <Receipt className="w-8 h-8 text-slate-400 mx-auto mb-2" />
                <p className="text-xs font-bold text-slate-600">No referral sales in this date range.</p>
                <p className="text-[11px] text-slate-400 mt-1">
                  All ৳{referralTotals.regularRevenue.toLocaleString()} of sales in this period were regular.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-slate-100 font-bold text-slate-700 border-b">
                    <tr>
                      <th className="p-3">Date</th>
                      <th className="p-3">Invoice</th>
                      <th className="p-3">Customer</th>
                      <th className="p-3">Referral</th>
                      <th className="p-3 text-right">Gross</th>
                      <th className="p-3 text-right">SP Discount</th>
                      <th className="p-3 text-right">Net Sales</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {referralSales.map((s) => (
                      <tr key={s.id} className="hover:bg-slate-50 transition-colors">
                        <td className="p-3 font-mono text-slate-600 font-bold">{formatDate(s.createdAt)}</td>
                        <td className="p-3 font-mono text-xs text-purple-700 font-bold">{s.id}</td>
                        <td className="p-3 font-medium text-slate-900">
                          <div>{s.customerName}</div>
                          <div className="text-[10px] text-slate-400">{s.customerPhone}</div>
                        </td>
                        <td className="p-3">
                          <span className="px-2 py-0.5 rounded-full bg-violet-50 text-violet-800 text-[10px] font-bold border border-violet-200">
                            {s.referralName?.trim() || 'Unnamed'}
                          </span>
                        </td>
                        <td className="p-3 text-right font-mono font-bold text-slate-800">
                          ৳{s.grandTotal.toLocaleString()}
                        </td>
                        <td className="p-3 text-right font-mono font-black text-rose-700">
                          -৳{(s.specialDiscount || 0).toLocaleString()}
                          {s.specialDiscountMode === 'percent' && s.specialDiscountRate ? (
                            <span className="block text-[9px] font-bold text-rose-400">
                              {s.specialDiscountRate}%
                            </span>
                          ) : null}
                        </td>
                        <td className="p-3 text-right font-mono font-black text-emerald-700">
                          ৳{(s.grandTotal - (s.specialDiscount || 0)).toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-slate-50 font-bold text-slate-900 border-t">
                    <tr>
                      <td colSpan={4} className="p-3 text-right font-bold">Totals:</td>
                      <td className="p-3 text-right font-mono text-slate-800 font-black">
                        ৳{referralTotals.referralGross.toLocaleString()}
                      </td>
                      <td className="p-3 text-right font-mono text-rose-700 font-black">
                        -৳{referralTotals.referralExpense.toLocaleString()}
                      </td>
                      <td className="p-3 text-right font-mono text-emerald-700 font-black">
                        ৳{referralTotals.referralNet.toLocaleString()}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 7. REALIZED CASH FLOW STATEMENT */}
      {selectedReportType === 'cash_flow' && (
        <section className="rpt-statement overflow-hidden bg-white border rounded-xl" style={{ borderColor: RC.line }}>
          <StatementRow label="Cash sales" value={periodPosCashTotal} indent />
          <StatementRow label="Installment down payments" value={periodDownPaymentTotal} indent />
          <StatementRow label="Installments collected" value={periodEmiCollectionTotal} indent />
          <StatementRow label="Money in" value={totalCashInflow} total />
          <StatementRow label="Paid to suppliers" value={-totalStockProcurementOutflow} indent />
          <StatementRow label="Expenses paid" value={-totalOperatingExpenses} indent />
          {specialPaidOut > 0 && <StatementRow label="Special discounts paid" value={-specialPaidOut} indent />}
          <StatementRow label="Money out" value={-totalCashOutflow} total />
          <StatementRow label="Net cash" value={netCashFlow} grand />
        </section>
      )}

      {/* 8. RECEIVABLES & DUES AGING */}
      {selectedReportType === 'receivables' && (
        <div className="rpt-body space-y-5">


          <div className="overflow-x-auto">
<table className="w-full text-left text-xs border-collapse">
            <thead className="bg-slate-100 font-bold border-b">
              <tr>
                <th className="p-3">Customer</th>
                <th className="p-3">Phone</th>
                <th className="p-3 text-right">Purchases</th>
                <th className="p-3 text-right">Due</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-mono">
              {customers
                .filter((c) => c.currentDue > 0)
                .map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50">
                    <td className="p-3 font-sans font-bold text-slate-900">{c.name}</td>
                    <td className="p-3 text-blue-700">{c.phone}</td>
                    <td className="p-3 text-right">৳{c.totalPurchases.toLocaleString()}</td>
                    <td className="p-3 text-right font-black text-rose-600">৳{c.currentDue.toLocaleString()}</td>
                  </tr>
                ))}
            </tbody>
          </table>
          </div>
        </div>
      )}

      {/* 9. INVENTORY STOCK VALUATION */}
      {selectedReportType === 'stocks' && (
        <div className="rpt-body space-y-5">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-slate-100 font-bold border-b">
              <tr>
                <th className="p-3">Product</th>
                <th className="p-3">Brand</th>
                <th className="p-3 text-center">Stock</th>
                <th className="p-3 text-right">Cost</th>
                <th className="p-3 text-right">Retail</th>
                <th className="p-3 text-right">Value at cost</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-mono">
              {filteredProducts.map((p) => (
                <tr key={p.id} className="hover:bg-slate-50">
                  <td className="p-3 font-sans font-bold text-slate-900">{p.name}</td>
                  <td className="p-3 font-sans">{p.brand}</td>
                  <td className="p-3 text-center font-bold">{p.stockQty}</td>
                  <td className="p-3 text-right">৳{p.costPrice.toLocaleString()}</td>
                  <td className="p-3 text-right">৳{p.retailPrice.toLocaleString()}</td>
                  <td className="p-3 text-right font-black text-purple-900">
                    ৳{(p.stockQty * p.costPrice).toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* 10. PRODUCT CATEGORY WISE SALES REPORT */}
      {selectedReportType === 'category_sales' && (
        <div className="rpt-body space-y-5">
          <div className="rpt-tools flex flex-wrap items-center gap-2">
            
          </div>


          {/* Category Sales Table */}
          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-slate-100 font-bold text-slate-700 border-b">
                <tr>
                  <th className="p-3">Category</th>
                  <th className="p-3 text-center">Units sold</th>
                  <th className="p-3 text-center">Invoices</th>
                  <th className="p-3 text-right">Sales</th>
                  <th className="p-3 text-right">COGS</th>
                  <th className="p-3 text-right">Profit</th>
                  <th className="p-3 text-right">Margin</th>
                  <th className="p-3 text-center">In stock</th>
                  <th className="p-3 text-right">Stock value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono">
                {categorySalesDetailedList.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="p-6 text-center text-slate-500 font-sans text-xs">
                      No category sales records found in selected audit period.
                    </td>
                  </tr>
                ) : (
                  categorySalesDetailedList.map((c) => {
                    return (
                      <tr key={c.category} className="hover:bg-slate-50 transition">
                        <td className="p-3 font-sans font-bold text-slate-900 flex items-center gap-2">
                          <span className="w-2.5 h-2.5 rounded-full bg-purple-600" />
                          {c.category}
                        </td>
                        <td className="p-3 text-center font-bold font-mono text-purple-700">
                          <span className="px-2 py-0.5 bg-purple-50 rounded-md border border-purple-200">
                            {c.unitsSold} units
                          </span>
                        </td>
                        <td className="p-3 text-center font-bold text-slate-600">{c.invoiceCount} orders</td>
                        <td className="p-3 text-right font-bold text-slate-900">৳{c.grossRevenue.toLocaleString()}</td>
                        <td className="p-3 text-right text-slate-600">৳{c.cogs.toLocaleString()}</td>
                        <td className="p-3 text-right font-black text-emerald-600">৳{c.netProfit.toLocaleString()}</td>
                        <td className="p-3 text-right font-bold">
                          <span className={`px-2 py-0.5 rounded text-[10px] ${c.profitMarginPct >= 15 ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                            {c.profitMarginPct.toFixed(1)}%
                          </span>
                        </td>
                        <td className="p-3 text-center font-bold">
                          <span className="px-2 py-0.5 bg-slate-100 rounded text-slate-800 text-[10px]">
                            {c.availableStockQty} pcs in stock
                          </span>
                        </td>
                        <td className="p-3 text-right font-bold text-slate-700">৳{c.availableStockValue.toLocaleString()}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

        </div>
      </div>
    </div>
  );
};
