// Record numbers and internal ids that never repeat.
//
// Document numbers (invoices, purchase orders, quotes…) are sequential per
// year, e.g. INV-2026-0001, INV-2026-0002 — and on 1 January a new year starts
// at 0001. The next number is one above the highest already used, so it can
// never clash with a record on this device.

const pad = (n: number, width: number) => String(n).padStart(width, '0');

/** Next sequential number for `prefix` this year, e.g. nextDocNumber('INV', ids) -> "INV-2026-0042". */
export function nextDocNumber(prefix: string, existingIds: Iterable<string>, now: Date = new Date(), width = 4): string {
  const year = now.getFullYear();
  const head = `${prefix}-${year}-`;
  let max = 0;
  const taken = new Set<string>();
  for (const id of existingIds) {
    if (!id) continue;
    taken.add(id);
    if (!id.startsWith(head)) continue;
    const m = /^(\d+)/.exec(id.slice(head.length));
    if (m) max = Math.max(max, Number(m[1]));
  }
  let n = max + 1;
  while (taken.has(`${head}${pad(n, width)}`)) n += 1;
  return `${head}${pad(n, width)}`;
}

let counter = 0;
/** Internal id that is unique even when many are made in the same millisecond. */
export function uniqueId(prefix: string): string {
  counter = (counter + 1) % 1_679_616; // 36^4
  return `${prefix}_${Date.now().toString(36)}${counter.toString(36).padStart(4, '0')}${Math.random().toString(36).slice(2, 6)}`;
}
