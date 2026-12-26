import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BOXES_PER_PALLET,
  MISSING_TOLERANCE,
  boxKgFromText,
  cameKg,
  lotBalance,
  lotStock,
  lotsTogether,
  overPallet,
  refusedPacking,
  rejectsDue,
  shares,
  stockTotals,
  stockOfGroup,
  stockOfLot,
  truckInside,
} from './stock.ts';

test('defaults agreed with the owner', () => {
  assert.equal(BOXES_PER_PALLET, 170);
  assert.equal(MISSING_TOLERANCE, 0.05);
});

test('the owner example: 500 kg lot, 100 boxes of 5 kg is fine', () => {
  const s = lotStock(500, [{ boxes: 100, box_kg: 5 }], 0);
  assert.equal(s.packedKg, 500);
  assert.equal(s.leftKg, 0);
  assert.equal(s.over, false);
});

test('the owner example: 500 kg lot, 106 boxes of 5 kg is flagged', () => {
  const s = lotStock(500, [{ boxes: 106, box_kg: 5 }], 0);
  assert.equal(s.packedKg, 530);
  assert.equal(s.over, true);
  assert.equal(s.leftKg, -30);
});

test('the owner, 24 Dec: nothing can be packed more than arrived, not even one box', () => {
  assert.equal(lotStock(500, [{ boxes: 101, box_kg: 5 }], 0).over, true);
  assert.equal(lotStock(500, [{ boxes: 98, box_kg: 5 }], 10).over, false);
});

test('rejects count as used up', () => {
  const s = lotStock(10000, [{ boxes: 1960, box_kg: 5 }], 150);
  assert.equal(s.packedKg, 9800);
  assert.equal(s.leftKg, 50);
});

test('lines without a box weight are counted, not weighed', () => {
  const s = lotStock(500, [{ boxes: 40, box_kg: null }, { boxes: 10, box_kg: 4.5 }], 0);
  assert.equal(s.packedKg, 45);
  assert.equal(s.unweighedBoxes, 40);
  // Unknown weight: never flagged as over on a guess.
  assert.equal(s.over, false);
});

test('totals over lots', () => {
  const t = stockTotals([
    { cameKg: 500, ...lotStock(500, [{ boxes: 90, box_kg: 5 }], 10) },
    { cameKg: 300, ...lotStock(300, [], 0) },
  ]);
  assert.deepEqual(t, { inKg: 800, packedKg: 450, rejectedKg: 10, leftKg: 340 });
});

test('pallet over its box count', () => {
  assert.equal(overPallet(170, 170), false);
  assert.equal(overPallet(171, 170), true);
  assert.equal(overPallet(171, null), true);
  assert.equal(overPallet(200, 210), false);
});

test('box weight from the order or the package text', () => {
  assert.equal(boxKgFromText('4.5'), 4.5);
  assert.equal(boxKgFromText('5 kg punnet'), 5);
  assert.equal(boxKgFromText('4,5 kg'), 4.5);
  assert.equal(boxKgFromText('punnet'), null);
  assert.equal(boxKgFromText(''), null);
  assert.equal(boxKgFromText('0'), null);
});

test('a lot row from the phone becomes its stock', () => {
  const s = stockOfLot({ net_weight_kg: 500, packed_kg: 530, unweighed_boxes: 0, rejected_kg: 0 });
  assert.equal(s.over, true);
  const none = stockOfLot({ net_weight_kg: 500, packed_kg: 0, unweighed_boxes: 0, rejected_kg: 0 });
  assert.deepEqual([none.packedKg, none.leftKg, none.unweighedBoxes], [0, 500, 0]);
  const mixed = stockOfLot({ net_weight_kg: 500, packed_kg: 45, unweighed_boxes: 40, rejected_kg: 5 });
  assert.deepEqual([mixed.packedKg, mixed.leftKg, mixed.unweighedBoxes], [45, 450, 40]);
});

test('% packed and % rejected of a lot', () => {
  assert.deepEqual(shares(1000, lotStock(1000, [{ boxes: 180, box_kg: 5 }], 62)), { packed: 90, rejected: 6.2, left: 3.8 });
  assert.equal(shares(0, lotStock(0, [], 0)), null);
});

// 100 crates of 1.2 kg, 1120 kg on the scale: 1000 kg of grapes, 930 kg after 7%.
const lot = { net_weight_kg: 930, gross_weight_kg: 1120, crate_count: 100, tare_weight_kg: 1.2, packed_kg: 850, unweighed_boxes: 0, rejected_kg: 60, rejects_weighed: 1 };

test('packed and rejected come to the net weight: nothing to say', () => {
  assert.equal(lotBalance([lot], true), null);
});

test('kg missing is said only when the lot is finished, weighed and on pallets', () => {
  const short = { ...lot, rejected_kg: 20 };
  assert.equal(lotBalance([short], true), 'MISSING');
  assert.equal(lotBalance([short], false), null);
  assert.equal(lotBalance([{ ...short, rejected_kg: 0, rejects_weighed: 0 }], true), null);
  assert.equal(lotBalance([{ ...lot, packed_kg: 0 }], true), null);
  assert.equal(lotBalance([{ ...short, unweighed_boxes: 12 }], true), null);
});

