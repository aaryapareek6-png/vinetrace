import { test } from 'node:test';
import assert from 'node:assert/strict';
import { byFarmer, checkSlips, farmerStatement, matches, slipCheckWorkbook, type FarmerIn, type SlipDbRow } from './slipCheck.ts';

const F: FarmerIn = { farmer_id: 'f', full_name: 'Test Farmer', village: 'V', phone_number: '9', mh_code: 'MH1', ggn_number: '1234567890123' };
const good: SlipDbRow = {
  inward_lot_id: 'a', received_timestamp: '2026-12-20T09:00:00.000Z', slip_number: '0457', lot: 'L1', vehicle_number: 'MH15',
  crate_count: 25, gross_weight_kg: 567.64, tare_weight_kg: 1.2, deduction_pct: 7, net_weight_kg: 500.01, slip_ggn: '1234567890123', slip_mh: 'mh 1',
  crates_harvested: 25, sampling_purchase_id: 'p', rate_per_kg: 100, farmer_id: 'f', rounds: [],
};
const one = (patch: Partial<SlipDbRow>, f: FarmerIn = F, rate = true) => checkSlips([{ ...good, ...patch }], [f], rate)[0];

test('a right slip has nothing to check, and the amount is net x rate', () => {
  assert.deepEqual(one({}).problems, []);
  assert.equal(one({}).amount, 50001);
});

test('each mistake is named', () => {
  assert.deepEqual(one({ slip_number: ' ' }).problems, ['noSlip']);
  assert.deepEqual(one({ slip_ggn: '9999999999999' }).problems, ['ggnDiffers']);
  assert.deepEqual(one({ slip_ggn: null }, { ...F, ggn_number: null }).problems, ['noGgn']);
  assert.deepEqual(one({ slip_ggn: '123' }, { ...F, ggn_number: null }).problems, ['ggnLength']);
  assert.deepEqual(one({ slip_mh: 'MH2' }).problems, ['mhDiffers']);
  assert.deepEqual(one({ net_weight_kg: 520 }).problems, ['netWrong']);
  assert.deepEqual(one({ crates_harvested: 30 }).problems, ['cratesDiffer']);
  assert.deepEqual(one({ rate_per_kg: null }).problems, ['noRate']);
  assert.deepEqual(one({ farmer_id: 'gone' }).problems, ['noFarmer']);
});

test('rounds are added up, and a total that does not match them is named', () => {
  // The user's own example: three rounds of 100 crates.
  const rounds = [{ crates: 100, kg: 200 }, { crates: 100, kg: 340 }, { crates: 100, kg: 450 }];
  const slip = { rounds, crate_count: 300, crates_harvested: 300, gross_weight_kg: 990, net_weight_kg: 585.9 };
  const r = one(slip);
  assert.deepEqual([r.addedCrates, r.addedKg, r.worked, r.problems], [300, 990, 585.9, []]);
  assert.deepEqual(one({ ...slip, gross_weight_kg: 980, net_weight_kg: 576.6 }).problems, ['roundsDiffer', 'netWrong']);
});

test('the Excel file works the slip out with formulas', () => {
  const rounds = [{ crates: 100, kg: 200 }, { crates: 100, kg: 340 }, { crates: 100, kg: 450 }];
  const s = checkSlips([{ ...good, rounds, crate_count: 300, gross_weight_kg: 990, net_weight_kg: 585.9 }], [F], true);
  const x = new TextDecoder('latin1').decode(slipCheckWorkbook(s, byFarmer(s, [F]), 'x', true));
  for (const f of ['<f>200+340+450</f><v>990</v>', '<f>100+100+100</f><v>300</v>', '<v>360</v>', '<v>630</v>', '<v>44.1</v>', '<v>585.9</v>', '<v>58590</v>', '<f>SUBTOTAL(9,F5:F5)</f>', '<f>SUMIF($A$5:$A$5,$A10,$M$5:$M$5)</f><v>585.9</v>']) assert.ok(x.includes(f), f);
  assert.ok(!x.includes(good.received_timestamp), 'dates are real dates');
  // Every formula has its answer stored, for phones that do not work formulas out.
  assert.equal((x.match(/<f>/g) ?? []).length, (x.match(/<\/f><v>/g) ?? []).length);
});

test('a missing rate is not mentioned to someone who may not see rates', () => {
  assert.deepEqual(one({ rate_per_kg: null }, F, false).problems, []);
});

test('a slip number twice in a season is flagged, but not across seasons', () => {
  const [a, b, c] = checkSlips([good, { ...good, slip_number: '457' }, { ...good, received_timestamp: '2025-12-20T09:00:00.000Z' }], [F], true);
  assert.deepEqual([a.problems, b.problems, c.problems], [['sameSlip'], ['sameSlip'], []]);
});

test('one GGN on two farmers is normal', () => {
  const other = { ...F, farmer_id: 'g', full_name: 'Other' };
  assert.deepEqual(checkSlips([good, { ...good, slip_number: '2', farmer_id: 'g' }], [F, other], true).flatMap((s) => s.problems), []);
});

test('farmers: totals, every rate, and kg with no rate kept apart', () => {
  const s = checkSlips([good, { ...good, slip_number: '2', rate_per_kg: 90, net_weight_kg: 500 }, { ...good, slip_number: '3', rate_per_kg: null }], [F], true);
  const [f, idle] = byFarmer(s, [F, { ...F, farmer_id: 'z', full_name: 'Zed', ggn_number: null }]);
  assert.deepEqual([f.slips, f.crates, f.netKg, f.rates, f.amount, f.noRateKg, f.slipProblems], [3, 75, 1500.02, [90, 100], 95001, 500.01, 1]);
  assert.deepEqual([idle.slips, idle.problems], [0, ['noGgn']]);
});

test('search ignores case and spaces', () => {
  assert.ok(matches('mh15 pr', 'MH 15 PR 0001'));
  assert.ok(!matches('xyz', 'abc', null));
});

test('the Excel file has no rates for someone who may not see them', () => {
  const s = checkSlips([good], [F], true);
  const text = (b: Uint8Array) => new TextDecoder('latin1').decode(b);
  assert.ok(text(slipCheckWorkbook(s, byFarmer(s, [F]), 'x', true)).includes('Amount'));
  assert.ok(!text(slipCheckWorkbook(s, byFarmer(s, [F]), 'x', false)).includes('Amount'));
});

test("a farmer's own page has the sums and what is left, but no checking notes", () => {
  const s = checkSlips([{ ...good, slip_ggn: '1', net_weight_kg: 520 }], [F], true);
  const x = (rate: boolean) => new TextDecoder('latin1').decode(farmerStatement(s, byFarmer(s, [F])[0], 'x', rate));
  assert.ok(x(true).includes('Paid'));
  assert.ok(!x(false).includes('Paid'));
  for (const no of ['What to check', 'GGN', 'Net kg in app']) assert.ok(!x(true).includes(no), no);
});

test('one page, and slips with no farmer get their own total line', () => {
  const s = checkSlips([good, { ...good, inward_lot_id: 'z', slip_number: '9', farmer_id: null }], [F], true);
  const x = new TextDecoder('latin1').decode(slipCheckWorkbook(s, byFarmer(s, [F]), 'x', true));
  // The slip line, its "What to check", and the total line.
  assert.equal(x.match(/>No farmer linked</g)?.length, 3);
  assert.ok(!x.includes('sheet2.xml'));
});
