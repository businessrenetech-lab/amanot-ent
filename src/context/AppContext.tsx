import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import {
  API_ENABLED,
  fetchState,
  retryPendingSaves,
  getSyncStatus,
  setSaveBodyProvider,
  registerCollectionStore,
  primeBase,
  setChangeCursor,
  primeSaved,
  startChangePolling,
  stopChangePolling,
  fetchPublicCatalog,
  fetchMe,
  login as apiLogin,
  logout as apiLogout,
  getToken,
  submitPublicQuote,
  pushCollection,
  pushSingleton,
  pushMasterList
} from '../api/sync';
import { findCustomerByPhone, normalizePhone } from '../utils/phone';
import { maybePromoteVip } from '../utils/vip';
import { allocateToOrder, applyAllocations } from '../utils/orderPayments';
import { nextDocNumber, uniqueId } from '../utils/ids';
import { buildInstallmentPlan } from '../utils/installmentPlan';
import { applyReturnToInvoice, refundLeavesAccount } from '../utils/returnMoney';
import { withFixedEnterpriseContact } from '../constants/business';
import { HAIER_PRODUCTS, mergeHaierCatalog, needsHaierImport, markHaierImported } from '../utils/haierCatalog';
import { fillProductImages, needsImageFill, markImagesFilled } from '../utils/productImages';

const addUnique = (list: string[], extra: string[]) => Array.from(new Set([...list, ...extra]));
const HAIER_CATEGORIES = Array.from(new Set(HAIER_PRODUCTS.map((p) => p.category)));
const savedSettingsNeedImages = () => {
  try {
    const raw = localStorage.getItem('amanot_settings');
    return needsImageFill(raw ? JSON.parse(raw) : undefined);
  } catch {
    return true;
  }
};
const savedSettingsNeedHaier = () => {
  try {
    const raw = localStorage.getItem('amanot_settings');
    return needsHaierImport(raw ? JSON.parse(raw) : undefined);
  } catch {
    return true;
  }
};
import {
  BusinessType,
  ERPTab,
  Product,
  Customer,
  Supplier,
  Expense,
  StaffUser,
  AuditConfig,
  AppSettings,
  SaleInvoice,
  PaymentSplit,
  Quotation,
  InstallmentPlan,
  SMSLog,
  PurchaseOrder,
  PurchaseAttachment,
  SupplierRequisition,
  RequisitionItem,
  StockAdjustment,
  DamageLog,
  SupplierReturn,
  CustomerReturn,
  Account,
  AccountTransfer,
  SupplierPayment,
  LedgerEntry,
  PaymentMode
} from '../types';
import {
  applySalePaymentToAccounts,
  ensureBusinessCashAccounts,
  resolveBusinessAccount,
  resolvePaymentAccount
} from '../utils/paymentAccounts';
import {
  INITIAL_STAFF_USERS,
  INITIAL_PRODUCTS,
  INITIAL_CUSTOMERS,
  INITIAL_SUPPLIERS,
  INITIAL_EXPENSES,
  INITIAL_SALES,
  INITIAL_INSTALLMENT_PLANS,
  INITIAL_QUOTATIONS,
  INITIAL_SMS_LOGS,
  INITIAL_AUDIT_CONFIG,
  INITIAL_APP_SETTINGS,
  INITIAL_SUPPLIER_REQUISITIONS,
  INITIAL_PURCHASE_ORDERS,
  INITIAL_ACCOUNTS,
  INITIAL_ACCOUNT_TRANSFERS,
  INITIAL_SUPPLIER_PAYMENTS
} from '../data/initialData';

interface AppContextType {
  // Navigation / Auth / Environment
  currentMode: 'website' | 'erp';
  setCurrentMode: (mode: 'website' | 'erp') => void;
  activeTab: ERPTab;
  setActiveTab: (tab: ERPTab) => void;
  currentUser: StaffUser;
  setCurrentUser: (user: StaffUser) => void;
  staffUsers: StaffUser[];

  // Authentication (real login via backend)
  isAuthenticated: boolean;
  authReady: boolean; // initial token check finished
  login: (email: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  logout: () => void;
  updateStaffUsers: (users: StaffUser[]) => void;
  activeBusiness: 'all' | BusinessType;
  setActiveBusiness: (business: 'all' | BusinessType) => void;

  // Editing POS Sale State
  editingSaleInvoice: SaleInvoice | null;
  setEditingSaleInvoice: (invoice: SaleInvoice | null) => void;
  // One-shot seed to open the POS prefilled (e.g. from "New Wholesale Invoice")
  posPrefill: { customerId: string; priceType: 'retail' | 'wholesale' } | null;
  setPosPrefill: (seed: { customerId: string; priceType: 'retail' | 'wholesale' } | null) => void;
  loadSaleIntoPOS: (invoice: SaleInvoice) => void;

  // App Settings & Audit Config
  settings: AppSettings;
  updateSettings: (newSettings: Partial<AppSettings>) => void;
  auditConfig: AuditConfig;
  updateAuditConfig: (newConfig: Partial<AuditConfig>) => void;

  // Dynamic Brands & Categories
  brands: string[];
  addBrand: (brandName: string) => void;
  categories: string[];
  addCategory: (categoryName: string) => void;

  // Custom Expense Items & Categories
  expenseCategories: string[];
  addExpenseCategory: (categoryName: string) => void;
  deleteExpenseCategory: (categoryName: string) => void;

  // Custom CRM Lists & Groups
  crmGroups: string[];
  addCrmGroup: (groupName: string) => void;
  crmLeadSources: string[];
  addCrmLeadSource: (sourceName: string) => void;

  // Inventory Control: Stock Adjustments, Damage Control, Returns
  stockAdjustments: StockAdjustment[];
  addStockAdjustment: (adj: Omit<StockAdjustment, 'id' | 'createdAt' | 'performedBy'>) => void;
  /** Edit a logged stock adjustment; the product's stock moves by the difference. */
  updateStockAdjustment: (
    id: string,
    patch: Partial<Pick<StockAdjustment, 'adjustmentType' | 'quantity' | 'reason' | 'notes' | 'orderNo'>>
  ) => void;
  /** Edit one received line of a supplier delivery; stock, order total and supplier balance follow. */
  updatePurchaseLine: (
    poId: string,
    lineIndex: number,
    patch: { quantity?: number; costPrice?: number },
    poPatch?: { orderNo?: string; createdAt?: string }
  ) => void;

  damageLogs: DamageLog[];
  addDamageLog: (damage: Omit<DamageLog, 'id' | 'createdAt' | 'reportedBy'>) => void;

  supplierReturns: SupplierReturn[];
  addSupplierReturn: (ret: Omit<SupplierReturn, 'id' | 'createdAt' | 'createdBy'>) => void;

  customerReturns: CustomerReturn[];
  addCustomerReturn: (ret: Omit<CustomerReturn, 'id' | 'createdAt' | 'createdBy'>) => void;

  // Core Collections
  products: Product[];
  addProduct: (product: Omit<Product, 'id'>) => void;
  updateProduct: (id: string, updated: Partial<Product>) => void;
  deleteProduct: (id: string) => void;
  bulkUpdateProducts: (
    ids: string[],
    updates: Partial<Product> | ((product: Product) => Partial<Product>),
    options?: { stockReason?: string; orderNo?: string }
  ) => void;
  bulkDeleteProducts: (ids: string[]) => void;

  customers: Customer[];
  addCustomer: (customer: Omit<Customer, 'id' | 'totalPurchases' | 'currentDue' | 'createdAt'>) => Customer;
  updateCustomer: (id: string, updated: Partial<Customer>) => void;
  deleteCustomer: (id: string) => void;
  importCustomersFromExcel: (newCustomers: Array<{ name: string; phone: string; address: string; notes?: string }>) => number;

  sales: SaleInvoice[];
  addSale: (saleData: {
    business: BusinessType;
    customerId: string;
    customerName: string;
    customerPhone: string;
    customerAddress: string;
    items: Array<{
      productId: string;
      quantity: number;
      priceType: 'retail' | 'wholesale';
      unitPrice: number;
      discount: number;
      includeInstallationFee?: boolean;
      installationFee?: number;
      extraPipingFt?: number;
      extraPipingFee?: number;
    }>;
    discountTotal: number;
    specialDiscount?: number;
    specialDiscountMode?: 'amount' | 'percent';
    specialDiscountRate?: number;
    referralName?: string;
    srName?: string;
    taxAmount: number;
    paidAmount: number;
    paymentMode: PaymentMode;
    accountId?: string;
    paymentSplits?: PaymentSplit[];
    customerPaymentNumber?: string;
    isInstallment: boolean;
    installmentMonths?: number;
    downPayment?: number;
    notes?: string;
    isDraft?: boolean;
    saleType?: 'retail' | 'wholesale';
  }) => SaleInvoice;
  updateSale: (
    invoiceId: string,
    saleData: {
      business: BusinessType;
      customerId: string;
      customerName: string;
      customerPhone: string;
      customerAddress: string;
      items: Array<{
        productId: string;
        quantity: number;
        priceType: 'retail' | 'wholesale';
        unitPrice: number;
        discount: number;
        includeInstallationFee?: boolean;
        installationFee?: number;
        extraPipingFt?: number;
        extraPipingFee?: number;
      }>;
      discountTotal: number;
      specialDiscount?: number;
      specialDiscountMode?: 'amount' | 'percent';
      specialDiscountRate?: number;
      referralName?: string;
      srName?: string;
      taxAmount: number;
      paidAmount: number;
      paymentMode: PaymentMode;
      accountId?: string;
      paymentSplits?: PaymentSplit[];
      customerPaymentNumber?: string;
      isInstallment: boolean;
      installmentMonths?: number;
      downPayment?: number;
      notes?: string;
      isDraft?: boolean;
      saleType?: 'retail' | 'wholesale';
    }
  ) => SaleInvoice;
  deleteSale: (invoiceId: string) => void;
  payInvoiceDue: (
    invoiceId: string,
    amountPaid: number,
    paymentMode?: Exclude<PaymentMode, 'installment'>,
    accountId?: string
  ) => void;

  installmentPlans: InstallmentPlan[];
  processInstallmentPayment: (
    planId: string,
    installmentNo: number,
    amount: number,
    customSchedule?: InstallmentPlan['schedule'],
    payment?: { accountId?: string; paymentMode?: InstallmentPlan['schedule'][number]['paymentMode'] }
  ) => void;
  updateInstallmentPlan: (planId: string, updatedPlan: Partial<InstallmentPlan>) => void;

  quotations: Quotation[];
  addQuotation: (quoteData: {
    business: BusinessType;
    customerName: string;
    customerPhone: string;
    customerAddress: string;
    source: 'pos_walkin' | 'website_inquiry';
    items: Array<{
      productId: string;
      quantity: number;
      unitPrice: number;
    }>;
    notes?: string;
  }) => Quotation;
  updateQuotation: (id: string, updated: Partial<Quotation>) => void;
  deleteQuotation: (id: string) => void;
  convertQuoteToSale: (quoteId: string) => void;

  suppliers: Supplier[];
  addSupplier: (supplier: Omit<Supplier, 'id' | 'balance'>) => void;
  
  // Requisitions & POs
  supplierRequisitions: SupplierRequisition[];
  addSupplierRequisition: (reqData: Omit<SupplierRequisition, 'id' | 'createdAt' | 'createdByStaffName'>) => SupplierRequisition;
  updateSupplierRequisition: (id: string, updated: Partial<SupplierRequisition>) => void;
  deleteSupplierRequisition: (id: string) => void;

  purchaseOrders: PurchaseOrder[];
  addPurchaseOrder: (poData: {
    business: BusinessType;
    supplierId: string;
    items: Array<{
      productId: string;
      quantity: number;
      costPrice: number;
    }>;
    paidAmount: number;
    notes?: string;
  }) => void;
  processBulkProductEntry: (data: {
    business: BusinessType;
    supplierId: string;
    items: Array<RequisitionItem>;
    paidAmount: number;
    notes?: string;
    requisitionId?: string;
    accountId?: string;
    paymentMethod?: 'cash' | 'bank' | 'mfs' | 'cheque';
    orderNo: string;
    challan?: PurchaseAttachment;
    /**
     * The units are already in stock (they came in through a stock adjustment).
     * Record the delivery, supplier balance and payment without adding stock or
     * changing product prices, and mark these adjustments as replaced by it.
     */
    fromAdjustmentIds?: string[];
    /** Date the stock actually arrived (YYYY-MM-DD); defaults to today. */
    receivedOn?: string;
  }) => PurchaseOrder;
  /** Super admin: clear all transactions and customers, set stock and balances to 0. Products stay. */
  startFresh: () => void;
  updatePurchaseOrder: (id: string, updated: Partial<PurchaseOrder>) => void;
  deletePurchaseOrder: (id: string) => void;

  expenses: Expense[];
  addExpense: (expense: Omit<Expense, 'id' | 'recordedBy'>) => void;
  updateExpense: (id: string, updated: Partial<Expense>) => void;
  deleteExpense: (id: string) => void;

  // Financial Accounts & Transfers
  accounts: Account[];
  addAccount: (accData: Omit<Account, 'id' | 'createdAt' | 'currentBalance'> & { openingBalance?: number }) => void;
  updateAccount: (id: string, updatedFields: Partial<Account>) => void;
  deleteAccount: (id: string) => void;

  accountTransfers: AccountTransfer[];
  addAccountTransfer: (trData: Omit<AccountTransfer, 'id' | 'createdAt' | 'createdBy'>) => void;
  updateAccountTransfer: (id: string, updatedFields: Partial<AccountTransfer>) => void;
  deleteAccountTransfer: (id: string) => void;

  supplierPayments: SupplierPayment[];
  addSupplierPayment: (payData: Omit<SupplierPayment, 'id' | 'createdAt' | 'recordedBy'>) => void;
  updateSupplierPayment: (id: string, updatedFields: Partial<SupplierPayment>) => void;
  deleteSupplierPayment: (id: string) => void;

  // Wholesale customer ledger (Balance Brought Forward system)
  ledgerEntries: LedgerEntry[];
  addLedgerEntry: (entry: Omit<LedgerEntry, 'id' | 'createdAt' | 'createdBy'>) => void;
  deleteLedgerEntry: (id: string) => void;
  recordCustomerPayment: (payload: {
    customerId: string;
    amount: number;
    date: string;
    paymentMode: PaymentMode;
    accountId?: string;
    referenceNo?: string;
    notes?: string;
    business?: BusinessType;
  }) => void;

  smsLogs: SMSLog[];
  sendSMS: (phone: string, name: string, message: string, type: SMSLog['type'], business: BusinessType) => void;

  // Active Receipt Modal
  activeReceiptInvoice: SaleInvoice | null;
  setActiveReceiptInvoice: (invoice: SaleInvoice | null) => void;
  
  // Quick Quote Modal Trigger for Website
  websiteQuoteModalProduct: Product | null;
  setWebsiteQuoteModalProduct: (product: Product | null) => void;

  // Notification Toast
  toastMessage: string | null;
  showToast: (msg: string) => void;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentMode, setCurrentMode] = useState<'website' | 'erp'>('erp');
  const [activeTab, setActiveTab] = useState<ERPTab>('dashboard');
  const [editingSaleInvoice, setEditingSaleInvoice] = useState<SaleInvoice | null>(null);
  const [posPrefill, setPosPrefill] = useState<{ customerId: string; priceType: 'retail' | 'wholesale' } | null>(null);

