import type { BusinessType, InstallmentPlan } from '../types';

export interface PlanInput {
  planId: string;
  invoiceId: string;
  business: BusinessType;
  customerId: string;
  customerName: string;
  customerPhone: string;
  grandTotal: number;
  downPayment: number;
  dueAmount: number;
  months: number;
  now?: Date;
}

/** Monthly EMI schedule for the amount still due after the down payment. */
export function buildInstallmentPlan(i: PlanInput): InstallmentPlan {
  const now = i.now ?? new Date();
  const months = Math.max(1, Math.floor(i.months));
  const emi = Math.ceil(i.dueAmount / months);
  const schedule = Array.from({ length: months }).map((_, idx) => {
    const d = new Date(now);
    d.setMonth(d.getMonth() + (idx + 1));
    return {
      installmentNo: idx + 1,
      dueDate: d.toISOString().split('T')[0],
      amount: idx === months - 1 ? i.dueAmount - emi * (months - 1) : emi,
      status: 'due' as const
    };
  });
  return {
    id: i.planId,
    invoiceId: i.invoiceId,
    business: i.business,
    customerId: i.customerId,
    customerName: i.customerName,
    customerPhone: i.customerPhone,
    totalAmount: i.grandTotal,
    downPayment: i.downPayment,
    financedAmount: i.dueAmount,
    totalInstallments: months,
    monthlyEmi: emi,
    paidInstallments: 0,
    status: 'active',
    schedule,
    createdAt: now.toISOString().split('T')[0]
  };
}
