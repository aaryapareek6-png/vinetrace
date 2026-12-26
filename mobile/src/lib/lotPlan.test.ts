import test from 'node:test';
import assert from 'node:assert/strict';
import { askStickers, beltsOf, cardStart, inRunOrder, isDecided, joinParts, packDiffers, packsOf, planText, stickerDiffers } from './lotPlan.ts';
import type { LotPlanRecord } from './types';

const plan = (x: Partial<LotPlanRecord> = {}) =>
  ({ plan_id: 'L', inward_lot_id: 'L', belts: '2, 1', packs: '4.5 kg pouch', sticker: 'WITH', note: null, recorded_by: null, created_at: '', ...x }) as LotPlanRecord;
const t = (k: string, v?: Record<string, string | number>) => (v ? `${k}(${v.n})` : k);

test('belts and packs are read back as chosen, in order, nonsense left out', () => {
  assert.deepEqual(beltsOf(plan()), [1, 2]);
  assert.deepEqual(beltsOf(plan({ belts: '1, x, 1, 0' })), [1]);
  assert.deepEqual(packsOf(plan({ packs: '5 kg punnet, 4.5 kg pouch' })), ['5 kg punnet', '4.5 kg pouch']);
  assert.deepEqual([beltsOf(null), packsOf(undefined), joinParts([]), joinParts([1, 2])], [[], [], null, '1, 2']);
});

test('one line says the whole decision', () => {
  assert.equal(planText(plan({ note: 'Small first' }), t), 'plan.belts(1, 2), 4.5 kg order.style.pouch, plan.sticker.WITH, Small first');
  assert.equal(planText(plan({ belts: '3', packs: null, sticker: null }), t), 'belt.name(3)');
  assert.equal(planText(plan({ belts: null, packs: null, sticker: null }), t), null);
  assert.equal(planText(null, t), null);
});

test('the pallet card starts only with what is certain', () => {
  assert.deepEqual(cardStart(plan()), { pack: '4.5 kg pouch', label: 'LABELLED', askLabel: false });
  assert.deepEqual(cardStart(plan({ packs: '5 kg punnet, 4.5 kg pouch', sticker: 'BOTH' })), { pack: null, label: null, askLabel: true });
  assert.deepEqual(cardStart(null), { pack: null, label: null, askLabel: false });
});

test('a card against the decision is noticed, silence is not', () => {
  assert.equal(stickerDiffers(plan(), 'UNLABELLED'), true);
  assert.equal(stickerDiffers(plan(), 'LABELLED'), false);
  assert.equal(stickerDiffers(plan(), null), false);
  assert.equal(stickerDiffers(plan({ sticker: 'BOTH' }), 'UNLABELLED'), false);
});

test('a card packed another way is noticed, whatever the language', () => {
  assert.equal(packDiffers(plan(), '5 kg punnet'), true);
  assert.equal(packDiffers(plan(), '4.5 kg पाउच'), false);
  assert.equal(packDiffers(plan({ packs: '5 kg punnet, 4.5 kg pouch' }), '5 kg punnet'), false);
  assert.equal(packDiffers(plan(), ''), false);
  assert.equal(packDiffers(plan({ packs: null }), '5 kg punnet'), false);
});

test('stickers are asked for once, and never when none are wanted', () => {
  const first = { ranBefore: false, before: null };
  assert.equal(askStickers('WITH', first), true);
  assert.equal(askStickers('BOTH', first), true);
  assert.equal(askStickers(null, first), true);
  assert.equal(askStickers('WITHOUT', first), false);
  assert.equal(askStickers('WITH', { ranBefore: true, before: 'WITH' }), false);
  assert.equal(askStickers('WITH', { ranBefore: true, before: 'WITHOUT' }), true);
});

test('lots go in the order given, counted from 1; the rest follow as they stood', () => {
  const lots = ['a', 'b', 'c', 'd'].map((inward_lot_id) => ({ inward_lot_id }));
  const plans = { b: { run_order: 5 }, d: { run_order: 2 }, c: { run_order: null } };
  assert.deepEqual(inRunOrder(lots, plans).map((l) => [l.inward_lot_id, l.turn]), [['d', 1], ['b', 2], ['a', null], ['c', null]]);
});

test('a place in the order is not a packing decision', () => {
  assert.equal(isDecided({ belts: null, packs: null, sticker: null, note: null }), false);
  assert.equal(isDecided({ belts: null, packs: null, sticker: 'WITH', note: null }), true);
  assert.equal(isDecided(null), false);
});