test('more than came in is said at once, but the deduction counts as grapes that are there', () => {
  assert.equal(lotBalance([{ ...lot, packed_kg: 940, rejected_kg: 55 }], false), null);
  assert.equal(lotBalance([{ ...lot, packed_kg: 940, rejected_kg: 61 }], false), 'EXTRA');
  assert.equal(lotBalance([{ ...lot, packed_kg: 980, rejected_kg: 0 }], false), null);
});

test('rejects are asked for after the lot is finished, for three days', () => {
  const now = new Date('2026-12-23T12:00:00Z');
  const l = { belt_event: 'FINISH', belt_at: '2026-12-22T12:00:00Z', rejects_weighed: 0 };
  assert.equal(rejectsDue(l, now), true);
  assert.equal(rejectsDue({ ...l, rejects_weighed: 1 }, now), false);
  assert.equal(rejectsDue({ ...l, belt_event: 'PAUSE' }, now), false);
  assert.equal(rejectsDue({ ...l, belt_at: '2026-12-20T11:00:00Z' }, now), false);
});

test('a truck is inside until someone writes it left', () => {
  const now = new Date('2026-12-23T12:00:00Z');
  assert.equal(truckInside({ truck_in_at: '2026-12-23T09:00:00Z', truck_out_at: null }, now), true);
  assert.equal(truckInside({ truck_in_at: '2026-12-23T09:00:00Z', truck_out_at: '2026-12-23T10:00:00Z' }, now), false);
  assert.equal(truckInside({ truck_in_at: null, truck_out_at: null }, now), false);
  assert.equal(truckInside({ truck_in_at: '2026-12-20T09:00:00Z', truck_out_at: null }, now), false);
});

test('100% is the weight after empty crates, before the 7%', () => {
  assert.equal(cameKg(lot), 1000);
  assert.equal(cameKg({ net_weight_kg: 500 }), 500);
  assert.equal(stockOfLot(lot).leftKg, 90);
});

const F = (id: string, farmer_id: string | null, at: string) => ({ id, farmer_id, received_timestamp: at });
const ids = (gs: Array<Array<{ id: string }>>) => gs.map((g) => g.map((l) => l.id).join(''));

test("one farmer's lots of the same day or the next count together", () => {
  // Local times, so the test is the same in every time zone.
  const at = (d: number, h: number) => new Date(2026, 11, d, h).toISOString();
  assert.deepEqual(ids(lotsTogether([F('B', 'f1', at(23, 23)), F('X', 'f2', at(23, 12)), F('A', 'f1', at(23, 1))])), ['BA', 'X']);
  // Days right after each other are one harvest; a gap starts a new one.
  assert.deepEqual(ids(lotsTogether([F('D', 'f1', at(28, 9)), F('C', 'f1', at(25, 9)), F('B', 'f1', at(24, 9)), F('A', 'f1', at(23, 9))])), ['D', 'CBA']);
  // No farmer known: never merged.
  assert.deepEqual(ids(lotsTogether([F('A', null, at(23, 9)), F('B', null, at(23, 9))])), ['A', 'B']);
  // Across the new year too.
  assert.deepEqual(ids(lotsTogether([F('A', 'f1', at(31, 9)), F('B', 'f1', at(32, 9))])), ['AB']);
});

test('one lot over, its brother with room: fine together', () => {
  const b = { ...lot, packed_kg: 1100, rejected_kg: 40 };
  const a = { ...lot, packed_kg: 700, rejected_kg: 0 };
  assert.equal(lotBalance([b], false), 'EXTRA');
  assert.equal(lotBalance([b, a], false), null);
  const s = stockOfGroup([b, a]);
  assert.deepEqual([s.cameKg, s.packedKg, s.rejectedKg, s.leftKg, s.over], [2000, 1800, 40, 160, false]);
  assert.deepEqual([stockOfGroup([{ ...lot, packed_kg: 0, rejected_kg: 0 }]).unweighedBoxes], [0]);
});

test('a pallet that packs more than arrived is refused', () => {
  const half = { ...lot, packed_kg: 850, rejected_kg: 60 };
  assert.equal(refusedPacking([half], 90), null);
  assert.deepEqual(refusedPacking([half], 95), { cameKg: 1000, usedKg: 1005, overKg: 5, roomKg: 90 });
  // Room in the same farmer's other lot counts.
  assert.equal(refusedPacking([half, { ...lot, packed_kg: 0, rejected_kg: 0 }], 850), null);
  // Already over: making the entry smaller must stay possible.
  assert.equal(refusedPacking([{ ...lot, packed_kg: 1200 }], -50), null);
  assert.equal(refusedPacking([{ ...lot, packed_kg: 1200 }], 5)?.roomKg, 0);
  // No weight on the slip: nothing to compare with.
  assert.equal(refusedPacking([{ ...lot, net_weight_kg: 0, gross_weight_kg: 0 }], 500), null);
});
