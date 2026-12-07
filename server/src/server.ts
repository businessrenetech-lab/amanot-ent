// ============================================================================
// Express API server for the Amanat Business Platform.
//
//   Public:
//     GET  /api/health                     -> { ok, db }
//     GET  /api/public/catalog             -> products + settings + master lists
//     POST /api/public/quote               -> store a storefront lead (quotation)
//     POST /api/auth/login                 -> { token, user }
//
//   Authenticated (Bearer token):
//     GET  /api/auth/me                    -> current StaffUser
//     GET  /api/state                      -> full app state (all collections)
//     POST /api/collections/:key/changes   -> record changes { upserts, deletes, deviceId }
//     GET  /api/changes?since=ms           -> records changed / deleted since a cursor
//     PUT  /api/collections/:key           -> 410 (whole-list replace is switched off)
//     PUT  /api/singletons/:key            -> upsert settings | auditConfig
//     PUT  /api/master-lists/:key          -> upsert a master list (body: array)
//     POST /api/attachments                -> store a file { name, mime, dataBase64 } -> { id }
//     GET  /api/attachments/:id            -> the file bytes
//
// In production it also serves the built Vite frontend from /dist with an SPA
// fallback, so a single "Setup Node.js App" on Hostinger runs both the API and
// the site on one origin.
// ============================================================================
import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { getPool } from './db';
import { publicProducts, publicSettings } from './publicView';
import { applyBatch, changesSince, serverNowMs } from './changes';
import { STAFF_SETTINGS_FIELDS, type Requester } from './authz';
import {
  getAllState,
  replaceCollection,
  setSingleton,
  getCollectionItems,
  getSingleton,
  upsertItem,
  getItemById,
} from './repo';
import {
  COLLECTION_BY_KEY,
  MASTER_LIST_KEYS,
  SINGLETON_KEYS,
} from './collections';
import {
  findAuthUserByEmail,
  getStaffProfile,
  hashPassword,
  requireAuth,
  signToken,
  upsertAuthUser,
  verifyPassword,
  type AuthedRequest,
} from './auth';

const app = express();
const PORT = Number(process.env.PORT || 8000);
const DIST_DIR = resolve(process.cwd(), 'dist');

app.use(express.json({ limit: '25mb' }));

