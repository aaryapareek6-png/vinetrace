import { test } from 'node:test';
import assert from 'node:assert/strict';
import { forBackup } from './backupFilter.ts';

test('people go into the backup without password hashes or salts', () => {
  const rows = forBackup('people', [{ person_id: 'a', full_name: 'Ravi', password_hash: 'h', salt: 's', duties: 'belt' }]);
  assert.deepEqual(rows, [{ person_id: 'a', full_name: 'Ravi', duties: 'belt' }]);
});

test('login state and the recovery code never go into the backup', () => {
  const rows = forBackup('app_settings', [
    { key: 'session.person_id', value: '"a"' },
    { key: 'session.last_active', value: '"x"' },
    { key: 'owner.recovery_hash', value: '{}' },
    { key: 'login.fails.ravi', value: '{}' },
    { key: 'theme', value: '"light"' },
  ]);
  assert.deepEqual(rows, [{ key: 'theme', value: '"light"' }]);
});

test('other tables are kept whole', () => {
  const rows = [{ lot: 'L-1' }];
  assert.deepEqual(forBackup('packhouse_inward', rows), rows);
});
