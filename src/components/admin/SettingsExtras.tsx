import React, { useState } from 'react';
import { Plus, Trash2, UserRound, RotateCcw } from 'lucide-react';
import { useApp } from '../../context/AppContext';

const card = 'bg-white p-4 sm:p-6 rounded-2xl shadow-sm border border-slate-200';

/** Sales representatives chosen at the POS and printed on invoices as "SR: name". */
export const SalesRepsCard: React.FC = () => {
  const { settings, updateSettings, sales } = useApp();
  const reps = settings.salesReps || [];
  const [name, setName] = useState('');
  const [error, setError] = useState('');

  const add = () => {
    const n = name.trim().replace(/\s+/g, ' ');
    if (!n) return;
    if (reps.some((r) => r.toLowerCase() === n.toLowerCase())) {
      setError(`${n} is already on the list.`);
      return;
    }
    updateSettings({ salesReps: [...reps, n] });
    setName('');
    setError('');
  };

  const countFor = (n: string) => sales.filter((s) => !s.isDraft && s.srName === n).length;

  return (
    <section className={`${card} space-y-4`} aria-labelledby="sr-heading">
      <div>
        <h2 id="sr-heading" className="text-sm font-semibold text-slate-900 flex items-center gap-2">
          <UserRound className="w-4 h-4 text-slate-600" /> Sales representatives (SR)
        </h2>
        <p className="text-xs text-slate-500 mt-1">
          The POS asks for an SR on every sale and prints “SR: name” on the invoice. Reports → Sales by SR shows each SR's count.
        </p>
      </div>

      <div className="flex gap-2">
        <input
          type="text"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setError('');
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              add();
            }
          }}
          placeholder="SR name, e.g. Rahim Uddin"
          aria-label="New SR name"
          className="flex-1 min-w-0 px-3 py-2 border border-slate-300 rounded-lg text-sm"
        />
        <button
          type="button"
          onClick={add}
          className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#2E3192] hover:bg-[#25277A] text-white text-sm font-semibold"
        >
          <Plus className="w-4 h-4" /> Add SR
        </button>
      </div>
      {error && <p className="text-xs font-medium text-rose-700">{error}</p>}

      {reps.length === 0 ? (
        <p className="text-sm text-slate-500 bg-slate-50 border border-dashed border-slate-300 rounded-lg px-3 py-4 text-center">
          No SRs yet. Add the first one above.
        </p>
      ) : (
        <ul className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
          {reps.map((r) => (
            <li key={r} className="flex items-center justify-between gap-3 px-3 py-2">
              <span className="text-sm font-medium text-slate-900">{r}</span>
              <span className="flex items-center gap-3">
                <span className="text-xs text-slate-500 tabular-nums">{countFor(r)} {countFor(r) === 1 ? "sale" : "sales"}</span>
                <button
                  type="button"
                  onClick={() => updateSettings({ salesReps: reps.filter((x) => x !== r) })}
                  aria-label={`Remove ${r}`}
                  className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};

const CONFIRM_WORD = 'START FRESH';

/** Super admin only: wipe test records so every report starts at 0. Products stay. */
export const StartFreshCard: React.FC = () => {
  const { currentUser, startFresh, products, customers, sales, purchaseOrders, expenses, installmentPlans, quotations, supplierPayments } =
    useApp();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  if (currentUser.role !== 'super_admin') return null;

  const units = products.reduce((t, p) => t + Math.max(0, p.stockQty || 0), 0);
  const rows: [string, number][] = [
    ['Sales and invoices', sales.length],
    ['Customers', customers.length],
    ['Purchase orders and stock entries', purchaseOrders.length],
    ['Supplier payments', supplierPayments.length],
    ['Expenses', expenses.length],
    ['Installment plans', installmentPlans.length],
    ['Quotes and leads', quotations.length]
  ];

  return (
    <section className={`${card} border-rose-200 space-y-4`} aria-labelledby="fresh-heading">
      <div>
        <h2 id="fresh-heading" className="text-sm font-semibold text-slate-900 flex items-center gap-2">
          <RotateCcw className="w-4 h-4 text-rose-600" /> Start fresh
        </h2>
        <p className="text-xs text-slate-500 mt-1 max-w-2xl">
          Clears all test records so every report starts at 0. Your {products.length} products stay with their names, prices and photos,
          but stock goes to 0 ({units} units now). Suppliers, accounts, staff logins and settings stay; supplier and account balances go to 0.
        </p>
      </div>

      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="px-4 py-2 rounded-lg border border-rose-300 text-rose-700 hover:bg-rose-50 text-sm font-semibold"
        >
          Start fresh…
        </button>
      ) : (
        <div className="space-y-3">
          <ul className="grid sm:grid-cols-2 gap-x-6 gap-y-1 text-sm">
            {rows.map(([label, n]) => (
              <li key={label} className="flex justify-between border-b border-slate-100 py-1">
                <span className="text-slate-600">{label}</span>
                <span className="tabular-nums font-semibold text-slate-900">{n} will be deleted</span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
            This can't be undone. Close the admin panel on every other computer and phone first. A device left open could save its old copy back.
          </p>
          <label className="block text-xs font-medium text-slate-700">
            Type <span className="font-semibold">{CONFIRM_WORD}</span> to confirm
            <input
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              className="mt-1 block w-full sm:w-64 px-3 py-2 border border-slate-300 rounded-lg text-sm"
              autoComplete="off"
            />
          </label>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={typed.trim().toUpperCase() !== CONFIRM_WORD}
              onClick={() => {
                startFresh();
                setOpen(false);
                setTyped('');
              }}
              className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-sm font-semibold"
            >
              Delete test records
            </button>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                setTyped('');
              }}
              className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 text-sm font-semibold"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
