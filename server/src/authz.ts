// ============================================================================
// Server-side permission checks. The screens already hide what a user may not
// use; these rules make the server refuse it too, so a staff login cannot
// change data outside its role by calling the API directly.
// ============================================================================
import type { RecordChange } from '../../src/shared/recordSync';

export interface Requester {
  id: string;
  role: 'super_admin' | 'staff';
  assignedBusiness: string;
  permissions: Record<string, boolean>;
}

type Perm =
  | 'canManagePOS'
  | 'canManageInventory'
  | 'canManageExpenses'
  | 'canManageCRM'
  | 'canManageRBAC'
  | 'canManageAuditConfig'
  | 'canViewGlobalReports';

/** Who may write each list (any one of the permissions is enough). */
const WRITE: Record<string, Perm[] | 'any'> = {
  products: ['canManageInventory'],
  customers: ['canManagePOS', 'canManageCRM'],
  suppliers: ['canManageInventory'],
  sales: ['canManagePOS', 'canManageCRM'],
  installmentPlans: ['canManagePOS', 'canManageCRM'],
  quotations: ['canManagePOS', 'canManageCRM'],
  supplierRequisitions: ['canManageInventory'],
  purchaseOrders: ['canManageInventory'],
  expenses: ['canManageExpenses'],
  smsLogs: 'any',
  stockAdjustments: ['canManageInventory'],
  damageLogs: ['canManageInventory'],
  supplierReturns: ['canManageInventory'],
  customerReturns: ['canManagePOS'],
  accounts: ['canManageExpenses'],
  accountTransfers: ['canManageExpenses'],
  supplierPayments: ['canManageInventory'],
  ledgerEntries: ['canManagePOS', 'canManageCRM'],
  staffUsers: ['canManageRBAC'],
};

/**
 * Side effects other screens are allowed to cause: a sale lowers stock and
 * moves money, a purchase raises stock, a payment changes balances. These are
 * running-total changes only (no other field, no create or delete).
 */
const SIDE_EFFECT: Record<string, { fields: string[]; perms: Perm[] }> = {
  products: { fields: ['stockQty'], perms: ['canManagePOS', 'canManageCRM'] },
  accounts: { fields: ['currentBalance'], perms: ['canManagePOS', 'canManageCRM', 'canManageInventory'] },
  customers: { fields: ['currentDue', 'totalPurchases'], perms: ['canManagePOS', 'canManageCRM'] },
  suppliers: { fields: ['balance'], perms: ['canManageExpenses'] },
};

const has = (u: Requester, perms: Perm[]) => perms.some((p) => !!u.permissions?.[p]);

const inScope = (u: Requester, business: unknown) =>
  u.assignedBusiness === 'all' || business == null || business === 'all' || business === u.assignedBusiness;

/** null when allowed, otherwise a short reason. */
export function checkChange(u: Requester, key: string, change: RecordChange, existing: Record<string, unknown> | null): string | null {
  if (u.role === 'super_admin') return null;

  if (key === 'staffUsers') {
    if (!has(u, ['canManageRBAC'])) return 'no_permission';
    const target = existing || change.doc;
    if (target?.role === 'super_admin' || change.doc?.role === 'super_admin' || change.set?.role === 'super_admin') return 'super_admin_only';
    if (change.id === u.id && (change.set?.permissions !== undefined || change.set?.role !== undefined || change.set?.assignedBusiness !== undefined)) return 'cannot_change_own_access';
    return null;
  }

  // Business scope: a one-business login only touches that business's records.
  if (!inScope(u, existing?.business) || !inScope(u, change.doc?.business) || !inScope(u, change.set?.business)) return 'other_business';

  const rule = WRITE[key];
  if (!rule) return 'unknown_list';
  if (rule === 'any' || has(u, rule)) return null;

  const side = SIDE_EFFECT[key];
  if (side && existing && !change.isNew && has(u, side.perms)) {
    const setKeys = Object.keys(change.set || {});
    const addKeys = Object.keys(change.add || {});
    if (setKeys.length === 0 && addKeys.length > 0 && addKeys.every((k) => side.fields.includes(k))) return null;
  }
  return 'no_permission';
}

export function checkDelete(u: Requester, key: string, existing: Record<string, unknown> | null): string | null {
  if (u.role === 'super_admin') return null;
  if (key === 'staffUsers') return 'super_admin_only';
  if (existing && !inScope(u, existing.business)) return 'other_business';
  const rule = WRITE[key];
  if (!rule) return 'unknown_list';
  if (rule === 'any' || has(u, rule)) return null;
  return 'no_permission';
}

/** Settings fields any logged-in user may save (bookkeeping flags set automatically). */
export const STAFF_SETTINGS_FIELDS = ['catalogImports', 'imagesFilled', 'imageFillVersion'];
