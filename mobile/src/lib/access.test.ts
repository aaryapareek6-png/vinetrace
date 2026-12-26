import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { can, isAdmin, mayChangeAdmins, mayEditPerson, dutiesOf, dutiesText, hashPassword, normCode, recoveryCode, tabsFor, usernameProblem, afterWrongTry, FAIL_WINDOW_MS, type FailState, idleTooLong, IDLE_LIMIT_MS, LOCK_MS, lockedUntil, NO_FAILS } from './access.ts';

const sha = async (s: string) => createHash('sha256').update(s).digest('hex');
const person = (duties: string, owner = 0) => ({ duties, is_owner: owner });

test('duties: unknown keys dropped, stored in fixed order', () => {
  assert.deepEqual(dutiesOf(person('weighing, junk,belt')), ['weighing', 'belt']);
  assert.equal(dutiesText(['prices', 'belt', 'nope', 'weighing']), 'weighing,belt,prices');
});

test('can: owner has everything, staff only their duties, nobody logged in has nothing', () => {
  assert.equal(can(person('', 1), 'prices'), true);
  assert.equal(can(person('weighing'), 'weighing'), true);
  assert.equal(can(person('weighing'), 'prices'), false);
  assert.equal(can(null, 'weighing'), false);
});

test('tabs: gate weigher gets Home, Farms, Trace; packer gets Packhouse; owner all', () => {
  assert.deepEqual(tabsFor(person('weighing')), ['home', 'review', 'search']);
  assert.deepEqual(tabsFor(person('packing')), ['home', 'review', 'packhouse', 'search']);
  assert.deepEqual(tabsFor(person('reports')), ['home', 'packhouse', 'search']);
  assert.deepEqual(tabsFor(person('', 1)), ['home', 'survey', 'review', 'packhouse', 'search']);
});

test('usernames', () => {
  assert.equal(usernameProblem('ab'), 'short');
  assert.equal(usernameProblem('Ravi K'), 'chars');
  assert.equal(usernameProblem(' Ravi.K '), null);
});

test('password hash: same input same hash, salt and password both matter', async () => {
  const a = await hashPassword('secret1', 'salt', sha, 5);
  assert.equal(a, await hashPassword('secret1', 'salt', sha, 5));
  assert.notEqual(a, await hashPassword('secret1', 'salt2', sha, 5));
  assert.notEqual(a, await hashPassword('secret2', 'salt', sha, 5));
  assert.match(a, /^[0-9a-f]{64}$/);
});

test('recovery code: 4 groups, typed loosely still matches', () => {
  let i = 0;
  const code = recoveryCode((n) => i++ % n);
  assert.match(code, /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.equal(normCode(code.toLowerCase().replace(/-/g, ' ')), normCode(code));
});

test('lockout: 5 wrong tries lock for 15 minutes, a good login clears it', () => {
  const t0 = Date.parse('2026-12-20T10:00:00Z');
  let s: FailState = NO_FAILS;
  for (let i = 0; i < 4; i++) s = afterWrongTry(s, t0 + i * 1000);
  assert.equal(lockedUntil(s, t0 + 5000), null);
  s = afterWrongTry(s, t0 + 5000);
  assert.equal(lockedUntil(s, t0 + 6000), t0 + 5000 + LOCK_MS);
  assert.equal(lockedUntil(s, t0 + 5000 + LOCK_MS + 1), null);
  // After the lock ends, one more wrong try locks again straight away.
  s = afterWrongTry(s, t0 + 5000 + LOCK_MS + 1);
  assert.ok(lockedUntil(s, t0 + 5000 + LOCK_MS + 2));
});

test('lockout: wrong tries far apart do not add up', () => {
  const t0 = Date.parse('2026-12-20T10:00:00Z');
  let s: FailState = NO_FAILS;
  for (let i = 0; i < 6; i++) s = afterWrongTry(s, t0 + i * (FAIL_WINDOW_MS + 1));
  assert.equal(lockedUntil(s, t0 + 6 * (FAIL_WINDOW_MS + 1)), null);
});

test('idle: logged out after the idle limit, not before', () => {
  const t0 = Date.parse('2026-12-20T10:00:00Z');
  assert.equal(idleTooLong(new Date(t0).toISOString(), t0 + IDLE_LIMIT_MS - 1), false);
  assert.equal(idleTooLong(new Date(t0).toISOString(), t0 + IDLE_LIMIT_MS + 1), true);
  assert.equal(idleTooLong(null, t0), false);
});

const main = { person_id: 'm', duties: '', is_owner: 1, is_admin: 0 };
const co = { person_id: 'c', duties: '', is_owner: 0, is_admin: 1 };
const co2 = { person_id: 'c2', duties: '', is_owner: 0, is_admin: 1 };
const staff = { person_id: 's', duties: 'belt', is_owner: 0, is_admin: 0 };

test('co-admins have full access like the main admin', () => {
  assert.ok(isAdmin(main) && isAdmin(co) && !isAdmin(staff));
  assert.ok(can(co, 'prices') && can(co, 'lab'));
  assert.deepEqual(tabsFor(co), tabsFor(main));
});

test('only the main admin makes or removes co-admins and edits them', () => {
  assert.ok(mayChangeAdmins(main));
  assert.ok(!mayChangeAdmins(co));
  assert.ok(mayEditPerson(main, co));
  assert.ok(!mayEditPerson(co, co2));
  assert.ok(!mayEditPerson(co, main));
  assert.ok(mayEditPerson(co, staff));
  assert.ok(!mayEditPerson(staff, staff));
  // Anyone may change their own name and password.
  assert.ok(mayEditPerson(co, co));
  assert.ok(mayEditPerson(main, main));
});