  const loadSaleIntoPOS = (invoice: SaleInvoice) => {
    // Check permission: Posted sales can only be edited by super_admin
    if (!invoice.isDraft && currentUser.role !== 'super_admin') {
      showToast('Permission Denied: Posted sales can only be edited by Super Admin.');
      return;
    }
    setEditingSaleInvoice(invoice);
    setActiveTab('pos');
  };
  const [staffUsers, setStaffUsers] = useState<StaffUser[]>(() => {
    const saved = localStorage.getItem('amanot_staff');
    return saved ? JSON.parse(saved) : INITIAL_STAFF_USERS;
  });
  const [currentUser, setCurrentUser] = useState<StaffUser>(staffUsers[0]);

  const [activeBusiness, setActiveBusiness] = useState<'all' | BusinessType>('all');
  const [settings, setSettings] = useState<AppSettings>(() => {
    const saved = localStorage.getItem('amanot_settings');
    // Haier catalogue is merged into products below whenever this tag is missing.
    return withFixedEnterpriseContact(
      markImagesFilled(markHaierImported(saved ? JSON.parse(saved) : INITIAL_APP_SETTINGS))
    );
  });
  const [auditConfig, setAuditConfig] = useState<AuditConfig>(() => {
    const saved = localStorage.getItem('amanot_audit_config');
    return saved ? JSON.parse(saved) : INITIAL_AUDIT_CONFIG;
  });

  const [brands, setBrands] = useState<string[]>(() => {
    const saved = localStorage.getItem('amanot_brands');
    if (saved) return savedSettingsNeedHaier() ? addUnique(JSON.parse(saved), ['Haier']) : JSON.parse(saved);
    const defaults = ['Gree', 'Konka', 'Haiko', 'Haier', 'Singer', 'Samsung', 'Walton', 'LG', 'Vision', 'Chigo'];
    const fromProducts = INITIAL_PRODUCTS.map((p) => p.brand);
    return Array.from(new Set([...defaults, ...fromProducts]));
  });

  const [categories, setCategories] = useState<string[]>(() => {
    const saved = localStorage.getItem('amanot_categories');
    if (saved) return savedSettingsNeedHaier() ? addUnique(JSON.parse(saved), HAIER_CATEGORIES) : JSON.parse(saved);
    const defaults = ['Inverter AC', 'Smart LED TV', 'Refrigerator', 'Washing Machine', 'Deep Fridge', 'Microwave Oven', 'Home Appliance'];
    const fromProducts = INITIAL_PRODUCTS.map((p) => p.category);
    return Array.from(new Set([...defaults, ...fromProducts]));
  });

  const [expenseCategories, setExpenseCategories] = useState<string[]>(() => {
    const saved = localStorage.getItem('amanot_expense_categories');
    if (saved) return JSON.parse(saved);
    return [
      'Shop Rent',
      'Electricity & Utility',
      'Staff Salary & Allowance',
      'Transport & Freight',
      'Entertainment & Tea',
      'Marketing & Promo',
      'Repair & Maintenance',
      'Legal & License',
      'Office Supplies',
      'Other'
    ];
  });

  const [crmGroups, setCrmGroups] = useState<string[]>(() => {
    const saved = localStorage.getItem('amanot_crm_groups');
    if (saved) return JSON.parse(saved);
    return ['General', 'VIP Club', 'Wholesale Buyers', 'Installment EMI Clients', 'Website Leads', 'Corporate', 'Inactive'];
  });

  const [crmLeadSources, setCrmLeadSources] = useState<string[]>(() => {
    const saved = localStorage.getItem('amanot_crm_lead_sources');
    if (saved) return JSON.parse(saved);
    return ['Showroom Walk-in', 'Website Inquiry', 'Facebook Campaign', 'Phone Call', 'Referral', 'Agent Network'];
  });

  const [stockAdjustments, setStockAdjustments] = useState<StockAdjustment[]>(() => {
    const saved = localStorage.getItem('amanot_stock_adjustments');
    if (saved) return JSON.parse(saved);
    return [
      {
        id: 'ADJ-101',
        business: 'amanot_electronics',
        productId: 'prod_1',
        productName: 'Gree 1.5 Ton Inverter AC - Fairy Series',
        sku: 'GREE-15-INV',
        brand: 'Gree',
        category: 'Inverter AC',
        adjustmentType: 'increase',
        quantity: 2,
        reason: 'Physical Audit Count Surplus',
        notes: 'Found 2 extra units during physical inventory audit.',
        performedBy: 'Amanot Admin',
        createdAt: new Date().toISOString()
      }
    ];
  });

  const [damageLogs, setDamageLogs] = useState<DamageLog[]>(() => {
    const saved = localStorage.getItem('amanot_damage_logs');
    if (saved) return JSON.parse(saved);
    return [
      {
        id: 'DMG-101',
        business: 'amanot_electronics',
        productId: 'prod_2',
        productName: 'Konka 43 Inch Smart Android LED TV',
        sku: 'KONKA-43-TV',
        brand: 'Konka',
        category: 'Smart LED TV',
        quantity: 1,
        unitCost: 28000,
        totalLoss: 28000,
        cause: 'Transport Transit Damage',
        actionTaken: 'written_off',
        notes: 'Screen crack occurred during truck loading.',
        reportedBy: 'Warehouse Inspector',
        createdAt: new Date().toISOString()
      }
    ];
  });

  const [supplierReturns, setSupplierReturns] = useState<SupplierReturn[]>(() => {
    const saved = localStorage.getItem('amanot_supplier_returns');
    if (saved) return JSON.parse(saved);
    return [
      {
        id: 'RET-SUP-2026-001',
        business: 'amanot_electronics',
        supplierId: 'sup_1',
        supplierName: 'Gree Bangladesh (Electro Mart Ltd)',
        items: [
          {
            productId: 'prod_1',
            productName: 'Gree 1.5 Ton Inverter AC - Fairy Series',
            sku: 'GREE-15-INV',
            brand: 'Gree',
            category: 'Inverter AC',
            quantity: 1,
            unitCost: 48000,
            totalCost: 48000
          }
        ],
        totalRefundAmount: 48000,
        refundMode: 'supplier_credit',
        reason: 'Factory PCB Defect on Arrival',
        notes: 'Credited to supplier balance account.',
        createdBy: 'Amanot Manager',
        createdAt: new Date().toISOString()
      }
    ];
  });

  const [customerReturns, setCustomerReturns] = useState<CustomerReturn[]>(() => {
    const saved = localStorage.getItem('amanot_customer_returns');
    if (saved) return JSON.parse(saved);
    return [
      {
        id: 'RET-CUST-2026-001',
        invoiceId: 'INV-2026-001',
        business: 'amanot_electronics',
        customerId: 'cust_1',
        customerName: 'Kazi Mahbubur Rahman',
        customerPhone: '01711223344',
        items: [
          {
            productId: 'prod_1',
            productName: 'Gree 1.5 Ton Inverter AC - Fairy Series',
            sku: 'GREE-15-INV',
            brand: 'Gree',
            category: 'Inverter AC',
            quantity: 1,
            unitPrice: 58000,
            totalAmount: 58000,
            condition: 'good_restock'
          }
        ],
        totalRefundAmount: 58000,
        refundMode: 'cash',
        restockItems: true,
        reason: 'Customer requested model upgrade',
        notes: 'Restocked item to active inventory and issued cash refund.',
        createdBy: 'Sales Counter 1',
        createdAt: new Date().toISOString()
      }
    ];
  });

  const [products, setProducts] = useState<Product[]>(() => {
    const saved = localStorage.getItem('amanot_products');
    if (!saved) return INITIAL_PRODUCTS;
    let list: Product[] = JSON.parse(saved);
    if (savedSettingsNeedHaier()) list = mergeHaierCatalog(list).products;
    if (savedSettingsNeedImages()) list = fillProductImages(list).products;
    return list;
  });
  const [customers, setCustomers] = useState<Customer[]>(() => {
    const saved = localStorage.getItem('amanot_customers');
    return saved ? JSON.parse(saved) : INITIAL_CUSTOMERS;
  });
  const [sales, setSales] = useState<SaleInvoice[]>(() => {
    const saved = localStorage.getItem('amanot_sales');
    return saved ? JSON.parse(saved) : INITIAL_SALES;
  });
  const [installmentPlans, setInstallmentPlans] = useState<InstallmentPlan[]>(() => {
    const saved = localStorage.getItem('amanot_installment_plans');
    return saved ? JSON.parse(saved) : INITIAL_INSTALLMENT_PLANS;
  });
  const [quotations, setQuotations] = useState<Quotation[]>(() => {
    const saved = localStorage.getItem('amanot_quotations');
    return saved ? JSON.parse(saved) : INITIAL_QUOTATIONS;
  });
  const [suppliers, setSuppliers] = useState<Supplier[]>(() => {
    const saved = localStorage.getItem('amanot_suppliers');
    return saved ? JSON.parse(saved) : INITIAL_SUPPLIERS;
  });
  const [supplierRequisitions, setSupplierRequisitions] = useState<SupplierRequisition[]>(() => {
    const saved = localStorage.getItem('amanot_requisitions');
    return saved ? JSON.parse(saved) : INITIAL_SUPPLIER_REQUISITIONS;
  });
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>(() => {
    const saved = localStorage.getItem('amanot_purchase_orders');
    return saved ? JSON.parse(saved) : INITIAL_PURCHASE_ORDERS;
  });
  const [expenses, setExpenses] = useState<Expense[]>(() => {
    const saved = localStorage.getItem('amanot_expenses');
    return saved ? JSON.parse(saved) : INITIAL_EXPENSES;
  });
  const [accounts, setAccounts] = useState<Account[]>(() => {
    const saved = localStorage.getItem('amanot_accounts');
    // Backfill guarantees each business owns a cash drawer, so counter takings never pool
    return ensureBusinessCashAccounts(saved ? JSON.parse(saved) : INITIAL_ACCOUNTS);
  });
  const [accountTransfers, setAccountTransfers] = useState<AccountTransfer[]>(() => {
    const saved = localStorage.getItem('amanot_account_transfers');
    return saved ? JSON.parse(saved) : INITIAL_ACCOUNT_TRANSFERS;
  });
  const [supplierPayments, setSupplierPayments] = useState<SupplierPayment[]>(() => {
    const saved = localStorage.getItem('amanot_supplier_payments');
    return saved ? JSON.parse(saved) : INITIAL_SUPPLIER_PAYMENTS;
  });
  const [ledgerEntries, setLedgerEntries] = useState<LedgerEntry[]>(() => {
    const saved = localStorage.getItem('amanot_ledger_entries');
    return saved ? JSON.parse(saved) : [];
  });

  useEffect(() => {
    localStorage.setItem('amanot_accounts', JSON.stringify(accounts));
  }, [accounts]);

  useEffect(() => {
    localStorage.setItem('amanot_account_transfers', JSON.stringify(accountTransfers));
  }, [accountTransfers]);

  useEffect(() => {
    localStorage.setItem('amanot_supplier_payments', JSON.stringify(supplierPayments));
  }, [supplierPayments]);

  useEffect(() => {
    localStorage.setItem('amanot_ledger_entries', JSON.stringify(ledgerEntries));
  }, [ledgerEntries]);

  const [smsLogs, setSmsLogs] = useState<SMSLog[]>(() => {
    const saved = localStorage.getItem('amanot_sms_logs');
    return saved ? JSON.parse(saved) : INITIAL_SMS_LOGS;
  });

