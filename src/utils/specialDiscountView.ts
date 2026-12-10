import { useSyncExternalStore } from 'react';
import type { SaleInvoice } from '../types';

/**
 * Special (referral) discounts are paid out of the business after the customer
 * pays the full invoice. Stored account balances and invoice totals never see
 * that payout, so screens can show money either way:
 *   on  (default) — less special discounts, the real money left
 *   off           — before special discounts, the raw invoice / ledger figure
 */

type SpecialSale = Pick<SaleInvoice, 'accountId' | 'paidAmount' | 'isDraft' | 'paymentStatus' | 'paymentSplits' | 'specialDiscount'>;

const isPosted = (s: SpecialSale) => !s.isDraft && s.paymentStatus !== 'draft';

/**
 * Special discount paid out of each account. A sale's payout is charged to the
 * accounts that received its money, split in the same proportion as the
 * payment. A sale with nothing collected yet is charged to its chosen account.
 */
export function specialDiscountByAccount(sales: SpecialSale[]): Record<string, number> {
  const out: Record<string, number> = {};
  const add = (id: string | undefined, v: number) => {
    if (!id || !v) return;
    out[id] = (out[id] || 0) + v;
  };
  for (const s of sales) {
    const sp = s.specialDiscount || 0;
    if (sp <= 0 || !isPosted(s)) continue;
    const splits = (s.paymentSplits || []).filter((p) => p.accountId && p.amount > 0);
    const collected = splits.reduce((t, p) => t + p.amount, 0);
    if (splits.length > 0 && collected > 0) {
      let left = sp;
      splits.forEach((p, i) => {
        const share = i === splits.length - 1 ? left : Math.round((sp * p.amount) / collected * 100) / 100;
        left -= share;
        add(p.accountId, share);
      });
    } else {
      add(s.accountId, sp);
    }
  }
  return out;
}

/** Invoice total, optionally less its special discount. */
export const saleValue = (s: Pick<SaleInvoice, 'grandTotal' | 'specialDiscount'>, lessSpecial: boolean) =>
  s.grandTotal - (lessSpecial ? s.specialDiscount || 0 : 0);

// ---- Shared on/off switch, remembered per device ----

const KEY = 'amanat_less_special';
const listeners = new Set<() => void>();

function read(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
}

export function setLessSpecial(on: boolean) {
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    /* storage unavailable: still update this session */
  }
  current = on;
  listeners.forEach((l) => l());
}

let current = typeof window === 'undefined' ? true : read();

function subscribe(l: () => void) {
  listeners.add(l);
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) {
      current = read();
      l();
    }
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(l);
    window.removeEventListener('storage', onStorage);
  };
}

/** [lessSpecial, setLessSpecial] — shared across every screen. */
export function useLessSpecial(): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore(subscribe, () => current, () => true);
  return [on, setLessSpecial];
}
