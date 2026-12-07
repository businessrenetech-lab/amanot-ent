// ============================================================================
// Frontend <-> backend sync + auth layer.
//
// - Public storefront reads products via /api/public/catalog (no login).
// - Admin (/admin) logs in, gets a JWT, and reads/writes the full state.
// - All writes and /api/state require the Bearer token.
//
//   VITE_API_BASE="http://localhost:8000"  -> API on another origin (dev)
//   VITE_API_BASE=""                        -> same origin as the site
//   (unset, production build)               -> same origin as the site
//   (unset, dev build)                      -> disabled, localStorage only
// ============================================================================

import { diffCollection, mergeRemote, reconcileAfterSave, stableJson } from '../shared/recordSync';

const RAW = import.meta.env.VITE_API_BASE as string | undefined;

/**
 * True when a backend is configured.
 *
 * A production build always talks to its own origin, even when VITE_API_BASE
 * was missing at build time. That variable is baked in by Vite during the
 * build, so a host that rebuilds without it would otherwise ship a site that
 * looks fine but silently never reaches the API ("Backend not configured").
 * Dev builds keep the opt-in behaviour so `npm run dev` works with no backend.
 */
export const API_ENABLED = RAW !== undefined || import.meta.env.PROD;

const BASE = (RAW ?? '').replace(/\/$/, '');
const url = (path: string) => `${BASE}${path}`;

// --- Token storage ----------------------------------------------------------
const TOKEN_KEY = 'amanat_token';

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}
export function setToken(token: string): void {
  try {
    localStorage.setItem(TOKEN_KEY, token);
  } catch {
    /* ignore */
  }
}
export function clearToken(): void {
  try {
    localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* ignore */
  }
}

function authHeaders(json = false): Record<string, string> {
  const h: Record<string, string> = {};
  if (json) h['Content-Type'] = 'application/json';
  const t = getToken();
  if (t) h['Authorization'] = `Bearer ${t}`;
  return h;
}

// --- Types ------------------------------------------------------------------
export interface ServerState {
  staffUsers?: any[];
  products?: any[];
  customers?: any[];
  suppliers?: any[];
  sales?: any[];
  installmentPlans?: any[];
  quotations?: any[];
  supplierRequisitions?: any[];
  purchaseOrders?: any[];
  expenses?: any[];
  smsLogs?: any[];
  stockAdjustments?: any[];
  damageLogs?: any[];
  supplierReturns?: any[];
  ledgerEntries?: any[];
  customerReturns?: any[];
  settings?: any;
  auditConfig?: any;
  masterLists?: {
    brands?: string[];
    categories?: string[];
    expenseCategories?: string[];
    crmGroups?: string[];
    crmLeadSources?: string[];
  };
}

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: 'super_admin' | 'staff';
  assignedBusiness: string;
  permissions: Record<string, boolean>;
}

// --- Auth -------------------------------------------------------------------
export interface LoginResult {
  ok: boolean;
  user?: AuthUser;
  error?: string;
}

