import { test } from 'node:test';
import assert from 'node:assert/strict';
import { varietyChoices } from './farmer.ts';
import { seenEnglish, seenText, toggleSeen } from './seen.ts';

test('none goes alone', () => {
  assert.deepEqual(toggleSeen(['MEALYBUG'], ['MEALYBUG', 'NONE']), ['NONE']);
  assert.deepEqual(toggleSeen(['NONE'], ['NONE', 'SUNBURN']), ['SUNBURN']);
  assert.deepEqual(toggleSeen(['SUNBURN'], []), []);
});

test('taps and words read as one line', () => {
  const v = { seen: 'MEALYBUG,SUGAR_CRACK', notes: ' Spray again ' };
  assert.equal(seenEnglish(v), 'Mealybug, Sugar crack. Spray again');
  assert.equal(seenText(v, (k) => k), 'defect.mealybug, defect.sugarCrack. Spray again');
  assert.equal(seenEnglish({ seen: null, notes: 'Old words' }), 'Old words');
  assert.equal(seenEnglish({ notes: null }), null);
});

test('a grape variety typed once is offered after, only once', () => {
  assert.deepEqual(varietyChoices(['Sonaka ', 'rk', 'sonaka', '', 'Anushka']), ['Thompson Seedless', 'Manik Chaman', 'RK', 'Crimson', 'Sonaka', 'Anushka']);
});
