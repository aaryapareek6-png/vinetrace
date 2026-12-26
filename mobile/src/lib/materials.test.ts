import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guessUse, isLow, materialStock, qtyFromText, stockWithPallets, unitFits, usedByLine, usedPerDay, type MoveLite, type PackedLine } from './materials.ts';

const m = (kind: MoveLite['kind'], qty: number, at: string): MoveLite => ({ kind, qty, moved_at: `2026-12-${at}T10:00:00.000Z` });

test('deliveries add, issues take away', () => {
  assert.equal(materialStock([m('IN', 5000, '01'), m('OUT', 1200, '02'), m('IN', 1000, '03')]).qty, 4800);
});

test('a count sets the stock; only later moves change it', () => {
  const s = materialStock([m('IN', 5000, '01'), m('OUT', 1200, '02'), m('COUNT', 3500, '03'), m('OUT', 500, '04')]);
  assert.equal(s.qty, 3000);
  assert.equal(s.lastCount?.qty, 3500);
});

test('moves are taken in time order, whatever order they arrive in (other phones)', () => {
  const s = materialStock([m('OUT', 500, '04'), m('COUNT', 3500, '03'), m('IN', 5000, '01')]);
  assert.equal(s.qty, 3000);
});

test('stock never shows below zero, but says it went short', () => {
  const s = materialStock([m('IN', 100, '01'), m('OUT', 150, '02')]);
  assert.equal(s.qty, 0);
  assert.equal(s.short, 50);
});

test('low when at or under the warning level; no level, never low', () => {
  assert.equal(isLow(200, 200), true);
  assert.equal(isLow(201, 200), false);
  assert.equal(isLow(0, null), false);
});

test('quantity typed: whole or decimal, commas allowed, nothing else', () => {
  assert.equal(qtyFromText('5,000'), 5000);
  assert.equal(qtyFromText(' 12.5 '), 12.5);
  assert.equal(qtyFromText(''), null);
  assert.equal(qtyFromText('-3'), null);
  assert.equal(qtyFromText('abc'), null);
  assert.equal(qtyFromText('0'), 0);
});

test('a new material with nothing written yet has no known stock (no low warning)', () => {
  assert.equal(materialStock([]).known, false);
  assert.equal(materialStock([m('IN', 5, '01')]).known, true);
});

const pl = (id: string, day: string, boxes: number, box_kg: number | null, package_type: string | null): PackedLine =>
  ({ pallet_id: id, packed_timestamp: `2026-12-${day}T12:00:00.000Z`, package_type, boxes, box_kg });
const from = { auto_from: '2026-12-01T00:00:00.000Z' };

test("a pallet uses the owner's counts: 10 punnets, 6 or 14 pouches, one box each", () => {
  assert.equal(usedByLine('PUNNET', pl('a', '02', 125, 5, '5 kg punnet')), 1250);
  assert.equal(usedByLine('POUCH', pl('a', '02', 180, 4.5, '4.5 kg pouch')), 1080);
  assert.equal(usedByLine('POUCH', pl('a', '02', 100, 8.2, '8.2 kg pouch')), 1400);
  assert.equal(usedByLine('POUCH', pl('a', '02', 125, 5, '5 kg punnet')), 0);
  assert.equal(usedByLine('BOX_4.5', pl('a', '02', 180, null, '4.5 kg pouch')), 180);
  assert.equal(usedByLine('BOX_5', pl('a', '02', 180, 4.5, '4.5 kg pouch')), 0);
  assert.equal(usedByLine('EACH_BOX', pl('a', '02', 180, null, null)), 180);
});

test('not enough on the card: said, never guessed', () => {
  assert.equal(usedByLine('POUCH', pl('a', '02', 50, 5, '5 kg pouch')), null);
  assert.equal(usedByLine('PUNNET', pl('a', '02', 50, 5, null)), null);
  assert.equal(usedByLine('BOX_5', pl('a', '02', 50, null, 'punnet')), null);
  const s = stockWithPallets([m('COUNT', 1000, '03')], { used_for: 'POUCH', ...from }, [pl('a', '02', 40, 5, '5 kg pouch'), pl('b', '04', 50, 5, '5 kg pouch')]);
  assert.equal(s.unknownBoxes, 50);
  assert.equal(s.qty, 1000);
});

test('pallets after a count come off, ones before it are already in the count', () => {
  const s = stockWithPallets([m('COUNT', 5000, '03'), m('IN', 1000, '05')], { used_for: 'PUNNET', ...from }, [
    pl('a', '02', 125, 5, '5 kg punnet'), pl('b', '04', 100, 5, '5 kg punnet'), pl('b', '04', 25, 5, '5 kg punnet'),
  ]);
  assert.equal(s.qty, 4750);
  assert.deepEqual(s.used.map((u) => [u.qty, u.pallets]), [[1250, 1]]);
});

test('only from the start date, only when switched on, and never before anything is written', () => {
  const lines = [pl('a', '04', 125, 5, '5 kg punnet')];
  const count = [m('COUNT', 5000, '03')];
  assert.equal(stockWithPallets(count, { used_for: 'PUNNET', auto_from: '2026-12-10T00:00:00.000Z' }, lines).qty, 5000);
  assert.equal(stockWithPallets(count, { used_for: null, auto_from: null }, lines).qty, 5000);
  const none = stockWithPallets([], { used_for: 'PUNNET', ...from }, lines);
  assert.deepEqual([none.known, none.short, none.qty], [false, 0, 0]);
});

test('one row per day', () => {
  const s = stockWithPallets([m('COUNT', 5000, '01')], { used_for: 'EACH_BOX', ...from }, [pl('a', '02', 10, 5, null), pl('b', '02', 20, 5, null), pl('c', '03', 5, 5, null)]);
  assert.deepEqual(usedPerDay(s.used, (i) => i.slice(0, 10)).map((u) => [u.qty, u.pallets]), [[30, 2], [5, 1]]);
});

test('use guessed only from clear names; units that hold many pieces do not fit', () => {
  assert.deepEqual(['5 kg box', '4.5 kg boxes', '500 g punnet', 'Pouch', 'Liner bag', '15 kg box'].map(guessUse), ['BOX_5', 'BOX_4.5', 'PUNNET', 'POUCH', null, null]);
  assert.equal(unitFits('PUNNET', 'pcs'), true);
  assert.equal(unitFits('PUNNET', 'boxes'), false);
  assert.equal(unitFits('BOX_5', 'boxes'), true);
  assert.equal(unitFits('EACH_BOX', 'rolls'), false);
});
