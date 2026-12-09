import React, { useMemo, useState } from 'react';
import { CustomerReturn, DamageLog, Expense, PurchaseOrder, SaleInvoice } from '../../types';
import {
  buildStatementEntries,
  buildStatementTotals,
  StatementEntryType,
  STATEMENT_TYPE_LABEL
} from '../../utils/unifiedStatement';
import { formatDate } from '../../utils/formatDate';
import { Search } from 'lucide-react';
import { RC, Segmented, StatementRow } from './reportUi';

interface Props {
  sales: SaleInvoice[];
  purchaseOrders: PurchaseOrder[];
  expenses: Expense[];
  customerReturns?: CustomerReturn[];
  damageLogs?: DamageLog[];
  profitMarginMultiplier?: number;
  periodLabel: string;
  /** Audit view is scaled; say so rather than implying raw figures. */
  adjustedNote?: string;
  accent?: 'purple' | 'indigo';
}

// Only sales are tinted; everything else is a neutral tag.
const TYPE_STYLES: Record<StatementEntryType, string> = {
  sale: 'bg-emerald-50',
  purchase: 'bg-slate-100',
  expense: 'bg-slate-100',
  return: 'bg-amber-50',
  damage: 'bg-rose-50'
};

const ALL_TYPES: StatementEntryType[] = ['sale', 'purchase', 'expense', 'return', 'damage'];

export const UnifiedStatementView: React.FC<Props> = ({
  sales,
  purchaseOrders,
  expenses,
  customerReturns = [],
  damageLogs = [],
  profitMarginMultiplier = 1,
  periodLabel,
  adjustedNote,
  accent = 'purple'
}) => {
  const [typeFilter, setTypeFilter] = useState<'all' | StatementEntryType>('all');
  const [search, setSearch] = useState('');

  const input = { sales, purchaseOrders, expenses, customerReturns, damageLogs, profitMarginMultiplier };

  const entries = useMemo(
    () => buildStatementEntries(input),
    [sales, purchaseOrders, expenses, customerReturns, damageLogs]
  );

  const totals = useMemo(
    () => buildStatementTotals(input),
    [sales, purchaseOrders, expenses, customerReturns, damageLogs, profitMarginMultiplier]
  );

  // Filtering is display-only — the footer always totals the visible rows,
  // while the summary below always reflects the full period.
  const visible = useMemo(() => {
    let list = entries;
    if (typeFilter !== 'all') list = list.filter((e) => e.type === typeFilter);
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter(
        (e) =>
          e.reference.toLowerCase().includes(q) ||
          e.particulars.toLowerCase().includes(q) ||
          e.detail.toLowerCase().includes(q)
      );
    }
    return list;
  }, [entries, typeFilter, search]);

  const visibleCredit = visible.reduce((s, e) => s + e.credit, 0);
  const visibleDebit = visible.reduce((s, e) => s + e.debit, 0);
  const isFiltered = typeFilter !== 'all' || search.trim().length > 0;

  const amt = (n: number) => `${n < 0 ? '−' : ''}৳${Math.abs(Math.round(n)).toLocaleString()}`;
  void accent;
  void periodLabel;

  return (
    <div className="space-y-5">
      {/* Summary first: the answer, then the detail */}
      <section className="overflow-hidden bg-white border rounded-xl" style={{ borderColor: RC.line }}>
        <StatementRow label="Sales" value={totals.grossSales} />
        {totals.customerReturns > 0 && <StatementRow label="Returns refunded" value={-totals.customerReturns} indent />}
        {totals.referralExpense > 0 && <StatementRow label="Referral payouts" value={-totals.referralExpense} indent />}
        <StatementRow label="Net sales" value={totals.netSales} total />
        <StatementRow label="Cost of goods sold" value={-totals.totalCOGS} indent />
        <StatementRow label="Gross profit" value={totals.grossProfit} total />
        <StatementRow label="Operating expenses" value={-totals.totalExpense} indent />
        {totals.totalDamage > 0 && <StatementRow label="Damaged stock" value={-totals.totalDamage} indent />}
        <StatementRow label={totals.isProfit ? 'Net profit' : 'Net loss'} value={totals.netProfit} grand />
      </section>
      <p className="text-[12.5px] -mt-2" style={{ color: RC.muted }}>
        Purchases of {amt(totals.totalPurchase)} are stock bought, not a cost; they count when the items sell.
        {adjustedNote ? ` ${adjustedNote}` : ''}
      </p>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
        <h3 className="text-[15px] font-semibold" style={{ color: RC.ink }}>Transactions</h3>
        <div className="rpt-tools flex flex-wrap items-center gap-2">
          <Segmented
            label="Type"
            value={typeFilter}
            onChange={setTypeFilter}
            options={[{ id: 'all' as const, label: 'All' }, ...ALL_TYPES.map((t) => ({ id: t, label: STATEMENT_TYPE_LABEL[t] }))]}
          />
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3" style={{ color: RC.faint }} />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search reference or details"
              className="pr-3 w-60 focus:outline-none"
            />
          </div>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr>
              <th>Date</th>
              <th>Type</th>
              <th>Reference</th>
              <th>Details</th>
              <th className="text-right">In</th>
              <th className="text-right">Out</th>
              <th className="text-right">Balance</th>
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 ? (
              <tr>
                <td colSpan={7} className="text-center" style={{ color: RC.muted }}>
                  No transactions in this period.
                </td>
              </tr>
            ) : (
              visible.map((e) => (
                <tr key={e.key}>
                  <td className="whitespace-nowrap" style={{ color: RC.muted }}>{formatDate(e.date)}</td>
                  <td>
                    <span className={`px-2 rounded ${TYPE_STYLES[e.type]}`}>{STATEMENT_TYPE_LABEL[e.type]}</span>
                  </td>
                  <td className="whitespace-nowrap">{e.reference}</td>
                  <td>
                    <div>{e.particulars}</div>
                    <div className="text-[12px]" style={{ color: RC.faint }}>{e.detail}</div>
                  </td>
                  <td className="text-right whitespace-nowrap">{e.credit > 0 ? amt(e.credit) : ''}</td>
                  <td className="text-right whitespace-nowrap">{e.debit > 0 ? amt(e.debit) : ''}</td>
                  <td className="text-right whitespace-nowrap" style={{ color: e.balance < 0 ? RC.loss : RC.ink }}>{amt(e.balance)}</td>
                </tr>
              ))
            )}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={4}>{isFiltered ? `Total of ${visible.length} shown` : `Total, ${visible.length} entries`}</td>
              <td className="text-right whitespace-nowrap">{amt(visibleCredit)}</td>
              <td className="text-right whitespace-nowrap">{amt(visibleDebit)}</td>
              <td className="text-right whitespace-nowrap">{amt(visibleCredit - visibleDebit)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
};
