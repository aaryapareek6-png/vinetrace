import { test } from 'node:test';
import assert from 'node:assert/strict';
import { belowMin, EDIT_SCHEMAS, outOfTempRange } from './editing.ts';

test('a corrected belt number must be 1 or more', () => {
  const f = EDIT_SCHEMAS.beltEvent.fields.find((x) => x.col === 'belt_no');
  assert.ok(f);
  assert.equal(belowMin(f, 0), true);
  assert.equal(belowMin(f, -2), true);
  assert.equal(belowMin(f, 1), false);
  assert.equal(belowMin({ col: 'x', labelKey: '', type: 'int' }, -5), false);
});

test('corrected temperatures must fit the server column', () => {
  for (const col of ['temp_celsius', 'target_temp_celsius', 'exit_temp_celsius']) {
    const f = EDIT_SCHEMAS.coldChain.fields.find((x) => x.col === col);
    assert.ok(f, col);
    assert.equal(outOfTempRange(f, 100), true);
    assert.equal(outOfTempRange(f, -1.5), false);
  }
  assert.equal(outOfTempRange({ col: 'x', labelKey: '', type: 'decimal' }, 500), false);
});

test('a container approval cannot be cleared by a correction', () => {
  for (const col of ['approved_by', 'approved_at']) {
    const f = EDIT_SCHEMAS.container.fields.find((x) => x.col === col);
    assert.ok(f, col);
    assert.ok(f.required || f.keepOnceSet, `${col} must stay set once set`);
  }
});
