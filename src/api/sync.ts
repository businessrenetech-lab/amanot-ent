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
  const pending = status.pending.filter((p) => p !== id);
  if (problem) {
    setStatus({ pending: [...pending, id], problem: status.problem === 'auth' ? 'auth' : problem });
    return false;
  }
  setStatus({ pending, problem: pending.length ? status.problem : null });
  return true;
}

function debouncedPut(id: string, path: string, body: unknown, delay = 700) {
  if (!API_ENABLED || !getToken()) return;
  lastBody[id] = { path, body };
  clearTimeout(timers[id]);
  timers[id] = setTimeout(() => {
    delete timers[id];
    void put(id, path, body);
  }, delay);
}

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
    // Prefer the app's current data; it includes anything changed since the failure.
    const item = bodyFor?.(id) || lastBody[id] || null;
    if (!item) {
      ok = false;
      continue;
    }
    clearTimeout(timers[id]);
    ok = (await put(id, item.path, item.body)) && ok;
  }
  return ok;
}

/** Wait for queued saves to be sent now instead of after the debounce. */
export async function flushQueuedSaves(): Promise<void> {
  const ids = Object.keys(timers);
  await Promise.all(
    ids.map((id) => {
      clearTimeout(timers[id]);
      delete timers[id];
      const item = lastBody[id];
      return item ? put(id, item.path, item.body) : Promise.resolve(true);
    })
  );
}

export function pushCollection(key: string, data: unknown[]): void {
  debouncedPut(`col:${key}`, `/api/collections/${key}`, data);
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
