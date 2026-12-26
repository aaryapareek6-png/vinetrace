import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_ROOM, roomOccupancy, roomProblems, spotGrid, type RoomPallet } from './precoolRoom.ts';

test('default room is A1 to B5', () => {
  assert.deepEqual(spotGrid(DEFAULT_ROOM), [
    ['A1', 'A2', 'A3', 'A4', 'A5'],
    ['B1', 'B2', 'B3', 'B4', 'B5'],
  ]);
});

test('lanes go A to Z and spots number from the door', () => {
  const g = spotGrid({ ...DEFAULT_ROOM, lanes: 26, spots: 3 });
  assert.equal(g.length, 26);
  assert.deepEqual(g[25], ['Z1', 'Z2', 'Z3']);
});

test('room size: 1 to 26 lanes, 1 to 20 spots, a name', () => {
  assert.deepEqual(roomProblems({ name: 'Room 1', lanes: 2, spots: 5 }), []);
  assert.deepEqual(roomProblems({ name: ' ', lanes: 0, spots: 21 }), ['name', 'lanes', 'spots']);
  assert.deepEqual(roomProblems({ name: 'R', lanes: 27, spots: 1.5 }), ['lanes', 'spots']);
});

const p = (id: string, step: RoomPallet['step'], grid: string | null, room_id: string | null = 'room-1'): RoomPallet => ({
  pallet_id: id, label: id, short: id, step, grid, room_id,
});

test('pallets show in their spot by state; finished pallets leave the room', () => {
  const o = roomOccupancy(DEFAULT_ROOM, [
    p('P1', 'finish', 'A1'),
    p('P2', 'again', 'B2'),
    p('P3', 'coldStore', 'A4'),
    p('P4', 'load', 'A5'),
    p('P5', 'start', null),
    p('P6', null, 'A3'),
  ]);
  assert.deepEqual(Object.keys(o.spots).sort(), ['A1', 'A4', 'B2']);
  assert.equal(o.spots.A1[0].state, 'cooling');
  assert.equal(o.spots.B2[0].state, 'again');
  assert.equal(o.spots.A4[0].state, 'done');
  assert.deepEqual(o.waiting.map((x) => x.pallet_id), ['P5']);
  assert.deepEqual(o.elsewhere, []);
});

test('two pallets in one spot both show (warned when it happens, never blocked)', () => {
  const o = roomOccupancy(DEFAULT_ROOM, [p('P1', 'finish', 'A1'), p('P2', 'finish', 'A1')]);
  assert.equal(o.spots.A1.length, 2);
});

test('old spots (1 to 6) and spots of a smaller room are listed, not lost', () => {
  const o = roomOccupancy(DEFAULT_ROOM, [p('P1', 'finish', '3', null), p('P2', 'finish', 'C7')]);
  assert.deepEqual(o.elsewhere.map((x) => x.pallet_id), ['P1', 'P2']);
});

test('pallets of another room stay out of this one', () => {
  const o = roomOccupancy(DEFAULT_ROOM, [p('P1', 'finish', 'A1', 'room-2')]);
  assert.deepEqual(o.spots, {});
  assert.deepEqual(o.elsewhere, []);
});

test('a spot written before rooms existed counts for the first room', () => {
  const o = roomOccupancy(DEFAULT_ROOM, [p('P1', 'finish', 'B5', null)], true);
  assert.equal(o.spots.B5[0].pallet_id, 'P1');
});
