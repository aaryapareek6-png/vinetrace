import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KEYBOARD_MARGIN, scrollToReveal } from './keyboardRoom.ts';

test('a field hidden behind the keyboard scrolls up until it sits just above it', () => {
  // Field bottom at 700 on screen, keyboard starts at 500, page scrolled 100 so far.
  assert.equal(scrollToReveal(700, 500, 100), 100 + 200 + KEYBOARD_MARGIN);
});

test('a field already above the keyboard (with room to spare) does not move the page', () => {
  assert.equal(scrollToReveal(400, 500, 100), null);
});

test('a field that touches the keyboard edge still gets the margin', () => {
  assert.equal(scrollToReveal(490, 500, 0), 490 + KEYBOARD_MARGIN - 500);
});

test('no keyboard measurement means no scrolling', () => {
  assert.equal(scrollToReveal(700, 0, 100), null);
});
