// The small box the belt taps open, in the same style as the save check:
// the supervisor's decision for a lot (belts, packing, sticker), "Put on
// which belt?" (the decided belts already picked, one tap to confirm), the
// "this lot was finished" check, and "Why was it stopped?" (can be skipped).
// Open packing orders show as chips in both: optional, tap again to unpick.

import React, { useEffect, useState } from 'react';
import { Modal, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { useI18n } from '../i18n/I18nContext';
import { PrimaryButton } from './PrimaryButton';
import { ChipSelector } from './ChipSelector';
import { TextInputField } from './TextInputField';
import { PlanFields } from './PlanFields';
import { RADIUS, SPACING, TYPE } from '../theme/tokens';
import { BELT_COUNT } from '../lib/belt';
import { beltsOf, joinParts, packLabel, packsOf, type Sticker } from '../lib/lotPlan';
import type { LotPlanRecord } from '../lib/types';

/** An open packing order as the sheet shows it. */
export interface OrderChoice {
  id: string;
  name: string;
  /** Its box, "4.5 kg pouch"; '' when not said. */
  pack: string;
}

interface LotRef {
  inward_lot_id: string;
  label: string;
}

/** The part of a decision the sheet fills in. */
export type PlanChoice = Pick<LotPlanRecord, 'belts' | 'packs' | 'sticker' | 'note'>;

export type BeltSheetMode =
  | { kind: 'decide'; lot: LotRef; plan: LotPlanRecord | null; orders: OrderChoice[] }
  | {
      kind: 'putOn';
      lot: LotRef;
      plan: LotPlanRecord | null;
      /** Already picked. */
      belts: number[];
      /** Running on these already: not offered again. */
      onNow: number[];
      askFinished: boolean;
      orders: OrderChoice[];
    }
  /** "Stickers should be made"; then whatever still has to be asked. */
  | { kind: 'stickers'; lot: LotRef; packs: string | null; sticker: Sticker | null; next: BeltSheetMode | null }
  | { kind: 'reason'; beltEventIds: string[]; label: string; orders: OrderChoice[] };

interface Props {
  mode: BeltSheetMode | null;
  onCancel: () => void;
  onDecide: (lot: LotRef, choice: PlanChoice) => Promise<void>;
  onPutOn: (lot: LotRef, belts: number[], orderId: string | null, packing: Pick<PlanChoice, 'packs' | 'sticker'>) => Promise<void>;
  onReason: (beltEventIds: string[], reason: string, orderId: string | null) => Promise<void>;
  onNext: (mode: BeltSheetMode | null) => void;
}

export function BeltSheet({ mode, onCancel, onDecide, onPutOn, onReason, onNext }: Props) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const [belts, setBelts] = useState<number[]>([]);
  const [packs, setPacks] = useState<string[]>([]);
  const [sticker, setSticker] = useState<Sticker | null>(null);
  const [note, setNote] = useState('');
  const [finishedOk, setFinishedOk] = useState(false);
  const [reason, setReason] = useState('');
  const [orderId, setOrderId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (mode?.kind === 'putOn' || mode?.kind === 'decide') {
      setBelts(mode.kind === 'putOn' ? mode.belts : beltsOf(mode.plan));
      setPacks(packsOf(mode.plan));
      setSticker(mode.plan?.sticker ?? null);
      setNote(mode.plan?.note ?? '');
      setFinishedOk(mode.kind === 'decide' || !mode.askFinished);
    }
    if (mode?.kind === 'reason') setReason('');
    setOrderId(null);
  }, [mode]);

  const orderChips = (orders: OrderChoice[], onPick: (o: OrderChoice | null) => void) =>
    orders.length === 0 ? null : (
      <ChipSelector
        label={t('belt.orderOptional')}
        options={orders.map((o) => ({ key: o.id, label: o.name }))}
        selected={orderId ? [orderId] : []}
        onChange={(keys) => onPick(keys[0] === orderId ? null : orders.find((o) => o.id === keys[0]) ?? null)}
      />
    );

  const beltChips = (label: string, onNow: number[] = []) => (
    <ChipSelector
      label={label}
      hint={t('belt.manyHint')}
      options={Array.from({ length: BELT_COUNT }, (_, i) => i + 1)
        .filter((n) => !onNow.includes(n))
        .map((n) => ({ key: String(n), label: String(n) }))}
      selected={belts.map(String)}
      onChange={(keys) => setBelts(keys.map(Number).sort((a, b) => a - b))}
      multi
      oneRow
    />
  );
  const packing = (orders: OrderChoice[]) => (
    <PlanFields
      packs={packs}
      extraPacks={orders.map((o) => o.pack).filter(Boolean)}
      sticker={sticker}
      onPacks={setPacks}
      onSticker={setSticker}
    />
  );

  const run = async (fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };

  let body: React.ReactNode = null;
  if (mode?.kind === 'decide') {
    body = (
      <>
        <Text accessibilityRole="header" style={[TYPE.heading, { color: colors.text }]}>
          {t('plan.title')}
        </Text>
        <Text style={[TYPE.body, { color: colors.textMuted }]}>{mode.lot.label}</Text>
        {beltChips(t('plan.beltsLabel'))}
        {packing(mode.orders)}
        <TextInputField label={t('plan.note')} value={note} onChangeText={setNote} maxLength={256} />
        <PrimaryButton
          label={t('plan.save')}
          onPress={() => run(() => onDecide(mode.lot, { belts: joinParts(belts), packs: joinParts(packs), sticker, note: note.trim() || null }))}
          loading={busy}
        />
        <PrimaryButton label={t('belt.cancel')} onPress={onCancel} variant="outline" />
      </>
    );
  } else if (mode?.kind === 'putOn' && !finishedOk) {
    body = (
      <>
        <Text accessibilityRole="header" style={[TYPE.heading, { color: colors.text }]}>
          {t('belt.finishedTitle')}
        </Text>
        <Text style={[TYPE.body, { color: colors.text }]}>{t('belt.finishedBody', { lot: mode.lot.label })}</Text>
        <PrimaryButton label={t('belt.finishedYes')} onPress={() => setFinishedOk(true)} />
        <PrimaryButton label={t('belt.cancel')} onPress={onCancel} variant="outline" />
      </>
    );
  } else if (mode?.kind === 'putOn') {
    body = (
      <>
        <Text accessibilityRole="header" style={[TYPE.heading, { color: colors.text }]}>
          {t('belt.putOnTitle')}
        </Text>
        <Text style={[TYPE.body, { color: colors.textMuted }]}>{mode.lot.label}</Text>
        {beltChips(t('belt.beltNo'), mode.onNow)}
        {packing(mode.orders)}
        {orderChips(mode.orders, (o) => setOrderId(o?.id ?? null))}
        <PrimaryButton
          label={belts.length ? t('belt.putOnButton', { n: belts.join(', ') }) : t('belt.pickBelt')}
          onPress={() => run(() => onPutOn(mode.lot, belts, orderId, { packs: joinParts(packs), sticker }))}
          disabled={belts.length === 0}
          loading={busy}
        />
        <PrimaryButton label={t('belt.cancel')} onPress={onCancel} variant="outline" />
      </>
    );
  } else if (mode?.kind === 'stickers') {
    body = (
      <>
        <Text accessibilityRole="header" style={[TYPE.heading, { color: colors.text }]}>
          {t('belt.stickersTitle')}
        </Text>
        <Text style={[TYPE.body, { color: colors.text }]}>{mode.lot.label}</Text>
        {mode.packs && <Text style={[TYPE.body, { color: colors.text }]}>{packsOf(mode).map((x) => packLabel(x, t)).join(', ')}</Text>}
        <Text style={[TYPE.body, { color: colors.text }]}>{t(mode.sticker ? `plan.sticker.${mode.sticker}` : 'belt.stickersNotDecided')}</Text>
        <PrimaryButton label={t('belt.stickersOk')} onPress={() => onNext(mode.next)} />
      </>
    );
  } else if (mode?.kind === 'reason') {
    body = (
      <>
        <Text accessibilityRole="header" style={[TYPE.heading, { color: colors.text }]}>
          {t('belt.reasonTitle', { lot: mode.label })}
        </Text>
        {orderChips(mode.orders, (o) => {
          setOrderId(o?.id ?? null);
          setReason(o ? t('belt.priorityFor', { order: o.name }) : '');
        })}
        <TextInputField
          label={t('belt.reason')}
          hint={t('belt.reasonHint')}
          value={reason}
          onChangeText={setReason}
          maxLength={128}
        />
        <PrimaryButton label={t('belt.reasonSave')} onPress={() => run(() => onReason(mode.beltEventIds, reason, orderId))} loading={busy} />
        <PrimaryButton label={t('belt.reasonSkip')} onPress={() => run(() => onReason(mode.beltEventIds, '', null))} variant="outline" />
      </>
    );
  }

  return (
    <Modal visible={!!mode} transparent animationType="fade" onRequestClose={() => (mode?.kind === 'stickers' ? onNext(mode.next) : onCancel())}>
      <View style={styles.backdrop}>
        <View style={[styles.dialog, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
            {body}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center', padding: SPACING.lg },
  dialog: { width: '100%', maxWidth: 420, maxHeight: '92%', borderWidth: 1, borderRadius: RADIUS.md },
  body: { padding: SPACING.lg, gap: SPACING.sm },
});
