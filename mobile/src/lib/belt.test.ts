import { test } from 'node:test';
import assert from 'node:assert/strict';
import { beltBoard, canPutOnBelt, listedOnPackhouse, lotBelts, oneAtATime, planPutOn } from './belt.ts';
import type { BeltEventLite } from './belt.ts';

const ev = (lot: string, event: BeltEventLite['event'], belt: number, at: string, seq: number): BeltEventLite => ({
  inward_lot_id: lot,
  belt_no: belt,
  event,
  at: `2026-12-17T${at}:00.000Z`,
  seq,
});

const state = (...events: BeltEventLite[]) => lotBelts(events)!;
const on = (...events: BeltEventLite[]) => state(...events).on.map((e) => e.belt_no);

test('a lot with no taps is waiting', () => {
  assert.equal(lotBelts([]), null);
});

test('the latest tap decides the state', () => {
  const s = state(ev('A', 'ON', 1, '10:00', 1), ev('A', 'PAUSE', 1, '10:30', 2));
  assert.deepEqual([s.event, s.tap.belt_no, s.tap.at, s.on], ['PAUSE', 1, '2026-12-17T10:30:00.000Z', []]);
});

test('taps in the same second keep the order they were saved in', () => {
  const pause = ev('A', 'PAUSE', 1, '11:00', 5);
  const again = ev('A', 'ON', 1, '11:00', 6);
  assert.equal(state(pause, again).event, 'ON');
  assert.equal(state(again, pause).event, 'ON');
});

test('a lot runs on two belts; pausing one leaves the other running', () => {
  const two = [ev('A', 'ON', 2, '10:00', 1), ev('A', 'ON', 1, '10:00', 2)];
  assert.deepEqual(on(...two), [1, 2]);
  const one = state(...two, ev('A', 'PAUSE', 2, '11:00', 3));
  assert.deepEqual([one.event, one.on.map((e) => e.belt_no), one.tap.belt_no], ['ON', [1], 1]);
});

test('finished ends it on every belt, and it can start again', () => {
  const done = [ev('A', 'ON', 1, '10:00', 1), ev('A', 'ON', 2, '10:00', 2), ev('A', 'FINISH', 1, '12:00', 3)];
  assert.deepEqual([state(...done).event, on(...done)], ['FINISH', []]);
  assert.deepEqual(on(...done, ev('A', 'ON', 3, '13:00', 4)), [3]);
});

test('putting a lot on busy belts stops the lots there', () => {
  const lots = { A: state(ev('A', 'ON', 1, '10:00', 1)), C: state(ev('C', 'ON', 3, '10:00', 2)) };
  assert.deepEqual(planPutOn('B', [1, 2, 3], lots), { put: [1, 2, 3], stop: [{ lotId: 'A', belt: 1 }, { lotId: 'C', belt: 3 }], askFinishedCheck: false });
  assert.deepEqual(planPutOn('B', [2], lots).stop, []);
});

test('a belt the lot is on already needs nothing', () => {
  assert.deepEqual(planPutOn('A', [1, 2], { A: state(ev('A', 'ON', 1, '10:00', 1)) }), { put: [2], stop: [], askFinishedCheck: false });
});

test('a finished lot asks before going back on', () => {
  assert.equal(planPutOn('A', [1], { A: state(ev('A', 'FINISH', 1, '10:00', 1)) }).askFinishedCheck, true);
});

test('two lots claiming one belt: the later one is on it', () => {
  assert.deepEqual(beltBoard({ A: state(ev('A', 'ON', 1, '10:00', 1)), B: state(ev('B', 'ON', 1, '10:05', 2)) }), { 1: 'B' });
});

test('a lot on a belt stays listed even once some boxes are on a pallet', () => {
  assert.equal(listedOnPackhouse({ event: 'ON', sentUp: true, onPallet: true }), true);
  assert.equal(listedOnPackhouse({ event: 'PAUSE', sentUp: true, onPallet: true }), true);
  assert.equal(listedOnPackhouse({ event: 'FINISH', sentUp: true, onPallet: false }), false);
  // Never on a belt: waiting, unless it went up the old way or is packed.
  assert.equal(listedOnPackhouse({ event: null, sentUp: false, onPallet: false }), true);
  assert.equal(listedOnPackhouse({ event: null, sentUp: true, onPallet: false }), false);
  assert.equal(listedOnPackhouse({ event: null, sentUp: false, onPallet: true }), false);
});

test('put on belt is offered for paused and finished lots, even part-packed', () => {
  assert.equal(canPutOnBelt({ event: 'PAUSE', sentUp: true, onPallet: true }), true);
  assert.equal(canPutOnBelt({ event: 'FINISH', sentUp: true, onPallet: true }), true);
  assert.equal(canPutOnBelt({ event: 'ON', sentUp: true, onPallet: false }), false);
  assert.equal(canPutOnBelt({ event: null, sentUp: false, onPallet: false }), true);
  assert.equal(canPutOnBelt({ event: null, sentUp: true, onPallet: false }), false);
  assert.equal(canPutOnBelt({ event: null, sentUp: false, onPallet: true }), false);
});

test('a second tap while the first is saving does nothing', async () => {
  let calls = 0;
  const tap = oneAtATime(async () => {
    calls += 1;
    await new Promise((r) => setTimeout(r, 20));
  });
  await Promise.all([tap(), tap()]);
  assert.equal(calls, 1);
  await tap();
  assert.equal(calls, 2);
});
