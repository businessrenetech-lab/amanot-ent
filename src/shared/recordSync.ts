// ============================================================================
// Record-level sync, shared by the browser and the server.
//
// Instead of uploading whole lists (which let one device wipe another's new
// records), a device sends only the records it changed:
//   - new records with the full document,
//   - changed records as `set` (plain fields) and `add` (running totals such
//     as stock or balances, sent as "add this much" so two counters selling at
//     the same time both count),
//   - deleted ids.
// ============================================================================

export interface RecordChange {
  id: string;
  /** The device's full copy (used to create the record, or recreate it if it vanished). */
  doc: Record<string, unknown>;
  /** True when the record did not exist on the server as far as this device knows. */
  isNew?: boolean;
  set?: Record<string, unknown>;
  add?: Record<string, number>;
}

export interface ChangeBatch {
  upserts: RecordChange[];
  deletes: string[];
}

/** Numeric fields that several devices may change at once; synced as deltas. */
export const COUNTER_FIELDS: Record<string, string[]> = {
  products: ['stockQty'],
  customers: ['currentDue', 'totalPurchases'],
  accounts: ['currentBalance'],
  suppliers: ['balance'],
  purchaseOrders: ['paidAmount'],
};

export const stableJson = (v: unknown): string => JSON.stringify(v, (_k, val) => (val === undefined ? null : val));

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** What changed between the last known server copy (`base`) and this device's list. */
export function diffCollection(
  key: string,
  base: Map<string, Record<string, unknown>>,
  current: Array<Record<string, unknown>>
): ChangeBatch {
  const counters = COUNTER_FIELDS[key] || [];
  const upserts: RecordChange[] = [];
  const seen = new Set<string>();
  for (const doc of current) {
    if (!doc || doc.id == null) continue;
    const id = String(doc.id);
    if (seen.has(id)) continue;
    seen.add(id);
    const prev = base.get(id);
    if (!prev) {
      upserts.push({ id, doc, isNew: true });
      continue;
    }
    if (stableJson(prev) === stableJson(doc)) continue;
    const set: Record<string, unknown> = {};
    const add: Record<string, number> = {};
    const keys = new Set([...Object.keys(prev), ...Object.keys(doc)]);
    for (const k of keys) {
      if (k === 'id') continue;
      const a = prev[k];
      const b = doc[k];
      if (stableJson(a) === stableJson(b)) continue;
      if (counters.includes(k) && (typeof b === 'number' || b == null) && (typeof a === 'number' || a == null)) {
        const d = num(b) - num(a);
        if (d !== 0) add[k] = d;
      } else {
        set[k] = b === undefined ? null : b;
      }
    }
    const change: RecordChange = { id, doc };
    if (Object.keys(set).length) change.set = set;
    if (Object.keys(add).length) change.add = add;
    if (change.set || change.add) upserts.push(change);
  }
  const deletes = [...base.keys()].filter((id) => !seen.has(id));
  return { upserts, deletes };
}

/** Server side: the record after applying one change to what is stored now. */
export function applyChange(key: string, existing: Record<string, unknown> | null, change: RecordChange): Record<string, unknown> {
  if (!existing) return { ...change.doc, id: change.id };
  const next: Record<string, unknown> = { ...existing, ...(change.set || {}), id: change.id };
  for (const k of Object.keys(next)) if (next[k] === null && change.set && k in change.set) delete next[k];
  for (const [k, d] of Object.entries(change.add || {})) next[k] = num(existing[k]) + d;
  if (key === 'purchaseOrders' && typeof next.totalCost === 'number') {
    const paid = num(next.paidAmount);
    next.paymentStatus = paid >= (next.totalCost as number) ? 'paid' : paid > 0 ? 'partial' : 'due';
  }
  return next;
}

/** Fields a change touches (for permission checks). */
export function touchedFields(change: RecordChange): { set: string[]; add: string[] } {
  return { set: Object.keys(change.set || {}), add: Object.keys(change.add || {}) };
}

type Doc = Record<string, unknown>;

/**
 * Bring in records other devices changed. A record this device has edited but
 * not yet saved ("dirty": different from the last server copy) is left alone;
 * its own save will merge on the server and come back with the final values.
 */
export function mergeRemote(
  local: Doc[],
  base: Map<string, Doc>,
  rows: Doc[],
  deletedIds: string[]
): { list: Doc[]; base: Map<string, Doc>; changed: boolean } {
  const nextBase = new Map(base);
  const byId = new Map(local.map((d) => [String(d.id), d]));
  const isDirty = (id: string) => {
    const l = byId.get(id);
    const b = base.get(id);
    if (!l) return false;
    if (!b) return true; // created here, not saved yet
    return stableJson(l) !== stableJson(b);
  };
  let changed = false;
  const replaced = new Map<string, Doc>();
  const added: Doc[] = [];
  for (const r of rows) {
    const id = String(r.id);
    if (isDirty(id)) continue;
    nextBase.set(id, r);
    const l = byId.get(id);
    if (!l) {
      added.push(r);
      changed = true;
    } else if (stableJson(l) !== stableJson(r)) {
      replaced.set(id, r);
      changed = true;
    }
  }
  const gone = new Set<string>();
  for (const id of deletedIds) {
    if (isDirty(id)) continue;
    nextBase.delete(id);
    if (byId.has(id)) {
      gone.add(id);
      changed = true;
    }
  }
  if (!changed) return { list: local, base: nextBase, changed };
  const list = [...added, ...local.filter((d) => !gone.has(String(d.id))).map((d) => replaced.get(String(d.id)) || d)];
  return { list, base: nextBase, changed };
}

/**
 * After a save: take the server's final copy of each record, unless the user
 * changed it again while the save was on its way (that edit is sent next).
 * Records the server renamed (number already taken) move to their new id.
 */
export function reconcileAfterSave(
  local: Doc[],
  sent: Map<string, Doc>,
  rows: Doc[],
  renamed: { from: string; to: string }[]
): { list: Doc[]; changed: boolean } {
  const rowById = new Map(rows.map((r) => [String(r.id), r]));
  const renameTo = new Map(renamed.map((r) => [r.from, r.to]));
  let changed = false;
  const list = local.map((d) => {
    const id = String(d.id);
    const untouched = sent.has(id) && stableJson(sent.get(id)) === stableJson(d);
    if (!untouched) return d;
    const target = renameTo.get(id) || id;
    const r = rowById.get(target);
    if (!r || stableJson(r) === stableJson(d)) return d;
    changed = true;
    return r;
  });
  return { list, changed };
}
