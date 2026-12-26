import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { PackStyle } from './packing.ts';
import { boxText, completeKgRounds, followPack, groupRejectsByDay, localDay, orderGroups, orderName, packOutEstimate, rejectAmount } from './packing.ts';

const style = (s: PackStyle) => s.toLowerCase();

test('order name is the container number once known', () => {
  assert.equal(orderName({ container_number: 'DEMU1234567', buyer: 'Fresh BV', country: 'Netherlands' }), 'DEMU1234567');
  assert.equal(orderName({ container_number: null, buyer: 'Fresh BV', country: 'Netherlands' }), 'Fresh BV, Netherlands');
});

test('box text', () => {
  assert.equal(boxText({ box_kg: 5, box_label: null, pack_style: 'POUCH' }, style), '5 kg pouch');
  assert.equal(boxText({ box_kg: 4.5, box_label: null, pack_style: 'PUNNET' }, style), '4.5 kg punnet');
  assert.equal(boxText({ box_kg: null, box_label: '8 x 500 g', pack_style: 'OTHER' }, style), '8 x 500 g');
  assert.equal(boxText({ box_kg: 5, box_label: null, pack_style: null }, style), '5 kg');
});

test('rows follow a changed package, but keep a box weight typed by hand', () => {
  const rows = [{ boxKg: '5' }, { boxKg: '' }, { boxKg: '8.2' }];
  assert.deepEqual(followPack(rows, 5, 4.5).map((r) => r.boxKg), ['4.5', '4.5', '8.2']);
  assert.deepEqual(followPack(rows, null, 4.5).map((r) => r.boxKg), ['5', '4.5', '8.2']);
  // "4.5 kg" typed letter by letter: 4, then 4.5.
  assert.deepEqual(followPack(followPack([{ boxKg: '' }], null, 4), 4, 4.5).map((r) => r.boxKg), ['4.5']);
});

test('pack-out estimate', () => {
  assert.deepEqual(packOutEstimate([{ boxes: 100, boxKg: 5 }, { boxes: 20, boxKg: 4.5 }], 1000), {
    packedKg: 590,
    notPackedPct: 41,
    overPacked: false,
  });
});

test('no estimate when any line has no order or no kg', () => {
  assert.equal(packOutEstimate([{ boxes: 100, boxKg: 5 }, { boxes: 10, boxKg: null }], 1000), null);
  assert.equal(packOutEstimate([], 1000), null);
  assert.equal(packOutEstimate([{ boxes: 100, boxKg: 5 }], 0), null);
});

test('packed more than weighed', () => {
  const e = packOutEstimate([{ boxes: 250, boxKg: 5 }], 1000);
  assert.equal(e?.overPacked, true);
  assert.equal(e?.notPackedPct, 0);
});

test('kg rounds', () => {
  assert.deepEqual(completeKgRounds(['12.5', '', ' 8 ']), [12.5, 8]);
  assert.deepEqual(completeKgRounds(['', '']), []);
  assert.equal(completeKgRounds(['12', 'abc']), null);
  assert.equal(completeKgRounds(['0']), null);
  assert.equal(completeKgRounds(['-3']), null);
});

test('reject amount only with a rate', () => {
  assert.equal(rejectAmount(340, 12), 4080);
  assert.equal(rejectAmount(340, null), null);
  assert.equal(rejectAmount(340.5, 11.5), 3915.75);
});

test('local day not UTC', () => {
  assert.equal(localDay(new Date(2026, 11, 17, 23, 30).toISOString()), '2026-12-17');
  assert.equal(localDay(new Date(2026, 11, 17, 0, 10).toISOString()), '2026-12-17');
});

test('kg rounds keep 2 decimals and refuse less than 0.01', () => {
  assert.equal(completeKgRounds(['0.001']), null);
  assert.deepEqual(completeKgRounds(['12.345']), [12.35]);
  assert.deepEqual(completeKgRounds(['0.01']), [0.01]);
});

test('rejects of the last days are grouped by day, newest first', () => {
  const r = (id: string, reject_date: string) => ({ day_reject_id: id, reject_date });
  const groups = groupRejectsByDay([r('a', '2026-12-17'), r('b', '2026-12-16'), r('c', '2026-12-17'), r('d', '2026-12-09')], '2026-12-17', 7);
  assert.deepEqual(
    groups.map((g) => [g.day, g.items.map((x) => x.day_reject_id)]),
    [
      ['2026-12-17', ['a', 'c']],
      ['2026-12-16', ['b']],
    ]
  );
  // Today always has its group, even empty, so the screen can say so.
  assert.deepEqual(groupRejectsByDay([], '2026-12-17', 7).map((g) => g.day), ['2026-12-17']);
});

test('the boxes of one order stay together, also after the server gave some back', () => {
  const row = (id: string, buyer: string, created_at: string) => ({ id, buyer, country: 'NL', created_at });
  const rows = [
    row('a', 'Fresh', '2026-12-23T10:00:00.120Z'),
    row('b', 'Other', '2026-12-23T10:00:00.120Z'),
    row('c', 'Fresh', '2026-12-23T10:00:00.12'),
    row('d', 'Fresh', '2026-12-23T10:05:00.000Z'),
  ];
  assert.deepEqual(orderGroups(rows).map((g) => g.map((r) => r.id)), [['a', 'c'], ['b'], ['d']]);
});
