import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ShippedRow } from './csv.ts';
import { approvalWarnings, isApproved, miniText } from './loading.ts';
import { csvCell, SHIPPED_COLUMNS, shippedCsv } from './csv.ts';

test('approved only with a time', () => {
  assert.equal(isApproved({ approved_at: null }), false);
  assert.equal(isApproved({ approved_at: '2026-12-17T10:00:00.000Z' }), true);
});

test('approval warnings', () => {
  assert.deepEqual(approvalWarnings({ rfid_seal_number: null, pallet_count: 0 }, 21, 0), ['noSeal', 'noPallets']);
  assert.deepEqual(approvalWarnings({ rfid_seal_number: 'SEAL1', pallet_count: 22 }, 21, 2), ['overCapacity', 'notColdStored']);
  assert.deepEqual(approvalWarnings({ rfid_seal_number: 'SEAL1', pallet_count: 21 }, 21, 0), []);
  assert.deepEqual(approvalWarnings({ rfid_seal_number: '  ', pallet_count: 5 }, 21, 0), ['noSeal']);
});

test('mini pallet text', () => {
  assert.equal(miniText(null), 'Mini pallet');
  assert.equal(miniText('GPS logger'), 'Mini pallet: GPS logger');
});

test('shipped sheet', () => {
  const row: ShippedRow = {
    container: 'DEMU1234567',
    country: 'Netherlands',
    buyer: 'Fresh, "BV"',
    loadingDate: '17 Dec 2026',
    approvedBy: 'Sanjay Pawar',
    approvedAt: '17 Dec 2026, 18:00',
    pallets: 20,
    boxes: 2000,
    farmers: 'Sunil Kadam; रमेश पाटील',
    lots: 'L-0001; L-0003',
    seal: '12345678',
    phyto: '',
    invoice: '000123',
  };
  const csv = shippedCsv([row]);
  assert.ok(csv.startsWith('\uFEFF'));
  for (const part of ['"Fresh, ""BV"""', '="000123"', '="12345678"', 'रमेश']) assert.ok(csv.includes(part), part);
  const lines = csv.split('\r\n');
  assert.ok(lines.includes(SHIPPED_COLUMNS.map(([, h]) => `"${h}"`).join(',')));
  assert.equal(SHIPPED_COLUMNS.length, 13);
  assert.ok(csv.endsWith('"Containers",1'));
});

test('csv cell keeps leading zeros and long digits as text', () => {
  assert.equal(csvCell('01'), '="01"');
  assert.equal(csvCell(5), '5');
  assert.equal(csvCell('a"b'), '"a""b"');
});

// ---------------------------------------------------------------------------
// Positions in the container (owner, Dec 2026: 21 by default, not fixed).

import { capacityOf, choosePosition, positionCells, DEFAULT_CAPACITY } from './loading.ts';

test('capacity: 21 unless the container says otherwise', () => {
  assert.equal(DEFAULT_CAPACITY, 21);
  assert.equal(capacityOf({ pallet_capacity: null }), 21);
  assert.equal(capacityOf({}), 21);
  assert.equal(capacityOf({ pallet_capacity: 20 }), 20);
  assert.equal(capacityOf({ pallet_capacity: 0 }), 21);
});

test('cells: one per position, filled ones carry their pallet', () => {
  const cells = positionCells(4, [{ pallet_position: 2, pallet_id: 'P2' }]);
  assert.deepEqual(cells.map((c) => [c.position, c.pallet?.pallet_id ?? null]), [[1, null], [2, 'P2'], [3, null], [4, null]]);
});

test('cells: a pallet past the last position still shows (over capacity)', () => {
  const cells = positionCells(2, [{ pallet_position: 1, pallet_id: 'A' }, { pallet_position: 3, pallet_id: 'C' }]);
  assert.deepEqual(cells.map((c) => c.position), [1, 2, 3]);
  assert.equal(cells[2].pallet?.pallet_id, 'C');
});

test('position: the spot tapped wins when free', () => {
  assert.equal(choosePosition([{ pallet_position: 1 }], '7', 5), 5);
});

test('position: else the pallet number, when free', () => {
  assert.equal(choosePosition([{ pallet_position: 1 }], '7', null), 7);
});

test('position: else the first free spot from the front', () => {
  assert.equal(choosePosition([{ pallet_position: 1 }, { pallet_position: 3 }], '1', null), 2);
  assert.equal(choosePosition([{ pallet_position: 1 }], 'A-12', null), 2);
  assert.equal(choosePosition([{ pallet_position: 1 }], '7', 1), 7);
});
