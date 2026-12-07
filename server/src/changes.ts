// ============================================================================
// Record-level writes and change feed (replaces whole-list replacement).
// ============================================================================
import type { RowDataPacket, PoolConnection } from 'mysql2/promise';
import { getPool } from './db';
import { COLLECTIONS, type CollectionDef } from './collections';
import { applyChange, stableJson, type ChangeBatch } from '../../src/shared/recordSync';
import { checkChange, checkDelete, type Requester } from './authz';

let ready: Promise<unknown> | null = null;
/** Deleted ids, so other devices learn about deletions. Created on first use. */
export const ensureTombstones = () =>
  (ready ??= getPool()
    .query(
      `CREATE TABLE IF NOT EXISTS record_tombstones (
        coll VARCHAR(64) NOT NULL,
        id VARCHAR(64) NOT NULL,
        deleted_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (coll, id),
        INDEX idx_tomb_time (deleted_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    )
    .catch((err) => {
      ready = null;
      throw err;
    }));

const parse = (v: unknown) => (typeof v === 'string' ? JSON.parse(v) : v);

async function writeRow(conn: PoolConnection, def: CollectionDef, obj: any) {
  const cols = ['id', ...def.index.map((i) => i.col), 'data'];
  const colList = cols.map((c) => `\`${c}\``).join(', ');
  const updates = [...def.index.map((i) => i.col), 'data'].map((c) => `\`${c}\` = VALUES(\`${c}\`)`).join(', ');
  await conn.query(
    `INSERT INTO \`${def.table}\` (${colList}) VALUES (${cols.map(() => '?').join(', ')}) ON DUPLICATE KEY UPDATE ${updates}`,
    [obj.id, ...def.index.map((i) => i.get(obj)), JSON.stringify(obj)],
  );
}

export interface ApplyResult {
  rows: any[];
  deleted: string[];
  renamed: { from: string; to: string }[];
  rejected: { id: string; reason: string }[];
}

export async function applyBatch(def: CollectionDef, batch: ChangeBatch, user: Requester, deviceId: string): Promise<ApplyResult> {
  await ensureTombstones();
  const conn = await getPool().getConnection();
  const out: ApplyResult = { rows: [], deleted: [], renamed: [], rejected: [] };
  try {
    await conn.beginTransaction();
    for (const change of batch.upserts || []) {
      if (!change || change.id == null || !change.doc || typeof change.doc !== 'object') continue;
      const id = String(change.id);
      const [found] = await conn.query<RowDataPacket[]>(`SELECT data FROM \`${def.table}\` WHERE id = ? FOR UPDATE`, [id]);
      const existing = found.length ? parse(found[0].data) : null;

      const reason = checkChange(user, def.key, change, existing);
      if (reason) {
        out.rejected.push({ id, reason });
        if (existing) out.rows.push(existing); // send the truth back so the device corrects itself
        continue;
      }

      let next: any;
      if (change.isNew && existing) {
        if (stableJson({ ...existing, _dev: undefined }) === stableJson({ ...change.doc, _dev: undefined }) || existing._dev === deviceId) {
          // Same device sending again (e.g. the reply was lost): treat as an update.
          next = { ...existing, ...change.doc, id, _dev: existing._dev };
        } else {
          // Another device already used this number: keep both, this one gets a suffix.
          let n = 1;
          let newId = '';
          for (;;) {
            newId = `${id}-${String.fromCharCode(65 + n)}`; // -B, -C, …
            const [taken] = await conn.query<RowDataPacket[]>(`SELECT id FROM \`${def.table}\` WHERE id = ?`, [newId]);
            if (!taken.length) break;
            n += 1;
          }
          next = { ...change.doc, id: newId, _dev: deviceId };
          out.renamed.push({ from: id, to: newId });
        }
      } else {
        next = applyChange(def.key, existing, change);
        if (!existing) next._dev = deviceId;
      }
      await writeRow(conn, def, next);
      await conn.query(`DELETE FROM record_tombstones WHERE coll = ? AND id = ?`, [def.key, next.id]);
      out.rows.push(next);
    }
    for (const rawId of batch.deletes || []) {
      const id = String(rawId);
      const [found] = await conn.query<RowDataPacket[]>(`SELECT data FROM \`${def.table}\` WHERE id = ? FOR UPDATE`, [id]);
      const existing = found.length ? parse(found[0].data) : null;
      const reason = checkDelete(user, def.key, existing);
      if (reason) {
        out.rejected.push({ id, reason });
        if (existing) out.rows.push(existing);
        continue;
      }
      await conn.query(`DELETE FROM \`${def.table}\` WHERE id = ?`, [id]);
      await conn.query(
        `INSERT INTO record_tombstones (coll, id, deleted_at) VALUES (?, ?, CURRENT_TIMESTAMP(3)) ON DUPLICATE KEY UPDATE deleted_at = CURRENT_TIMESTAMP(3)`,
        [def.key, id],
      );
      out.deleted.push(id);
    }
    await conn.commit();
    return out;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

/** Everything changed since `sinceMs` (server clock), for devices to catch up. */
export async function changesSince(sinceMs: number) {
  await ensureTombstones();
  const pool = getPool();
  const [[clock]] = await pool.query<RowDataPacket[]>(`SELECT ROUND(UNIX_TIMESTAMP(NOW(3)) * 1000) AS now`);
  const cursor = Number(clock.now);
  // updated_at has 1-second precision: look back 2 s; applying a row twice is harmless.
  const from = Math.max(0, sinceMs / 1000 - 2);
  const changed: Record<string, any[]> = {};
  for (const def of COLLECTIONS) {
    const [rows] = await pool.query<RowDataPacket[]>(`SELECT data FROM \`${def.table}\` WHERE updated_at >= FROM_UNIXTIME(?)`, [from]);
    if (rows.length) changed[def.key] = rows.map((r) => parse(r.data));
  }
  const [tombs] = await pool.query<RowDataPacket[]>(`SELECT coll, id FROM record_tombstones WHERE deleted_at >= FROM_UNIXTIME(?)`, [from]);
  const deleted: Record<string, string[]> = {};
  for (const t of tombs) (deleted[t.coll] ||= []).push(t.id);
  return { cursor, changed, deleted };
}

/** Current server clock in ms (cursor for a fresh full load). */
export async function serverNowMs(): Promise<number> {
  const [[clock]] = await getPool().query<RowDataPacket[]>(`SELECT ROUND(UNIX_TIMESTAMP(NOW(3)) * 1000) AS now`);
  return Number(clock.now);
}