export async function login(email: string, password: string): Promise<LoginResult> {
  if (!API_ENABLED) return { ok: false, error: 'Backend not configured' };
  try {
    const res = await fetch(url('/api/auth/login'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    if (!res.ok) {
      return { ok: false, error: res.status === 401 ? 'Invalid email or password' : 'Login failed' };
    }
    const data = await res.json();
    if (data.token) setToken(data.token);
    return { ok: true, user: data.user as AuthUser };
  } catch {
    return { ok: false, error: 'Cannot reach the server' };
  }
}

/** Validate the stored token; returns the current user or null. */
export async function fetchMe(): Promise<AuthUser | null> {
  if (!API_ENABLED || !getToken()) return null;
  try {
    const res = await fetch(url('/api/auth/me'), { headers: authHeaders() });
    if (!res.ok) return null;
    const data = await res.json();
    return data.user as AuthUser;
  } catch {
    return null;
  }
}

export function logout(): void {
  clearToken();
}

/** Super-admin: create a new staff login. Returns the created StaffUser or an error. */
export async function createStaffUser(payload: {
  name: string;
  email: string;
  password: string;
  assignedBusiness: string;
  role: 'super_admin' | 'staff';
  permissions: Record<string, boolean>;
}): Promise<{ ok: boolean; user?: AuthUser; error?: string }> {
  if (!API_ENABLED) return { ok: false, error: 'Backend not configured' };
  try {
    const res = await fetch(url('/api/admin/users'), {
      method: 'POST',
      headers: authHeaders(true),
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      const map: Record<string, string> = {
        email_exists: 'That email already has a login',
        forbidden: 'Only a Super Admin can create users',
        missing_fields: 'Name, email and password are required',
      };
      return { ok: false, error: map[body.error] || 'Could not create user' };
    }
    const data = await res.json();
    return { ok: true, user: data.user as AuthUser };
  } catch {
    return { ok: false, error: 'Cannot reach the server' };
  }
}

// --- Full state (authenticated) --------------------------------------------
export async function fetchState(): Promise<ServerState | null> {
  if (!API_ENABLED) return null;
  try {
    const res = await fetch(url('/api/state'), { headers: authHeaders() });
    if (!res.ok) return null;
    return (await res.json()) as ServerState;
  } catch {
    return null;
  }
}

// --- Public catalog (storefront) -------------------------------------------
export async function fetchPublicCatalog(): Promise<ServerState | null> {
  if (!API_ENABLED) return null;
  try {
    const res = await fetch(url('/api/public/catalog'));
    if (!res.ok) return null;
    return (await res.json()) as ServerState;
  } catch {
    return null;
  }
}

/** Submit a storefront lead (quotation) without login. */
export function submitPublicQuote(quote: unknown): void {
  if (!API_ENABLED) return;
  fetch(url('/api/public/quote'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(quote),
  }).catch(() => {
    /* ignore */
  });
}

// --- Debounced authenticated writes ----------------------------------------
// Every save is checked. A failed save is remembered (also across a reload, in
// localStorage) and shown to staff, and is sent again before fresh server data
// is loaded at the next login — so work is never silently replaced.

export type SyncProblem = 'auth' | 'server' | 'offline';
export interface SyncStatus {
  /** Save ids ("col:sales", "sing:settings"…) that have not reached the server. */
  pending: string[];
  problem: SyncProblem | null;
}

const PENDING_KEY = 'amanat_unsynced';
const timers: Record<string, ReturnType<typeof setTimeout>> = {};
const lastBody: Record<string, { path: string; body: unknown }> = {};
const listeners = new Set<(s: SyncStatus) => void>();
let status: SyncStatus = { pending: readPending(), problem: null };

function readPending(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(PENDING_KEY) || '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}
function setStatus(next: SyncStatus) {
  status = next;
  try {
    if (next.pending.length) localStorage.setItem(PENDING_KEY, JSON.stringify(next.pending));
    else localStorage.removeItem(PENDING_KEY);
  } catch {
    /* ignore */
  }
  listeners.forEach((l) => l(status));
}
export function getSyncStatus(): SyncStatus {
  return status;
}
export function subscribeSyncStatus(fn: (s: SyncStatus) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

async function put(id: string, path: string, body: unknown): Promise<boolean> {
  let problem: SyncProblem | null = null;
  try {
    const res = await fetch(url(path), { method: 'PUT', headers: authHeaders(true), body: JSON.stringify(body) });
    if (!res.ok) problem = res.status === 401 ? 'auth' : 'server';
  } catch {
    problem = 'offline';
  }
  if (!problem) confirmed[id] = stableJson(body);
  return settle(id, problem);
}

function settle(id: string, problem: SyncProblem | null): boolean {
  const pending = status.pending.filter((p) => p !== id);
  if (problem) {
    setStatus({ pending: [...pending, id], problem: status.problem === 'auth' ? 'auth' : problem });
    return false;
  }
  setStatus({ pending, problem: pending.length ? status.problem : null });
  return true;
}

// What the server last confirmed for each settings / master-list save, so data
// that was just loaded from the server is not sent straight back.
const confirmed: Record<string, string> = {};
export function primeSaved(kind: 'sing' | 'ml', key: string, body: unknown) {
  confirmed[`${kind}:${key}`] = stableJson(body);
}

function debouncedPut(id: string, path: string, body: unknown, delay = 700) {
  if (!API_ENABLED || !getToken()) return;
  if (confirmed[id] === stableJson(body) && !status.pending.includes(id)) return;
  lastBody[id] = { path, body };
  clearTimeout(timers[id]);
  timers[id] = setTimeout(() => {
    delete timers[id];
    void put(id, path, body);
  }, delay);
}

// --- Record-level collection sync -------------------------------------------
// Each list keeps the last copy the server confirmed ("base"). A save sends
// only the difference, so devices never overwrite each other's records.

type Doc = Record<string, unknown>;
export interface CollectionStore {
  get: (key: string) => Doc[] | undefined;
  set: (key: string, list: Doc[]) => void;
  /** Called when the server refused some changes (no permission). */
  onRejected?: (key: string, reasons: string[]) => void;
}

const bases: Record<string, Map<string, Doc>> = {};
let store: CollectionStore | null = null;
const DEVICE_KEY = 'amanat_device';
const deviceId = (() => {
  try {
    let d = localStorage.getItem(DEVICE_KEY);
    if (!d) {
      d = `dev_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
      localStorage.setItem(DEVICE_KEY, d);
    }
    return d;
  } catch {
    return `dev_${Math.random().toString(36).slice(2, 10)}`;
  }
})();
const baseKey = (key: string) => `amanat_base:${key}`;

export function registerCollectionStore(s: CollectionStore | null) {
  store = s;
}

/** Remember the server's copy of a list (after a full load). */
export function primeBase(key: string, list: Doc[]) {
  bases[key] = new Map(list.filter((d) => d && d.id != null).map((d) => [String(d.id), d]));
}

/** After a reload, unsaved lists diff against the base saved when their save failed. */
function baseFor(key: string): Map<string, Doc> {
  if (bases[key]) return bases[key];
  try {
    const saved = localStorage.getItem(baseKey(key));
    if (saved) {
      primeBase(key, JSON.parse(saved));
      return bases[key];
    }
  } catch {
    /* ignore */
  }
  return (bases[key] = new Map());
}
export const hasBase = (key: string) => !!bases[key];

function keepBaseForLater(key: string) {
  try {
    localStorage.setItem(baseKey(key), JSON.stringify([...baseFor(key).values()]));
  } catch {
    /* storage full: the list is still marked unsaved */
  }
}
function dropSavedBase(key: string) {
  try {
    localStorage.removeItem(baseKey(key));
  } catch {
    /* ignore */
  }
}

const sending: Record<string, Promise<boolean> | undefined> = {};

async function sendCollection(key: string, listArg?: Doc[]): Promise<boolean> {
  // One save per list at a time; a newer one waits and then diffs again.
  while (sending[key]) await sending[key];
  const run = (async () => {
    const id = `col:${key}`;
    const list = store?.get(key) ?? listArg ?? (lastBody[id]?.body as Doc[] | undefined);
    if (!list) return settle(id, null);
    const base = baseFor(key);
    const batch = diffCollection(key, base, list);
    if (!batch.upserts.length && !batch.deletes.length) {
      dropSavedBase(key);
      return settle(id, null);
    }
    const sent = new Map(batch.upserts.map((u) => [u.id, u.doc]));
    let problem: SyncProblem | null = null;
    let data: any = null;
    try {
      const res = await fetch(url(`/api/collections/${key}/changes`), {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({ ...batch, deviceId }),
      });
      if (res.ok) data = await res.json();
      else problem = res.status === 401 ? 'auth' : 'server';
    } catch {
      problem = 'offline';
    }
    if (problem || !data) {
      keepBaseForLater(key);
      return settle(id, problem || 'server');
    }
    // The server's copies are the new base; deleted ids leave it.
    for (const r of data.rows || []) base.set(String(r.id), r);
    for (const d of data.deleted || []) base.delete(String(d));
    for (const r of data.renamed || []) base.delete(String(r.from));
    if (store) {
      const now = store.get(key) || [];
      const { list: next, changed } = reconcileAfterSave(now, sent, data.rows || [], data.renamed || []);
      if (changed) store.set(key, next);
    }
    if (data.rejected?.length && store?.onRejected) store.onRejected(key, data.rejected.map((r: any) => r.reason));
    dropSavedBase(key);
    return settle(id, null);
  })();
  sending[key] = run;
  try {
    return await run;
  } finally {
    if (sending[key] === run) sending[key] = undefined;
  }
}

/** Queue a list save (only its changed records are sent). */
export function pushCollection(key: string, data: unknown[]): void {
  if (!API_ENABLED || !getToken()) return;
  const id = `col:${key}`;
  lastBody[id] = { path: `/api/collections/${key}/changes`, body: data };
  clearTimeout(timers[id]);
  timers[id] = setTimeout(() => {
    delete timers[id];
    void sendCollection(key, data as Doc[]);
  }, 700);
}

// --- Change feed: see other devices' work -----------------------------------
let cursor = 0;
let pollTimer: ReturnType<typeof setInterval> | null = null;
let pulling = false;

export function setChangeCursor(ms: number) {
  if (Number.isFinite(ms) && ms > 0) cursor = ms;
}

/** Fetch what other devices changed since the last look and merge it in. */
export async function pullChanges(): Promise<void> {
  if (!API_ENABLED || !getToken() || !store || !cursor || pulling) return;
  pulling = true;
  try {
    const res = await fetch(url(`/api/changes?since=${cursor}`), { headers: authHeaders() });
    if (!res.ok) {
      if (res.status === 401) setStatus({ pending: status.pending, problem: status.pending.length ? 'auth' : status.problem });
      return;
    }
    const data = await res.json();
    const keys = new Set([...Object.keys(data.changed || {}), ...Object.keys(data.deleted || {})]);
    for (const key of keys) {
      if (timers[`col:${key}`] || sending[key]) continue; // a save is on its way; catch up next time
      const local = store.get(key);
      if (!local) continue;
      const merged = mergeRemote(local, baseFor(key), data.changed?.[key] || [], data.deleted?.[key] || []);
      bases[key] = merged.base;
      if (merged.changed) store.set(key, merged.list);
    }
    setChangeCursor(Number(data.cursor));
  } catch {
    /* offline: try again next time */
  } finally {
    pulling = false;
  }
}

export function startChangePolling(everyMs = 20000) {
  stopChangePolling();
  pollTimer = setInterval(() => void pullChanges(), everyMs);
  window.addEventListener('focus', onFocus);
}
export function stopChangePolling() {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = null;
  window.removeEventListener('focus', onFocus);
}
const onFocus = () => void pullChanges();

type BodyProvider = (id: string) => { path: string; body: unknown } | null;
let bodyProvider: BodyProvider | null = null;
/** The app registers where to read current data, so saves can be re-sent after a reload. */
export function setSaveBodyProvider(fn: BodyProvider | null) {
  bodyProvider = fn;
}

/** Send every failed save again, with the latest data for each. */
export async function retryPendingSaves(bodyFor: BodyProvider | null = bodyProvider): Promise<boolean> {
  if (!API_ENABLED || !getToken()) return false;
  const ids = [...status.pending];
  if (!ids.length) return true;
  setStatus({ pending: ids, problem: null });
  let ok = true;
  for (const id of ids) {
    clearTimeout(timers[id]);
    delete timers[id];
    if (id.startsWith('col:')) {
      ok = (await sendCollection(id.slice(4))) && ok;
      continue;
    }
    // Prefer the app's current data; it includes anything changed since the failure.
    const item = bodyFor?.(id) || lastBody[id] || null;
    if (!item) {
      ok = false;
      continue;
    }
    ok = (await put(id, item.path, item.body)) && ok;
  }
  return ok;
}

/** Send queued saves now instead of after the short delay. */
export async function flushQueuedSaves(): Promise<void> {
  const ids = Object.keys(timers);
  await Promise.all(
    ids.map((id) => {
      clearTimeout(timers[id]);
      delete timers[id];
      if (id.startsWith('col:')) return sendCollection(id.slice(4));
      const item = lastBody[id];
      return item ? put(id, item.path, item.body) : Promise.resolve(true);
    })
  );
}

export function pushSingleton(key: string, data: unknown): void {
  debouncedPut(`sing:${key}`, `/api/singletons/${key}`, data);
}
export function pushMasterList(key: string, data: string[]): void {
  debouncedPut(`ml:${key}`, `/api/master-lists/${key}`, data);
}

// --- Attachments (challan copies) -------------------------------------------
export interface UploadedAttachment {
  id: string;
  name: string;
  mime: string;
  size: number;
}

/** Upload a file (already read as a data URL). Returns null when offline or rejected. */
export async function uploadAttachment(name: string, dataUrl: string): Promise<UploadedAttachment | null> {
  if (!API_ENABLED || !getToken()) return null;
  const m = /^data:([^;]+);base64,(.*)$/.exec(dataUrl);
  if (!m) return null;
  try {
    const res = await fetch(url('/api/attachments'), {
      method: 'POST',
      headers: authHeaders(true),
      body: JSON.stringify({ name, mime: m[1], dataBase64: m[2] }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return { id: data.id, name: data.name, mime: data.mime, size: data.size };
  } catch {
    return null;
  }
}

/** Fetch an attachment with the login token and return a temporary object URL. */
export async function openAttachmentUrl(id: string): Promise<string | null> {
  if (!API_ENABLED || !getToken()) return null;
  try {
    const res = await fetch(url(`/api/attachments/${encodeURIComponent(id)}`), { headers: authHeaders() });
    if (!res.ok) return null;
    return URL.createObjectURL(await res.blob());
  } catch {
    return null;
  }
}