  const [activeReceiptInvoice, setActiveReceiptInvoice] = useState<SaleInvoice | null>(null);
  const [websiteQuoteModalProduct, setWebsiteQuoteModalProduct] = useState<Product | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage(null);
    }, 4000);
  };

  // ===========================================================================
  // Authentication + cloud (MySQL) sync — active only when VITE_API_BASE is set.
  //  - No token: load the PUBLIC catalog only (storefront works, no writes).
  //  - Valid token: load the FULL state and enable debounced write-back.
  // localStorage stays as an offline cache.
  // ===========================================================================
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [authReady, setAuthReady] = useState(!API_ENABLED);
  const hydratedRef = useRef(false);
  const authRef = useRef(false);

  // Current data for each save id, so failed saves can be re-sent after a reload.
  const liveRef = useRef<Record<string, unknown>>({});
  const bodyFor = (id: string): { path: string; body: unknown } | null => {
    const [kind, key] = id.split(':');
    const body = liveRef.current[key];
    if (body === undefined) return null;
    if (kind === 'col') return { path: `/api/collections/${key}`, body };
    if (kind === 'sing') return { path: `/api/singletons/${key}`, body };
    if (kind === 'ml') return { path: `/api/master-lists/${key}`, body };
    return null;
  };
  setSaveBodyProvider(bodyFor);
  /** Before loading server data, send anything that never reached the server. */
  const sendUnsavedWork = async () => {
    if (getSyncStatus().pending.length) {
      const ok = await retryPendingSaves(bodyFor);
      if (!ok) showToast('Some changes could not be saved to the server yet. They are kept on this device.');
      return ok;
    }
    return true;
  };

  const applyMasterLists = (ml: any) => {
    if (!ml) return;
    if (ml.brands) setBrands(ml.brands);
    if (ml.categories) setCategories(ml.categories);
    if (ml.expenseCategories) setExpenseCategories(ml.expenseCategories);
    if (ml.crmGroups) setCrmGroups(ml.crmGroups);
    if (ml.crmLeadSources) setCrmLeadSources(ml.crmLeadSources);
  };

  const applyPublicCatalog = (cat: any) => {
    if (!cat) return;
    // The public catalog leaves out private fields (cost price, supplier, SMS
    // keys…). Merge it over what this device already holds instead of replacing,
    // so an admin's cached data never loses them — and skip lists with unsaved work.
    const pending = getSyncStatus().pending;
    if (cat.products && !pending.includes('col:products')) {
      setProducts((prev) => {
        const byId = new Map<string, Product>(prev.map((p) => [p.id, p] as [string, Product]));
        return (cat.products as Product[]).map((p) => ({ ...byId.get(p.id), ...p }) as Product);
      });
    }
    if (cat.settings && !pending.includes('sing:settings')) {
      setSettings((prev) => withFixedEnterpriseContact({ ...prev, ...cat.settings }));
    }
    applyMasterLists(cat.masterLists);
  };

  // Setters for every synced list, so the sync layer can bring in other devices' changes.
  const listSetters: Record<string, (list: any[]) => void> = {
    staffUsers: setStaffUsers, products: setProducts, customers: setCustomers, suppliers: setSuppliers, sales: setSales,
    installmentPlans: setInstallmentPlans, quotations: setQuotations, supplierRequisitions: setSupplierRequisitions,
    purchaseOrders: setPurchaseOrders, expenses: setExpenses, smsLogs: setSmsLogs, stockAdjustments: setStockAdjustments,
    damageLogs: setDamageLogs, supplierReturns: setSupplierReturns, customerReturns: setCustomerReturns, accounts: setAccounts,
    accountTransfers: setAccountTransfers, supplierPayments: setSupplierPayments, ledgerEntries: setLedgerEntries
  };
  registerCollectionStore({
    get: (key) => liveRef.current[key] as any[] | undefined,
    set: (key, list) => {
      liveRef.current = { ...liveRef.current, [key]: list };
      listSetters[key]?.(list);
    },
    onRejected: () => showToast('Some changes were refused by the server: your login does not have permission for them.')
  });

  const applyFullState = (state: any) => {
    if (!state) return;
    // One-time merge of the bundled Haier catalogue into Amanat Enterprise.
    const importHaier = needsHaierImport(state.settings);
    // One-time fill of bundled product photos for products that have none.
    const fillImages = needsImageFill(state.settings);
    const pending = getSyncStatus().pending;
    // Each list: remember the server's copy as the base for later changes.
    // A list with unsaved work on this device keeps the device's copy.
    for (const key of Object.keys(listSetters)) {
      const list = state[key];
      if (!Array.isArray(list) || pending.includes(`col:${key}`)) continue;
      primeBase(key, list);
      let local: any[] = list;
      if (key === 'products') {
        if (importHaier) local = mergeHaierCatalog(local).products;
        if (fillImages) local = fillProductImages(local).products;
      }
      if (key === 'accounts') local = ensureBusinessCashAccounts(local);
      listSetters[key](local);
    }
    if (state._cursor) setChangeCursor(Number(state._cursor));
    if (state.settings) {
      // What the server holds (as this app shows it) is already saved.
      primeSaved('sing', 'settings', withFixedEnterpriseContact(state.settings));
      let next = state.settings;
      if (importHaier) next = markHaierImported(next);
      if (fillImages) next = markImagesFilled(next);
      setSettings(withFixedEnterpriseContact(next));
    }
    if (state.auditConfig) {
      primeSaved('sing', 'auditConfig', state.auditConfig);
      setAuditConfig(state.auditConfig);
    }
    for (const [k, v] of Object.entries(state.masterLists || {})) if (Array.isArray(v)) primeSaved('ml', k, v);
    applyMasterLists(state.masterLists);
    if (importHaier) {
      setBrands((prev) => addUnique(prev, ['Haier']));
      setCategories((prev) => addUnique(prev, HAIER_CATEGORIES));
    }
  };

  useEffect(() => {
    let cancelled = false;
    if (!API_ENABLED) {
      hydratedRef.current = true;
      setAuthReady(true);
      return;
    }
    (async () => {
      if (getToken()) {
        const me = await fetchMe();
        if (cancelled) return;
        if (me) {
          setCurrentUser(me as unknown as StaffUser);
          setIsAuthenticated(true);
          authRef.current = true;
          if ((me as any).assignedBusiness && (me as any).assignedBusiness !== 'all') {
            setActiveBusiness((me as any).assignedBusiness);
          }
          await sendUnsavedWork();
          const state = await fetchState();
          if (!cancelled) {
            applyFullState(state);
            startChangePolling();
          }
          return;
        }
        apiLogout(); // token invalid/expired
      }
      const cat = await fetchPublicCatalog();
      if (!cancelled) applyPublicCatalog(cat);
    })().finally(() => {
      if (!cancelled) {
        hydratedRef.current = true;
        setAuthReady(true);
      }
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const login = async (email: string, password: string) => {
    const res = await apiLogin(email, password);
    if (res.ok && res.user) {
      const user = res.user as unknown as StaffUser;
      setCurrentUser(user);
      setIsAuthenticated(true);
      authRef.current = true;
      hydratedRef.current = true;
      if (user.assignedBusiness && user.assignedBusiness !== 'all') {
        setActiveBusiness(user.assignedBusiness);
      }
      await sendUnsavedWork();
      const state = await fetchState();
      applyFullState(state);
      startChangePolling();
      showToast(`Welcome, ${user.name}`);
      return { ok: true };
    }
    return { ok: false, error: res.error };
  };

  const logout = () => {
    stopChangePolling();
    apiLogout();
    setIsAuthenticated(false);
    authRef.current = false;
    showToast('Signed out');
  };

  const updateStaffUsers = (users: StaffUser[]) => {
    setStaffUsers(users);
    const me = users.find((u) => u.id === currentUser?.id);
    if (me && (me.name !== currentUser.name || me.assignedBusiness !== currentUser.assignedBusiness)) {
      setCurrentUser((prev) => ({ ...prev, name: me.name, assignedBusiness: me.assignedBusiness }));
    }
    showToast('Staff access & permissions updated.');
  };

  // Debounced push-back to the API (authenticated sessions only).
  liveRef.current = {
    staffUsers, products, customers, suppliers, sales, installmentPlans, quotations, supplierRequisitions,
    purchaseOrders, expenses, smsLogs, stockAdjustments, damageLogs, supplierReturns, customerReturns,
    accounts, accountTransfers, supplierPayments, ledgerEntries,
    settings, auditConfig, brands, categories, expenseCategories, crmGroups, crmLeadSources
  };
  useEffect(() => { if (hydratedRef.current && authRef.current) pushCollection('staffUsers', staffUsers); }, [staffUsers]);
  useEffect(() => { if (hydratedRef.current && authRef.current) pushCollection('products', products); }, [products]);
  useEffect(() => { if (hydratedRef.current && authRef.current) pushCollection('customers', customers); }, [customers]);
  useEffect(() => { if (hydratedRef.current && authRef.current) pushCollection('suppliers', suppliers); }, [suppliers]);
  useEffect(() => { if (hydratedRef.current && authRef.current) pushCollection('sales', sales); }, [sales]);
  useEffect(() => { if (hydratedRef.current && authRef.current) pushCollection('installmentPlans', installmentPlans); }, [installmentPlans]);
  useEffect(() => { if (hydratedRef.current && authRef.current) pushCollection('quotations', quotations); }, [quotations]);
  useEffect(() => { if (hydratedRef.current && authRef.current) pushCollection('supplierRequisitions', supplierRequisitions); }, [supplierRequisitions]);
  useEffect(() => { if (hydratedRef.current && authRef.current) pushCollection('purchaseOrders', purchaseOrders); }, [purchaseOrders]);
  useEffect(() => { if (hydratedRef.current && authRef.current) pushCollection('expenses', expenses); }, [expenses]);
  useEffect(() => { if (hydratedRef.current && authRef.current) pushCollection('smsLogs', smsLogs); }, [smsLogs]);
  useEffect(() => { if (hydratedRef.current && authRef.current) pushCollection('stockAdjustments', stockAdjustments); }, [stockAdjustments]);
  useEffect(() => { if (hydratedRef.current && authRef.current) pushCollection('damageLogs', damageLogs); }, [damageLogs]);
  useEffect(() => { if (hydratedRef.current && authRef.current) pushCollection('supplierReturns', supplierReturns); }, [supplierReturns]);
  useEffect(() => { if (hydratedRef.current && authRef.current) pushCollection('customerReturns', customerReturns); }, [customerReturns]);
  useEffect(() => { if (hydratedRef.current && authRef.current) pushCollection('accounts', accounts); }, [accounts]);
  useEffect(() => { if (hydratedRef.current && authRef.current) pushCollection('accountTransfers', accountTransfers); }, [accountTransfers]);
  useEffect(() => { if (hydratedRef.current && authRef.current) pushCollection('supplierPayments', supplierPayments); }, [supplierPayments]);
  useEffect(() => { if (hydratedRef.current && authRef.current) pushCollection('ledgerEntries', ledgerEntries); }, [ledgerEntries]);
  useEffect(() => { if (hydratedRef.current && authRef.current) pushSingleton('settings', settings); }, [settings]);
  useEffect(() => { if (hydratedRef.current && authRef.current) pushSingleton('auditConfig', auditConfig); }, [auditConfig]);
  useEffect(() => { if (hydratedRef.current && authRef.current) pushMasterList('brands', brands); }, [brands]);
  useEffect(() => { if (hydratedRef.current && authRef.current) pushMasterList('categories', categories); }, [categories]);
  useEffect(() => { if (hydratedRef.current && authRef.current) pushMasterList('expenseCategories', expenseCategories); }, [expenseCategories]);
  useEffect(() => { if (hydratedRef.current && authRef.current) pushMasterList('crmGroups', crmGroups); }, [crmGroups]);
  useEffect(() => { if (hydratedRef.current && authRef.current) pushMasterList('crmLeadSources', crmLeadSources); }, [crmLeadSources]);

  // Sync to local storage
  useEffect(() => {
    localStorage.setItem('amanot_products', JSON.stringify(products));
  }, [products]);

  useEffect(() => {
    localStorage.setItem('amanot_customers', JSON.stringify(customers));
  }, [customers]);

  useEffect(() => {
    localStorage.setItem('amanot_sales', JSON.stringify(sales));
  }, [sales]);

  useEffect(() => {
    localStorage.setItem('amanot_installment_plans', JSON.stringify(installmentPlans));
  }, [installmentPlans]);

  useEffect(() => {
    localStorage.setItem('amanot_quotations', JSON.stringify(quotations));
  }, [quotations]);

  useEffect(() => {
    localStorage.setItem('amanot_suppliers', JSON.stringify(suppliers));
  }, [suppliers]);

  useEffect(() => {
    localStorage.setItem('amanot_requisitions', JSON.stringify(supplierRequisitions));
  }, [supplierRequisitions]);

  useEffect(() => {
    localStorage.setItem('amanot_purchase_orders', JSON.stringify(purchaseOrders));
  }, [purchaseOrders]);

  useEffect(() => {
    localStorage.setItem('amanot_expenses', JSON.stringify(expenses));
  }, [expenses]);

  useEffect(() => {
    localStorage.setItem('amanot_sms_logs', JSON.stringify(smsLogs));
  }, [smsLogs]);

  useEffect(() => {
    localStorage.setItem('amanot_settings', JSON.stringify(settings));
  }, [settings]);

  useEffect(() => {
    localStorage.setItem('amanot_audit_config', JSON.stringify(auditConfig));
  }, [auditConfig]);

  useEffect(() => {
    localStorage.setItem('amanot_brands', JSON.stringify(brands));
  }, [brands]);

  useEffect(() => {
    localStorage.setItem('amanot_categories', JSON.stringify(categories));
  }, [categories]);

  useEffect(() => {
    localStorage.setItem('amanot_expense_categories', JSON.stringify(expenseCategories));
  }, [expenseCategories]);

  useEffect(() => {
    localStorage.setItem('amanot_crm_groups', JSON.stringify(crmGroups));
  }, [crmGroups]);

  useEffect(() => {
    localStorage.setItem('amanot_crm_lead_sources', JSON.stringify(crmLeadSources));
  }, [crmLeadSources]);

  useEffect(() => {
    localStorage.setItem('amanot_stock_adjustments', JSON.stringify(stockAdjustments));
  }, [stockAdjustments]);

  useEffect(() => {
    localStorage.setItem('amanot_damage_logs', JSON.stringify(damageLogs));
  }, [damageLogs]);

  useEffect(() => {
    localStorage.setItem('amanot_supplier_returns', JSON.stringify(supplierReturns));
  }, [supplierReturns]);

  useEffect(() => {
    localStorage.setItem('amanot_customer_returns', JSON.stringify(customerReturns));
  }, [customerReturns]);

  const addBrand = (brandName: string) => {
    const trimmed = brandName.trim();
    if (!trimmed) return;
    setBrands((prev) => (prev.some((b) => b.toLowerCase() === trimmed.toLowerCase()) ? prev : [...prev, trimmed]));
  };

  const addCategory = (categoryName: string) => {
    const trimmed = categoryName.trim();
    if (!trimmed) return;
    setCategories((prev) => (prev.some((c) => c.toLowerCase() === trimmed.toLowerCase()) ? prev : [...prev, trimmed]));
  };

  const addExpenseCategory = (categoryName: string) => {
    const trimmed = categoryName.trim();
    if (!trimmed) return;
    setExpenseCategories((prev) => (prev.some((c) => c.toLowerCase() === trimmed.toLowerCase()) ? prev : [...prev, trimmed]));
    showToast(`New expense category "${trimmed}" added.`);
  };

  const deleteExpenseCategory = (categoryName: string) => {
    setExpenseCategories((prev) => prev.filter((c) => c !== categoryName));
    showToast(`Expense category "${categoryName}" removed.`);
  };

  const addCrmGroup = (groupName: string) => {
    const trimmed = groupName.trim();
    if (!trimmed) return;
    setCrmGroups((prev) => (prev.some((g) => g.toLowerCase() === trimmed.toLowerCase()) ? prev : [...prev, trimmed]));
    showToast(`New CRM list group "${trimmed}" created.`);
  };

  const addCrmLeadSource = (sourceName: string) => {
    const trimmed = sourceName.trim();
    if (!trimmed) return;
    setCrmLeadSources((prev) => (prev.some((s) => s.toLowerCase() === trimmed.toLowerCase()) ? prev : [...prev, trimmed]));
    showToast(`New Lead Source "${trimmed}" added to CRM.`);
  };

  // Handler: Stock Adjustment
  const addStockAdjustment = (adj: Omit<StockAdjustment, 'id' | 'createdAt' | 'performedBy'>) => {
    const newAdj: StockAdjustment = {
      ...adj,
      id: uniqueId('ADJ'),
      performedBy: currentUser.name,
      createdAt: new Date().toISOString()
    };

    // Update product stock quantity
    setProducts((prev) =>
      prev.map((p) => {
        if (p.id === adj.productId) {
          const change = adj.adjustmentType === 'increase' ? adj.quantity : -adj.quantity;
          const updatedQty = Math.max(0, p.stockQty + change);
          return { ...p, stockQty: updatedQty };
        }
        return p;
      })
    );

    setStockAdjustments((prev) => [newAdj, ...prev]);
    showToast(`Stock adjusted for "${adj.productName}" (${adj.adjustmentType === 'increase' ? '+' : '-'}${adj.quantity}).`);
  };

  const signedQty = (a: Pick<StockAdjustment, 'adjustmentType' | 'quantity'>) =>
    a.adjustmentType === 'increase' ? a.quantity : -a.quantity;

  const updateStockAdjustment: AppContextType['updateStockAdjustment'] = (id, patch) => {
    const existing = stockAdjustments.find((a) => a.id === id);
    if (!existing) return;
    const quantity = patch.quantity !== undefined ? Math.max(0, Math.round(patch.quantity)) : existing.quantity;
    const next: StockAdjustment = {
      ...existing,
      ...patch,
      quantity,
      orderNo: patch.orderNo !== undefined ? patch.orderNo.trim() || undefined : existing.orderNo,
      notes: [existing.notes, `Edited by ${currentUser.name} on ${new Date().toISOString().slice(0, 10)}`]
        .filter(Boolean)
        .join(' · ')
    };
    const delta = signedQty(next) - signedQty(existing);
    if (delta !== 0) {
      setProducts((prev) =>
        prev.map((p) => (p.id === existing.productId ? { ...p, stockQty: Math.max(0, p.stockQty + delta) } : p))
      );
    }
    setStockAdjustments((prev) => prev.map((a) => (a.id === id ? next : a)));
    showToast(`Stock entry updated for "${existing.productName}"${delta ? ` (${delta > 0 ? '+' : ''}${delta} in stock)` : ''}.`);
  };

  const updatePurchaseLine: AppContextType['updatePurchaseLine'] = (poId, lineIndex, patch, poPatch) => {
    const po = purchaseOrders.find((p) => p.id === poId);
    const line = po?.items[lineIndex];
    if (!po || !line) return;
    const quantity = patch.quantity !== undefined ? Math.max(0, Math.round(patch.quantity)) : line.quantity;
    const costPrice = patch.costPrice !== undefined ? Math.max(0, patch.costPrice) : line.costPrice;
    const items = po.items.map((it, i) =>
      i === lineIndex ? { ...it, quantity, costPrice, totalCost: quantity * costPrice } : it
    );
    const totalCost = items.reduce((t, it) => t + it.totalCost, 0);
    const oldDue = Math.max(0, po.totalCost - po.paidAmount);
    const newDue = Math.max(0, totalCost - po.paidAmount);
    const qtyDelta = quantity - line.quantity;

    if (qtyDelta !== 0) {
      setProducts((prev) =>
        prev.map((p) => (p.id === line.productId ? { ...p, stockQty: Math.max(0, p.stockQty + qtyDelta) } : p))
      );
    }
    if (newDue !== oldDue) {
      setSuppliers((prev) =>
        prev.map((s) => (s.id === po.supplierId ? { ...s, balance: s.balance + (newDue - oldDue) } : s))
      );
    }
    setPurchaseOrders((prev) =>
      prev.map((p) =>
        p.id === poId
          ? {
              ...p,
              ...(poPatch?.orderNo !== undefined && poPatch.orderNo.trim() ? { orderNo: poPatch.orderNo.trim() } : {}),
              ...(poPatch?.createdAt ? { createdAt: poPatch.createdAt } : {}),
              items,
              totalCost,
              paymentStatus: newDue === 0 ? 'paid' : p.paidAmount > 0 ? 'partial' : 'due'
            }
          : p
      )
    );
    showToast(`Delivery ${po.orderNo || po.id} updated for "${line.productName}".`);
  };

  // Handler: Damage Control Log
  const addDamageLog = (dmg: Omit<DamageLog, 'id' | 'createdAt' | 'reportedBy'>) => {
    const newDamage: DamageLog = {
      ...dmg,
      id: uniqueId('DMG'),
      reportedBy: currentUser.name,
      createdAt: new Date().toISOString()
    };

    // Deduct stock from active inventory
    setProducts((prev) =>
      prev.map((p) => {
        if (p.id === dmg.productId) {
          return { ...p, stockQty: Math.max(0, p.stockQty - dmg.quantity) };
        }
        return p;
      })
    );

    setDamageLogs((prev) => [newDamage, ...prev]);
    showToast(`Damage logged: ${dmg.quantity} x "${dmg.productName}" recorded as loss.`);
  };

  // Handler: Return to Supplier
  const addSupplierReturn = (ret: Omit<SupplierReturn, 'id' | 'createdAt' | 'createdBy'>) => {
    const newReturn: SupplierReturn = {
      ...ret,
      id: nextDocNumber('RET-SUP', supplierReturns.map((r) => r.id)),
      createdBy: currentUser.name,
      createdAt: new Date().toISOString()
    };

    // Deduct returned items from inventory stock
    setProducts((prev) =>
      prev.map((p) => {
        const item = ret.items.find((i) => i.productId === p.id);
        if (item) {
          return { ...p, stockQty: Math.max(0, p.stockQty - item.quantity) };
        }
        return p;
      })
    );

    // Adjust supplier balance if refund mode is supplier credit
    if (ret.refundMode === 'supplier_credit') {
      setSuppliers((prev) =>
        prev.map((s) => {
          if (s.id === ret.supplierId) {
            return { ...s, balance: Math.max(0, s.balance - ret.totalRefundAmount) };
          }
          return s;
        })
      );
    }

    // Money the supplier pays back goes into the chosen account.
    if (ret.refundMode !== 'supplier_credit' && ret.totalRefundAmount > 0) {
      const acc = resolvePaymentAccount(accounts, ret.refundMode, ret.business, ret.accountId);
      if (acc) {
        newReturn.accountId = acc.id;
        newReturn.accountName = acc.accountName;
        setAccounts((prev) => prev.map((a) => (a.id === acc.id ? { ...a, currentBalance: a.currentBalance + ret.totalRefundAmount } : a)));
      }
    }

    setSupplierReturns((prev) => [newReturn, ...prev]);
    showToast(`Supplier return ${newReturn.id} processed for ৳${ret.totalRefundAmount.toLocaleString()}.`);
  };

  // Handler: Customer Sales Return
  const addCustomerReturn = (ret: Omit<CustomerReturn, 'id' | 'createdAt' | 'createdBy'>) => {
    const newReturn: CustomerReturn = {
      ...ret,
      id: nextDocNumber('RET-CUST', customerReturns.map((r) => r.id)),
      createdBy: currentUser.name,
      createdAt: new Date().toISOString()
    };

    // Restock items if condition is good_restock
    ret.items.forEach((item) => {
      if (item.condition === 'good_restock') {
        setProducts((prev) =>
          prev.map((p) => {
            if (p.id === item.productId) {
              return { ...p, stockQty: p.stockQty + item.quantity };
            }
            return p;
          })
        );
      } else if (item.condition === 'damaged') {
        // Automatically add to damage logs
        const damageEntry: DamageLog = {
          id: uniqueId('DMG'),
          business: ret.business,
          productId: item.productId,
          productName: item.productName,
          sku: item.sku || 'N/A',
          brand: item.brand || 'N/A',
          category: item.category || 'General',
          quantity: item.quantity,
          unitCost: item.unitPrice * 0.8, // estimated cost
          totalLoss: item.unitPrice * 0.8 * item.quantity,
          cause: `Customer Return Damage - Invoice ${ret.invoiceId}`,
          actionTaken: 'written_off',
          notes: ret.reason,
          reportedBy: currentUser.name,
          createdAt: new Date().toISOString()
        };
        setDamageLogs((prev) => [damageEntry, ...prev]);
      }
    });

    // Record the return on its invoice; store credit settles that invoice's due.
    const inv = sales.find((s) => s.id === ret.invoiceId);
    const applied = inv ? applyReturnToInvoice(inv, ret.totalRefundAmount, ret.refundMode) : null;
    if (applied) setSales((prev) => prev.map((s) => (s.id === ret.invoiceId ? applied.invoice : s)));
    const appliedToDue = applied ? applied.appliedToDue : ret.refundMode === 'customer_credit' ? ret.totalRefundAmount : 0;

    // A money refund leaves the till / bank / wallet it was paid from.
    if (refundLeavesAccount(ret.refundMode) && ret.totalRefundAmount > 0) {
      const acc = resolvePaymentAccount(accounts, ret.refundMode, ret.business, ret.accountId);
      if (acc) {
        newReturn.accountId = acc.id;
        newReturn.accountName = acc.accountName;
        setAccounts((prev) => prev.map((a) => (a.id === acc.id ? { ...a, currentBalance: a.currentBalance - ret.totalRefundAmount } : a)));
      }
    }

    // Update customer total purchases and due
    if (ret.customerId) {
      setCustomers((prevCusts) =>
        prevCusts.map((c) =>
          c.id === ret.customerId
            ? {
                ...c,
                totalPurchases: Math.max(0, c.totalPurchases - ret.totalRefundAmount),
                currentDue: Math.max(0, c.currentDue - appliedToDue)
              }
            : c
        )
      );
    }

    setCustomerReturns((prev) => [newReturn, ...prev]);
    showToast(`Customer return processed for Invoice ${ret.invoiceId} (Refund: ৳${ret.totalRefundAmount.toLocaleString()}).`);
  };

  useEffect(() => {
    localStorage.setItem('amanot_brands', JSON.stringify(brands));
  }, [brands]);

  useEffect(() => {
    localStorage.setItem('amanot_categories', JSON.stringify(categories));
  }, [categories]);

  const updateSettings = (newSettings: Partial<AppSettings>) => {
    setSettings((prev) => withFixedEnterpriseContact({ ...prev, ...newSettings }));
    showToast('System settings updated successfully');
  };

  const updateAuditConfig = (newConfig: Partial<AuditConfig>) => {
    setAuditConfig((prev) => ({ ...prev, ...newConfig }));
    showToast('Audit report settings saved');
  };

  const addProduct = (prodData: Omit<Product, 'id'>) => {
    const newProd: Product = {
      ...prodData,
      id: uniqueId('prod')
    };
    if (newProd.brand) addBrand(newProd.brand);
    if (newProd.category) addCategory(newProd.category);
    setProducts((prev) => [newProd, ...prev]);
    if ((newProd.stockQty || 0) > 0) {
      setStockAdjustments((prev) => [
        {
          id: uniqueId('ADJ'),
          business: newProd.business,
          productId: newProd.id,
          productName: newProd.name,
          sku: newProd.sku,
          brand: newProd.brand,
          category: newProd.category,
          adjustmentType: 'increase',
          quantity: newProd.stockQty,
          reason: 'Opening stock',
          performedBy: currentUser.name,
          createdAt: new Date().toISOString()
        },
        ...prev
      ]);
    }
    showToast(`Product "${newProd.name}" added to inventory under ${newProd.business === 'amanot_electronics' ? 'Amanot Electronics' : 'Amanot Enterprise'}`);
  };

  const updateProduct = (id: string, updated: Partial<Product>) => {
    setProducts((prev) => prev.map((p) => (p.id === id ? { ...p, ...updated } : p)));
    showToast('Product details updated');
  };

  const deleteProduct = (id: string) => {
    setProducts((prev) => prev.filter((p) => p.id !== id));
    showToast('Product removed');
  };

  const bulkUpdateProducts = (
    ids: string[],
    updates: Partial<Product> | ((product: Product) => Partial<Product>),
    options?: { stockReason?: string; orderNo?: string }
  ) => {
    if (!ids || ids.length === 0) return;

    // Stock moved by a bulk edit must leave the same audit trail as a manual
    // adjustment, otherwise inventory changes silently and never reaches the
    // Stock Adjustments & Damage Audit report.
    const stockLogs: StockAdjustment[] = [];
    const stamp = Date.now();

    setProducts((prev) =>
      prev.map((p) => {
        if (!ids.includes(p.id)) return p;

        const patch = typeof updates === 'function' ? updates(p) : updates;
        const updated = { ...p, ...patch };

        if (patch.stockQty !== undefined && patch.stockQty !== p.stockQty) {
          const delta = patch.stockQty - p.stockQty;
          stockLogs.push({
            id: `ADJ-BULK-${stamp}-${stockLogs.length + 1}`,
            business: updated.business,
            productId: p.id,
            productName: p.name,
            sku: p.sku,
            brand: p.brand,
            category: p.category,
            adjustmentType: delta > 0 ? 'increase' : 'decrease',
            quantity: Math.abs(delta),
            reason: options?.stockReason?.trim() || 'Bulk Edit Stock Update',
            orderNo: options?.orderNo?.trim() || undefined,
            notes: `Bulk edit: ${p.stockQty} → ${patch.stockQty} (${ids.length} products in batch)`,
            performedBy: currentUser.name,
            createdAt: new Date().toISOString()
          });
        }

        return updated;
      })
    );

    if (stockLogs.length > 0) {
      setStockAdjustments((prev) => [...stockLogs, ...prev]);
    }

    showToast(
      `Bulk updated ${ids.length} product(s).` +
        (stockLogs.length > 0 ? ` ${stockLogs.length} stock change(s) logged for audit.` : '')
    );
  };

  const bulkDeleteProducts = (ids: string[]) => {
    if (!ids || ids.length === 0) return;

    // Removing a product that still holds stock writes off its inventory value,
    // so log it the same way a damage/write-off would be logged.
    const doomed = products.filter((p) => ids.includes(p.id) && p.stockQty > 0);
    if (doomed.length > 0) {
      const stamp = Date.now();
      const writeOffs: StockAdjustment[] = doomed.map((p, idx) => ({
        id: `ADJ-DEL-${stamp}-${idx + 1}`,
        business: p.business,
        productId: p.id,
        productName: p.name,
        sku: p.sku,
        brand: p.brand,
        category: p.category,
        adjustmentType: 'decrease',
        quantity: p.stockQty,
        reason: 'Product Deleted (Bulk)',
        notes: `Product removed from catalogue while holding ${p.stockQty} pcs (cost value BDT ${(p.stockQty * p.costPrice).toLocaleString()}).`,
        performedBy: currentUser.name,
        createdAt: new Date().toISOString()
      }));
      setStockAdjustments((prev) => [...writeOffs, ...prev]);
    }

    setProducts((prev) => prev.filter((p) => !ids.includes(p.id)));
    showToast(
      `Removed ${ids.length} product(s).` +
        (doomed.length > 0 ? ` ${doomed.length} still held stock — written off and logged.` : '')
    );
  };

  const addCustomer = (custData: Omit<Customer, 'id' | 'totalPurchases' | 'currentDue' | 'createdAt'>): Customer => {
    const existing = findCustomerByPhone(customers, custData.phone);
    if (existing) {
      return existing;
    }
    const newCust: Customer = {
      ...custData,
      id: uniqueId('cust'),
      totalPurchases: 0,
      currentDue: 0,
      createdAt: new Date().toISOString().split('T')[0]
    };
    setCustomers((prev) => [newCust, ...prev]);
    return newCust;
  };

  const updateCustomer = (id: string, updatedFields: Partial<Customer>) => {
    setCustomers((prev) =>
      prev.map((c) => (c.id === id ? { ...c, ...updatedFields } : c))
    );
    showToast('Customer profile updated.');
  };

  const deleteCustomer = (id: string) => {
    setCustomers((prev) => prev.filter((c) => c.id !== id));
    showToast('Customer record removed.');
  };

  const importCustomersFromExcel = (newCustomers: Array<{ name: string; phone: string; address: string; notes?: string }>): number => {
    let count = 0;
    const addedList: Customer[] = [];
    newCustomers.forEach((nc) => {
      if (!nc.phone) return;
      const normalized = normalizePhone(nc.phone);
      const exists =
        customers.some((c) => normalizePhone(c.phone) === normalized) ||
        addedList.some((c) => normalizePhone(c.phone) === normalized);
      if (!exists) {
        addedList.push({
          id: uniqueId('cust'),
          name: nc.name || 'Valued Customer',
          phone: nc.phone,
          address: nc.address || 'Dhaka',
          customerType: 'regular',
          totalPurchases: 0,
          currentDue: 0,
          createdAt: new Date().toISOString().split('T')[0],
          notes: nc.notes || 'Imported via Excel'
        });
        count++;
      }
    });
    if (addedList.length > 0) {
      setCustomers((prev) => [...addedList, ...prev]);
      showToast(`Successfully imported ${count} new contacts into CRM database`);
    } else {
      showToast('No new contacts imported (phone numbers already existed)');
    }
    return count;
  };

  const sendSMS = (phone: string, name: string, message: string, type: SMSLog['type'], business: BusinessType) => {
    const newLog: SMSLog = {
      id: uniqueId('sms'),
      recipientPhone: phone,
      recipientName: name,
      message,
      type,
      business,
      status: 'delivered',
      gateway: 'Alpha SMS API',
      sentAt: new Date().toISOString().replace('T', ' ').substring(0, 16)
    };
    setSmsLogs((prev) => [newLog, ...prev]);
    showToast(`Alpha SMS API: Message sent to ${phone}`);
  };

  const addSale = (saleData: {
    business: BusinessType;
    customerId: string;
    customerName: string;
    customerPhone: string;
    customerAddress: string;
    items: Array<{
      productId: string;
      quantity: number;
      priceType: 'retail' | 'wholesale';
      unitPrice: number;
      discount: number;
      includeInstallationFee?: boolean;
      installationFee?: number;
      extraPipingFt?: number;
      extraPipingFee?: number;
    }>;
    discountTotal: number;
    specialDiscount?: number;
    specialDiscountMode?: 'amount' | 'percent';
    specialDiscountRate?: number;
    referralName?: string;
    srName?: string;
    taxAmount: number;
    paidAmount: number;
    paymentMode: PaymentMode;
    accountId?: string;
    paymentSplits?: PaymentSplit[];
    customerPaymentNumber?: string;
    isInstallment: boolean;
    installmentMonths?: number;
    downPayment?: number;
    notes?: string;
    isDraft?: boolean;
    saleType?: 'retail' | 'wholesale';
  }): SaleInvoice => {
    // 1. Ensure Customer exists in CRM database (match by id, then by phone, else create)
    let cust = customers.find((c) => c.id === saleData.customerId)
      || findCustomerByPhone(customers, saleData.customerPhone);
    if (!cust) {
      cust = addCustomer({
        name: saleData.customerName || 'Walk-in Customer',
        phone: saleData.customerPhone || '01700000000',
        address: saleData.customerAddress || 'Showroom Counter',
        customerType: saleData.isInstallment ? 'regular' : 'walk_in'
      });
    }

    // Invoice snapshot prefers what the counter typed (e.g. a one-off delivery address
    // edited after the CRM details were fetched), falling back to the stored profile.
    const invoiceCustomerName = saleData.customerName?.trim() || cust.name;
    const invoiceCustomerPhone = saleData.customerPhone?.trim() || cust.phone;
    const invoiceCustomerAddress = saleData.customerAddress?.trim() || cust.address;

    // 2. Prepare items with snapshot data & deduct stock if not draft
    let subtotal = 0;
    let totalCost = 0;
    let installationFeeTotal = 0;

    const snapshotItems = saleData.items.map((item) => {
      const prod = products.find((p) => p.id === item.productId);
      const lineTotal = item.quantity * item.unitPrice - item.discount;
      subtotal += item.quantity * item.unitPrice;
      const lineCost = (prod ? prod.costPrice : 0) * item.quantity;
      totalCost += lineCost;

      const instFee = item.includeInstallationFee ? (item.installationFee ?? prod?.installationCharge ?? 0) : 0;
      const pipeFee = item.includeInstallationFee ? (item.extraPipingFee ?? ((item.extraPipingFt || 0) * (prod?.extraPipingFeePerFt || 550))) : 0;
      installationFeeTotal += instFee + pipeFee;

      // Deduct stock if NOT draft
      if (prod && !saleData.isDraft) {
        setProducts((prev) =>
          prev.map((p) => (p.id === item.productId ? { ...p, stockQty: Math.max(0, p.stockQty - item.quantity) } : p))
        );
      }

      return {
        productId: item.productId,
        productName: prod ? prod.name : 'Unknown Product',
        brand: prod ? prod.brand : 'Generic',
        category: prod ? prod.category : 'General',
        quantity: item.quantity,
        priceType: item.priceType,
        unitPrice: item.unitPrice,
        costPrice: prod ? prod.costPrice : 0,
        discount: item.discount,
        total: lineTotal,
        model: prod?.model,
        typeSeries: prod?.typeSeries,
        acType: prod?.acType,
        capacity: prod?.capacity,
        size: prod?.size,
        includeInstallationFee: item.includeInstallationFee,
        installationFee: instFee,
        extraPipingFt: item.extraPipingFt || 0,
        extraPipingFee: pipeFee
      };
    });

    const grandTotal = subtotal + installationFeeTotal - saleData.discountTotal + saleData.taxAmount;
    const dueAmount = saleData.isDraft ? grandTotal : Math.max(0, grandTotal - saleData.paidAmount);
    // Split tender: keep only funded portions and stamp each with its account name.
    // Two-or-more funded methods = a real split; anything less falls back to single.
    const fundedSplits = (saleData.paymentSplits || [])
      .filter((s) => s.amount > 0)
      .map((s) => ({ ...s, accountName: accounts.find((a) => a.id === s.accountId)?.accountName }));
    const paymentSplits = !saleData.isDraft && fundedSplits.length > 1 ? fundedSplits : undefined;
    // For a split, the primary account is the largest tender (used for display fallbacks).
    const primarySplit = paymentSplits
      ? [...paymentSplits].sort((a, b) => b.amount - a.amount)[0]
      : undefined;
    const targetAccount = saleData.isDraft
      ? undefined
      : paymentSplits
      ? accounts.find((a) => a.id === primarySplit?.accountId)
      : resolvePaymentAccount(accounts, saleData.paymentMode, saleData.business, saleData.accountId);
    const invoiceNum = saleData.isDraft
      ? nextDocNumber('DRAFT', sales.map((s) => s.id))
      : nextDocNumber('INV', sales.map((s) => s.id));
    const onlineReceiptUrl = `/receipt/${invoiceNum}`;

    let installmentPlanId: string | undefined = undefined;

    // 3. Create Installment plan if chosen and NOT draft
    if (!saleData.isDraft && saleData.isInstallment && saleData.installmentMonths && dueAmount > 0) {
      const newPlan = buildInstallmentPlan({
        planId: uniqueId('inst_plan'),
        invoiceId: invoiceNum,
        business: saleData.business,
        customerId: cust.id,
        customerName: invoiceCustomerName,
        customerPhone: invoiceCustomerPhone,
        grandTotal,
        downPayment: saleData.paidAmount,
        dueAmount,
        months: saleData.installmentMonths
      });
      installmentPlanId = newPlan.id;
      setInstallmentPlans((prev) => [newPlan, ...prev]);
    }

    const newInvoice: SaleInvoice = {
      id: invoiceNum,
      business: saleData.business,
      customerId: cust.id,
      customerName: invoiceCustomerName,
      customerPhone: invoiceCustomerPhone,
      customerAddress: invoiceCustomerAddress,
      items: snapshotItems,
      subtotal,
      discountTotal: saleData.discountTotal,
      // Referral payout — internal only, does not change what the customer pays
      specialDiscount: saleData.specialDiscount || 0,
      specialDiscountMode: saleData.specialDiscountMode,
      specialDiscountRate: saleData.specialDiscountRate,
      referralName: saleData.referralName,
      srName: saleData.srName?.trim() || undefined,
      taxAmount: saleData.taxAmount,
      installationFeeTotal,
      grandTotal,
      totalCost,
      paidAmount: saleData.isDraft ? 0 : saleData.paidAmount,
      dueAmount,
      paymentMode: saleData.paymentMode,
      paymentStatus: saleData.isDraft ? 'draft' : dueAmount === 0 ? 'paid' : saleData.paidAmount > 0 ? 'partial' : 'due',
      isInstallment: saleData.isInstallment,
      installmentPlanId,
      smsSent: !saleData.isDraft,
      onlineReceiptUrl,
      createdByStaffId: currentUser.id,
      createdByStaffName: currentUser.name,
      createdAt: new Date().toISOString().split('T')[0],
      notes: saleData.notes,
      isDraft: saleData.isDraft,
      accountId: targetAccount?.id,
      accountName: targetAccount?.accountName,
      paymentSplits,
      customerPaymentNumber: saleData.customerPaymentNumber,
      saleType: saleData.saleType || 'retail'
    };

    setSales((prev) => [newInvoice, ...prev]);

    if (!saleData.isDraft) {
      if (targetAccount && saleData.paidAmount > 0) {
        setAccounts((prev) => applySalePaymentToAccounts(prev, undefined, newInvoice));
      }

      // Update Customer purchase total & due balance
      setCustomers((prev) =>
        prev.map((c) =>
          c.id === cust!.id
            ? maybePromoteVip(
                {
                  ...c,
                  totalPurchases: c.totalPurchases + grandTotal,
                  currentDue: c.currentDue + dueAmount
                },
                saleData.saleType
              )
            : c
        )
      );

      // Wholesale sales post to the customer AR ledger (Balance Brought Forward).
      if (saleData.saleType === 'wholesale') {
        const nowIso = new Date().toISOString();
        const dateStr = newInvoice.createdAt;
        const entries: LedgerEntry[] = [
          {
            id: uniqueId('led_inv'),
            customerId: cust!.id,
            customerName: cust!.name,
            business: saleData.business,
            date: dateStr,
            type: 'invoice',
            referenceNo: invoiceNum,
            invoiceId: invoiceNum,
            description: `Wholesale sale invoice (${snapshotItems.length} item${snapshotItems.length === 1 ? '' : 's'})`,
            debit: grandTotal,
            credit: 0,
            createdBy: currentUser.name,
            createdAt: nowIso
          }
        ];
        if (saleData.paidAmount > 0) {
          entries.push({
            id: uniqueId('led_pay'),
            customerId: cust!.id,
            customerName: cust!.name,
            business: saleData.business,
            date: dateStr,
            type: 'payment',
            referenceNo: `RCPT-${invoiceNum}`,
            invoiceId: invoiceNum,
            description: `Payment received with invoice ${invoiceNum}`,
            debit: 0,
            credit: saleData.paidAmount,
            paymentMode: saleData.paymentMode,
            accountId: targetAccount?.id,
            accountName: targetAccount?.accountName,
            createdBy: currentUser.name,
            createdAt: nowIso
          });
        }
        setLedgerEntries((prev) => [...entries, ...prev]);
      }

      // Auto send SMS confirmation
      const bName = saleData.business === 'amanot_electronics' ? 'Amanot Electronics' : 'Amanot Enterprise';
      const smsMsg = `Dear ${invoiceCustomerName}, purchase complete at ${bName}. Inv #${invoiceNum}. Total: BDT ${grandTotal.toLocaleString()}. Paid: BDT ${saleData.paidAmount.toLocaleString()}. Receipt link: ${settings.alphaSmsApiUrl.replace('/api/v1/sendsms', '')}${onlineReceiptUrl}`;
      sendSMS(invoiceCustomerPhone, invoiceCustomerName, smsMsg, 'sale_receipt', saleData.business);

      // Open active receipt modal automatically
      setActiveReceiptInvoice(newInvoice);
      showToast(`Sale #${invoiceNum} successfully posted.`);
    } else {
      showToast(`Sale saved as Draft #${invoiceNum}.`);
    }

    return newInvoice;
  };

  const updateSale = (
    invoiceId: string,
    saleData: {
      business: BusinessType;
      customerId: string;
      customerName: string;
      customerPhone: string;
      customerAddress: string;
      items: Array<{
        productId: string;
        quantity: number;
        priceType: 'retail' | 'wholesale';
        unitPrice: number;
        discount: number;
        includeInstallationFee?: boolean;
        installationFee?: number;
        extraPipingFt?: number;
        extraPipingFee?: number;
      }>;
      discountTotal: number;
      specialDiscount?: number;
      specialDiscountMode?: 'amount' | 'percent';
      specialDiscountRate?: number;
      referralName?: string;
      srName?: string;
      taxAmount: number;
      paidAmount: number;
      paymentMode: PaymentMode;
      accountId?: string;
      paymentSplits?: PaymentSplit[];
      customerPaymentNumber?: string;
      isInstallment: boolean;
      installmentMonths?: number;
      downPayment?: number;
      notes?: string;
      isDraft?: boolean;
      saleType?: 'retail' | 'wholesale';
    }
  ): SaleInvoice => {
    const existing = sales.find((s) => s.id === invoiceId);
    if (!existing) {
      throw new Error('Invoice not found');
    }

    // 1. If old invoice was posted (not draft), restore previous product stock
    if (!existing.isDraft) {
      setProducts((prev) =>
        prev.map((p) => {
          const oldItem = existing.items.find((i) => i.productId === p.id);
          if (oldItem) {
            return { ...p, stockQty: p.stockQty + oldItem.quantity };
          }
          return p;
        })
      );
    }

    // 2. Prepare updated items & snapshot data
    let subtotal = 0;
    let totalCost = 0;
    let installationFeeTotal = 0;

    const snapshotItems = saleData.items.map((item) => {
      const prod = products.find((p) => p.id === item.productId);
      const lineTotal = item.quantity * item.unitPrice - item.discount;
      subtotal += item.quantity * item.unitPrice;
      const lineCost = (prod ? prod.costPrice : 0) * item.quantity;
      totalCost += lineCost;

      const instFee = item.includeInstallationFee ? (item.installationFee ?? prod?.installationCharge ?? 0) : 0;
      const pipeFee = item.includeInstallationFee ? (item.extraPipingFee ?? ((item.extraPipingFt || 0) * (prod?.extraPipingFeePerFt || 550))) : 0;
      installationFeeTotal += instFee + pipeFee;

      // Deduct stock if updated status is NOT draft
      if (prod && !saleData.isDraft) {
        setProducts((prev) =>
          prev.map((p) => (p.id === item.productId ? { ...p, stockQty: Math.max(0, p.stockQty - item.quantity) } : p))
        );
      }

      return {
        productId: item.productId,
        productName: prod ? prod.name : 'Unknown Product',
        brand: prod ? prod.brand : 'Generic',
        category: prod ? prod.category : 'General',
        quantity: item.quantity,
        priceType: item.priceType,
        unitPrice: item.unitPrice,
        costPrice: prod ? prod.costPrice : 0,
        discount: item.discount,
        total: lineTotal,
        model: prod?.model,
        typeSeries: prod?.typeSeries,
        acType: prod?.acType,
        capacity: prod?.capacity,
        size: prod?.size,
        includeInstallationFee: item.includeInstallationFee,
        installationFee: instFee,
        extraPipingFt: item.extraPipingFt || 0,
        extraPipingFee: pipeFee
      };
    });

    const grandTotal = subtotal + installationFeeTotal - saleData.discountTotal + saleData.taxAmount;
    const dueAmount = saleData.isDraft ? grandTotal : Math.max(0, grandTotal - saleData.paidAmount);
    const fundedSplits = (saleData.paymentSplits || [])
      .filter((s) => s.amount > 0)
      .map((s) => ({ ...s, accountName: accounts.find((a) => a.id === s.accountId)?.accountName }));
    const paymentSplits = !saleData.isDraft && fundedSplits.length > 1 ? fundedSplits : undefined;
    const primarySplit = paymentSplits
      ? [...paymentSplits].sort((a, b) => b.amount - a.amount)[0]
      : undefined;
    const targetAccount = saleData.isDraft
      ? undefined
      : paymentSplits
      ? accounts.find((a) => a.id === primarySplit?.accountId)
      : resolvePaymentAccount(
          accounts,
          saleData.paymentMode,
          saleData.business,
          saleData.accountId || existing.accountId
        );

    // Completing a saved draft turns it into a real invoice: it gets a proper
    // INV number (not DRAFT-…), today's date, and its EMI plan when sold on installments.
    const posting = !!existing.isDraft && !saleData.isDraft;
    const finalId = posting ? nextDocNumber('INV', sales.map((s) => s.id)) : invoiceId;
    let installmentPlanId = existing.installmentPlanId;
    if (!saleData.isDraft && saleData.isInstallment && !installmentPlanId && saleData.installmentMonths && dueAmount > 0) {
      const plan = buildInstallmentPlan({
        planId: uniqueId('inst_plan'),
        invoiceId: finalId,
        business: saleData.business,
        customerId: existing.customerId,
        customerName: saleData.customerName,
        customerPhone: saleData.customerPhone,
        grandTotal,
        downPayment: saleData.paidAmount,
        dueAmount,
        months: saleData.installmentMonths
      });
      installmentPlanId = plan.id;
      setInstallmentPlans((prev) => [plan, ...prev]);
    }

    const updatedInvoice: SaleInvoice = {
      ...existing,
      id: finalId,
      onlineReceiptUrl: posting ? `/receipt/${finalId}` : existing.onlineReceiptUrl,
      createdAt: posting ? new Date().toISOString().split('T')[0] : existing.createdAt,
      installmentPlanId,
      business: saleData.business,
      customerName: saleData.customerName,
      customerPhone: saleData.customerPhone,
      customerAddress: saleData.customerAddress,
      items: snapshotItems,
      subtotal,
      discountTotal: saleData.discountTotal,
      // Referral payout — internal only, does not change what the customer pays
      specialDiscount: saleData.specialDiscount || 0,
      specialDiscountMode: saleData.specialDiscountMode,
      specialDiscountRate: saleData.specialDiscountRate,
      referralName: saleData.referralName,
      srName: saleData.srName?.trim() || undefined,
      taxAmount: saleData.taxAmount,
      installationFeeTotal,
      grandTotal,
      totalCost,
      paidAmount: saleData.isDraft ? 0 : saleData.paidAmount,
      dueAmount,
      paymentMode: saleData.paymentMode,
      paymentStatus: saleData.isDraft ? 'draft' : dueAmount === 0 ? 'paid' : saleData.paidAmount > 0 ? 'partial' : 'due',
      isInstallment: saleData.isInstallment,
      notes: saleData.notes,
      isDraft: saleData.isDraft,
      accountId: targetAccount?.id,
      accountName: targetAccount?.accountName,
      paymentSplits,
      customerPaymentNumber: saleData.customerPaymentNumber,
      saleType: saleData.saleType ?? existing.saleType
    };

    setSales((prev) => prev.map((s) => (s.id === invoiceId ? updatedInvoice : s)));

    setAccounts((prev) => applySalePaymentToAccounts(prev, existing, updatedInvoice));

    // Reconcile the customer's running balance for this edit (e.g. items appended
    // to a wholesale invoice): swap the old figures out for the new ones.
    setCustomers((prev) =>
      prev.map((c) => {
        if (c.id !== existing.customerId) return c;
        const oldDue = existing.isDraft ? 0 : existing.dueAmount;
        const newDue = saleData.isDraft ? 0 : dueAmount;
        const oldGrand = existing.isDraft ? 0 : existing.grandTotal;
        const newGrand = saleData.isDraft ? 0 : grandTotal;
        return maybePromoteVip(
          {
            ...c,
            currentDue: Math.max(0, c.currentDue - oldDue + newDue),
            totalPurchases: Math.max(0, c.totalPurchases - oldGrand + newGrand)
          },
          updatedInvoice.saleType
        );
      })
    );

    // Wholesale ledger: rebuild this invoice's debit/credit so the running balance
    // reflects the appended items and any new payment.
    if (!saleData.isDraft && updatedInvoice.saleType === 'wholesale') {
      const nowIso = new Date().toISOString();
      const dateStr = updatedInvoice.createdAt;
      const fresh: LedgerEntry[] = [
        {
          id: uniqueId('led_inv'),
          customerId: existing.customerId,
          customerName: updatedInvoice.customerName,
          business: updatedInvoice.business,
          date: dateStr,
          type: 'invoice',
          referenceNo: finalId,
          invoiceId: finalId,
          description: `Wholesale sale invoice (${updatedInvoice.items.length} item${updatedInvoice.items.length === 1 ? '' : 's'})`,
          debit: grandTotal,
          credit: 0,
          createdBy: currentUser.name,
          createdAt: nowIso
        }
      ];
      if (saleData.paidAmount > 0) {
        fresh.push({
          id: uniqueId('led_pay'),
          customerId: existing.customerId,
          customerName: updatedInvoice.customerName,
          business: updatedInvoice.business,
          date: dateStr,
          type: 'payment',
          referenceNo: `RCPT-${finalId}`,
          invoiceId: finalId,
          description: `Payment received with invoice ${finalId}`,
          debit: 0,
          credit: saleData.paidAmount,
          paymentMode: saleData.paymentMode,
          accountId: targetAccount?.id,
          accountName: targetAccount?.accountName,
          createdBy: currentUser.name,
          createdAt: nowIso
        });
      }
      setLedgerEntries((prev) => [...fresh, ...prev.filter((e) => e.invoiceId !== invoiceId && e.invoiceId !== finalId)]);
    }

    if (!saleData.isDraft) {
      showToast(posting ? `Draft completed as invoice ${finalId}.` : `Sale Invoice ${finalId} updated successfully.`);
      setActiveReceiptInvoice(updatedInvoice);
    } else {
      showToast(`Draft Invoice ${invoiceId} saved.`);
    }

    return updatedInvoice;
  };

  const deleteSale = (invoiceId: string) => {
    const existing = sales.find((s) => s.id === invoiceId);
    if (!existing) return;

    // Restore stock if it was a posted sale
    if (!existing.isDraft) {
      setProducts((prev) =>
        prev.map((p) => {
          const item = existing.items.find((i) => i.productId === p.id);
          if (item) {
            return { ...p, stockQty: p.stockQty + item.quantity };
          }
          return p;
        })
      );
    }

    setSales((prev) => prev.filter((s) => s.id !== invoiceId));
    if (!existing.isDraft && existing.accountId && existing.paidAmount > 0) {
      setAccounts((prev) => applySalePaymentToAccounts(prev, existing, undefined));
    }
    showToast(`Invoice ${invoiceId} deleted.`);
  };

  const payInvoiceDue = (
    invoiceId: string,
    amountPaid: number,
    paymentMode: Exclude<PaymentMode, 'installment'> = 'cash',
    accountId?: string
  ) => {
    if (amountPaid <= 0) return;

    const invoice = sales.find((s) => s.id === invoiceId);
    if (!invoice) {
      showToast('Invoice not found.');
      return;
    }

    // Route the due collection into this business's own account (or its shared/combined one)
    const dueAccount = resolvePaymentAccount(accounts, paymentMode, invoice.business, accountId);
    if (!dueAccount) {
      showToast(`Add an active ${paymentMode.replace('_', ' ')} account for this business before collecting.`);
      return;
    }

    let targetInv: SaleInvoice | undefined;

    setSales((prevSales) =>
      prevSales.map((inv) => {
        if (inv.id !== invoiceId) return inv;
        targetInv = inv;
        const newPaid = inv.paidAmount + amountPaid;
        const newDue = Math.max(0, inv.grandTotal - newPaid);
        const newStatus = newDue === 0 ? 'paid' : 'partial';

        return {
          ...inv,
          paidAmount: newPaid,
          dueAmount: newDue,
          paymentStatus: newStatus,
          paymentMode: paymentMode
        };
      })
    );

    if (targetInv) {
      // Update customer due
      setCustomers((cPrev) =>
        cPrev.map((c) =>
          c.id === targetInv!.customerId
            ? { ...c, currentDue: Math.max(0, c.currentDue - amountPaid) }
            : c
        )
      );

      // Bank the collected due into the resolved account
      setAccounts((prev) =>
        prev.map((a) =>
          a.id === dueAccount.id ? { ...a, currentBalance: a.currentBalance + amountPaid } : a
        )
      );

      // Send SMS notice
      const bName = targetInv.business === 'amanot_electronics' ? 'Amanot Electronics' : 'Amanot Enterprise';
      const remainingDue = Math.max(0, targetInv.dueAmount - amountPaid);
      sendSMS(
        targetInv.customerPhone,
        targetInv.customerName,
        `Due Payment Received! BDT ${amountPaid.toLocaleString()} paid for Inv #${targetInv.id}. Remaining Due: BDT ${remainingDue.toLocaleString()}. Thank you - ${bName}.`,
        'due_reminder',
        targetInv.business
      );

      showToast(
        `Due payment of BDT ${amountPaid.toLocaleString()} for Invoice ${invoiceId} banked into ${dueAccount.accountName}.`
      );
    }
  };

  const processInstallmentPayment = (
    planId: string,
    installmentNo: number,
    amount: number,
    customSchedule?: InstallmentPlan['schedule'],
    payment?: { accountId?: string; paymentMode?: InstallmentPlan['schedule'][number]['paymentMode'] }
  ) => {
    const targetPlan = installmentPlans.find((p) => p.id === planId);
    if (!targetPlan) {
      showToast('Installment plan not found.');
      return;
    }

    // Route the collection into this business's own account (or its shared/combined one)
    const collectionMode: PaymentMode = payment?.paymentMode || 'cash';
    const targetAccount = resolvePaymentAccount(
      accounts,
      collectionMode,
      targetPlan.business,
      payment?.accountId
    );

    if (!targetAccount) {
      showToast(`Add an active ${collectionMode.replace('_', ' ')} account for this business before collecting.`);
      return;
    }

    setInstallmentPlans((prev) =>
      prev.map((plan) => {
        if (plan.id !== planId) return plan;

        const baseSchedule = customSchedule || plan.schedule.map((s) => {
          if (s.installmentNo === installmentNo) {
            return {
              ...s,
              status: 'paid' as const,
              paidDate: new Date().toISOString().split('T')[0]
            };
          }
          return s;
        });

        // Stamp where this collection was banked so receipts and reports can trace it
        const updatedSchedule = baseSchedule.map((s) =>
          s.installmentNo === installmentNo
            ? {
                ...s,
                paymentMode: payment?.paymentMode || s.paymentMode,
                accountId: targetAccount.id,
                accountName: targetAccount.accountName
              }
            : s
        );

        const paidCount = updatedSchedule.filter((s) => s.status === 'paid').length;
        const isAllDone = paidCount === plan.totalInstallments;

        // Also update invoice paid/due
        setSales((sPrev) =>
          sPrev.map((inv) => {
            if (inv.id === plan.invoiceId) {
              const newPaid = inv.paidAmount + amount;
              const newDue = Math.max(0, inv.grandTotal - newPaid);
              return {
                ...inv,
                paidAmount: newPaid,
                dueAmount: newDue,
                paymentStatus: newDue === 0 ? 'paid' : 'partial'
              };
            }
            return inv;
          })
        );

        // Update customer due
        setCustomers((cPrev) =>
          cPrev.map((c) =>
            c.id === plan.customerId
              ? { ...c, currentDue: Math.max(0, c.currentDue - amount) }
              : c
          )
        );

        return {
          ...plan,
          paidInstallments: paidCount,
          status: isAllDone ? ('completed' as const) : ('active' as const),
          schedule: updatedSchedule
        };
      })
    );

    // Bank the collected cash into the resolved account
    setAccounts((prev) =>
      prev.map((a) =>
        a.id === targetAccount.id ? { ...a, currentBalance: a.currentBalance + amount } : a
      )
    );

    const bName = targetPlan.business === 'amanot_electronics' ? 'Amanot Electronics' : 'Amanot Enterprise';
    sendSMS(
      targetPlan.customerPhone,
      targetPlan.customerName,
      `Payment received! BDT ${amount.toLocaleString()} for Installment #${installmentNo}. Thank you - ${bName}.`,
      'installment_reminder',
      targetPlan.business
    );

    showToast(
      `Payment of BDT ${amount.toLocaleString()} for Installment #${installmentNo} banked into ${targetAccount.accountName}.`
    );
  };

  const updateInstallmentPlan = (planId: string, updatedFields: Partial<InstallmentPlan>) => {
    setInstallmentPlans((prev) =>
      prev.map((plan) => (plan.id === planId ? { ...plan, ...updatedFields } : plan))
    );
    showToast('Installment plan updated successfully.');
  };

  const addQuotation = (quoteData: {
    business: BusinessType;
    customerName: string;
    customerPhone: string;
    customerAddress: string;
    source: 'pos_walkin' | 'website_inquiry';
    items: Array<{
      productId: string;
      quantity: number;
      unitPrice: number;
    }>;
    notes?: string;
  }): Quotation => {
    let total = 0;
    const snapItems = quoteData.items.map((item) => {
      const prod = products.find((p) => p.id === item.productId);
      const line = item.quantity * item.unitPrice;
      total += line;
      return {
        productId: item.productId,
        productName: prod ? prod.name : 'Requested Product',
        brand: prod ? prod.brand : 'Generic',
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        total: line
      };
    });

    const vDate = new Date();
    vDate.setDate(vDate.getDate() + 15);

    const newQuote: Quotation = {
      // Website visitors can't see existing quotes, so their leads get an id
      // that can't clash with anyone else's; staff quotes stay sequential.
      id: authRef.current ? nextDocNumber('QTE', quotations.map((q) => q.id)) : `WEB-${new Date().getFullYear()}-${uniqueId('q').slice(2).toUpperCase()}`,
      business: quoteData.business,
      customerName: quoteData.customerName,
      customerPhone: quoteData.customerPhone,
      customerAddress: quoteData.customerAddress || 'Website Inquirer',
      source: quoteData.source,
      items: snapItems,
      totalAmount: total,
      validUntil: vDate.toISOString().split('T')[0],
      status: 'sent',
      createdAt: new Date().toISOString().split('T')[0],
      notes: quoteData.notes
    };

    setQuotations((prev) => [newQuote, ...prev]);

    // Public storefront visitors (not logged in) still persist the lead.
    if (!authRef.current) {
      submitPublicQuote(newQuote);
    }

    // Save customer if new
    addCustomer({
      name: quoteData.customerName,
      phone: quoteData.customerPhone,
      address: quoteData.customerAddress || 'Website Inquirer',
      customerType: 'regular'
    });

    showToast(`Quotation #${newQuote.id} created for ${newQuote.customerName}`);
    return newQuote;
  };

  const updateQuotation = (id: string, updatedFields: Partial<Quotation>) => {
    setQuotations((prev) =>
      prev.map((q) => {
        if (q.id !== id) return q;
        const updated = { ...q, ...updatedFields };
        // Recalculate total if items were updated
        if (updatedFields.items) {
          updated.totalAmount = updatedFields.items.reduce((acc, item) => acc + item.total, 0) - (updated.discountTotal || 0);
        }
        return updated;
      })
    );
    showToast(`Quotation #${id} updated successfully.`);
  };

  const deleteQuotation = (id: string) => {
    setQuotations((prev) => prev.filter((q) => q.id !== id));
    showToast(`Quotation #${id} deleted.`);
  };

  const convertQuoteToSale = (quoteId: string) => {
    const q = quotations.find((quote) => quote.id === quoteId);
    if (!q) return;

    addSale({
      business: q.business,
      customerId: '',
      customerName: q.customerName,
      customerPhone: q.customerPhone,
      customerAddress: q.customerAddress,
      items: q.items.map((i) => ({
        productId: i.productId,
        quantity: i.quantity,
        priceType: 'retail',
        unitPrice: i.unitPrice,
        discount: 0
      })),
      discountTotal: 0,
      taxAmount: 0,
      paidAmount: q.totalAmount,
      paymentMode: 'cash',
      isInstallment: false,
      notes: `Converted from Quotation #${q.id}`
    });

    setQuotations((prev) =>
      prev.map((quote) => (quote.id === quoteId ? { ...quote, status: 'converted' } : quote))
    );

    showToast(`Quotation #${q.id} converted into official Sale Invoice!`);
  };

  const addSupplier = (supData: Omit<Supplier, 'id' | 'balance'>) => {
    const newSup: Supplier = {
      ...supData,
      id: uniqueId('supp'),
      balance: 0
    };
    setSuppliers((prev) => [...prev, newSup]);
    showToast(`Supplier ${newSup.companyName} added`);
  };

  const addSupplierRequisition = (
    reqData: Omit<SupplierRequisition, 'id' | 'createdAt' | 'createdByStaffName'>
  ): SupplierRequisition => {
    const supp = suppliers.find((s) => s.id === reqData.supplierId);
    const newReq: SupplierRequisition = {
      ...reqData,
      id: nextDocNumber('REQ', supplierRequisitions.map((r) => r.id)),
      supplierName: supp ? supp.companyName : reqData.supplierName || 'General Supplier',
      createdByStaffName: currentUser.name,
      createdAt: new Date().toISOString().split('T')[0]
    };

    setSupplierRequisitions((prev) => [newReq, ...prev]);
    showToast(`Supplier Requisition #${newReq.id} created successfully.`);
    return newReq;
  };

  const updateSupplierRequisition = (id: string, updatedFields: Partial<SupplierRequisition>) => {
    setSupplierRequisitions((prev) =>
      prev.map((req) => {
        if (req.id !== id) return req;
        const updated = { ...req, ...updatedFields };
        if (updatedFields.items) {
          updated.totalEstimatedCost = updatedFields.items.reduce(
            (acc, item) => acc + (item.totalCost || item.quantity * item.costPrice),
            0
          );
        }
        return updated;
      })
    );
    showToast(`Requisition #${id} updated successfully.`);
  };

  const deleteSupplierRequisition = (id: string) => {
    setSupplierRequisitions((prev) => prev.filter((r) => r.id !== id));
    showToast(`Requisition #${id} deleted.`);
  };

  const addPurchaseOrder = (poData: {
    business: BusinessType;
    supplierId: string;
    items: Array<{
      productId: string;
      quantity: number;
      costPrice: number;
    }>;
    paidAmount: number;
    notes?: string;
  }) => {
    const supp = suppliers.find((s) => s.id === poData.supplierId);
    let totalCost = 0;

    const snapItems = poData.items.map((i) => {
      const prod = products.find((p) => p.id === i.productId);
      const lineCost = i.quantity * i.costPrice;
      totalCost += lineCost;

      // Increase inventory stock
      if (prod) {
        setProducts((prev) =>
          prev.map((p) => (p.id === i.productId ? { ...p, stockQty: p.stockQty + i.quantity } : p))
        );
      }

      return {
        productId: i.productId,
        productName: prod ? prod.name : 'Restock Product',
        brand: prod ? prod.brand : 'Generic',
        category: prod ? prod.category : 'General',
        unit: prod ? prod.unit : 'Pcs',
        quantity: i.quantity,
        costPrice: i.costPrice,
        retailPrice: prod ? prod.retailPrice : 0,
        wholesalePrice: prod ? prod.wholesalePrice : 0,
        totalCost: lineCost
      };
    });

    const due = Math.max(0, totalCost - poData.paidAmount);

    const newPO: PurchaseOrder = {
      id: nextDocNumber('PO', purchaseOrders.map((p) => p.id)),
      business: poData.business,
      supplierId: poData.supplierId,
      supplierName: supp ? supp.companyName : 'Supplier',
      items: snapItems,
      totalCost,
      paidAmount: poData.paidAmount,
      paymentStatus: due === 0 ? 'paid' : poData.paidAmount > 0 ? 'partial' : 'due',
      createdAt: new Date().toISOString().split('T')[0],
      notes: poData.notes
    };

    setPurchaseOrders((prev) => [newPO, ...prev]);

    // Update supplier balance
    if (supp) {
      setSuppliers((prev) =>
        prev.map((s) => (s.id === supp.id ? { ...s, balance: s.balance + due } : s))
      );
    }

    showToast(`Purchase order ${newPO.id} recorded. Stock restocked successfully.`);
  };

  const processBulkProductEntry = (data: {
    business: BusinessType;
    supplierId: string;
    items: Array<RequisitionItem>;
    paidAmount: number;
    notes?: string;
    requisitionId?: string;
    accountId?: string;
    paymentMethod?: 'cash' | 'bank' | 'mfs' | 'cheque';
    orderNo: string;
    challan?: PurchaseAttachment;
    /**
     * The units are already in stock (they came in through a stock adjustment).
     * Record the delivery, supplier balance and payment without adding stock or
     * changing product prices, and mark these adjustments as replaced by it.
     */
    fromAdjustmentIds?: string[];
    /** Date the stock actually arrived (YYYY-MM-DD); defaults to today. */
    receivedOn?: string;
  }): PurchaseOrder => {
    const supp = suppliers.find((s) => s.id === data.supplierId);
    // Reuse the spelling of an earlier delivery under the same order (case-insensitive).
    const typedOrderNo = data.orderNo.trim();
    const orderNo =
      purchaseOrders.find((po) => po.orderNo && po.orderNo.trim().toLowerCase() === typedOrderNo.toLowerCase())?.orderNo?.trim() ||
      typedOrderNo;
    let grandTotalCost = 0;
    const poItems: PurchaseOrder['items'] = [];

    data.items.forEach((item) => {
      const lineCost = item.quantity * item.costPrice;
      grandTotalCost += lineCost;

      let targetProdId = item.productId;

      if (data.fromAdjustmentIds?.length) {
        // Stock already counted through the adjustment: only fill in a missing supplier
        setProducts((pPrev) =>
          pPrev.map((p) =>
            p.id === item.productId && !p.supplierId
              ? { ...p, supplierId: data.supplierId, supplierName: supp ? supp.companyName : p.supplierName }
              : p
          )
        );
      } else if (item.productId && !item.isNewProduct) {
        // Existing product: increase stock and update prices if provided
        setProducts((pPrev) =>
          pPrev.map((p) => {
            if (p.id === item.productId) {
              return {
                ...p,
                stockQty: p.stockQty + item.quantity,
                costPrice: item.costPrice > 0 ? item.costPrice : p.costPrice,
                retailPrice: item.retailPrice > 0 ? item.retailPrice : p.retailPrice,
                wholesalePrice: item.wholesalePrice > 0 ? item.wholesalePrice : p.wholesalePrice,
                supplierId: data.supplierId,
                supplierName: supp ? supp.companyName : p.supplierName
              };
            }
            return p;
          })
        );
      } else {
        // New product: create product entry in inventory
        const newProdId = uniqueId('prod');
        targetProdId = newProdId;
        const genSku =
          item.sku ||
          `${item.brand.substring(0, 3).toUpperCase()}-${Math.floor(1000 + Math.random() * 9000)}`;

        const newProduct: Product = {
          id: newProdId,
          sku: genSku,
          name: item.productName,
          business: data.business,
          brand: item.brand || 'Generic',
          category: item.category || 'General',
          costPrice: item.costPrice || 0,
          retailPrice: item.retailPrice || 0,
          wholesalePrice: item.wholesalePrice || 0,
          stockQty: item.quantity || 0,
          minStockAlert: 3,
          unit: item.unit || 'Pcs',
          warranty: item.warranty || '1 Year Warranty',
          supplierId: data.supplierId,
          supplierName: supp ? supp.companyName : 'Supplier',
          isFeaturedOnWebsite: true
        };

        setProducts((pPrev) => [newProduct, ...pPrev]);
      }

      poItems.push({
        productId: targetProdId || 'prod_new',
        productName: item.productName,
        brand: item.brand,
        category: item.category,
        unit: item.unit,
        sku: item.sku,
        quantity: item.quantity,
        costPrice: item.costPrice,
        retailPrice: item.retailPrice,
        wholesalePrice: item.wholesalePrice,
        totalCost: lineCost
      });
    });

    const due = Math.max(0, grandTotalCost - data.paidAmount);
    const newPOId = nextDocNumber('PO', purchaseOrders.map((p) => p.id));

    // Pay from this business's own account, falling back to a shared/combined one
    const acc = resolveBusinessAccount(accounts, data.business, data.accountId);
    const targetAccId = acc?.id || 'cash-default';
    const targetAccName = acc?.accountName || 'Cash Drawer';

    const newPO: PurchaseOrder = {
      id: newPOId,
      business: data.business,
      supplierId: data.supplierId,
      supplierName: supp ? supp.companyName : 'Supplier',
      items: poItems,
      totalCost: grandTotalCost,
      paidAmount: data.paidAmount,
      paymentStatus: due === 0 ? 'paid' : data.paidAmount > 0 ? 'partial' : 'due',
      createdAt: data.receivedOn || new Date().toISOString().split('T')[0],
      notes:
        data.notes ||
        (data.requisitionId
          ? `Fulfilled from Requisition #${data.requisitionId}`
          : 'Bulk Product Entry from Supplier'),
      requisitionId: data.requisitionId,
      accountId: targetAccId,
      accountName: targetAccName,
      orderNo,
      challan: data.challan,
      receivedBy: currentUser?.name
    };

    setPurchaseOrders((prev) => [newPO, ...prev]);

    if (data.fromAdjustmentIds?.length) {
      const ids = new Set(data.fromAdjustmentIds);
      setStockAdjustments((prev) =>
        prev.map((a) =>
          ids.has(a.id)
            ? { ...a, convertedToPoId: newPOId, notes: [a.notes, `Supplier details added as ${newPOId} by ${currentUser?.name || 'Admin'}`].filter(Boolean).join(' · ') }
            : a
        )
      );
    }

    // Update supplier balance (add the net due owed)
    if (supp) {
      setSuppliers((prev) =>
        prev.map((s) => (s.id === supp.id ? { ...s, balance: s.balance + due } : s))
      );
    }

    // Auto-record Supplier Payment if paidAmount > 0
    if (data.paidAmount > 0) {
      const newPayment: SupplierPayment = {
        id: nextDocNumber('SPAY', supplierPayments.map((p) => p.id)),
        supplierId: data.supplierId,
        supplierName: supp ? supp.companyName : 'Supplier',
        business: data.business,
        purchaseOrderId: newPOId,
        orderNo,
        allocations: [{ purchaseOrderId: newPOId, amount: data.paidAmount }],
        amount: data.paidAmount,
        paymentDate: new Date().toISOString().split('T')[0],
        paymentMethod: data.paymentMethod || 'cash',
        accountId: targetAccId,
        accountName: targetAccName,
        voucherNo: `VCH-PO-${newPOId}`,
        notes: data.notes || `Bulk product stock entry payment for PO #${newPOId}`,
        recordedBy: currentUser?.name || 'Admin',
        createdAt: new Date().toISOString().split('T')[0]
      };

      setSupplierPayments((prev) => [newPayment, ...prev]);

      // Deduct paid amount from selected account
      setAccounts((prev) =>
        prev.map((a) => (a.id === targetAccId ? { ...a, currentBalance: a.currentBalance - data.paidAmount } : a))
      );
    }

    // Mark requisition as fulfilled if converting
    if (data.requisitionId) {
      setSupplierRequisitions((prev) =>
        prev.map((r) =>
          r.id === data.requisitionId ? { ...r, status: 'fulfilled', fulfilledPOId: newPOId } : r
        )
      );
    }

    showToast(
      data.fromAdjustmentIds?.length
        ? `Supplier details added to order ${orderNo}. Stock was already counted, so it did not change.`
        : `Stock received against order ${orderNo}: ${data.items.reduce((t, i) => t + i.quantity, 0)} unit(s) added.`
    );
    return newPO;
  };

  const startFresh = () => {
    setProducts((prev) => prev.map((p) => ({ ...p, stockQty: 0 })));
    setCustomers([]);
    setSales([]);
    setInstallmentPlans([]);
    setQuotations([]);
    setSupplierRequisitions([]);
    setPurchaseOrders([]);
    setExpenses([]);
    setSmsLogs([]);
    setStockAdjustments([]);
    setDamageLogs([]);
    setSupplierReturns([]);
    setCustomerReturns([]);
    setAccountTransfers([]);
    setSupplierPayments([]);
    setLedgerEntries([]);
    setSuppliers((prev) => prev.map((s) => ({ ...s, balance: 0 })));
    setAccounts((prev) => prev.map((a) => ({ ...a, openingBalance: 0, currentBalance: 0 })));
    setActiveReceiptInvoice(null);
    showToast('Fresh start done. Products kept with stock at 0; all records cleared.');
  };

  const updatePurchaseOrder = (id: string, updatedFields: Partial<PurchaseOrder>) => {
    setPurchaseOrders((prev) =>
      prev.map((po) => {
        if (po.id !== id) return po;
        const updated = { ...po, ...updatedFields };
        if (updatedFields.items) {
          updated.totalCost = updatedFields.items.reduce(
            (acc, i) => acc + (i.totalCost || i.quantity * i.costPrice),
            0
          );
        }
        return updated;
      })
    );
    showToast(`Purchase Order #${id} updated.`);
  };

  const deletePurchaseOrder = (id: string) => {
    setPurchaseOrders((prev) => prev.filter((p) => p.id !== id));
    // Adjustments that had supplier details added as this entry count on their own again
    setStockAdjustments((prev) =>
      prev.some((a) => a.convertedToPoId === id) ? prev.map((a) => (a.convertedToPoId === id ? { ...a, convertedToPoId: undefined } : a)) : prev
    );
    showToast(`Purchase Order #${id} deleted.`);
  };

  const addExpense = (expData: Omit<Expense, 'id' | 'recordedBy'>) => {
    const newExp: Expense = {
      ...expData,
      id: uniqueId('exp'),
      recordedBy: currentUser.name
    };

    if (expData.accountId) {
      setAccounts((prevAccs) =>
        prevAccs.map((a) =>
          a.id === expData.accountId
            ? { ...a, currentBalance: a.currentBalance - expData.amount }
            : a
        )
      );
    }

    setExpenses((prev) => [newExp, ...prev]);
    showToast(
      `Expense of BDT ${newExp.amount.toLocaleString()} logged under ${
        newExp.business === 'amanot_electronics' ? 'Amanot Electronics' : 'Amanot Enterprise'
      }`
    );
  };

  const updateExpense = (id: string, updatedFields: Partial<Expense>) => {
    const existing = expenses.find((e) => e.id === id);
    if (existing && updatedFields.amount !== undefined && existing.accountId) {
      const diff = updatedFields.amount - existing.amount;
      if (diff !== 0) {
        setAccounts((prevAccs) =>
          prevAccs.map((a) =>
            a.id === existing.accountId
              ? { ...a, currentBalance: a.currentBalance - diff }
              : a
          )
        );
      }
    }
    setExpenses((prev) =>
      prev.map((e) => (e.id === id ? { ...e, ...updatedFields } : e))
    );
    showToast('Expense entry updated.');
  };

  const deleteExpense = (id: string) => {
    const existing = expenses.find((e) => e.id === id);
    if (existing && existing.accountId) {
      setAccounts((prevAccs) =>
        prevAccs.map((a) =>
          a.id === existing.accountId
            ? { ...a, currentBalance: a.currentBalance + existing.amount }
            : a
        )
      );
    }
    setExpenses((prev) => prev.filter((e) => e.id !== id));
    showToast('Expense entry deleted.');
  };

  // Financial Accounts Management
  const addAccount = (
    accData: Omit<Account, 'id' | 'createdAt' | 'currentBalance'> & { openingBalance?: number }
  ) => {
    const openBal = accData.openingBalance || 0;
    const newAccount: Account = {
      ...accData,
      id: uniqueId('acc'),
      openingBalance: openBal,
      currentBalance: openBal,
      createdAt: new Date().toISOString().split('T')[0]
    };

    setAccounts((prev) => [newAccount, ...prev]);
    showToast(`Account "${newAccount.accountName}" added successfully.`);
  };

  const updateAccount = (id: string, updatedFields: Partial<Account>) => {
    setAccounts((prev) => prev.map((a) => (a.id === id ? { ...a, ...updatedFields } : a)));
    showToast('Account updated successfully.');
  };

  const deleteAccount = (id: string) => {
    setAccounts((prev) => prev.filter((a) => a.id !== id));
    showToast('Account deleted.');
  };

  // Internal Transfer Handlers (Atomic Double-Entry Balances)
  const addAccountTransfer = (trData: Omit<AccountTransfer, 'id' | 'createdAt' | 'createdBy'>) => {
    const fromAcc = accounts.find((a) => a.id === trData.fromAccountId);
    const toAcc = accounts.find((a) => a.id === trData.toAccountId);
    if (!fromAcc || !toAcc) {
      showToast('Invalid accounts selected for transfer.');
      return;
    }
    const fee = trData.transferFee || 0;
    const totalDeduct = trData.amount + fee;

    const newTransfer: AccountTransfer = {
      ...trData,
      id: uniqueId('tr'),
      fromAccountName: fromAcc.accountName,
      toAccountName: toAcc.accountName,
      createdBy: currentUser.name,
      createdAt: new Date().toISOString().replace('T', ' ').substring(0, 16)
    };

    setAccounts((prev) =>
      prev.map((a) => {
        if (a.id === trData.fromAccountId) {
          return { ...a, currentBalance: a.currentBalance - totalDeduct };
        }
        if (a.id === trData.toAccountId) {
          return { ...a, currentBalance: a.currentBalance + trData.amount };
        }
        return a;
      })
    );

    setAccountTransfers((prev) => [newTransfer, ...prev]);
    showToast(
      `Transferred ৳${trData.amount.toLocaleString()} from ${fromAcc.accountName} to ${toAcc.accountName}.`
    );
  };

  const updateAccountTransfer = (id: string, updatedFields: Partial<AccountTransfer>) => {
    const existingTr = accountTransfers.find((t) => t.id === id);
    if (!existingTr) return;

    const oldTotalDeduct = existingTr.amount + (existingTr.transferFee || 0);
    const oldAmount = existingTr.amount;

    const mergedTr = { ...existingTr, ...updatedFields };
    const newTotalDeduct = mergedTr.amount + (mergedTr.transferFee || 0);
    const newAmount = mergedTr.amount;

    setAccounts((prev) =>
      prev.map((a) => {
        let bal = a.currentBalance;
        if (a.id === existingTr.fromAccountId) bal += oldTotalDeduct;
        if (a.id === existingTr.toAccountId) bal -= oldAmount;
        if (a.id === mergedTr.fromAccountId) bal -= newTotalDeduct;
        if (a.id === mergedTr.toAccountId) bal += newAmount;
        return { ...a, currentBalance: bal };
      })
    );

    setAccountTransfers((prev) => prev.map((t) => (t.id === id ? mergedTr : t)));
    showToast('Transfer record updated and account balances reconciled.');
  };

  const deleteAccountTransfer = (id: string) => {
    const existingTr = accountTransfers.find((t) => t.id === id);
    if (!existingTr) return;

    const oldTotalDeduct = existingTr.amount + (existingTr.transferFee || 0);
    const oldAmount = existingTr.amount;

    setAccounts((prev) =>
      prev.map((a) => {
        let bal = a.currentBalance;
        if (a.id === existingTr.fromAccountId) bal += oldTotalDeduct;
        if (a.id === existingTr.toAccountId) bal -= oldAmount;
        return { ...a, currentBalance: bal };
      })
    );

    setAccountTransfers((prev) => prev.filter((t) => t.id !== id));
    showToast('Transfer record deleted and balances restored.');
  };

  // Supplier Payment Handlers
  const addSupplierPayment = (payData: Omit<SupplierPayment, 'id' | 'createdAt' | 'recordedBy'>) => {
    const supp = suppliers.find((s) => s.id === payData.supplierId);
    const acc = accounts.find((a) => a.id === payData.accountId);
    if (!supp || !acc) {
      showToast('Invalid supplier or account selected.');
      return;
    }

    const newPayment: SupplierPayment = {
      ...payData,
      id: nextDocNumber('SPAY', supplierPayments.map((p) => p.id)),
      supplierName: supp.companyName || supp.name,
      accountName: acc.accountName,
      recordedBy: currentUser.name,
      createdAt: new Date().toISOString().replace('T', ' ').substring(0, 16)
    };

    setAccounts((prev) =>
      prev.map((a) => (a.id === payData.accountId ? { ...a, currentBalance: a.currentBalance - payData.amount } : a))
    );

    setSuppliers((prev) =>
      prev.map((s) => (s.id === payData.supplierId ? { ...s, balance: Math.max(0, s.balance - payData.amount) } : s))
    );

    // Settle the order: one delivery, or every delivery under an order no. (oldest first).
    const allocations = payData.purchaseOrderId
      ? [{ purchaseOrderId: payData.purchaseOrderId, amount: payData.amount }]
      : payData.orderNo
      ? allocateToOrder(purchaseOrders, payData.supplierId, payData.orderNo, payData.amount)
      : [];
    if (!newPayment.orderNo && payData.purchaseOrderId) {
      newPayment.orderNo = purchaseOrders.find((po) => po.id === payData.purchaseOrderId)?.orderNo;
    }
    newPayment.allocations = allocations;
    if (allocations.length) setPurchaseOrders((prev) => applyAllocations(prev, allocations, 1));

    setSupplierPayments((prev) => [newPayment, ...prev]);
    showToast(`Recorded payment of ৳${payData.amount.toLocaleString()} to ${supp.companyName || supp.name}.`);
  };

  const updateSupplierPayment = (id: string, updatedFields: Partial<SupplierPayment>) => {
    const existing = supplierPayments.find((p) => p.id === id);
    if (!existing) return;

    const merged = { ...existing, ...updatedFields };
    const diffAmount = merged.amount - existing.amount;

    if (diffAmount !== 0) {
      setAccounts((prev) =>
        prev.map((a) => (a.id === merged.accountId ? { ...a, currentBalance: a.currentBalance - diffAmount } : a))
      );
      setSuppliers((prev) =>
        prev.map((s) => (s.id === merged.supplierId ? { ...s, balance: Math.max(0, s.balance - diffAmount) } : s))
      );
    }

    // Re-split across the order when the amount or the order changes.
    const oldAlloc = existing.allocations || (existing.purchaseOrderId ? [{ purchaseOrderId: existing.purchaseOrderId, amount: existing.amount }] : []);
    if (diffAmount !== 0 || (merged.orderNo || '') !== (existing.orderNo || '') || merged.supplierId !== existing.supplierId) {
      const reversed = applyAllocations(purchaseOrders, oldAlloc, -1);
      const newAlloc = merged.purchaseOrderId && !updatedFields.orderNo
        ? [{ purchaseOrderId: merged.purchaseOrderId, amount: merged.amount }]
        : merged.orderNo
        ? allocateToOrder(reversed, merged.supplierId, merged.orderNo, merged.amount)
        : [];
      if (updatedFields.orderNo !== undefined) merged.purchaseOrderId = undefined;
      merged.allocations = newAlloc;
      setPurchaseOrders(applyAllocations(reversed, newAlloc, 1));
    }

    setSupplierPayments((prev) => prev.map((p) => (p.id === id ? merged : p)));
    showToast('Supplier payment record updated.');
  };

  const deleteSupplierPayment = (id: string) => {
    const existing = supplierPayments.find((p) => p.id === id);
    if (!existing) return;

    setAccounts((prev) =>
      prev.map((a) => (a.id === existing.accountId ? { ...a, currentBalance: a.currentBalance + existing.amount } : a))
    );
    setSuppliers((prev) =>
      prev.map((s) => (s.id === existing.supplierId ? { ...s, balance: s.balance + existing.amount } : s))
    );
    const oldAlloc = existing.allocations || (existing.purchaseOrderId ? [{ purchaseOrderId: existing.purchaseOrderId, amount: existing.amount }] : []);
    if (oldAlloc.length) setPurchaseOrders((prev) => applyAllocations(prev, oldAlloc, -1));

    setSupplierPayments((prev) => prev.filter((p) => p.id !== id));
    showToast('Supplier payment record deleted and balances restored.');
  };

  // ===========================================================================
  // Wholesale customer AR ledger
  // ===========================================================================
  const addLedgerEntry = (entry: Omit<LedgerEntry, 'id' | 'createdAt' | 'createdBy'>) => {
    const newEntry: LedgerEntry = {
      ...entry,
      id: uniqueId('led'),
      createdBy: currentUser.name,
      createdAt: new Date().toISOString()
    };
    setLedgerEntries((prev) => [newEntry, ...prev]);
  };

  const deleteLedgerEntry = (id: string) => {
    const existing = ledgerEntries.find((e) => e.id === id);
    if (!existing) return;
    // Reverse the balance impact on the customer + account (payments only touch accounts)
    const balanceDelta = existing.debit - existing.credit; // amount it added to customer due
    setCustomers((prev) =>
      prev.map((c) =>
        c.id === existing.customerId ? { ...c, currentDue: Math.max(0, c.currentDue - balanceDelta) } : c
      )
    );
    if (existing.type === 'payment' && existing.accountId && existing.credit > 0) {
      setAccounts((prev) =>
        prev.map((a) => (a.id === existing.accountId ? { ...a, currentBalance: a.currentBalance - existing.credit } : a))
      );
    }
    setLedgerEntries((prev) => prev.filter((e) => e.id !== id));
    showToast('Ledger entry removed and balances adjusted.');
  };

  // Standalone payment against a customer's outstanding balance (no sales invoice).
  const recordCustomerPayment = (payload: {
    customerId: string;
    amount: number;
    date: string;
    paymentMode: PaymentMode;
    accountId?: string;
    referenceNo?: string;
    notes?: string;
    business?: BusinessType;
  }) => {
    if (payload.amount <= 0) return;
    const cust = customers.find((c) => c.id === payload.customerId);
    if (!cust) {
      showToast('Customer not found for payment.');
      return;
    }
    const business = payload.business || 'amanot_electronics';
    const acc = payload.accountId ? accounts.find((a) => a.id === payload.accountId) : undefined;
    const ref = payload.referenceNo || `RCPT-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;

    const entry: LedgerEntry = {
      id: uniqueId('led_pay'),
      customerId: cust.id,
      customerName: cust.name,
      business,
      date: payload.date,
      type: 'payment',
      referenceNo: ref,
      description: payload.notes || 'Payment received against outstanding balance',
      debit: 0,
      credit: payload.amount,
      paymentMode: payload.paymentMode,
      accountId: acc?.id,
      accountName: acc?.accountName,
      createdBy: currentUser.name,
      createdAt: new Date().toISOString()
    };
    setLedgerEntries((prev) => [entry, ...prev]);

    // Reduce customer due and credit the receiving account
    setCustomers((prev) =>
      prev.map((c) => (c.id === cust.id ? { ...c, currentDue: Math.max(0, c.currentDue - payload.amount) } : c))
    );
    if (acc) {
      setAccounts((prev) =>
        prev.map((a) => (a.id === acc.id ? { ...a, currentBalance: a.currentBalance + payload.amount } : a))
      );
    }
    showToast(`Payment of ৳${payload.amount.toLocaleString()} recorded for ${cust.name} (Ref ${ref}).`);
  };

  return (
    <AppContext.Provider
      value={{
        currentMode,
        setCurrentMode,
        activeTab,
        setActiveTab,
        currentUser,
        setCurrentUser,
        staffUsers,
        isAuthenticated,
        authReady,
        login,
        logout,
        updateStaffUsers,
        activeBusiness,
        setActiveBusiness,
        editingSaleInvoice,
        setEditingSaleInvoice,
        posPrefill,
        setPosPrefill,
        loadSaleIntoPOS,
        settings,
        updateSettings,
        auditConfig,
        updateAuditConfig,
        brands,
        addBrand,
        categories,
        addCategory,
        expenseCategories,
        addExpenseCategory,
        deleteExpenseCategory,
        crmGroups,
        addCrmGroup,
        crmLeadSources,
        addCrmLeadSource,
        stockAdjustments,
        addStockAdjustment,
        updateStockAdjustment,
        updatePurchaseLine,
        damageLogs,
        addDamageLog,
        supplierReturns,
        addSupplierReturn,
        customerReturns,
        addCustomerReturn,
        products,
        addProduct,
        updateProduct,
        deleteProduct,
        bulkUpdateProducts,
        bulkDeleteProducts,
        customers,
        addCustomer,
        updateCustomer,
        deleteCustomer,
        importCustomersFromExcel,
        sales,
        addSale,
        updateSale,
        deleteSale,
        payInvoiceDue,
        installmentPlans,
        processInstallmentPayment,
        updateInstallmentPlan,
        quotations,
        addQuotation,
        updateQuotation,
        deleteQuotation,
        convertQuoteToSale,
        suppliers,
        addSupplier,
        supplierRequisitions,
        addSupplierRequisition,
        updateSupplierRequisition,
        deleteSupplierRequisition,
        purchaseOrders,
        addPurchaseOrder,
        processBulkProductEntry,
        startFresh,
        updatePurchaseOrder,
        deletePurchaseOrder,
        expenses,
        addExpense,
        updateExpense,
        deleteExpense,
        accounts,
        addAccount,
        updateAccount,
        deleteAccount,
        accountTransfers,
        addAccountTransfer,
        updateAccountTransfer,
        deleteAccountTransfer,
        supplierPayments,
        addSupplierPayment,
        updateSupplierPayment,
        deleteSupplierPayment,
        ledgerEntries,
        addLedgerEntry,
        deleteLedgerEntry,
        recordCustomerPayment,
        smsLogs,
        sendSMS,
        activeReceiptInvoice,
        setActiveReceiptInvoice,
        websiteQuoteModalProduct,
        setWebsiteQuoteModalProduct,
        toastMessage,
        showToast
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
};
