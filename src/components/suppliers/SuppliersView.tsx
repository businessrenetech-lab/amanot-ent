import React, { useState, useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import { BusinessType, SupplierRequisition, PurchaseOrder, SupplierPayment } from '../../types';
import { exportSupplierRequisitionPDF, exportSupplierPaymentVoucherPDF } from '../../utils/supplierPdfExport';
import {
  Truck,
  Plus,
  Search,
  Building2,
  Phone,
  Mail,
  MapPin,
  PackagePlus,
  X,
  FileText,
  Edit2,
  Trash2,
  CheckCircle2,
  XCircle,
  Clock,
  ArrowRightLeft,
  DollarSign,
  Landmark,
  Package,
  Calendar,
  Filter,
  FileCheck,
  CreditCard,
  Check,
  AlertCircle,
  Printer,
  Upload
} from 'lucide-react';
import { SupplierRequisitionModal } from './SupplierRequisitionModal';
import { BulkProductEntryModal } from './BulkProductEntryModal';
import { StockOrdersPanel, groupByOrder } from './StockOrdersPanel';

export const SuppliersView: React.FC = () => {
  const {
    suppliers,
    addSupplier,
    products,
    supplierRequisitions,
    deleteSupplierRequisition,
    purchaseOrders,
    deletePurchaseOrder,
    updatePurchaseOrder,
    supplierPayments,
    stockAdjustments,
    addSupplierPayment,
    updateSupplierPayment,
    deleteSupplierPayment,
    accounts,
    activeBusiness,
    currentUser,
    settings,
    setActiveTab
  } = useApp();

  const [activeSubTab, setActiveSubTab] = useState<'suppliers' | 'requisitions' | 'purchase_orders' | 'supplier_payments'>('suppliers');
  const [supplierSearch, setSupplierSearch] = useState('');
  const [orderSupplierFilter, setOrderSupplierFilter] = useState('all');

  // Modals state
  const [isAddSupplierModal, setIsAddSupplierModal] = useState(false);
  const [isRequisitionModalOpen, setIsRequisitionModalOpen] = useState(false);
  const [editingRequisition, setEditingRequisition] = useState<SupplierRequisition | null>(null);

  const [isBulkEntryModalOpen, setIsBulkEntryModalOpen] = useState(false);
  const [prefillReqForBulk, setPrefillReqForBulk] = useState<SupplierRequisition | null>(null);

  // Pay Purchase Order Due Modal State
  const [selectedPODue, setSelectedPODue] = useState<PurchaseOrder | null>(null);
  const [poPayAmount, setPoPayAmount] = useState<number>(0);
  const [poPayDate, setPoPayDate] = useState<string>(() => new Date().toISOString().split('T')[0]);
  const [poPayAccountId, setPoPayAccountId] = useState<string>(accounts[0]?.id || '');
  const [poPayPaymentMethod, setPoPayPaymentMethod] = useState<'cash' | 'bank' | 'mfs' | 'cheque'>('cash');
  const [poPayChequeNo, setPoPayChequeNo] = useState<string>('');
  const [poPayChequeDate, setPoPayChequeDate] = useState<string>('');
  const [poPayVoucherNo, setPoPayVoucherNo] = useState<string>('');
  const [poPayBankSlip, setPoPayBankSlip] = useState<string>('');
  const [poPayNotes, setPoPayNotes] = useState<string>('');

  // Derive the payment method from the selected account's type
  // (e.g. a DBBL account -> bank, a bKash account -> mfs).
  const methodFromAccount = (accId: string): 'cash' | 'bank' | 'mfs' | 'cheque' => {
    const acc = accounts.find((a) => a.id === accId);
    return acc ? acc.type : 'cash';
  };

  // Standalone Supplier Payment Modal State
  const [isPaySupplierModalOpen, setIsPaySupplierModalOpen] = useState(false);
  const [editingPayment, setEditingPayment] = useState<SupplierPayment | null>(null);
  const [spSupplierId, setSpSupplierId] = useState<string>('');
  const [spBusiness, setSpBusiness] = useState<BusinessType>('amanot_electronics');
  const [spAmount, setSpAmount] = useState<number>(10000);
  const [spPaymentDate, setSpPaymentDate] = useState<string>(() => new Date().toISOString().split('T')[0]);
  const [spPaymentMethod, setSpPaymentMethod] = useState<'cash' | 'bank' | 'mfs' | 'cheque'>('cash');
  const [spAccountId, setSpAccountId] = useState<string>(accounts[0]?.id || '');
  const [spChequeNo, setSpChequeNo] = useState<string>('');
  const [spChequeDate, setSpChequeDate] = useState<string>('');
  const [spChequeStatus, setSpChequeStatus] = useState<'pending' | 'cleared' | 'bounced'>('pending');
  const [spVoucherNo, setSpVoucherNo] = useState<string>('');
  const [spBankSlip, setSpBankSlip] = useState<string>('');
  const [spNotes, setSpNotes] = useState<string>('');
  const [spOrderNo, setSpOrderNo] = useState<string>('');

  // Date Filtering State for Supplier Payments
  const [dateFilterMode, setDateFilterMode] = useState<'all' | 'today' | 'yesterday' | 'month' | 'year' | 'custom'>('all');
  const [selectedMonth, setSelectedMonth] = useState<string>(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });
  const [selectedYear, setSelectedYear] = useState<string>(() => new Date().getFullYear().toString());
  const [fromDate, setFromDate] = useState<string>(() => {
    const d = new Date();
    d.setDate(1);
    return d.toISOString().split('T')[0];
  });
  const [toDate, setToDate] = useState<string>(() => new Date().toISOString().split('T')[0]);

  // Secondary Filters for Supplier Payments
  const [spSupplierFilter, setSpSupplierFilter] = useState<string>('all');
  const [spMethodFilter, setSpMethodFilter] = useState<string>('all');

  // New Supplier Form
  const [name, setName] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [business, setBusiness] = useState<BusinessType>('amanot_electronics');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');

  // Helper date constants
  const todayStr = useMemo(() => new Date().toISOString().split('T')[0], []);
  const yesterdayStr = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    return d.toISOString().split('T')[0];
  }, []);

  const handleCreateSupplier = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name || !companyName) return;

    addSupplier({
      name,
      companyName,
      business,
      phone,
      address,
      brandsSupplied: business === 'amanot_electronics' ? ['Gree', 'Konka', 'Haiko'] : ['Haier']
    });

    setIsAddSupplierModal(false);
    setName('');
    setCompanyName('');
    setPhone('');
    setAddress('');
  };

  const handleOpenCreateRequisition = () => {
    setEditingRequisition(null);
    setIsRequisitionModalOpen(true);
  };

  const handleOpenBulkEntry = (req?: SupplierRequisition) => {
    setPrefillReqForBulk(req || null);
    setIsBulkEntryModalOpen(true);
  };

  // Open PO Pay Due Modal
  const handleOpenPayPODueModal = (po: PurchaseOrder) => {
    const remainingDue = Math.max(0, po.totalCost - po.paidAmount);
    setSelectedPODue(po);
    setPoPayAmount(remainingDue);
    setPoPayDate(new Date().toISOString().split('T')[0]);
    const defaultAccId = accounts[0]?.id || '';
    setPoPayAccountId(defaultAccId);
    setPoPayPaymentMethod(methodFromAccount(defaultAccId));
    setPoPayChequeNo('');
    setPoPayChequeDate('');
    setPoPayVoucherNo(`VCH-PO-${po.id}`);
    setPoPayBankSlip('');
    setPoPayNotes(`Payment for Purchase Order #${po.id}`);
  };

  const handlePayPODueSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPODue || poPayAmount <= 0) return;

    const targetAccId = poPayAccountId || accounts[0]?.id || 'cash-default';
    const acc = accounts.find((a) => a.id === targetAccId);
    const targetAccName = acc ? acc.accountName : (accounts[0]?.accountName || 'Bank / Cash Drawer');

    addSupplierPayment({
      supplierId: selectedPODue.supplierId,
      supplierName: selectedPODue.supplierName,
      business: selectedPODue.business,
      purchaseOrderId: selectedPODue.id,
      amount: poPayAmount,
      paymentDate: poPayDate,
      paymentMethod: poPayPaymentMethod,
      accountId: targetAccId,
      accountName: targetAccName,
      chequeNo: poPayChequeNo || undefined,
      chequeDate: poPayChequeDate || undefined,
      chequeStatus: poPayPaymentMethod === 'cheque' ? 'pending' : undefined,
      voucherNo: poPayVoucherNo || undefined,
      bankSlipUrl: poPayPaymentMethod === 'bank' || poPayPaymentMethod === 'mfs' ? poPayBankSlip || undefined : undefined,
      notes: poPayNotes || undefined,
      recordedBy: currentUser?.name || 'Admin'
    });

    setSelectedPODue(null);
  };

  // Standalone Supplier Payment Openers
  const handleOpenAddSupplierPayment = (supId?: string, orderNo?: string, amount?: number) => {
    setEditingPayment(null);
    const sid = supId || (suppliers[0]?.id || '');
    setSpSupplierId(sid);
    setSpBusiness(suppliers.find((x) => x.id === sid)?.business || 'amanot_electronics');
    setSpOrderNo(orderNo || '');
    setSpAmount(amount ?? 10000);
    setSpPaymentDate(new Date().toISOString().split('T')[0]);
    setSpPaymentMethod('cash');
    setSpAccountId(accounts[0]?.id || '');
    setSpChequeNo('');
    setSpChequeDate('');
    setSpChequeStatus('pending');
    setSpVoucherNo(`VCH-${Math.floor(1000 + Math.random() * 9000)}`);
    setSpBankSlip('');
    setSpNotes(orderNo ? `Payment against order ${orderNo}` : 'Supplier payment for inventory settlement');
    setIsPaySupplierModalOpen(true);
  };

  const handleOpenEditSupplierPayment = (sp: SupplierPayment) => {
    setEditingPayment(sp);
    setSpSupplierId(sp.supplierId);
    setSpBusiness(sp.business);
    setSpAmount(sp.amount);
    setSpPaymentDate(sp.paymentDate);
    setSpPaymentMethod(sp.paymentMethod);
    setSpAccountId(sp.accountId);
    setSpChequeNo(sp.chequeNo || '');
    setSpChequeDate(sp.chequeDate || '');
    setSpChequeStatus(sp.chequeStatus || 'pending');
    setSpVoucherNo(sp.voucherNo || '');
    setSpBankSlip(sp.bankSlipUrl || '');
    setSpNotes(sp.notes || '');
    setSpOrderNo(sp.orderNo || '');
    setIsPaySupplierModalOpen(true);
  };

  const readSlip = (e: React.ChangeEvent<HTMLInputElement>, setter: (v: string) => void) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const result = ev.target?.result as string;
      if (result) setter(result);
    };
    reader.readAsDataURL(file);
  };
  const handleBankSlipUpload = (e: React.ChangeEvent<HTMLInputElement>) => readSlip(e, setSpBankSlip);
  const handlePoPayBankSlipUpload = (e: React.ChangeEvent<HTMLInputElement>) => readSlip(e, setPoPayBankSlip);

  const handleSupplierPaymentSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!spSupplierId || spAmount <= 0) return;

    const supp = suppliers.find((s) => s.id === spSupplierId);
    const acc = accounts.find((a) => a.id === spAccountId);
    const targetAccId = spAccountId || accounts[0]?.id || 'cash-default';
    const targetAccName = acc ? acc.accountName : (accounts[0]?.accountName || 'Cash Account');

    if (editingPayment) {
      updateSupplierPayment(editingPayment.id, {
        supplierId: spSupplierId,
        supplierName: supp ? supp.companyName : editingPayment.supplierName,
        business: spBusiness,
        amount: spAmount,
        paymentDate: spPaymentDate,
        paymentMethod: spPaymentMethod,
        accountId: targetAccId,
        accountName: targetAccName,
        chequeNo: spChequeNo || undefined,
        chequeDate: spChequeDate || undefined,
        chequeStatus: spPaymentMethod === 'cheque' ? spChequeStatus : undefined,
        voucherNo: spVoucherNo || undefined,
        bankSlipUrl: spPaymentMethod === 'bank' || spPaymentMethod === 'mfs' ? spBankSlip || undefined : undefined,
        notes: spNotes || undefined,
        ...((spOrderNo || '') !== (editingPayment.orderNo || '') ? { orderNo: spOrderNo || undefined } : {})
      });
    } else {
      addSupplierPayment({
        supplierId: spSupplierId,
        supplierName: supp ? supp.companyName : 'Supplier',
        business: spBusiness,
        amount: spAmount,
        paymentDate: spPaymentDate,
        paymentMethod: spPaymentMethod,
        accountId: targetAccId,
        accountName: targetAccName,
        chequeNo: spChequeNo || undefined,
        chequeDate: spChequeDate || undefined,
        chequeStatus: spPaymentMethod === 'cheque' ? 'pending' : undefined,
        voucherNo: spVoucherNo || undefined,
        bankSlipUrl: spPaymentMethod === 'bank' || spPaymentMethod === 'mfs' ? spBankSlip || undefined : undefined,
        notes: spNotes || undefined,
        orderNo: spOrderNo || undefined,
        recordedBy: currentUser?.name || 'Admin'
      });
    }

    setIsPaySupplierModalOpen(false);
  };

  const handleToggleChequeStatus = (sp: SupplierPayment, newStatus: 'cleared' | 'bounced') => {
    updateSupplierPayment(sp.id, { chequeStatus: newStatus });
  };

  // Filtered collections
  const filteredRequisitions = useMemo(() => {
    return supplierRequisitions.filter((r) => {
      if (activeBusiness !== 'all' && r.business !== activeBusiness) return false;
      if (currentUser.assignedBusiness !== 'all' && r.business !== currentUser.assignedBusiness) return false;
      return true;
    });
  }, [supplierRequisitions, activeBusiness, currentUser]);

  const filteredPOs = useMemo(() => {
    return purchaseOrders.filter((po) => {
      if (activeBusiness !== 'all' && po.business !== activeBusiness) return false;
      if (currentUser.assignedBusiness !== 'all' && po.business !== currentUser.assignedBusiness) return false;
      return true;
    });
  }, [purchaseOrders, activeBusiness, currentUser]);

  // Every order no. that has a supplier delivery (any business, any supplier)
  const deliveredOrderNos = useMemo(
    () => new Set(purchaseOrders.map((po) => (po.orderNo || '').trim().toLowerCase()).filter(Boolean)),
    [purchaseOrders]
  );

  const filteredSupplierPayments = useMemo(() => {
    return supplierPayments.filter((sp) => {
      if (activeBusiness !== 'all' && sp.business !== activeBusiness) return false;
      if (currentUser.assignedBusiness !== 'all' && sp.business !== currentUser.assignedBusiness) return false;
      if (spSupplierFilter !== 'all' && sp.supplierId !== spSupplierFilter) return false;
      if (spMethodFilter !== 'all' && sp.paymentMethod !== spMethodFilter) return false;

      if (dateFilterMode === 'today' && sp.paymentDate !== todayStr) return false;
      if (dateFilterMode === 'yesterday' && sp.paymentDate !== yesterdayStr) return false;
      if (dateFilterMode === 'month' && !sp.paymentDate.startsWith(selectedMonth)) return false;
      if (dateFilterMode === 'year' && !sp.paymentDate.startsWith(selectedYear)) return false;
      if (dateFilterMode === 'custom') {
        if (fromDate && sp.paymentDate < fromDate) return false;
        if (toDate && sp.paymentDate > toDate) return false;
      }
      return true;
    });
  }, [
    supplierPayments,
    activeBusiness,
    currentUser,
    spSupplierFilter,
    spMethodFilter,
    dateFilterMode,
    todayStr,
    yesterdayStr,
    selectedMonth,
    selectedYear,
    fromDate,
    toDate
  ]);

  // Payment totals metrics
  const paymentMetrics = useMemo(() => {
    let total = 0;
    let cash = 0;
    let bankMfs = 0;
    let pendingChequeVal = 0;
    let pendingChequeCount = 0;

    filteredSupplierPayments.forEach((sp) => {
      total += sp.amount;
      if (sp.paymentMethod === 'cash') cash += sp.amount;
      if (sp.paymentMethod === 'bank' || sp.paymentMethod === 'mfs') bankMfs += sp.amount;
      if (sp.paymentMethod === 'cheque' && sp.chequeStatus === 'pending') {
        pendingChequeVal += sp.amount;
        pendingChequeCount += 1;
      }
    });

    return { total, cash, bankMfs, pendingChequeVal, pendingChequeCount };
  }, [filteredSupplierPayments]);

  const tabs: { id: typeof activeSubTab; label: string; count: number }[] = [
    { id: 'suppliers', label: 'Suppliers', count: suppliers.length },
    { id: 'purchase_orders', label: 'Stock received', count: filteredPOs.length },
    { id: 'requisitions', label: 'Requisitions', count: filteredRequisitions.length },
    { id: 'supplier_payments', label: 'Payments', count: filteredSupplierPayments.length }
  ];
  const monthPrefix = todayStr.slice(0, 7);
  const monthPOs = filteredPOs.filter((po) => po.createdAt.startsWith(monthPrefix));
  const monthUnits = monthPOs.reduce((t, po) => t + po.items.reduce((u, i) => u + i.quantity, 0), 0);
  const monthValue = monthPOs.reduce((t, po) => t + po.totalCost, 0);
  const visibleSuppliers = suppliers.filter(
    (s) =>
      (activeBusiness === 'all' || s.business === activeBusiness) &&
      (currentUser.assignedBusiness === 'all' || s.business === currentUser.assignedBusiness)
  );
  const owedTotal = visibleSuppliers.reduce((t, s) => t + (s.balance || 0), 0);
  const openReqs = filteredRequisitions.filter((r) => r.status !== 'fulfilled' && r.status !== 'rejected').length;
  const supplierQ = supplierSearch.trim().toLowerCase();
  const listedSuppliers = visibleSuppliers.filter(
    (s) =>
      !supplierQ ||
      s.companyName.toLowerCase().includes(supplierQ) ||
      s.name.toLowerCase().includes(supplierQ) ||
      (s.phone || '').includes(supplierQ) ||
      s.brandsSupplied.some((b) => b.toLowerCase().includes(supplierQ))
  );
  const tkf = (n: number) => `৳${Math.round(n).toLocaleString('en-IN')}`;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-end gap-4">
        <div>
          <h1 className="text-[22px] font-semibold text-[#16181D] tracking-tight">Suppliers</h1>
          <p className="text-sm text-[#6B7280] mt-1">Who you buy from, what arrived under each order, and what you still owe.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setIsAddSupplierModal(true)}
            className="flex items-center gap-2 h-10 px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-800"
          >
            <Plus className="w-4 h-4" /> Add supplier
          </button>
          <button
            onClick={() => handleOpenAddSupplierPayment()}
            className="flex items-center gap-2 h-10 px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-800"
          >
            <DollarSign className="w-4 h-4" /> Pay supplier
          </button>
          <button
            onClick={() => handleOpenBulkEntry()}
            className="flex items-center gap-2 h-10 px-4 rounded-lg bg-[#2E3192] hover:bg-[#25277A] text-white text-sm font-semibold"
          >
            <PackagePlus className="w-4 h-4" /> Receive stock
          </button>
        </div>
      </div>

      {/* Summary */}
      <dl className="bg-white border border-slate-200 rounded-2xl grid grid-cols-2 lg:grid-cols-4 divide-slate-200 max-lg:[&>*:nth-child(-n+2)]:border-b lg:divide-x [&>*:nth-child(odd)]:max-lg:border-r">
        <div className="px-5 py-4">
          <dt className="text-xs text-slate-500">Suppliers</dt>
          <dd className="mt-1 text-xl font-semibold text-slate-900 tabular-nums">{visibleSuppliers.length}</dd>
        </div>
        <div className="px-5 py-4">
          <dt className="text-xs text-slate-500">You owe suppliers</dt>
          <dd className={`mt-1 text-xl font-semibold tabular-nums ${owedTotal > 0 ? 'text-rose-700' : 'text-slate-900'}`}>{tkf(owedTotal)}</dd>
        </div>
        <div className="px-5 py-4">
          <dt className="text-xs text-slate-500">Received this month</dt>
          <dd className="mt-1 text-xl font-semibold text-slate-900 tabular-nums">
            {monthUnits} <span className="text-sm font-normal text-slate-500">units · {tkf(monthValue)}</span>
          </dd>
        </div>
        <div className="px-5 py-4">
          <dt className="text-xs text-slate-500">Open requisitions</dt>
          <dd className="mt-1 text-xl font-semibold text-slate-900 tabular-nums">{openReqs}</dd>
        </div>
      </dl>

      {/* Tabs */}
      <div role="tablist" aria-label="Supplier sections" className="flex gap-1 border-b border-slate-200 overflow-x-auto">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={activeSubTab === t.id}
            onClick={() => setActiveSubTab(t.id)}
            className={`-mb-px px-3 py-2.5 text-sm font-semibold border-b-2 whitespace-nowrap transition ${
              activeSubTab === t.id ? 'border-[#2E3192] text-[#2E3192]' : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            {t.label}
            <span className="ml-1.5 text-xs font-medium text-slate-400 tabular-nums">{t.count}</span>
          </button>
        ))}
      </div>

      {/* SUPPLIERS */}
      {activeSubTab === 'suppliers' && (
        <div className="space-y-3">
          <div className="relative max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={supplierSearch}
              onChange={(e) => setSupplierSearch(e.target.value)}
              placeholder="Search name, phone or brand"
              aria-label="Search suppliers"
              className="w-full pl-9 pr-3 py-2.5 border border-slate-300 rounded-xl text-sm bg-white"
            />
          </div>
          {listedSuppliers.length === 0 ? (
            <div className="bg-white border border-dashed border-slate-300 rounded-2xl py-12 text-center">
              <p className="text-sm font-semibold text-slate-800">{supplierQ ? 'No supplier matches that search.' : 'No suppliers yet.'}</p>
              <button
                onClick={() => setIsAddSupplierModal(true)}
                className="mt-3 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#2E3192] hover:bg-[#25277A] text-white text-sm font-semibold"
              >
                <Plus className="w-4 h-4" /> Add supplier
              </button>
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-2xl overflow-x-auto">
              <table className="w-full text-sm min-w-[760px]">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500">
                    <th className="text-left font-medium px-5 py-2.5">Supplier</th>
                    <th className="text-left font-medium px-4 py-2.5">Phone</th>
                    <th className="text-left font-medium px-4 py-2.5">Brands</th>
                    <th className="text-right font-medium px-4 py-2.5">Orders</th>
                    <th className="text-right font-medium px-4 py-2.5">You owe</th>
                    <th className="px-5 py-2.5"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {listedSuppliers.map((sup) => {
                    const supPOs = purchaseOrders.filter((po) => po.supplierId === sup.id);
                    const orderCount = new Set(supPOs.map((po) => po.orderNo?.trim().toLowerCase() || po.id)).size;
                    return (
                      <tr key={sup.id} className="hover:bg-slate-50">
                        <td className="px-5 py-3">
                          <p className="font-semibold text-slate-900">{sup.companyName}</p>
                          <p className="text-xs text-slate-500">
                            {sup.name} · {sup.business === 'amanot_electronics' ? 'Electronics' : 'Enterprise'}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-slate-700 whitespace-nowrap">
                          {sup.phone ? (
                            <a href={`tel:${sup.phone}`} className="hover:text-[#2E3192]">
                              {sup.phone}
                            </a>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="px-4 py-3 text-slate-700">{sup.brandsSupplied.join(', ') || '—'}</td>
                        <td className="px-4 py-3 text-right">
                          <button
                            onClick={() => {
                              setOrderSupplierFilter(sup.id);
                              setActiveSubTab('purchase_orders');
                            }}
                            className="tabular-nums font-semibold text-[#2E3192] hover:underline disabled:text-slate-400 disabled:no-underline"
                            disabled={orderCount === 0}
                          >
                            {orderCount}
                          </button>
                        </td>
                        <td className={`px-4 py-3 text-right tabular-nums font-semibold ${sup.balance > 0 ? 'text-rose-700' : 'text-slate-500'}`}>
                          {tkf(sup.balance)}
                        </td>
                        <td className="px-5 py-3 text-right whitespace-nowrap">
                          <button
                            onClick={() => handleOpenAddSupplierPayment(sup.id)}
                            className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:border-[#2E3192] hover:text-[#2E3192]"
                          >
                            Pay
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-slate-300 bg-slate-50 font-semibold">
                    <td className="px-5 py-3" colSpan={3}>Total · {listedSuppliers.length} supplier{listedSuppliers.length === 1 ? '' : 's'}</td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {new Set(purchaseOrders.filter((po) => listedSuppliers.some((x) => x.id === po.supplierId)).map((po) => po.supplierId + '|' + (po.orderNo?.trim().toLowerCase() || po.id))).size}
                    </td>
                    <td className={`px-4 py-3 text-right tabular-nums ${listedSuppliers.some((x) => x.balance > 0) ? 'text-rose-700' : ''}`}>
                      {tkf(listedSuppliers.reduce((t, x) => t + (x.balance || 0), 0))}
                    </td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      )}

      {/* REQUISITIONS */}
      {activeSubTab === 'requisitions' && (
        <div className="space-y-3">
          <div className="flex justify-between items-center gap-3">
            <p className="text-sm text-slate-500">Orders you've asked suppliers for, before the stock arrives.</p>
            <button
              onClick={handleOpenCreateRequisition}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-800"
            >
              <Plus className="w-4 h-4" /> New requisition
            </button>
          </div>
          <div className="bg-white border border-slate-200 rounded-2xl overflow-x-auto">
            <table className="w-full text-sm min-w-[720px]">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500">
                  <th className="text-left font-medium px-5 py-2.5">Requisition</th>
                  <th className="text-left font-medium px-4 py-2.5">Supplier</th>
                  <th className="text-left font-medium px-4 py-2.5">Date</th>
                  <th className="text-right font-medium px-4 py-2.5">Products</th>
                  <th className="text-right font-medium px-4 py-2.5">Est. cost</th>
                  <th className="text-left font-medium px-4 py-2.5">Status</th>
                  <th className="px-5 py-2.5"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRequisitions.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-5 py-10 text-center text-sm text-slate-500">
                      No requisitions yet.
                    </td>
                  </tr>
                ) : (
                  filteredRequisitions.map((req) => (
                    <tr key={req.id} className="hover:bg-slate-50">
                      <td className="px-5 py-3 font-semibold text-slate-900">{req.id}</td>
                      <td className="px-4 py-3 text-slate-700">{req.supplierName}</td>
                      <td className="px-4 py-3 text-slate-600 whitespace-nowrap">{req.requisitionDate}</td>
                      <td className="px-4 py-3 text-right tabular-nums">{req.items.length}</td>
                      <td className="px-4 py-3 text-right tabular-nums font-semibold">{tkf(req.totalEstimatedCost)}</td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-full text-xs font-semibold capitalize ${
                            req.status === 'fulfilled'
                              ? 'bg-emerald-50 text-emerald-700'
                              : req.status === 'approved'
                              ? 'bg-indigo-50 text-indigo-700'
                              : req.status === 'rejected'
                              ? 'bg-rose-50 text-rose-700'
                              : 'bg-amber-50 text-amber-800'
                          }`}
                        >
                          {req.status.replace('_', ' ')}
                        </span>
                      </td>
                      <td className="px-5 py-3">
                        <div className="flex justify-end items-center gap-1.5">
                          <button
                            onClick={() => exportSupplierRequisitionPDF(req, settings)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:border-[#2E3192] hover:text-[#2E3192]"
                          >
                            <Printer className="w-3.5 h-3.5" /> PDF
                          </button>
                          {req.status !== 'fulfilled' && (
                            <button
                              onClick={() => handleOpenBulkEntry(req)}
                              className="px-2.5 py-1 rounded-lg bg-[#2E3192] hover:bg-[#25277A] text-white text-xs font-semibold"
                            >
                              Receive
                            </button>
                          )}
                          <button
                            onClick={() => {
                              if (confirm(`Delete requisition ${req.id}?`)) deleteSupplierRequisition(req.id);
                            }}
                            aria-label={`Delete requisition ${req.id}`}
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* STOCK RECEIVED, BY ORDER NO. */}
      {activeSubTab === 'purchase_orders' && (
        <StockOrdersPanel
          purchaseOrders={filteredPOs}
          suppliers={visibleSuppliers}
          supplierFilter={orderSupplierFilter}
          onSupplierFilterChange={setOrderSupplierFilter}
          stockAdjustments={stockAdjustments.filter(
            (a) =>
              (activeBusiness === 'all' || a.business === activeBusiness) &&
              (currentUser.assignedBusiness === 'all' || a.business === currentUser.assignedBusiness)
          )}
          deliveredOrderNos={deliveredOrderNos}
          supplierPayments={supplierPayments}
          settings={settings}
          printedBy={currentUser?.name || 'Admin'}
          onReceive={() => handleOpenBulkEntry()}
          onPayEntry={handleOpenPayPODueModal}
          onPayOrder={(g) => handleOpenAddSupplierPayment(g.supplierId, g.orderNo || undefined, g.due)}
          onDelete={(po) => {
            if (confirm(`Delete stock entry ${po.id}${po.orderNo ? ` (order ${po.orderNo})` : ''}? Stock already added is not removed.`)) {
              deletePurchaseOrder(po.id);
            }
          }}
        />
      )}

      {/* SUB-TAB 4: SUPPLIER PAYMENTS & DATE TRACKING */}
      {activeSubTab === 'supplier_payments' && (
        <div className="space-y-6">
          <dl className="bg-white border border-slate-200 rounded-2xl grid grid-cols-2 lg:grid-cols-4 lg:divide-x divide-slate-200 max-lg:[&>*:nth-child(-n+2)]:border-b [&>*:nth-child(odd)]:max-lg:border-r">
            {[
              { label: 'Paid to suppliers', value: paymentMetrics.total, note: `${filteredSupplierPayments.length} payments` },
              { label: 'Cash', value: paymentMetrics.cash, note: 'From cash drawers' },
              { label: 'Bank and MFS', value: paymentMetrics.bankMfs, note: 'Transfers and wallets' },
              { label: 'Cheques not cleared', value: paymentMetrics.pendingChequeVal, note: `${paymentMetrics.pendingChequeCount} pending` }
            ].map((m) => (
              <div key={m.label} className="px-5 py-4">
                <dt className="text-xs text-slate-500">{m.label}</dt>
                <dd className="mt-1 text-xl font-semibold text-slate-900 tabular-nums">৳{Math.round(m.value).toLocaleString('en-IN')}</dd>
                <dd className="text-xs text-slate-500 mt-0.5">{m.note}</dd>
              </div>
            ))}
          </dl>

          {/* Comprehensive Date & Filter Bar */}
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              {/* Mode Selector */}
              <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl">
                {[
                  { id: 'all', label: 'All Time' },
                  { id: 'today', label: 'Today' },
                  { id: 'yesterday', label: 'Yesterday' },
                  { id: 'month', label: 'Month' },
                  { id: 'year', label: 'Year' },
                  { id: 'custom', label: 'Custom Range' }
                ].map((btn) => (
                  <button
                    key={btn.id}
                    onClick={() => setDateFilterMode(btn.id as any)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-extrabold transition ${
                      dateFilterMode === btn.id
                        ? 'bg-white text-indigo-700 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {btn.label}
                  </button>
                ))}
              </div>

              <button
                onClick={() => handleOpenAddSupplierPayment()}
                className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl shadow flex items-center gap-1.5 transition"
              >
                <Plus className="w-4 h-4" /> Record Supplier Payment
              </button>
            </div>

            {/* Dynamic Controls based on selected Date Mode */}
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 pt-2 border-t border-slate-100">
              {dateFilterMode === 'month' && (
                <div>
                  <label className="text-[10px] font-bold text-slate-500 block mb-1">Select Month</label>
                  <input
                    type="month"
                    value={selectedMonth}
                    onChange={(e) => setSelectedMonth(e.target.value)}
                    className="w-full p-2 border rounded-xl text-xs font-bold bg-white"
                  />
                </div>
              )}

              {dateFilterMode === 'year' && (
                <div>
                  <label className="text-[10px] font-bold text-slate-500 block mb-1">Select Year</label>
                  <select
                    value={selectedYear}
                    onChange={(e) => setSelectedYear(e.target.value)}
                    className="w-full p-2 border rounded-xl text-xs font-bold bg-white"
                  >
                    <option value="2026">2026</option>
                    <option value="2025">2025</option>
                    <option value="2024">2024</option>
                    <option value="2027">2027</option>
                  </select>
                </div>
              )}

              {dateFilterMode === 'custom' && (
                <>
                  <div>
                    <label className="text-[10px] font-bold text-slate-500 block mb-1">From Date</label>
                    <input
                      type="date"
                      value={fromDate}
                      onChange={(e) => setFromDate(e.target.value)}
                      className="w-full p-2 border rounded-xl text-xs font-bold bg-white"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-500 block mb-1">To Date</label>
                    <input
                      type="date"
                      value={toDate}
                      onChange={(e) => setToDate(e.target.value)}
                      className="w-full p-2 border rounded-xl text-xs font-bold bg-white"
                    />
                  </div>
                </>
              )}

              <div>
                <label className="text-[10px] font-bold text-slate-500 block mb-1">Filter Supplier</label>
                <select
                  value={spSupplierFilter}
                  onChange={(e) => setSpSupplierFilter(e.target.value)}
                  className="w-full p-2 border rounded-xl text-xs font-bold bg-white"
                >
                  <option value="all">All Suppliers</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.companyName}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-[10px] font-bold text-slate-500 block mb-1">Payment Method</label>
                <select
                  value={spMethodFilter}
                  onChange={(e) => setSpMethodFilter(e.target.value)}
                  className="w-full p-2 border rounded-xl text-xs font-bold bg-white"
                >
                  <option value="all">All Payment Methods</option>
                  <option value="cash">Cash</option>
                  <option value="bank">Bank Transfer</option>
                  <option value="mfs">MFS (bKash/Nagad)</option>
                  <option value="cheque">Bank Cheque</option>
                </select>
              </div>
            </div>
          </div>

          {/* Supplier Payments Table */}
          <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-slate-100 font-bold text-slate-700 border-b">
                  <tr>
                    <th className="p-3.5">Payment Date</th>
                    <th className="p-3.5">Supplier Name</th>
                    <th className="p-3.5">Business</th>
                    <th className="p-3.5">Order no.</th>
                    <th className="p-3.5">Payment Method & Account</th>
                    <th className="p-3.5">Voucher / Cheque Info</th>
                    <th className="p-3.5 text-right">Amount (BDT)</th>
                    <th className="p-3.5 text-center">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono">
                  {filteredSupplierPayments.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="p-8 text-center text-slate-400 font-sans text-xs">
                        No supplier payment records match the selected filters.
                      </td>
                    </tr>
                  ) : (
                    filteredSupplierPayments.map((sp) => {
                      const isCheque = sp.paymentMethod === 'cheque';
                      const isPending = sp.chequeStatus === 'pending';
                      const isCleared = sp.chequeStatus === 'cleared';

                      return (
                        <tr key={sp.id} className="hover:bg-slate-50 transition">
                          <td className="p-3.5 font-bold text-slate-800">{sp.paymentDate}</td>
                          <td className="p-3.5 font-sans font-black text-slate-900">{sp.supplierName}</td>
                          <td className="p-3.5 font-sans">
                            <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-extrabold border ${
                              sp.business === 'amanot_electronics'
                                ? 'bg-blue-50 text-blue-800 border-blue-200'
                                : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            }`}>
                              {sp.business === 'amanot_electronics' ? 'Electronics' : 'Enterprise'}
                            </span>
                          </td>
                          <td className="p-3.5 text-slate-600 font-bold">
                            {sp.orderNo ? (
                              <>
                                <span className="block font-sans font-semibold text-slate-900">Order {sp.orderNo}</span>
                                {sp.purchaseOrderId && <span className="text-[10px] text-slate-500">{sp.purchaseOrderId}</span>}
                              </>
                            ) : sp.purchaseOrderId ? (
                              `#${sp.purchaseOrderId}`
                            ) : (
                              'General / advance'
                            )}
                          </td>
                          <td className="p-3.5 font-sans">
                            <p className="font-bold text-slate-900 capitalize">{sp.paymentMethod.replace('_', ' ')}</p>
                            <p className="text-[10px] text-indigo-600 font-bold">{sp.accountName}</p>
                          </td>
                          <td className="p-3.5 font-sans">
                            {sp.voucherNo && <p className="text-[11px] font-mono font-bold text-slate-700">Vch: {sp.voucherNo}</p>}
                            {isCheque && (
                              <div className="mt-1 flex items-center gap-1.5">
                                <span className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase ${
                                  isCleared ? 'bg-emerald-100 text-emerald-800' : isPending ? 'bg-amber-100 text-amber-800' : 'bg-rose-100 text-rose-800'
                                }`}>
                                  Cheque #{sp.chequeNo || 'N/A'} ({sp.chequeStatus || 'pending'})
                                </span>
                                {isPending && (
                                  <button
                                    onClick={() => handleToggleChequeStatus(sp, 'cleared')}
                                    className="text-[9px] bg-emerald-600 text-white px-1.5 py-0.5 rounded font-bold hover:bg-emerald-700"
                                    title="Mark Cheque Cleared"
                                  >
                                    Clear
                                  </button>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="p-3.5 text-right font-black text-rose-600 text-sm">
                            ৳{sp.amount.toLocaleString()}
                          </td>
                          <td className="p-3.5 text-center font-sans">
                            <div className="flex items-center justify-center gap-1.5">
                              <button
                                onClick={() => exportSupplierPaymentVoucherPDF(sp, settings)}
                                className="px-2 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 rounded-lg border border-emerald-200 transition flex items-center gap-1 text-[10px] font-black shadow-2xs"
                                title="Export / Print Supplier Payment Voucher PDF in new tab"
                              >
                                <Printer className="w-3.5 h-3.5 text-emerald-600" /> Voucher PDF
                              </button>
                              <button
                                onClick={() => handleOpenEditSupplierPayment(sp)}
                                className="p-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg transition"
                                title="Edit Payment Record"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => {
                                  if (confirm(`Delete payment record of ৳${sp.amount.toLocaleString()} to ${sp.supplierName}?`)) {
                                    deleteSupplierPayment(sp.id);
                                  }
                                }}
                                className="p-1.5 bg-rose-50 hover:bg-rose-100 text-rose-600 rounded-lg transition"
                                title="Delete Payment Record"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
                {filteredSupplierPayments.length > 0 && (
                  <tfoot>
                    <tr className="border-t-2 border-slate-300 bg-slate-50 font-semibold text-slate-900">
                      <td className="p-3.5 font-sans" colSpan={6}>Total · {filteredSupplierPayments.length} payment{filteredSupplierPayments.length === 1 ? '' : 's'}</td>
                      <td className="p-3.5 text-right font-mono">৳{paymentMetrics.total.toLocaleString()}</td>
                      <td />
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Modal 1: Add New Supplier */}
      {isAddSupplierModal && (
        <div className="modal-overlay fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6 border border-slate-200 animate-in zoom-in-95">
            <div className="flex justify-between items-center border-b pb-3 mb-4">
              <h3 className="font-extrabold text-base text-slate-900">Add New Distributor Supplier</h3>
              <button onClick={() => setIsAddSupplierModal(false)}><X className="w-5 h-5 text-slate-400" /></button>
            </div>

            <form onSubmit={handleCreateSupplier} className="space-y-3 text-xs font-medium">
              <div>
                <label className="font-bold text-slate-700 block mb-1">Business Partner Assignment</label>
                <select
                  value={business}
                  onChange={(e) => setBusiness(e.target.value as any)}
                  className="w-full p-2 border rounded-lg font-bold"
                >
                  <option value="amanot_electronics">Amanot Electronics (Konka, Gree, Haiko)</option>
                  <option value="amanot_enterprise">Amanot Enterprise (Haier)</option>
                </select>
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">Company / Distributor Name</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Electro Mart Ltd"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  className="w-full p-2 border rounded-lg"
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">Contact Person Name</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Sales Manager Manager Rahim"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full p-2 border rounded-lg"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Phone Number</label>
                  <input
                    type="text"
                    required
                    placeholder="02-..."
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full p-2 border rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Office Location</label>
                  <input
                    type="text"
                    placeholder="Dhaka"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    className="w-full p-2 border rounded-lg"
                  />
                </div>
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button type="button" onClick={() => setIsAddSupplierModal(false)} className="px-3 py-1.5 border rounded-lg">Cancel</button>
                <button type="submit" className="px-4 py-1.5 bg-slate-900 text-white font-bold rounded-lg">Save Supplier</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal 2: Pay Purchase Order Due */}
      {selectedPODue && (
        <div className="modal-overlay fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6 border border-slate-200 my-auto animate-in zoom-in-95 space-y-4">
            <div className="flex justify-between items-center border-b pb-2">
              <h3 className="font-extrabold text-base text-slate-900 flex items-center gap-2">
                <DollarSign className="w-5 h-5 text-indigo-600" />
                Pay PO Due Balance (#{selectedPODue.id})
              </h3>
              <button onClick={() => setSelectedPODue(null)} className="text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-xs space-y-1">
              <p className="font-bold text-slate-900">Distributor: {selectedPODue.supplierName}</p>
              <div className="flex justify-between text-slate-600 font-mono">
                <span>Total PO Cost: ৳{selectedPODue.totalCost.toLocaleString()}</span>
                <span>Already Paid: ৳{selectedPODue.paidAmount.toLocaleString()}</span>
              </div>
              <p className="font-black font-mono text-rose-600 pt-1 border-t">
                Remaining Due: ৳{(selectedPODue.totalCost - selectedPODue.paidAmount).toLocaleString()}
              </p>
            </div>

            <form onSubmit={handlePayPODueSubmit} className="space-y-3 text-xs font-medium">
              <div>
                <label className="font-bold text-slate-700 block mb-1">Payment Amount (BDT) *</label>
                <input
                  type="number"
                  required
                  min={1}
                  max={selectedPODue.totalCost - selectedPODue.paidAmount}
                  value={poPayAmount}
                  onChange={(e) => setPoPayAmount(Number(e.target.value))}
                  className="w-full p-2.5 border border-slate-200 rounded-xl text-sm font-mono font-black text-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">Pay From Bank / Cash Account *</label>
                <select
                  value={poPayAccountId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setPoPayAccountId(id);
                    // Payment method follows the account type (DBBL → bank, bKash → mfs, …)
                    setPoPayPaymentMethod(methodFromAccount(id));
                  }}
                  className="w-full p-2.5 border rounded-xl font-bold bg-white text-slate-900"
                >
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.accountName} [{a.type.toUpperCase()}] (Current Bal: ৳{a.currentBalance.toLocaleString()})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Payment Method</label>
                  <select
                    value={poPayPaymentMethod}
                    onChange={(e) => setPoPayPaymentMethod(e.target.value as any)}
                    className="w-full p-2.5 border rounded-xl font-bold bg-slate-50"
                  >
                    <option value="cash">Cash Payment</option>
                    <option value="bank">Bank Transfer</option>
                    <option value="mfs">MFS (bKash/Nagad)</option>
                    <option value="cheque">Bank Cheque</option>
                  </select>
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">Payment Date</label>
                  <input
                    type="date"
                    required
                    value={poPayDate}
                    onChange={(e) => setPoPayDate(e.target.value)}
                    className="w-full p-2.5 border rounded-xl font-bold"
                  />
                </div>
              </div>

              {poPayPaymentMethod === 'cheque' && (
                <div className="grid grid-cols-2 gap-3 p-3 bg-amber-50 rounded-xl border border-amber-200">
                  <div>
                    <label className="font-bold text-amber-900 block mb-1">Cheque Number</label>
                    <input
                      type="text"
                      placeholder="e.g. CHQ-98124"
                      value={poPayChequeNo}
                      onChange={(e) => setPoPayChequeNo(e.target.value)}
                      className="w-full p-2 border rounded-lg bg-white font-mono font-bold"
                    />
                  </div>
                  <div>
                    <label className="font-bold text-amber-900 block mb-1">Cheque Date</label>
                    <input
                      type="date"
                      value={poPayChequeDate}
                      onChange={(e) => setPoPayChequeDate(e.target.value)}
                      className="w-full p-2 border rounded-lg bg-white"
                    />
                  </div>
                </div>
              )}

              {(poPayPaymentMethod === 'bank' || poPayPaymentMethod === 'mfs') && (
                <div className="p-3 bg-blue-50 rounded-xl border border-blue-200 space-y-2">
                  <label className="font-bold text-blue-900 block">Bank / Mobile Banking Transfer Slip</label>
                  {poPayBankSlip ? (
                    <div className="flex items-center gap-3">
                      {poPayBankSlip.startsWith('data:image') || /\.(png|jpe?g|webp|gif)$/i.test(poPayBankSlip) ? (
                        <img src={poPayBankSlip} alt="Bank slip" className="h-16 w-auto rounded-lg border border-blue-200 object-contain bg-white" />
                      ) : (
                        <span className="text-xs font-bold text-blue-800">Slip attached (PDF/file)</span>
                      )}
                      <a href={poPayBankSlip} target="_blank" rel="noreferrer" className="text-[11px] font-bold text-blue-700 underline">
                        View
                      </a>
                      <button type="button" onClick={() => setPoPayBankSlip('')} className="text-[11px] font-bold text-rose-600 hover:underline">
                        Remove
                      </button>
                    </div>
                  ) : null}
                  <label className="inline-flex items-center gap-2 px-3 py-2 bg-white hover:bg-blue-100 text-blue-700 font-bold text-xs rounded-lg border border-blue-300 cursor-pointer transition w-max">
                    <Upload className="w-4 h-4" />
                    {poPayBankSlip ? 'Replace Slip' : 'Upload Slip (Image/PDF)'}
                    <input type="file" accept="image/*,application/pdf" className="hidden" onChange={handlePoPayBankSlipUpload} />
                  </label>
                </div>
              )}

              <div>
                <label className="font-bold text-slate-700 block mb-1">Voucher / Reference No.</label>
                <input
                  type="text"
                  placeholder="e.g. VCH-PO-9812"
                  value={poPayVoucherNo}
                  onChange={(e) => setPoPayVoucherNo(e.target.value)}
                  className="w-full p-2.5 border rounded-xl font-mono"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button type="button" onClick={() => setSelectedPODue(null)} className="px-4 py-2 border rounded-xl font-bold">
                  Cancel
                </button>
                <button type="submit" className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold rounded-xl shadow">
                  Record PO Payment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal 3: Standalone Record / Edit Supplier Payment */}
      {isPaySupplierModalOpen && (
        <div className="modal-overlay fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6 border border-slate-200 my-auto animate-in zoom-in-95 space-y-4">
            <div className="flex justify-between items-center border-b pb-2">
              <h3 className="font-extrabold text-base text-slate-900 flex items-center gap-2">
                <DollarSign className="w-5 h-5 text-indigo-600" />
                {editingPayment ? 'Edit Supplier Payment Record' : 'Record Supplier Due Payment'}
              </h3>
              <button onClick={() => setIsPaySupplierModalOpen(false)} className="text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSupplierPaymentSubmit} className="space-y-3.5 text-xs font-medium">
              <div>
                <label className="font-bold text-slate-700 block mb-1">Select Supplier *</label>
                <select
                  value={spSupplierId}
                  onChange={(e) => {
                    setSpSupplierId(e.target.value);
                    setSpOrderNo('');
                    setSpBusiness(suppliers.find((x) => x.id === e.target.value)?.business || spBusiness);
                  }}
                  className="w-full p-2.5 border rounded-xl font-bold bg-white text-slate-900"
                >
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.companyName} (Owed Due: ৳{s.balance.toLocaleString()})
                    </option>
                  ))}
                </select>
              </div>

              {(() => {
                const orders = groupByOrder(purchaseOrders.filter((po) => po.supplierId === spSupplierId)).filter((g) => g.orderNo);
                const withDue = orders.filter((g) => g.value - g.paid > 0 || (g.orderNo || '') === spOrderNo);
                const picked = orders.find((g) => g.orderNo === spOrderNo);
                const pickedDue = picked ? Math.max(0, picked.value - picked.paid) : 0;
                return (
                  <div>
                    <label htmlFor="sp-order" className="font-bold text-slate-700 block mb-1">Against order no.</label>
                    <select
                      id="sp-order"
                      value={spOrderNo}
                      onChange={(e) => {
                        setSpOrderNo(e.target.value);
                        const g = orders.find((x) => x.orderNo === e.target.value);
                        if (g && !editingPayment) {
                          setSpAmount(Math.max(0, g.value - g.paid));
                          setSpNotes(`Payment against order ${g.orderNo}`);
                        }
                      }}
                      className="w-full p-2.5 border rounded-xl font-bold bg-white text-slate-900"
                    >
                      <option value="">No specific order (general / advance)</option>
                      {withDue.map((g) => (
                        <option key={g.key} value={g.orderNo!}>
                          {g.orderNo} (due ৳{Math.max(0, g.value - g.paid).toLocaleString()})
                        </option>
                      ))}
                    </select>
                    {picked && (
                      <p className={`mt-1 text-[11px] ${spAmount > pickedDue && !editingPayment ? 'text-amber-700' : 'text-slate-500'}`}>
                        {editingPayment
                          ? `Order ${picked.orderNo}: ৳${picked.value.toLocaleString()} total.`
                          : spAmount > pickedDue
                          ? `Due on this order is ৳${pickedDue.toLocaleString()}. The extra ৳${(spAmount - pickedDue).toLocaleString()} is kept as an advance to the supplier.`
                          : `Order ${picked.orderNo}: ৳${pickedDue.toLocaleString()} due across ${picked.entries.length} deliver${picked.entries.length === 1 ? 'y' : 'ies'}.`}
                      </p>
                    )}
                  </div>
                );
              })()}

              <div>
                <label className="font-bold text-slate-700 block mb-1">Payment Amount (BDT) *</label>
                <input
                  type="number"
                  required
                  min={1}
                  value={spAmount}
                  onChange={(e) => setSpAmount(Number(e.target.value))}
                  className="w-full p-2.5 border border-slate-200 rounded-xl text-sm font-mono font-black text-rose-600 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">Disbursed From Bank / Cash Account *</label>
                <select
                  value={spAccountId}
                  onChange={(e) => setSpAccountId(e.target.value)}
                  className="w-full p-2.5 border rounded-xl font-bold bg-white text-slate-900"
                >
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.accountName} (Current Bal: ৳{a.currentBalance.toLocaleString()})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Payment Method</label>
                  <select
                    value={spPaymentMethod}
                    onChange={(e) => setSpPaymentMethod(e.target.value as any)}
                    className="w-full p-2.5 border rounded-xl font-bold bg-slate-50"
                  >
                    <option value="cash">Cash Payment</option>
                    <option value="bank">Bank Transfer</option>
                    <option value="mfs">MFS (bKash / Nagad)</option>
                    <option value="cheque">Bank Cheque</option>
                  </select>
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">Payment Date</label>
                  <input
                    type="date"
                    required
                    value={spPaymentDate}
                    onChange={(e) => setSpPaymentDate(e.target.value)}
                    className="w-full p-2.5 border rounded-xl font-bold"
                  />
                </div>
              </div>

              {spPaymentMethod === 'cheque' && (
                <div className="grid grid-cols-2 gap-3 p-3 bg-amber-50 rounded-xl border border-amber-200">
                  <div>
                    <label className="font-bold text-amber-900 block mb-1">Cheque No.</label>
                    <input
                      type="text"
                      placeholder="e.g. CHQ-99182"
                      value={spChequeNo}
                      onChange={(e) => setSpChequeNo(e.target.value)}
                      className="w-full p-2 border rounded-lg bg-white font-mono font-bold"
                    />
                  </div>
                  <div>
                    <label className="font-bold text-amber-900 block mb-1">Cheque Status</label>
                    <select
                      value={spChequeStatus}
                      onChange={(e) => setSpChequeStatus(e.target.value as any)}
                      className="w-full p-2 border rounded-lg bg-white font-bold"
                    >
                      <option value="pending font-bold">Pending Clearance</option>
                      <option value="cleared">Cleared</option>
                      <option value="bounced">Bounced</option>
                    </select>
                  </div>
                </div>
              )}

              {(spPaymentMethod === 'bank' || spPaymentMethod === 'mfs') && (
                <div className="p-3 bg-blue-50 rounded-xl border border-blue-200 space-y-2">
                  <label className="font-bold text-blue-900 block">
                    Bank / Mobile Banking Transfer Slip
                  </label>
                  {spBankSlip ? (
                    <div className="flex items-center gap-3">
                      {spBankSlip.startsWith('data:image') || /\.(png|jpe?g|webp|gif)$/i.test(spBankSlip) ? (
                        <img src={spBankSlip} alt="Bank slip" className="h-16 w-auto rounded-lg border border-blue-200 object-contain bg-white" />
                      ) : (
                        <span className="text-xs font-bold text-blue-800">Slip attached (PDF/file)</span>
                      )}
                      <a href={spBankSlip} target="_blank" rel="noreferrer" className="text-[11px] font-bold text-blue-700 underline">
                        View
                      </a>
                      <button
                        type="button"
                        onClick={() => setSpBankSlip('')}
                        className="text-[11px] font-bold text-rose-600 hover:underline"
                      >
                        Remove
                      </button>
                    </div>
                  ) : null}
                  <label className="inline-flex items-center gap-2 px-3 py-2 bg-white hover:bg-blue-100 text-blue-700 font-bold text-xs rounded-lg border border-blue-300 cursor-pointer transition w-max">
                    <Upload className="w-4 h-4" />
                    {spBankSlip ? 'Replace Slip' : 'Upload Slip (Image/PDF)'}
                    <input type="file" accept="image/*,application/pdf" className="hidden" onChange={handleBankSlipUpload} />
                  </label>
                </div>
              )}

              <div>
                <label className="font-bold text-slate-700 block mb-1">Voucher / Money Receipt No.</label>
                <input
                  type="text"
                  placeholder="e.g. VCH-8812"
                  value={spVoucherNo}
                  onChange={(e) => setSpVoucherNo(e.target.value)}
                  className="w-full p-2.5 border rounded-xl font-mono"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button type="button" onClick={() => setIsPaySupplierModalOpen(false)} className="px-4 py-2 border rounded-xl font-bold">
                  Cancel
                </button>
                <button type="submit" className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold rounded-xl shadow">
                  {editingPayment ? 'Update Payment' : 'Save Payment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Supplier Requisition Modal */}
      {isRequisitionModalOpen && (
        <SupplierRequisitionModal
          isOpen={isRequisitionModalOpen}
          onClose={() => setIsRequisitionModalOpen(false)}
          requisitionToEdit={editingRequisition}
        />
      )}

      {/* Bulk Product Entry Modal */}
      {isBulkEntryModalOpen && (
        <BulkProductEntryModal
          isOpen={isBulkEntryModalOpen}
          onClose={() => setIsBulkEntryModalOpen(false)}
          prefillRequisition={prefillReqForBulk}
        />
      )}

    </div>
  );
};
