import { test } from 'node:test';
import assert from 'node:assert/strict';
import { redact } from './errorLog.ts';
import { minPasswordFor } from './access.ts';

test('crash notes hide passwords, keys, codes and phone numbers', () => {
  const s = redact('login failed password=Secret123 token: abc.def.ghi call 9876543210 code ABCD-EFGH-JKLM-NPQR');
  assert.ok(!s.includes('Secret123'));
  assert.ok(!s.includes('abc.def.ghi'));
  assert.ok(!s.includes('9876543210'));
  assert.ok(!s.includes('ABCD-EFGH-JKLM-NPQR'));
  assert.ok(s.includes('login failed'));
});

test('crash notes hide long key-like strings (JWT, API keys)', () => {
  const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoiYW5vbiJ9.c2lnbmF0dXJlLWlzLWhlcmU';
  assert.ok(!redact(`bad key ${jwt}`).includes(jwt));
});

test('crash notes are cut short', () => {
  assert.ok(redact('x'.repeat(5000)).length <= 2000);
});

test('Admins need longer passwords than staff', () => {
  assert.equal(minPasswordFor(false), 6);
  assert.equal(minPasswordFor(true), 8);
});
