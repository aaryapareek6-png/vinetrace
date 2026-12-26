import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  cargoTotals, defaultGrossKg, inventoryText, isoWeek, missingForList, packKind, packsPerBox, packSummary, targetMarket, unevenGross, wrapAtCommas,
} from './packs.ts';

test('packs per box (owner, 22 Dec 2026): 10 punnets always, 6 pouches in 4.5 kg, 14 in 8.2 kg', () => {
  assert.equal(packsPerBox('PUNNET', 5), 10);
  assert.equal(packsPerBox('PUNNET', null), 10);
  assert.equal(packsPerBox('POUCH', 4.5), 6);
  assert.equal(packsPerBox('POUCH', 8.2), 14);
  assert.equal(packsPerBox('POUCH', 5), null);
  assert.equal(packsPerBox(null, 5), null);
});

test('pack kind from the package type, in English and Marathi', () => {
  assert.equal(packKind('5 kg punnet'), 'PUNNET');
  assert.equal(packKind('CLAMSHELL'), 'PUNNET');
  assert.equal(packKind('4.5 kg paper pouch'), 'POUCH');
  assert.equal(packKind('4.5 kg पाउच'), 'POUCH');
  assert.equal(packKind('5 kg पनेट'), 'PUNNET');
  assert.equal(packKind('Loose'), null);
  assert.equal(packKind(null), null);
});

test('inventory as on the old lists: 10x500; no made-up grams', () => {
  assert.equal(inventoryText('PUNNET', 5), '10x500');
  assert.equal(inventoryText('POUCH', 4.5), '6x750');
  assert.equal(inventoryText('POUCH', 8.2), '14 pouches');
  assert.equal(inventoryText('PUNNET', null), '10 punnets');
  assert.equal(inventoryText(null, 5), '');
});

// The real lists added up the weight of ONE box per row (107 and 108 kg).
const c = (cartons: number, net: number | null, gross: number | null, extra = {}) => ({
  position: '01', cartons, netKg: net, grossKg: gross, pack: 'Punnet', size: 'L', label: 'Labelled', ...extra,
});
test('totals are cartons x weight (AI-004: 3421 cartons, 15,755 kg net)', () => {
  const rows = [c(625, 5, 5.5), c(96, 5, 6), c(2700, 4.5, 5)];
  assert.deepEqual(cargoTotals(rows), { cartons: 3421, netKg: 15755, grossKg: 17513.5, noNet: 0, noGross: 0 });
});
test('boxes with no weight are counted, not guessed', () => {
  assert.deepEqual(cargoTotals([c(100, 5, null), c(20, null, null)]), { cartons: 120, netKg: 500, grossKg: 0, noNet: 20, noGross: 120 });
});

test('summary by pack, size and label', () => {
  const s = packSummary([c(125, 5, 5.5), c(125, 5, 5.5, { position: '02' }), c(180, 4.5, 5, { position: '03', pack: 'Pouch', size: 'XXL', label: 'Unlabelled' }), c(10, 5, 5.5, { position: '03' })]);
  assert.deepEqual(s, [
    { pack: 'Punnet', size: 'L', label: 'Labelled', pallets: 3, cartons: 260, netKg: 1300 },
    { pack: 'Pouch', size: 'XXL', label: 'Unlabelled', pallets: 1, cartons: 180, netKg: 810 },
  ]);
});

test('the same box with two gross weights is noticed (AI-062 pallet 4: 5 kg among 6 kg)', () => {
  assert.deepEqual(unevenGross([c(120, 5, 6), c(120, 5, 5, { position: '04' }), c(120, 5, 6, { position: '03' }), c(180, 4.5, 5, { pack: 'Pouch' })]), ['04']);
  assert.deepEqual(unevenGross([c(120, 5, 6), c(180, 4.5, 5, { pack: 'Pouch' })]), []);
});

test('gross box weight starts half a kilo over net', () => {
  assert.equal(defaultGrossKg(5), 5.5);
  assert.equal(defaultGrossKg(4.5), 5);
  assert.equal(defaultGrossKg(null), null);
});

test('load week and market', () => {
  assert.equal(isoWeek('2026-04-08'), 15);
  assert.equal(isoWeek('2027-01-01'), 53);
  assert.equal(isoWeek(null), null);
  assert.equal(targetMarket('The Netherlands'), 'EU');
  assert.equal(targetMarket('germany '), 'EU');
  assert.equal(targetMarket('UK'), 'UK');
  assert.equal(targetMarket('Dubai'), 'Dubai');
});

test('what is still missing for a full list', () => {
  const full = { consignee: 'x', vessel_voyage: 'x', pol: 'x', pod: 'x', shipping_line: 'x', booking_ref: 'x', etd: '2026-01-01', eta: '2026-02-01', sender_ref: 'x', rfid_seal_number: 'x', phytosanitary_cert_number: 'x', logger_1_id: 'x' };
  const row = { ggn: '1', variety: 'v', harvested: 'd', netKg: 5, grossKg: 5.5, label: 'Labelled', size: 'L' };
  assert.deepEqual(missingForList(full, [row]), { shipping: [], rows: [] });
  assert.deepEqual(missingForList({ ...full, eta: null, pol: ' ' }, [row, { ...row, ggn: '', label: '' }]), { shipping: ['pol', 'eta'], rows: ['ggn', 'label'] });
});

test('a long address breaks at commas and line breaks, losing nothing', () => {
  assert.deepEqual(wrapAtCommas('Importer BV, Street 1, 1234 AB Town, Netherlands', 24), ['Importer BV, Street 1,', '1234 AB Town,', 'Netherlands']);
  assert.deepEqual(wrapAtCommas('A\nB, C', 24), ['A', 'B, C']);
  assert.deepEqual(wrapAtCommas('Averylongnamewithoutanycomma', 10), ['Averylongnamewithoutanycomma']);
});
