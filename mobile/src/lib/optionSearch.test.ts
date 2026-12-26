import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filterOptions, SEARCH_FROM } from './optionSearch.ts';

const opts = [
  { key: '1', label: 'PRAC-500 · Practice Farmer · 21 Dec 2026' },
  { key: '2', label: 'L-0412 · Sunil Pawar · 20 Dec 2026' },
  { key: '3', label: 'L-0413 · Practice Farmer · 22 Dec 2026' },
];

test('empty search keeps every option', () => {
  assert.equal(filterOptions(opts, '  ').length, 3);
});

test('every typed word must appear, in any order, any case', () => {
  assert.deepEqual(filterOptions(opts, 'farmer 22').map((o) => o.key), ['3']);
  assert.deepEqual(filterOptions(opts, 'pawar').map((o) => o.key), ['2']);
  assert.deepEqual(filterOptions(opts, 'l-041').map((o) => o.key), ['2', '3']);
  assert.deepEqual(filterOptions(opts, 'nobody'), []);
});

test('short lists need no search box', () => {
  assert.ok(SEARCH_FROM > 3 && SEARCH_FROM <= 15);
});
