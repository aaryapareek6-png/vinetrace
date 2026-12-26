import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileKind } from './fileKind.ts';

test('the web never tries the phone file system', () => {
  assert.equal(fileKind('data:image/jpeg;base64,AAAA', true), 'inline');
  assert.equal(fileKind('blob:https://x/1', true), 'page');
  assert.equal(fileKind('file:///data/photo.jpg', true), 'gone');
});

test('a phone reads its own files, and a web address from a restored backup is gone', () => {
  assert.equal(fileKind('file:///data/photo.jpg', false), 'disk');
  assert.equal(fileKind('content://media/1', false), 'disk');
  assert.equal(fileKind('/data/user/0/tmp.jpg', false), 'disk');
  assert.equal(fileKind('data:application/pdf;base64,AAAA', false), 'inline');
  assert.equal(fileKind('blob:https://x/1', false), 'gone');
});