// --- CORS (needed only for dev, when the Vite site runs on a different port) ---
const CORS_ORIGIN = process.env.CORS_ORIGIN || '*';
app.use((req: Request, res: Response, next: NextFunction) => {
  res.header('Access-Control-Allow-Origin', CORS_ORIGIN);
  res.header('Access-Control-Allow-Methods', 'GET, PUT, POST, DELETE, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

// small wrapper so async route errors return 500 instead of hanging
const wrap =
  (fn: (req: Request, res: Response) => Promise<unknown>) =>
  (req: Request, res: Response) =>
    fn(req, res).catch((err) => {
      console.error(`${req.method} ${req.path} failed:`, err);
      res.status(500).json({ error: 'internal_error', message: String(err?.message || err) });
    });

// ---------------------------------------------------------------------------
// Public routes
// ---------------------------------------------------------------------------
app.get(
  '/api/health',
  wrap(async (_req, res) => {
    let db = false;
    try {
      await getPool().query('SELECT 1');
      db = true;
    } catch {
      db = false;
    }
    res.json({ ok: true, db });
  }),
);

// Storefront needs products + display settings only: no costs, suppliers, stock or SMS keys.
app.get(
  '/api/public/catalog',
  wrap(async (_req, res) => {
    const [products, settings, brands, categories] = await Promise.all([
      getCollectionItems(COLLECTION_BY_KEY['products']),
      getSingleton('settings'),
      getSingleton('brands'),
      getSingleton('categories'),
    ]);
    res.json({ products: publicProducts(products, settings), settings: publicSettings(settings), masterLists: { brands, categories } });
  }),
);

// Storefront "Get a Quote" — stores a lead without requiring login.
app.post(
  '/api/public/quote',
  wrap(async (req, res) => {
    const q = req.body;
    if (!q || typeof q !== 'object' || !q.id) {
      return res.status(400).json({ error: 'invalid_quotation' });
    }
    // Visitors may only add new leads, never overwrite an existing record.
    const def = COLLECTION_BY_KEY['quotations'];
    if (await getItemById(def, String(q.id))) return res.status(409).json({ error: 'exists' });
    await upsertItem(def, { ...q, id: String(q.id), source: 'website_inquiry' });
    res.json({ ok: true, id: q.id });
  }),
);

app.post(
  '/api/auth/login',
  wrap(async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    if (!email || !password) return res.status(400).json({ error: 'missing_credentials' });

    const authUser = await findAuthUserByEmail(email);
    if (!authUser || !authUser.active) return res.status(401).json({ error: 'invalid_login' });

    const ok = await verifyPassword(password, authUser.password_hash);
    if (!ok) return res.status(401).json({ error: 'invalid_login' });

    const profile = await getStaffProfile(authUser.staff_user_id);
    if (!profile) return res.status(500).json({ error: 'missing_profile' });

    const token = signToken({ sub: authUser.staff_user_id, email });
    res.json({ token, user: profile });
  }),
);

// ---------------------------------------------------------------------------
// Authenticated routes
// ---------------------------------------------------------------------------
app.get(
  '/api/auth/me',
  requireAuth,
  wrap(async (req: AuthedRequest, res) => {
    const profile = await getStaffProfile(req.auth!.sub);
    if (!profile) return res.status(404).json({ error: 'not_found' });
    res.json({ user: profile });
  }),
);

app.get(
  '/api/state',
  requireAuth,
  wrap(async (_req, res) => {
    // Cursor first, so nothing written while the state is read is missed by the next /api/changes.
    const cursor = await serverNowMs();
    const state = await getAllState();
    res.json({ ...state, _cursor: cursor });
  }),
);

/** The signed-in user's current profile (role + permissions), checked on every write. */
async function requester(req: AuthedRequest): Promise<Requester | null> {
  const p = await getStaffProfile(req.auth!.sub);
  if (!p) return null;
  return {
    id: String(p.id),
    role: p.role === 'super_admin' ? 'super_admin' : 'staff',
    assignedBusiness: p.assignedBusiness || 'all',
    permissions: p.permissions || {},
  };
}

// Record-level changes: only what this device changed, checked per record.
app.post(
  '/api/collections/:key/changes',
  requireAuth,
  wrap(async (req: AuthedRequest, res) => {
    const def = COLLECTION_BY_KEY[req.params.key];
    if (!def) return res.status(404).json({ error: 'unknown_collection', key: req.params.key });
    const user = await requester(req);
    if (!user) return res.status(401).json({ error: 'unauthorized' });
    const body = req.body || {};
    if (!Array.isArray(body.upserts) || !Array.isArray(body.deletes)) return res.status(400).json({ error: 'expected_batch' });
    const result = await applyBatch(def, { upserts: body.upserts, deletes: body.deletes }, user, String(body.deviceId || 'unknown'));
    res.json({ ok: true, key: def.key, ...result });
  }),
);

// What changed since a cursor, so every device sees the others' work.
app.get(
  '/api/changes',
  requireAuth,
  wrap(async (req, res) => {
    const since = Number(req.query.since);
    if (!Number.isFinite(since) || since <= 0) return res.status(400).json({ error: 'bad_since' });
    res.json(await changesSince(since));
  }),
);

// Create a new staff login (super-admin only). Also creates the RBAC profile.
app.post(
  '/api/admin/users',
  requireAuth,
  wrap(async (req: AuthedRequest, res) => {
    const requester = await getStaffProfile(req.auth!.sub);
    if (!requester || requester.role !== 'super_admin') {
      return res.status(403).json({ error: 'forbidden' });
    }
    const { name, email, password, assignedBusiness, permissions, role } = req.body || {};
    if (!name || !email || !password) {
      return res.status(400).json({ error: 'missing_fields' });
    }
    const normEmail = String(email).trim().toLowerCase();
    if (await findAuthUserByEmail(normEmail)) {
      return res.status(409).json({ error: 'email_exists' });
    }
    const staffId = `usr_${Date.now()}`;
    const staffUser = {
      id: staffId,
      name: String(name),
      email: normEmail,
      role: role === 'super_admin' ? 'super_admin' : 'staff',
      assignedBusiness: assignedBusiness || 'all',
      permissions: permissions || {
        canViewGlobalReports: false,
        canManageAuditConfig: false,
        canManageInventory: true,
        canManagePOS: true,
        canManageExpenses: false,
        canManageCRM: true,
        canManageRBAC: false,
      },
    };
    await upsertItem(COLLECTION_BY_KEY['staffUsers'], staffUser);
    await upsertAuthUser({
      id: `auth_${staffId}`,
      email: normEmail,
      passwordHash: await hashPassword(String(password)),
      staffUserId: staffId,
    });
    res.json({ ok: true, user: staffUser });
  }),
);

// Whole-list replacement let one device wipe another's new records. It is
// switched off; devices send record changes to /api/collections/:key/changes.
app.put('/api/collections/:key', requireAuth, (_req: Request, res: Response) => {
  res.status(410).json({ error: 'replaced_by_record_changes', hint: 'Reload the page to get the current version.' });
});

app.put(
  '/api/singletons/:key',
  requireAuth,
  wrap(async (req, res) => {
    if (!(SINGLETON_KEYS as readonly string[]).includes(req.params.key))
      return res.status(404).json({ error: 'unknown_singleton', key: req.params.key });
    const user = await requester(req as AuthedRequest);
    if (!user) return res.status(401).json({ error: 'unauthorized' });
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) return res.status(400).json({ error: 'expected_object' });
    if (user.role !== 'super_admin') {
      if (req.params.key === 'auditConfig') {
        if (!user.permissions.canManageAuditConfig) return res.status(403).json({ error: 'no_permission' });
      } else {
        // Staff may only save automatic bookkeeping flags; everything else stays as stored.
        const current = (await getSingleton('settings')) || {};
        const next = { ...current };
        for (const f of STAFF_SETTINGS_FIELDS) if (f in req.body) next[f] = req.body[f];
        await setSingleton('settings', next);
        return res.json({ ok: true, key: 'settings', limited: true });
      }
    }
    await setSingleton(req.params.key, req.body);
    res.json({ ok: true, key: req.params.key });
  }),
);

app.put(
  '/api/master-lists/:key',
  requireAuth,
  wrap(async (req, res) => {
    if (!(MASTER_LIST_KEYS as readonly string[]).includes(req.params.key))
      return res.status(404).json({ error: 'unknown_master_list', key: req.params.key });
    if (!Array.isArray(req.body)) return res.status(400).json({ error: 'expected_array' });
    await setSingleton(req.params.key, req.body);
    res.json({ ok: true, key: req.params.key, count: req.body.length });
  }),
);

// --- Attachments (challan copies) ------------------------------------------
const ATTACHMENT_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);
const ATTACHMENT_MAX_BYTES = 8 * 1024 * 1024;
let attachmentsReady: Promise<unknown> | null = null;
const ensureAttachmentsTable = () =>
  (attachmentsReady ??= getPool()
    .query(
      `CREATE TABLE IF NOT EXISTS attachments (
        id VARCHAR(64) PRIMARY KEY,
        name VARCHAR(255),
        mime VARCHAR(100) NOT NULL,
        size_bytes INT NOT NULL,
        content LONGBLOB NOT NULL,
        created_by VARCHAR(64),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    )
    .catch((err) => {
      attachmentsReady = null;
      throw err;
    }));

app.post(
  '/api/attachments',
  requireAuth,
  wrap(async (req: AuthedRequest, res) => {
    const mime = String(req.body?.mime || '');
    const name = String(req.body?.name || 'file').slice(0, 255);
    const b64 = String(req.body?.dataBase64 || '');
    if (!ATTACHMENT_TYPES.has(mime)) return res.status(400).json({ error: 'unsupported_type' });
    const bytes = Buffer.from(b64, 'base64');
    if (!bytes.length) return res.status(400).json({ error: 'empty_file' });
    if (bytes.length > ATTACHMENT_MAX_BYTES) return res.status(413).json({ error: 'too_large' });
    await ensureAttachmentsTable();
    const id = `att_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    await getPool().query(
      'INSERT INTO attachments (id, name, mime, size_bytes, content, created_by) VALUES (?, ?, ?, ?, ?, ?)',
      [id, name, mime, bytes.length, bytes, req.auth!.sub],
    );
    res.json({ ok: true, id, name, mime, size: bytes.length });
  }),
);

app.get(
  '/api/attachments/:id',
  requireAuth,
  wrap(async (req, res) => {
    await ensureAttachmentsTable();
    const [rows] = await getPool().query('SELECT name, mime, content FROM attachments WHERE id = ?', [req.params.id]);
    const row = (rows as any[])[0];
    if (!row) return res.status(404).json({ error: 'not_found' });
    res.setHeader('Content-Type', row.mime);
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(row.name || 'file')}"`);
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.send(row.content);
  }),
);

// --- Serve the built frontend (production) with SPA fallback ---------------
if (existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
  app.get('*', (req: Request, res: Response, next: NextFunction) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(resolve(DIST_DIR, 'index.html'));
  });
  console.log(`Serving frontend from ${DIST_DIR}`);
} else {
  console.log('No dist/ build found — running API only (use `npm run build` for production).');
}

app.listen(PORT, () => {
  console.log(`Amanat API listening on http://localhost:${PORT}`);
});
