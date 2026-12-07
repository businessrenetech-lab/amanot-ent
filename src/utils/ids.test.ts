import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextDocNumber, uniqueId } from './ids';

const d2026 = new Date(2026, 11, 7);

test('first number of the year starts at 0001', () => {
  assert.equal(nextDocNumber('INV', [], d2026), 'INV-2026-0001');
});

test('continues above the highest used number, ignoring random old ones only by value', () => {
  assert.equal(nextDocNumber('INV', ['INV-2026-0007', 'INV-2026-0003', 'DRAFT-2026-0099'], d2026), 'INV-2026-0008');
  assert.equal(nextDocNumber('INV', ['INV-2026-9897'], d2026), 'INV-2026-9898');
});

test('a new year starts again at 0001', () => {
  assert.equal(nextDocNumber('INV', ['INV-2026-0042'], new Date(2027, 0, 1)), 'INV-2027-0001');
});

test('never returns a number already taken', () => {
  const ids = new Set<string>();
  const list: string[] = [];
  for (let i = 0; i < 500; i++) {
    const id = nextDocNumber('PO', list, d2026);
    assert.ok(!ids.has(id));
    ids.add(id);
    list.push(id);
  }
});

test('uniqueId never repeats inside one millisecond', () => {
  const seen = new Set<string>();
  for (let i = 0; i < 5000; i++) seen.add(uniqueId('DMG'));
  assert.equal(seen.size, 5000);
});
