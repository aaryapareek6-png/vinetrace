import { test } from 'node:test';
import assert from 'node:assert/strict';
import { residueNote } from './residue.ts';
import { farmerProblems, mhCodeOrNull, normalizeMhCode } from './farmer.ts';
import { watchOutKeys } from './weighing.ts';

test('no lab note for a farm where no sample was taken', () => {
  assert.equal(residueNote('PENDING', 'NON_SAMPLING'), null);
  assert.equal(residueNote(null, 'NON_SAMPLING'), null);
  assert.equal(residueNote('FAILED', 'NON_SAMPLING')?.key, 'residue.warnFailed');
  assert.equal(residueNote('PENDING', 'SAMPLING_EU')?.key, 'residue.warnPending');
  assert.equal(residueNote('PASSED_EU', null), null);
});

test('a farm for other countries waits for its lab report, and any pass clears it', () => {
  assert.equal(residueNote('PENDING', 'SAMPLING_OTHER')?.key, 'residue.warnPendingOther');
  assert.equal(residueNote('PASSED_NON_EU', 'SAMPLING_OTHER'), null);
  assert.equal(residueNote('PASSED_NON_EU', 'SAMPLING_EU')?.key, 'residue.infoNonEu');
  assert.equal(residueNote('FAILED', 'SAMPLING_OTHER')?.key, 'residue.warnFailed');
});

test('watch-out merges survey, harvest and slip without repeats', () => {
  assert.deepEqual(watchOutKeys('SUGAR_CRACK', 'ROT,OTHER', 'SUGAR_CRACK,OTHER'), ['SUGAR_CRACK', 'ROT', 'OTHER']);
  assert.deepEqual(watchOutKeys('NONE', null), []);
});

test('MH codes compare without case or spaces', () => {
  assert.equal(normalizeMhCode(' mh-14-12 004-001 '), 'MH-14-12004-001');
});

const good = {
  full_name: 'Sunil Kadam',
  phone_number: '9876500001',
  village: 'Pimpalgaon Baswant',
  taluka: 'Niphad',
  district: 'Nashik',
  mh_code: 'MH-14-12-004-099',
  ggn_number: null as string | null,
  total_acreage: 2.5 as number | null,
  grape_variety: 'Thompson Seedless',
};

test('a new farmer is checked like the server columns', () => {
  assert.deepEqual(farmerProblems(good), []);
  assert.deepEqual(farmerProblems({ ...good, ggn_number: '12345' }), ['ggn']);
  assert.deepEqual(farmerProblems({ ...good, ggn_number: '4056789012399' }), []);
  assert.deepEqual(farmerProblems({ ...good, phone_number: '+91 98765 00001' }), []);
  assert.deepEqual(farmerProblems({ ...good, phone_number: '98765' }), ['phone']);
  assert.deepEqual(farmerProblems({ ...good, total_acreage: 0 }), ['acres']);
  assert.deepEqual(farmerProblems({ ...good, total_acreage: null }), ['acres']);
  assert.deepEqual(farmerProblems({ ...good, total_acreage: 1000 }), ['acres']);
  assert.deepEqual(farmerProblems({ ...good, full_name: '  ' }), ['name']);
  assert.deepEqual(farmerProblems({ ...good, mh_code: 'X'.repeat(33) }), ['mhCode']);
});

test('MH code can wait: it is given after the sample (owner, Dec 2026)', () => {
  assert.deepEqual(farmerProblems({ ...good, mh_code: '' }), []);
  assert.deepEqual(farmerProblems({ ...good, mh_code: '   ' }), []);
  assert.deepEqual(farmerProblems({ ...good, mh_code: null }), []);
  assert.equal(mhCodeOrNull('  mh-14 12 '), 'MH-1412');
  assert.equal(mhCodeOrNull('  '), null);
  assert.equal(mhCodeOrNull(null), null);
});

// Review fixes (stage 6).
import { draftForAddedFarmer, emptyDraft } from '../screens/fieldSurvey/types.ts';
import { readFileSync } from 'node:fs';

test('I3: adding a farmer over another farmer\'s draft starts a clean survey', () => {
  const a = { farmer_id: 'A' } as never;
  const b = { farmer_id: 'B' } as never;
  const half = { ...emptyDraft(), farmer: a, brix: '18', defects: ['ROT'], surveyorName: 'Ravi' };
  const next = draftForAddedFarmer(half, b);
  assert.equal(next.farmer, b);
  assert.equal(next.brix, '');
  assert.deepEqual(next.defects, []);
  assert.equal(next.surveyorName, 'Ravi');
  const blank = draftForAddedFarmer({ ...emptyDraft(), surveyorName: 'Ravi' }, b);
  assert.equal(blank.farmer, b);
});

test('I2: a farmer the server refuses is reported in the sync errors', () => {
  const src = readFileSync(new URL('./sync.ts', import.meta.url), 'utf8');
  assert.match(src, /errors: \[\s*\.\.\.errors,\s*\.\.\.farmers\.errors,/);
});
