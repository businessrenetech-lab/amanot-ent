import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkChange, checkDelete, type Requester } from './authz';

const staff = (perms: Record<string, boolean>, business = 'all', id = 'u2'): Requester => ({ id, role: 'staff', assignedBusiness: business, permissions: perms });
const admin: Requester = { id: 'u1', role: 'super_admin', assignedBusiness: 'all', permissions: {} };
const sale = { id: 'INV-1', business: 'amanot_electronics', total: 5 };

test('super admin may do anything', () => {
  assert.equal(checkChange(admin, 'staffUsers', { id: 'u2', doc: { id: 'u2', role: 'super_admin' }, set: { role: 'super_admin' } }, { id: 'u2', role: 'staff' }), null);
});

test('a staff login cannot make itself or anyone super admin, nor edit its own access', () => {
  const rbac = staff({ canManageRBAC: true });
  assert.equal(checkChange(rbac, 'staffUsers', { id: 'u2', doc: { id: 'u2', role: 'super_admin' }, set: { role: 'super_admin' } }, { id: 'u2', role: 'staff' }), 'super_admin_only');
  assert.equal(checkChange(rbac, 'staffUsers', { id: 'u2', doc: { id: 'u2' }, set: { permissions: { canManageRBAC: true } } }, { id: 'u2', role: 'staff' }), 'cannot_change_own_access');
  assert.equal(checkChange(staff({ canManagePOS: true }), 'staffUsers', { id: 'u3', doc: { id: 'u3' }, set: { name: 'x' } }, { id: 'u3', role: 'staff' }), 'no_permission');
  assert.equal(checkDelete(rbac, 'staffUsers', { id: 'u3' }), 'super_admin_only');
});

test('POS staff can sell (stock and balances move) but cannot edit products or prices', () => {
  const pos = staff({ canManagePOS: true });
  assert.equal(checkChange(pos, 'sales', { id: 'INV-1', doc: sale, isNew: true }, null), null);
  assert.equal(checkChange(pos, 'products', { id: 'p1', doc: { id: 'p1' }, add: { stockQty: -1 } }, { id: 'p1', business: 'amanot_electronics' }), null);
  assert.equal(checkChange(pos, 'accounts', { id: 'a1', doc: { id: 'a1' }, add: { currentBalance: 500 } }, { id: 'a1', business: 'all' }), null);
  assert.equal(checkChange(pos, 'products', { id: 'p1', doc: { id: 'p1' }, set: { retailPrice: 1 } }, { id: 'p1' }), 'no_permission');
  assert.equal(checkChange(pos, 'products', { id: 'p9', doc: { id: 'p9' }, isNew: true }, null), 'no_permission');
  assert.equal(checkChange(pos, 'expenses', { id: 'e1', doc: { id: 'e1' }, isNew: true }, null), 'no_permission');
});

test('a one-business login cannot touch the other business', () => {
  const ent = staff({ canManagePOS: true }, 'amanot_enterprise');
  assert.equal(checkChange(ent, 'sales', { id: 'INV-1', doc: sale, isNew: true }, null), 'other_business');
  assert.equal(checkDelete(ent, 'sales', sale), 'other_business');
  assert.equal(checkChange(ent, 'sales', { id: 'INV-2', doc: { ...sale, business: 'amanot_enterprise' }, isNew: true }, null), null);
});
