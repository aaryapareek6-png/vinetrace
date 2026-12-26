import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanNumber } from './validation.ts';

test('number boxes keep only what a number can hold', () => {
  assert.equal(cleanNumber('2.5.1', 'decimal'), '2.51');
  assert.equal(cleanNumber('2,500', 'decimal'), '2500');
  assert.equal(cleanNumber('12a', 'whole'), '12');
  assert.equal(cleanNumber('5-', 'signed'), '-5');
});

test('Marathi digits count as digits', () => {
  assert.equal(cleanNumber('१८.५', 'decimal'), '18.5');
  assert.equal(cleanNumber('१७०', 'whole'), '170');
});
