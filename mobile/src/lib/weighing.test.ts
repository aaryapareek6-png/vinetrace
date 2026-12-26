// Rules for the weight slip (lib/weighing.ts). Run: node --test src/lib/weighing.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  sumRounds,
  netWeightKg,
  deductionFromText,
  tareToKg,
  convertTare,
  tareWarning,
  nextSlipNumber,
  sameSlipNumber,
  toggleWatchOut,
  parseWatchOut,
  formatWatchOut,
  completeRounds,
  roundColumn,
  tareFromText,
  roundsFromDraft,
  watchOutKeys,
} from './weighing.ts';

test('sums rounds', () => {
  assert.deepEqual(
    sumRounds([
      { crates: 20, grossKg: 231 },
      { crates: 20, grossKg: 228 },
      { crates: 15, grossKg: 170 },
    ]),
    { crates: 55, grossKg: 629 }
  );
  assert.deepEqual(sumRounds([]), { crates: 0, grossKg: 0 });
});

test('net weight', () => {
  assert.equal(netWeightKg(629, 55, 1.2), 563);
  assert.equal(netWeightKg(50, 55, 1.2), 0);
});

test('net weight takes the deduction off the weight after crates (owner: 7%)', () => {
  // 629 - 55 x 1.2 = 563 after crates; less 7% = 523.59
  assert.equal(netWeightKg(629, 55, 1.2, 7), 523.59);
  assert.equal(netWeightKg(629, 55, 1.2, 0), 563);
  // Old slips have no deduction saved: unchanged.
  assert.equal(netWeightKg(629, 55, 1.2, null), 563);
  assert.equal(netWeightKg(50, 55, 1.2, 7), 0);
});

test('deduction box: empty means none, odd values refused', () => {
  assert.equal(deductionFromText(''), 0);
  assert.equal(deductionFromText('7'), 7);
  assert.equal(deductionFromText('6.5'), 6.5);
  assert.equal(deductionFromText('100'), null);
  assert.equal(deductionFromText('-1'), null);
  assert.equal(deductionFromText('abc'), null);
});

test('tare units', () => {
  assert.equal(tareToKg(1200, 'g'), 1.2);
  assert.equal(tareToKg(1.2, 'kg'), 1.2);
  assert.equal(convertTare(1200, 'g', 'kg'), 1.2);
  assert.equal(convertTare(1.2, 'kg', 'g'), 1200);
});

test('tare warnings', () => {
  assert.equal(tareWarning(500, 'g'), null);
  assert.equal(tareWarning(99, 'g'), 'lightG');
  assert.equal(tareWarning(3001, 'g'), 'heavyG');
  assert.equal(tareWarning(500, 'kg'), 'heavyKg');
  assert.equal(tareWarning(1.2, 'kg'), null);
  assert.equal(tareWarning(null, 'g'), null);
});

test('next slip number follows the highest number', () => {
  assert.equal(nextSlipNumber([]), '0001');
  assert.equal(nextSlipNumber(['0001', '0457', null, 'X12']), '0458');
  assert.equal(nextSlipNumber(['12345']), '12346');
});

test('slip numbers compare by value', () => {
  assert.equal(sameSlipNumber('457', '0457'), true);
  assert.equal(sameSlipNumber(' 0457 ', '457'), true);
  assert.equal(sameSlipNumber('A-12', 'a-12'), true);
  assert.equal(sameSlipNumber('457', '458'), false);
});

test('watch out ticks', () => {
  assert.deepEqual(toggleWatchOut(['ROT'], 'NONE'), ['NONE']);
  assert.deepEqual(toggleWatchOut(['NONE'], 'ROT'), ['ROT']);
  assert.deepEqual(toggleWatchOut(['ROT', 'WET_BUNCHES'], 'ROT'), ['WET_BUNCHES']);
  assert.deepEqual(parseWatchOut('ROT,WET_BUNCHES'), ['ROT', 'WET_BUNCHES']);
  assert.deepEqual(parseWatchOut(null), []);
  assert.equal(formatWatchOut([]), null);
  assert.equal(formatWatchOut(['ROT', 'OTHER']), 'ROT,OTHER');
});

test('complete rounds: empty rows left out, half-filled rows refused', () => {
  assert.deepEqual(
    completeRounds([{ crates: '20', kg: '231' }, { crates: '', kg: '' }]),
    [{ crates: 20, grossKg: 231 }]
  );
  assert.equal(completeRounds([{ crates: '20', kg: '' }]), null);
  assert.equal(completeRounds([{ crates: '', kg: '231' }]), null);
  assert.deepEqual(completeRounds([{ crates: '', kg: '' }]), []);
});

test('round columns in the change history', () => {
  assert.deepEqual(roundColumn('round_2_kg'), { n: 2, part: 'kg' });
  assert.deepEqual(roundColumn('round_11_crates'), { n: 11, part: 'crates' });
  assert.equal(roundColumn('crate_count'), null);
});

test('crate counts must be whole numbers', () => {
  assert.equal(completeRounds([{ crates: '2.5', kg: '30' }]), null);
});

test('empty crate weight typed as text', () => {
  assert.equal(tareFromText('1200', 'g'), 1.2);
  assert.equal(tareFromText('1.2', 'kg'), 1.2);
  assert.equal(tareFromText('', 'g'), null);
  assert.equal(tareFromText('.', 'g'), null);
  assert.equal(tareFromText('1..2', 'kg'), null);
});

test('drafts saved before rounds come back as one round', () => {
  assert.deepEqual(roundsFromDraft({ crateCount: '40', gross: '470' }), [{ crates: '40', kg: '470' }]);
  assert.deepEqual(roundsFromDraft({ rounds: [{ crates: '20', kg: '231' }] }), [{ crates: '20', kg: '231' }]);
  assert.deepEqual(roundsFromDraft({}), [{ crates: '', kg: '' }]);
});

test('watch-out list joins the survey and the gate', () => {
  assert.deepEqual(watchOutKeys('SUNBURN,NONE', 'ROT,SUNBURN'), ['SUNBURN', 'ROT']);
  assert.deepEqual(watchOutKeys(null, null), []);
});
