// The supervisor's taps for a lot, shared by the Packhouse tab, Farms and
// Trace: decide (belts, packing, sticker), put on one or more belts, pause on
// one belt, finished. A lot that was stopped gets an optional "why" box, which
// can be skipped. Every tap is kept (belt_events), so mistakes are put right
// through Correct on the lot page.
//
//   const belt = useBeltActions(reload);
//   belt.putOn({ inward_lot_id, label }) ... {belt.element}

import React, { useRef, useState } from 'react';
import { addBeltEvents, getLastBeltNo, getLot, getLotBelts, getLotPlan, getPackingOrders, saveLotPlan, setBeltEventReason } from './db';
import { boxText, orderName } from './packing';
import { lotCode } from './format';
import { oneAtATime, planPutOn } from './belt';
import { askStickers, beltsOf, isDecided } from './lotPlan';
import { useAuth } from './AuthContext';
import { BeltSheet, BeltSheetMode, OrderChoice, PlanChoice } from '../components/BeltSheet';

/** Open packing orders, for the optional order chips. */
async function openOrders(): Promise<OrderChoice[]> {
  const orders = await getPackingOrders(true);
  // The pack is stored as plain text, so commas (which separate packs) go.
  const names = orders.map(orderName);
  return orders.map((o, i) => {
    const pack = boxText(o, (s) => s.toLowerCase()).replace(/,/g, ' ');
    // Several boxes for one buyer: the box tells them apart.
    const shared = names.filter((n) => n === names[i]).length > 1;
    return { id: o.packing_order_id, name: [names[i], shared && pack].filter(Boolean).join(', '), pack };
  });
}

interface LotRef {
  inward_lot_id: string;
  /** e.g. "L-0001, Sunil Kadam" */
  label: string;
}

export function useBeltActions(onChanged: () => void) {
  const { person } = useAuth();
  const [mode, setMode] = useState<BeltSheetMode | null>(null);
  // One tap at a time: a quick double tap on Pause or Finished saves once.
  const once = useRef(oneAtATime(async (fn: () => Promise<void>) => fn())).current;

  const reasonFor = async (beltEventIds: string[], label: string): Promise<BeltSheetMode> =>
    ({ kind: 'reason', beltEventIds, label, orders: await openOrders() });
  const askReason = async (beltEventIds: string[], label: string) => setMode(await reasonFor(beltEventIds, label));

  const savePlan = async (lotId: string, choice: Partial<PlanChoice>) => {
    const before = await getLotPlan(lotId);
    const now = { belts: before?.belts ?? null, packs: before?.packs ?? null, sticker: before?.sticker ?? null, note: before?.note ?? null, ...choice };
    if ((['belts', 'packs', 'sticker', 'note'] as const).every((k) => now[k] === (before?.[k] ?? null))) return;
    await saveLotPlan({
      plan_id: lotId,
      inward_lot_id: lotId,
      ...now,
      run_order: before?.run_order ?? null,
      recorded_by: person?.full_name ?? before?.recorded_by ?? null,
      sync_status: 'PENDING_SYNC',
      created_at: before?.created_at ?? new Date().toISOString(),
    });
  };

  const decide = (lot: LotRef) => once(async () => {
    setMode({ kind: 'decide', lot, plan: await getLotPlan(lot.inward_lot_id), orders: await openOrders() });
  });

  const confirmDecide = (lot: LotRef, choice: PlanChoice) => once(async () => {
    await savePlan(lot.inward_lot_id, choice);
    onChanged();
    setMode(null);
  });

  const putOn = (lot: LotRef) => once(async () => {
    const own = (await getLotBelts())[lot.inward_lot_id];
    const plan = await getLotPlan(lot.inward_lot_id);
    const onNow = own?.on.map((e) => e.belt_no) ?? [];
    const decided = beltsOf(plan).filter((n) => !onNow.includes(n));
    // Already running with nothing more decided: the next belt is theirs to pick.
    const belts = decided.length || onNow.length ? decided : [await getLastBeltNo()];
    setMode({ kind: 'putOn', lot, plan, belts, onNow, askFinished: own?.event === 'FINISH', orders: await openOrders() });
  });

  const confirmPutOn = (lot: LotRef, belts: number[], orderId: string | null, packing: Pick<PlanChoice, 'packs' | 'sticker'>) => once(async () => {
    const beltsNow = await getLotBelts();
    const { put, stop } = planPutOn(lot.inward_lot_id, belts, beltsNow);
    const plan = await getLotPlan(lot.inward_lot_id);
    // Belts decided before stay as decided; the taps say where it really ran.
    await savePlan(lot.inward_lot_id, isDecided(plan) ? packing : packing.packs || packing.sticker ? { ...packing, belts: belts.join(', ') } : {});
    const ids = await addBeltEvents([
      ...stop.map((s) => ({ inward_lot_id: s.lotId, belt_no: s.belt, event: 'PAUSE' as const })),
      ...put.map((belt_no) => ({ inward_lot_id: lot.inward_lot_id, belt_no, event: 'ON' as const, packing_order_id: orderId })),
    ]);
    onChanged();
    // Ask why only for lots that now run nowhere.
    const after = await getLotBelts();
    const stopped = stop.map((s, i) => ({ ...s, id: ids[i] })).filter((s) => after[s.lotId]?.event === 'PAUSE');
    // The owner: "Stickers should be made" pops up when a lot goes on a belt.
    const stickers = put.length > 0 && askStickers(packing.sticker, { ranBefore: !!beltsNow[lot.inward_lot_id], before: plan?.sticker });
    const show = (next: BeltSheetMode | null) =>
      setMode(stickers ? { kind: 'stickers', lot, packs: packing.packs, sticker: packing.sticker, next } : next);
    if (stopped.length === 0) {
      show(null);
      return;
    }
    const lots = await Promise.all([...new Set(stopped.map((s) => s.lotId))].map(getLot));
    show(await reasonFor(
      stopped.map((s) => s.id),
      lots.map((l) => (l ? [lotCode(l), l.farmer_full_name].filter(Boolean).join(', ') : '')).filter(Boolean).join('; ')
    ));
  });

  const pause = (lotId: string, belt: number, label: string) => once(async () => {
    const own = (await getLotBelts())[lotId];
    if (!own?.on.some((e) => e.belt_no === belt)) return;
    const ids = await addBeltEvents([{ inward_lot_id: lotId, belt_no: belt, event: 'PAUSE' }]);
    onChanged();
    // Still running on another belt: nothing to explain.
    if (own.on.length === 1) await askReason(ids, label);
  });

  const finish = (lotId: string) => once(async () => {
    const own = (await getLotBelts())[lotId];
    if (!own || own.event === 'FINISH') return;
    await addBeltEvents([{ inward_lot_id: lotId, belt_no: own.tap.belt_no, event: 'FINISH' }]);
    onChanged();
  });

  const saveReason = async (beltEventIds: string[], reason: string, orderId: string | null) => {
    const r = reason.trim();
    if (r || orderId) {
      for (const id of beltEventIds) await setBeltEventReason(id, r || null, orderId);
      onChanged();
    }
    setMode(null);
  };

  const element = (
    <BeltSheet mode={mode} onCancel={() => setMode(null)} onDecide={confirmDecide} onPutOn={confirmPutOn} onReason={saveReason} onNext={setMode} />
  );

  return { decide, putOn, pause, finish, element };
}
