// Digital pallet card — mirrors the yellow paper card used in the packhouse:
//   PALLET POSITION No | DATE | TIME | SIGN
//   Pallet packing details: Grower GGN / MH code / Lot code | size ("L") |
//                           No of boxes | Layer No (bottom to top)
//   (Container No is filled in later, when the pallet is loaded.)
// The paper card has several packing rows, so a pallet can hold boxes from
// more than one lot/grower. Picking a lot fills in that grower's GGN and MH
// code; nobody types them. Date and time default to now.

import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { useI18n } from '../../i18n/I18nContext';
import { Page } from '../../components/Page';
import { PageTitle } from '../../components/PageTitle';
import { SavedState } from '../../components/SavedState';
import { ActionBar, actionBarButton } from '../../components/ActionBar';
import { TextInputField } from '../../components/TextInputField';
import { DateTimeField } from '../../components/DateTimeField';
import { SelectField } from '../../components/SelectField';
import { ChipSelector } from '../../components/ChipSelector';
import { PrimaryButton } from '../../components/PrimaryButton';
import { FieldError } from '../../components/FieldLabel';
import { SPACING, TABULAR, TYPE } from '../../theme/tokens';
import { GRADE_OPTIONS } from '../../data/options';
import { okForEurope, ResidueWarning } from '../../components/ResidueWarning';
import { FormScope, useDraft } from '../../lib/useDraft';
import { getLastPalletRecord, getLotPlans, getPackingOrders, getLotsTogether, getRecentLots, insertPalletCard, palletNumberWaiting, suggestNextPalletNumber } from '../../lib/db';
import { boxText, followPack, orderName } from '../../lib/packing';
import { formatAmount, unusualAmount } from '../../lib/checks';
import { useSaveCheck } from '../../components/SaveCheck';
import { newSurveyId } from '../../lib/id';
import { formatTimestampDate, lotCode } from '../../lib/format';
import { GradeCategory, LotPlanRecord, LotRow, PackingOrderRow } from '../../lib/types';
import { parseNumeric } from '../../lib/validation';
import { storableTemp } from '../../lib/precool';
import { SyncEngineState } from '../../lib/useSyncEngine';
import { workNow } from '../../lib/clock';
import { comesBefore } from '../../lib/order';
import { cardStart, packDiffers, packLabel, planText, stickerDiffers } from '../../lib/lotPlan';
import { defaultGrossKg, packKind, packsPerBox } from '../../lib/packs';
import { BOXES_PER_PALLET, boxKgFromText, lotsTogether, overPallet, refusedPacking, stockOfGroup } from '../../lib/stock';
import { overPackedText } from '../../lib/overPacked';

interface Props {
  sync: SyncEngineState;
  onDone: () => void;
  /** Opened from a lot's "Put on a pallet" button: that lot is already chosen. */
  initialLotId?: string;
}

interface DraftLine {
  key: string;
  lotId: string;
  size: string;
  boxes: string;
  layer: string;
  /** Kg in one box. Drafts from before have none. */
  boxKg?: string;
}

const emptyLine = (size = '', boxKg = ''): DraftLine => ({ key: newSurveyId(), lotId: '', size, boxes: '', layer: '', boxKg });

/** A typed box weight: empty is "not known" (null); not a positive number is NaN. */
const lineKg = (l: DraftLine): number | null => {
  const s = (l.boxKg ?? '').trim().replace(',', '.');
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? n : NaN;
};

