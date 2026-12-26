import { test } from 'node:test';
import assert from 'node:assert/strict';
import { docHtml, docSheet, keepFilled, type Doc } from './docLayout.ts';

const doc: Doc = {
  title: 'Lot record PRAC-500',
  subtitle: 'VineTrace · Made 21 Dec 2026',
  sections: [
    { title: 'Weight slip', pairs: [['Slip', 'P500'], ['Net weight', '500 kg']] },
    { title: 'Pallets', table: { head: ['Pallet', 'Boxes'], rows: [['1', 106]], numeric: [1] } },
    { title: 'Empty', table: { head: ['A'], rows: [] } },
  ],
};

test('blank values are left out of a section', () => {
  assert.deepEqual(keepFilled([['A', 'x'], ['B', ''], ['C', null], ['D', '—'], ['E', 0]]), [['A', 'x'], ['E', '0']]);
});

test('html carries title, every filled section, and escapes text', () => {
  const html = docHtml({ ...doc, title: 'Lot <b>' });
  assert.match(html, /Lot &lt;b&gt;/);
  assert.match(html, /Weight slip/);
  assert.match(html, /<td class="num">106<\/td>/);
  // A section with nothing in it is not printed.
  assert.doesNotMatch(html, />Empty</);
});

test('sheet: title, subtitle, pairs and tables in order, numbers as numbers', () => {
  const sh = docSheet(doc);
  const cells = [...sh.cells.entries()].map(([k, v]) => [k, typeof v === 'object' && v && 'v' in v ? v.v : v]);
  const at = (ref: string) => cells.find(([k]) => k === ref)?.[1];
  assert.equal(at('A1'), 'Lot record PRAC-500');
  assert.equal(at('A2'), 'VineTrace · Made 21 Dec 2026');
  assert.ok(cells.some(([, v]) => v === 'Weight slip'));
  assert.ok(cells.some(([, v]) => v === 106));
  assert.ok(!cells.some(([, v]) => v === 'Empty'));
});