export function PalletCardScreen({ sync, onDone, initialLotId }: Props) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const [lots, setLots] = useState<LotRow[]>([]);
  const [palletNumber, setPalletNumber] = useState('');
  const [packedAt, setPackedAt] = useState(() => workNow());
  const [signedBy, setSignedBy] = useState('');
  const [lines, setLines] = useState<DraftLine[]>([{ ...emptyLine(), lotId: initialLotId ?? '' }]);
  const [pulpTemp, setPulpTemp] = useState('');
  const [grade, setGrade] = useState<GradeCategory | ''>('');
  const [packageType, setPackageType] = useState('');
  const [orders, setOrders] = useState<PackingOrderRow[]>([]);
  const [orderId, setOrderId] = useState('');
  const [notes, setNotes] = useState('');
  const [capacity, setCapacity] = useState(String(BOXES_PER_PALLET));
  // '' = follow the net box weight (half a kilo more) until typed.
  const [grossKg, setGrossKg] = useState('');
  const [labelState, setLabelState] = useState<'LABELLED' | 'UNLABELLED' | ''>('');
  const [plans, setPlans] = useState<Record<string, LotPlanRecord>>({});
  // What the card filled in by itself: only that may be replaced by a lot's decision.
  const filled = useRef({ pack: '', label: '' });
  const restored = useRef(false);
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedNumber, setSavedNumber] = useState<string | null>(null);

  useEffect(() => {
    getRecentLots().then(setLots);
    getPackingOrders(true).then(setOrders);
    suggestNextPalletNumber().then((n) => setPalletNumber((cur) => cur || n));
    // Package type rarely changes, so it starts as last time. The signer is
    // never filled in by itself: recent names are one-tap buttons instead.
    // The supervisor's decision for the lot comes before that.
    Promise.all([getLastPalletRecord(), getLotPlans()]).then(([last, p]) => {
      setPlans(p);
      if (restored.current) return;
      const start = cardStart(initialLotId ? p[initialLotId] : null);
      const pack = start.pack ? packLabel(start.pack, t) : last?.package_type || '';
      const label = start.label ?? (start.askLabel ? '' : last?.label_state ?? '');
      filled.current = { pack, label };
      setPackageType((cur) => cur || pack);
      setLabelState((cur) => cur || label);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const lotById = (id: string) => lots.find((l) => l.inward_lot_id === id);
  const styleLabel = (s: string) => t(`order.style.${s}`).toLowerCase();

  // The chosen package's box weight: the order's, or read from "5 kg punnet".
  // Rows follow it when it changes, except a weight typed by hand.
  const order = orders.find((o) => o.packing_order_id === orderId);
  const packKg = order?.box_kg && packageType === boxText(order, styleLabel) ? order.box_kg : boxKgFromText(packageType);
  const lastPackKg = useRef<number | null>(null);
  useEffect(() => {
    if (packKg === null) return;
    const old = lastPackKg.current;
    lastPackKg.current = packKg;
    setLines((cur) => followPack(cur, old, packKg));
  }, [packKg]);

  // One unfinished pallet card at a time, wherever it was opened from.
  const draftLots = lines.map((l) => lotById(l.lotId)).filter(Boolean).map((l) => lotCode(l as LotRow));
  const keep = useDraft(
    {
      key: 'palletCard',
      titleKey: 'todo.palletCard',
      detail: [palletNumber.trim() ? t('pallet.title', { number: palletNumber.trim() }) : '', ...draftLots].filter(Boolean).join(', '),
      open: { kind: 'newPallet' },
    },
    { palletNumber, packedAt, signedBy, lines, pulpTemp, grade, packageType, notes, orderId, capacity, grossKg, labelState },
    (v) => {
      restored.current = true;
      lastPackKg.current = null;
      setPalletNumber(v.palletNumber);
      setPackedAt(v.packedAt);
      setSignedBy(v.signedBy);
      setLines(v.lines);
      setPulpTemp(v.pulpTemp);
      setGrade(v.grade);
      setPackageType(v.packageType);
      setNotes(v.notes);
      // Drafts from before packing orders have none.
      setOrderId(v.orderId ?? '');
      setCapacity(v.capacity ?? String(BOXES_PER_PALLET));
      setGrossKg(v.grossKg ?? '');
      setLabelState(v.labelState ?? '');
    },
  );
  const lotOptions = lots.map((l) => ({
    key: l.inward_lot_id,
    label: [lotCode(l), l.farmer_full_name, formatTimestampDate(l.received_timestamp)].filter(Boolean).join(', '),
  }));

  const updateLine = (key: string, patch: Partial<DraftLine>) =>
    setLines((cur) => cur.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  /** Picking a lot brings its decision, unless an order was chosen or something typed. */
  const pickLot = (key: string, lotId: string) => {
    const start = cardStart(plans[lotId]);
    // Other rows already counted stay as they are; saving then asks about this lot's decision.
    const counted = lines.some((l) => l.key !== key && l.lotId && l.boxes);
    const usePack = !!start.pack && !orderId && !counted && (packageType === '' || packageType === filled.current.pack);
    updateLine(key, { lotId });
    if (usePack) {
      filled.current.pack = packLabel(start.pack as string, t);
      setPackageType(filled.current.pack);
    }
    if ((start.label || start.askLabel) && (labelState === '' || labelState === filled.current.label)) {
      filled.current.label = start.label ?? '';
      setLabelState(start.label ?? '');
    }
  };

  const totalBoxes = lines.reduce((sum, l) => sum + (Number(l.boxes) || 0), 0);

  const capacityNum = /^\d+$/.test(capacity.trim()) ? parseInt(capacity.trim(), 10) : NaN;
  const capacityError = capacityNum >= 1 && capacityNum <= 999 ? undefined : t('pallet.capacityBad');
  const capOrDefault = capacityNum >= 1 ? capacityNum : BOXES_PER_PALLET;
  const palletOver = overPallet(totalBoxes, capOrDefault);
  // Box weight for a new row: the package's.
  const defaultKg = () => String(packKg ?? order?.box_kg ?? '');

  const lineErrors = lines.map((l) => ({
    lot: l.lotId ? undefined : t('pallet.errorLot'),
    boxes: Number(l.boxes) > 0 ? undefined : t('pallet.errorBoxes'),
    // Without it nobody can tell whether more is packed than arrived.
    boxKg: lineKg(l) === null ? t('pallet.boxKgNeeded') : Number.isNaN(lineKg(l)) ? t('pallet.boxKgBad') : undefined,
  }));
  // One gross weight per card: suggested only when every row has the same box.
  const nets = [...new Set(lines.map(lineKg))];
  const netKg = nets.length === 1 && nets[0] && !Number.isNaN(nets[0]) ? nets[0] : null;
  const grossText = grossKg.trim().replace(',', '.');
  const grossNum = grossText ? Number(grossText) : defaultGrossKg(netKg);
  const grossError = grossNum !== null && !(grossNum > 0) ? t('pallet.boxKgBad') : undefined;
  const kind = packKind(packageType);
  const perBox = packsPerBox(kind, netKg);
  const numberError = palletNumber.trim() ? undefined : t('pallet.errorNumber');
  const signError = signedBy.trim() ? undefined : t('pallet.errorSign');
  const tempError = storableTemp(parseNumeric(pulpTemp)) ? undefined : t('coldChain.tempRange');
  const valid = !numberError && !signError && !capacityError && !grossError && !tempError && lineErrors.every((e) => !e.lot && !e.boxes && !e.boxKg);

  const check = useSaveCheck();

  // Possible but usually a mistake: asked about before saving.
  const warnings = async (): Promise<string[]> => {
    const w: string[] = [];
    if (await palletNumberWaiting(palletNumber)) w.push(t('check.palletNumberUsed', { number: palletNumber.trim() }));
    // The same lot twice is fine for different sizes; same lot and same size is a double entry.
    const seen = new Set<string>();
    for (const l of lines) {
      const k = `${l.lotId}|${l.size.trim().toLowerCase()}`;
      if (seen.has(k)) {
        const lot = lots.find((x) => x.inward_lot_id === l.lotId);
        w.push(t('check.lotTwice', { lot: lot ? lotCode(lot) : '' }));
        break;
      }
      seen.add(k);
    }
    // Each lot once: no quality check yet, failed lab report, and for a
    // Europe grade, not cleared for Europe or no GGN.
    const picked = [...new Set(lines.map((l) => l.lotId))].map(lotById).filter((x): x is LotRow => !!x);
    if (grossNum !== null && netKg !== null && grossNum < netKg) w.push(t('check.grossBelowNet', { gross: formatAmount(grossNum), net: formatAmount(netKg) }));
    if (palletOver) w.push(t('check.palletOver', { boxes: totalBoxes, max: capOrDefault }));
    for (const lot of picked) {
      const code = lotCode(lot);
      const plan = plans[lot.inward_lot_id];
      if (packDiffers(plan, packageType) || stickerDiffers(plan, labelState))
        w.push(t('check.againstPlan', { lot: code, plan: planText(plan, t) ?? '' }));
      if (!lot.qc_done) w.push(t('check.lotNoQc', { lot: code }));
      if (comesBefore(packedAt.toISOString(), lot.received_timestamp))
        w.push(t('check.orderPallet', { lot: code, date: formatTimestampDate(lot.received_timestamp) }));
      if (lot.pcra_status === 'FAILED') w.push(t('check.lotFailed', { lot: code }));
      if (grade === 'EU_PREMIUM') {
        if (lot.pcra_status !== 'FAILED' && !okForEurope(lot.pcra_status)) w.push(t('check.lotNotForEu', { lot: code }));
        if (!(lot.ggn_code || lot.farmer_ggn_number)) w.push(t('check.lotNoGgn', { lot: code }));
      }
    }
    for (const l of lines) {
      const n = Number(l.boxes);
      const usual = await unusualAmount('lineBoxes', n);
      if (usual !== null) {
        w.push(t('check.unusual', { what: t('pallet.boxes'), value: formatAmount(n), usual: formatAmount(usual) }));
        break;
      }
    }
    return w;
  };

  /** Kg this card takes from a set of lots. */
  const kgFrom = (group: LotRow[]) =>
    lines.filter((l) => group.some((g) => g.inward_lot_id === l.lotId)).reduce((s, l) => s + (Number(l.boxes) || 0) * (lineKg(l) || 0), 0);

  // The owner: nothing can be packed more than arrived. Read afresh, so pallets
  // saved or fetched since this card was opened count too.
  const refusals = async (): Promise<string[]> => {
    const out: string[] = [];
    const done = new Set<string>();
    for (const l of lines) {
      if (done.has(l.lotId)) continue;
      const group = await getLotsTogether(l.lotId);
      group.forEach((g) => done.add(g.inward_lot_id));
      const no = refusedPacking(group, kgFrom(group));
      if (no) out.push(overPackedText(group, no, t));
    }
    return out;
  };
  const groups = lotsTogether(lots);

  const trySave = () => {
    if (!valid) {
      setShowErrors(true);
      return;
    }
    if (saving) return;
    return check.run(warnings, save, refusals);
  };

  const save = async () => {
    setSaving(true);
    try {
      const palletId = newSurveyId();
      const now = new Date().toISOString();
      await insertPalletCard(
        {
          pallet_id: palletId,
          packhouse_qc_id: null,
          pallet_number: palletNumber.trim(),
          signed_by: signedBy.trim(),
          pulp_temp_celsius: parseNumeric(pulpTemp),
          grade_category: grade || null,
          package_type: packageType || null,
          box_capacity: capacityNum,
          label_state: labelState || null,
          box_gross_kg: grossNum,
          total_boxes_packed: totalBoxes,
          antiroom_notes: notes || null,
          sync_status: 'PENDING_SYNC',
          packed_timestamp: packedAt.toISOString(),
          packing_order_id: orderId || null,
        },
        lines.map((l) => ({
          pallet_line_id: newSurveyId(),
          pallet_id: palletId,
          inward_lot_id: l.lotId,
          size_code: l.size.trim() || null,
          boxes: Number(l.boxes),
          layer_no: l.layer.trim() || null,
          box_kg: lineKg(l),
          sync_status: 'PENDING_SYNC',
          created_at: now,
        }))
      );
      await keep.done();
      await sync.refreshPendingCount();
      setSavedNumber(palletNumber.trim());
      if (sync.isOnline) sync.syncNow();
    } finally {
      setSaving(false);
    }
  };

  if (savedNumber) {
    return <SavedState message={t('pallet.saved', { number: savedNumber })} next={t('next.afterPallet')} nextDuty="cold" onDone={onDone} />;
  }

  return (
    <FormScope draft={keep}>
      <Page surface>
        <PageTitle title={t('pallet.newTitle')} description={t('pallet.newDescription')} />

        <TextInputField
          label={t('pallet.number')}
          hint={t('pallet.numberHint')}
          value={palletNumber}
          onChangeText={setPalletNumber}
          keyboardType="number-pad"
          maxLength={16}
          required
          error={showErrors ? numberError : undefined}
        />
        <DateTimeField label={t('pallet.dateTime')} value={packedAt} onChange={setPackedAt} required />
        <TextInputField
          label={t('pallet.signedBy')}
          recent="people"
          value={signedBy}
          onChangeText={setSignedBy}
          maxLength={128}
          required
          error={showErrors ? signError : undefined}
        />

        {orders.length > 0 && (
          <SelectField
            label={t('pallet.order')}
            hint={t('pallet.orderHint')}
            placeholder={t('order.none')}
            options={[
              { key: '', label: t('order.none') },
              ...orders.map((o) => ({
                key: o.packing_order_id,
                label: [orderName(o), boxText(o, styleLabel)].filter(Boolean).join(', '),
              })),
            ]}
            value={orderId}
            onChange={(key) => {
              setOrderId(key);
              // The order's box fills the package type; it can still be changed.
              const o = orders.find((x) => x.packing_order_id === key);
              if (o) setPackageType(boxText(o, styleLabel));
              // The order's size fills the rows that have none yet; its box weight follows the package.
              if (o)
                setLines((cur) =>
                  cur.map((l) => ({
                    ...l,
                    size: l.size.trim() || o.size_code || '',
                  }))
                );
            }}
          />
        )}

        <Text accessibilityRole="header" style={[TYPE.heading, styles.section, { color: colors.text }]}>
          {t('pallet.packingDetails')}
        </Text>

        {lots.length === 0 && (
          <Text style={[TYPE.body, styles.noLots, { color: colors.textMuted }]}>{t('pallet.noLots')}</Text>
        )}

        {lines.map((line, i) => {
          const lot = lotById(line.lotId);
          const group = lot ? groups.find((g) => g.includes(lot)) ?? [lot] : [];
          const stock = stockOfGroup(group);
          const room = Math.round((stock.leftKg - kgFrom(group)) * 100) / 100;
          return (
            <View key={line.key} style={[styles.line, { borderTopColor: colors.border }]}>
              <SelectField
                label={t('pallet.lot')}
                placeholder={t('pallet.chooseLot')}
                options={lotOptions}
                value={line.lotId}
                onChange={(key) => pickLot(line.key, key)}
                required
                error={showErrors ? lineErrors[i].lot : undefined}
              />
              {lot && (
                <View style={styles.grower}>
                  <Text style={[TYPE.small, { color: colors.textMuted }]}>
                    {t('pallet.ggnLine', { ggn: lot.ggn_code || lot.farmer_ggn_number || '—' })}
                  </Text>
                  <Text style={[TYPE.small, { color: colors.textMuted }]}>
                    {t('pallet.mhLine', { mh: lot.mh_code || lot.farmer_mh_code || '—' })}
                  </Text>
                  {planText(plans[line.lotId], t) && (
                    <Text style={[TYPE.bodyStrong, { color: colors.text }]}>{planText(plans[line.lotId], t)}</Text>
                  )}
                  {stock.cameKg > 0 && (
                    <Text style={[TYPE.small, TABULAR, { color: room < 0 ? colors.statusRejected : colors.text }]}>
                      {t(room < 0 ? 'pallet.roomOver' : 'pallet.room', { lots: group.map(lotCode).join(', '), kg: formatAmount(Math.abs(room)) })}
                    </Text>
                  )}
                  <ResidueWarning status={lot.pcra_status} samplingStatus={lot.sampling_status} compact />
                </View>
              )}
              <View style={styles.trio}>
                <View style={styles.trioCell}>
                  <TextInputField
                    label={t('pallet.boxKg')}
                    placeholder="5"
                    value={line.boxKg ?? ''}
                    onChangeText={(v) => updateLine(line.key, { boxKg: v })}
                    keyboardType="decimal-pad"
                    maxLength={7}
                    required
                    error={showErrors || Number.isNaN(lineKg(line)) ? lineErrors[i].boxKg : undefined}
                  />
                </View>
                <View style={styles.trioCell}>
                  <TextInputField
                    label={t('pallet.size')}
                    placeholder="L"
                    recent={i === 0 ? 'size' : undefined}
                    value={line.size}
                    onChangeText={(v) => updateLine(line.key, { size: v })}
                    autoCapitalize="characters"
                    maxLength={16}
                  />
                </View>
              </View>
              <View style={styles.trio}>
                <View style={styles.trioCell}>
                  <TextInputField
                    label={t('pallet.boxes')}
                    value={line.boxes}
                    onChangeText={(v) => updateLine(line.key, { boxes: v.replace(/\D/g, '') })}
                    keyboardType="number-pad"
                    required
                    error={showErrors ? lineErrors[i].boxes : undefined}
                  />
                </View>
                <View style={styles.trioCell}>
                  <TextInputField
                    label={t('pallet.layer')}
                    placeholder="1-3"
                    value={line.layer}
                    onChangeText={(v) => updateLine(line.key, { layer: v })}
                    maxLength={16}
                  />
                </View>
              </View>
              {lines.length > 1 && (
                <PrimaryButton
                  label={t('pallet.removeRow')}
                  onPress={() => setLines((cur) => cur.filter((l) => l.key !== line.key))}
                  variant="text"
                  style={styles.remove}
                />
              )}
            </View>
          );
        })}

        <PrimaryButton
          label={t('pallet.addRow')}
          onPress={() =>
            setLines((cur) => [...cur, emptyLine(cur[cur.length - 1]?.size ?? '', (cur[cur.length - 1]?.boxKg ?? '').trim() || defaultKg())])
          }
          variant="outline"
          style={styles.addRow}
        />

        <View style={styles.total}>
          <Text style={[TYPE.label, { color: colors.text }]}>{t('pallet.totalBoxes')}</Text>
          <Text style={[TYPE.title, TABULAR, { color: palletOver ? colors.statusRejected : colors.text }]}>
            {t('pallet.totalOf', { n: totalBoxes, max: capOrDefault })}
          </Text>
          {palletOver && (
            <Text style={[TYPE.small, { color: colors.statusRejected }]}>{t('pallet.overCapacity', { n: totalBoxes - capOrDefault })}</Text>
          )}
        </View>
        <TextInputField
          label={t('pallet.capacity')}
          hint={t('pallet.capacityHint')}
          value={capacity}
          onChangeText={(v) => setCapacity(v.replace(/\D/g, ''))}
          keyboardType="number-pad"
          maxLength={3}
          required
          error={capacityError}
        />

        <TextInputField
          label={t('pallet.pulpTemp')}
          value={pulpTemp}
          onChangeText={setPulpTemp}
          error={tempError}
          keyboardType="decimal-pad"
          maxLength={5}
        />
        <ChipSelector
          label={t('palletization.gradeCategory')}
          options={GRADE_OPTIONS.map((o) => ({ key: o.key, label: t(o.labelKey) }))}
          selected={grade ? [grade] : []}
          onChange={(keys) => setGrade((keys[0] as GradeCategory) ?? '')}
        />
        <TextInputField label={t('palletization.packageType')} recent="packageType" value={packageType} onChangeText={setPackageType} maxLength={64} />
        {perBox !== null && kind && (
          <Text style={[TYPE.small, styles.packs, { color: colors.textMuted }]}>
            {t(`pallet.packs.${kind}`, { per: perBox, total: perBox * totalBoxes })}
          </Text>
        )}
        <TextInputField
          label={t('pallet.boxGrossKg')}
          hint={t('pallet.boxGrossHint')}
          placeholder={netKg !== null ? String(defaultGrossKg(netKg)) : undefined}
          value={grossKg}
          onChangeText={setGrossKg}
          keyboardType="decimal-pad"
          maxLength={7}
          error={grossError}
        />
        <ChipSelector
          label={t('pallet.labelState')}
          options={(['LABELLED', 'UNLABELLED'] as const).map((k) => ({ key: k, label: t(`pallet.label.${k}`) }))}
          selected={labelState ? [labelState] : []}
          onChange={(keys) => setLabelState((keys[0] as 'LABELLED' | 'UNLABELLED') ?? '')}
        />
        <TextInputField label={t('palletization.antiroomNotes')} value={notes} onChangeText={setNotes} multiline />
        {showErrors && !valid && <FieldError error={t('pallet.fixErrors')} />}
      </Page>
      <ActionBar>
        <PrimaryButton label={t('nav.back')} onPress={() => keep.leaveGuard(onDone)} variant="outline" style={actionBarButton} />
        <PrimaryButton label={t('pallet.save')} onPress={trySave} loading={saving || check.checking} style={actionBarButton} />
      </ActionBar>
      {check.element}
    </FormScope>
  );
}

const styles = StyleSheet.create({
  section: { marginTop: SPACING.sm, marginBottom: SPACING.sm },
  noLots: { marginBottom: SPACING.md },
  line: { borderTopWidth: 1, paddingTop: SPACING.md },
  grower: { marginTop: -SPACING.sm, marginBottom: SPACING.md },
  trio: { flexDirection: 'row', gap: SPACING.sm },
  trioCell: { flex: 1 },
  remove: { marginTop: -SPACING.sm, marginBottom: SPACING.md },
  addRow: { marginBottom: SPACING.lg },
  total: { marginBottom: SPACING.lg },
  packs: { marginTop: -SPACING.sm, marginBottom: SPACING.md },
});
