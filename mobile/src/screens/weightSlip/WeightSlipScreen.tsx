// Stage 7, the gate. One page for a truck (owner, 25 Dec 2026): the truck, the
// quality check, then the weight, saved together. The app is the weight slip: a slip number (suggested,
// editable to match a paper book), the truck weighed in rounds (a few
// crates at a time, added up here), the empty crate weight in g or kg, and
// "watch out for" ticks passed on to the packhouse. Grapes only = total -
// crates x empty crate weight.

import React, { useEffect, useState } from 'react';
import { Text } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { useI18n } from '../../i18n/I18nContext';
import { Page } from '../../components/Page';
import { PageTitle } from '../../components/PageTitle';
import { SavedState } from '../../components/SavedState';
import { ActionBar, actionBarButton } from '../../components/ActionBar';
import { TextInputField } from '../../components/TextInputField';
import { ChipSelector } from '../../components/ChipSelector';
import { DateTimeField } from '../../components/DateTimeField';
import { PrimaryButton } from '../../components/PrimaryButton';
import { MoreDetails } from '../../components/MoreDetails';
import { SPACING, TYPE } from '../../theme/tokens';
import {
  getGatePass,
  getHarvestCrates,
  getHarvestDeparture,
  getLastPackhouseInward,
  getPlotEnds,
  insertPackhouseInward,
  lotCodeInUse,
  slipNumberInUse,
  suggestNextLCode,
  suggestNextSlipNumber,
} from '../../lib/db';
import {
  completeRounds,
  convertTare,
  formatWatchOut,
  EMPTY_ROUND,
  roundsFromDraft,
  tareFromText,
  netWeightKg,
  deductionFromText,
  DEFAULT_DEDUCTION_PCT,
  RoundText,
  sumRounds,
  TareUnit,
  tareWarning,
  toggleWatchOut,
  WATCH_OUT_OPTIONS,
} from '../../lib/weighing';
import { exportSlipPair } from '../../lib/documentsExport';
import { WeighRoundsField } from './WeighRoundsField';
import { formatAmount, unusualAmount } from '../../lib/checks';
import { useSaveCheck } from '../../components/SaveCheck';
import { newSurveyId } from '../../lib/id';
import { FieldSurveyWithFarmer, GatePassRow, PackhouseInwardRecord } from '../../lib/types';
import { parseNumeric, validateBerryDiameter, validateBrix } from '../../lib/validation';
import { gateCheck, qualityMissing } from '../../lib/gateQuality';
import { useAuth } from '../../lib/AuthContext';
import { COLOR_RATING_OPTIONS } from '../../data/options';
import { storableTemp } from '../../lib/precool';
import { SyncEngineState } from '../../lib/useSyncEngine';
import { DraftInfo, FormScope, useDraft } from '../../lib/useDraft';
import { workNow } from '../../lib/clock';
import { comesBefore } from '../../lib/order';
import { formatStoredDate, formatTimestamp } from '../../lib/format';

// Raw-grape holding grids in the cold store (owner: A to F).
const HOLDING_GRIDS = ['A', 'B', 'C', 'D', 'E', 'F'];

/** Stored as "A,C" (sorted, comma-separated). */
function formatGrids(grids: string[]): string {
  return [...grids].sort().join(',');
}
function parseGrids(stored: string): string[] {
  return stored.split(',').map((g) => g.trim().toUpperCase()).filter((g) => HOLDING_GRIDS.includes(g));
}

interface Props {
  survey: FieldSurveyWithFarmer;
  /** The harvest trip this truck belongs to (a farm can send several). */
  harvestId: string;
  /** e.g. "Trip 2, 16 Dec 2026", shown under the title. */
  tripLabel?: string;
  sync: SyncEngineState;
  onDone: () => void;
  /** Keeps what is typed if the form is left unsaved. */
  draftInfo?: DraftInfo;
}

export function WeightSlipScreen({ survey, harvestId, tripLabel, sync, onDone, draftInfo }: Props) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const [slipNumber, setSlipNumber] = useState('');
  const [slipError, setSlipError] = useState<string | undefined>(undefined);
  const [vehicle, setVehicle] = useState('');
  // The slip is opened when the truck is at the gate; the time can be changed.
  const [truckIn, setTruckIn] = useState(() => workNow().toISOString());
  const [rounds, setRounds] = useState<RoundText[]>([EMPTY_ROUND]);
  // Crates are weighed in grams on most scales: grams first, so 500 is
  // never taken as 500 kg.
  const [tare, setTare] = useState('1200');
  const [deduction, setDeduction] = useState(String(DEFAULT_DEDUCTION_PCT));
  const [tareUnit, setTareUnit] = useState<TareUnit>('g');
  const [watchOut, setWatchOut] = useState<string[]>([]);
  const [watchOutNote, setWatchOutNote] = useState('');
  const [pulpTemp, setPulpTemp] = useState('');
  const [brix, setBrix] = useState('');
  const [size, setSize] = useState('');
  const [colour, setColour] = useState('');
  const { person } = useAuth();
  const [checkedBy, setCheckedBy] = useState(person?.full_name ?? '');
  // A big lot can fill more than one grid, so several can be picked.
  const [holdingGrids, setHoldingGrids] = useState<string[]>([]);
  // The MH code comes from the farmer's record and can be changed here. The owner (23
  // Dec 2026): no GGN on the slip. It is kept with the lot, from the record.
  const [mh, setMh] = useState(survey.farmer_mh_code ?? '');
  // The L-code is the lot code (the pallet card's "Lot Code" column shows
  // "L-0403"). Suggested automatically; editable.
  const [lCode, setLCode] = useState('');
  const [saving, setSaving] = useState(false);
  /** The saved slip's id. */
  const [saved, setSaved] = useState<string | null>(null);
  /** The quality check was saved with it. */
  const [checked, setChecked] = useState(false);
  const [lastEntry, setLastEntry] = useState<PackhouseInwardRecord | null>(null);

  const draft = useDraft(
    draftInfo,
    { slipNumber, vehicle, rounds, tare, tareUnit, deduction, watchOut, watchOutNote, pulpTemp, brix, holdingGrids, mh, lCode, truckIn, size, colour, checkedBy },
    (v) => {
      // Drafts kept before slip numbers have none: keep the suggestion then.
      if (v.slipNumber) setSlipNumber(v.slipNumber);
      setVehicle(v.vehicle);
      setRounds(roundsFromDraft(v as typeof v & { crateCount?: string; gross?: string }));
      setTare(v.tare);
      setTareUnit(v.tareUnit ?? 'kg');
      if (v.deduction !== undefined) setDeduction(v.deduction);
      setWatchOut(v.watchOut ?? []);
      setWatchOutNote(v.watchOutNote ?? '');
      setPulpTemp(v.pulpTemp);
      setBrix(v.brix);
      setHoldingGrids(v.holdingGrids);
      setMh(v.mh);
      setLCode(v.lCode);
      if (v.truckIn) setTruckIn(v.truckIn);
      setSize(v.size ?? '');
      setColour(v.colour ?? '');
      if (v.checkedBy !== undefined) setCheckedBy(v.checkedBy);
    },
  );

  // A truck sent with a gate pass brings its number along.
  const [pass, setPass] = useState<GatePassRow | null>(null);
  useEffect(() => {
    getGatePass(harvestId).then((p) => {
      setPass(p);
      if (p?.truck_no) setVehicle((v) => v || (p.truck_no as string));
    });
  }, [harvestId]);

  useEffect(() => {
    getLastPackhouseInward().then(setLastEntry);
    suggestNextLCode().then((code) => setLCode((current) => current || code));
    suggestNextSlipNumber().then((num) => setSlipNumber((current) => current || num));
  }, []);

  // A slip number already on another lot is said at once, while typing.
  useEffect(() => {
    let alive = true;
    const num = slipNumber.trim();
    if (!num) {
      setSlipError(undefined);
      return;
    }
    slipNumberInUse(num).then((used) => alive && setSlipError(used ? t('weightSlip.slipNumberUsed', { num }) : undefined));
    return () => {
      alive = false;
    };
  }, [slipNumber, t]);

  const useLastEntry = () => {
    if (!lastEntry) return;
    setVehicle(lastEntry.vehicle_number);
    setTare(String(convertTare(lastEntry.tare_weight_kg, 'kg', 'g')));
    setTareUnit('g');
    if (lastEntry.assigned_holding_room) setHoldingGrids(parseGrids(lastEntry.assigned_holding_room));
  };

  const filledRounds = completeRounds(rounds);
  const totals = sumRounds(filledRounds ?? []);
  const crateCountNum = totals.crates;
  const grossNum = totals.grossKg;
  // Not a number (".", "1..2") counts as not filled in, and is said.
  const tareKgTyped = tareFromText(tare, tareUnit);
  const tareTyped = tareKgTyped === null ? null : Number(tare);
  const tareNum = tareKgTyped ?? 0;
  const tareNotNumber = tare.trim() !== '' && tareKgTyped === null;
  const deductionNum = deductionFromText(deduction);
  const netWeight = netWeightKg(grossNum, crateCountNum, tareNum, deductionNum ?? 0);
  const tareWarn = tareWarning(tareTyped, tareUnit);

  // Total weight not more than the empty crates: a typing mistake, never real.
  const netError =
    grossNum > 0 && crateCountNum > 0 && grossNum - crateCountNum * tareNum <= 0 ? t('check.netZero') : undefined;
  const [lCodeError, setLCodeError] = useState<string | undefined>(undefined);
  const tempError = storableTemp(parseNumeric(pulpTemp)) ? undefined : t('coldChain.tempRange');
  const valid =
    slipNumber.trim() !== '' &&
    !slipError &&
    vehicle.trim() !== '' &&
    filledRounds !== null &&
    filledRounds.length > 0 &&
    tareTyped !== null &&
    deductionNum !== null &&
    lCode.trim() !== '' &&
    !tempError &&
    !netError;

  const switchTareUnit = (unit: TareUnit) => {
    if (unit === tareUnit) return;
    // Converts what is typed (1200 g -> 1.2 kg); never reads 1200 as kg.
    if (tareTyped !== null) setTare(String(convertTare(tareTyped, tareUnit, unit)));
    setTareUnit(unit);
  };
  const check = useSaveCheck();
  const quality = { brix, size, colour, temp: pulpTemp, watchOut };

  // Things that are possible but usually a mistake: asked about before saving.
  const warnings = async (): Promise<string[]> => {
    const w: string[] = [];
    // The lot code is the workers' choice: a repeat is fine if they mean it.
    if (await lotCodeInUse(lCode)) w.push(t('check.lotCodeUsed', { code: lCode.trim() }));
    const left = await getHarvestDeparture(harvestId);
    if (comesBefore(workNow().toISOString(), left)) w.push(t('check.orderWeighing', { date: formatTimestamp(left) }));
    const harvested = await getHarvestCrates(harvestId);
    if (harvested !== null && harvested !== crateCountNum) {
      w.push(t('check.cratesVsHarvest', { harvested: formatAmount(harvested), slip: formatAmount(crateCountNum) }));
    }
    const ended = (await getPlotEnds()).find((e) => e.survey_id === survey.survey_id && !e.reopened);
    if (ended) w.push(t('end.warn.closed', { date: formatStoredDate(ended.ended_date) }));
    // Missing or odd readings are asked about, never refused.
    const missing = qualityMissing(quality);
    if (!gateCheck(quality)) w.push(t('check.gateNoQuality'));
    else if (missing.length > 0) w.push(t('check.gateMissing', { what: missing.map((k) => t(k)).join(', ') }));
    const b = parseNumeric(brix);
    if (b !== null && validateBrix(b)) w.push(t('check.qcOddBrix', { value: brix.trim() }));
    const d = parseNumeric(size);
    if (d !== null && validateBerryDiameter(d)) w.push(t('check.qcOddSize', { value: size.trim() }));
    const g = await unusualAmount('gross', grossNum);
    if (g !== null) w.push(t('check.unusual', { what: t('weightSlip.grossWeight'), value: formatAmount(grossNum), usual: formatAmount(g) }));
    const c = await unusualAmount('crates', crateCountNum);
    if (c !== null) w.push(t('check.unusual', { what: t('weightSlip.crateCount'), value: formatAmount(crateCountNum), usual: formatAmount(c) }));
    const tr = await unusualAmount('tare', tareNum);
    if (tr !== null) w.push(t('check.unusual', { what: t('weightSlip.tareWeight'), value: formatAmount(tareNum), usual: formatAmount(tr) }));
    return w;
  };

  const trySave = async () => {
    if (!valid || saving) return;
    // A lot number used twice would mix up two lots when tracing: never saved.
    if (await slipNumberInUse(slipNumber)) {
      setSlipError(t('weightSlip.slipNumberUsed', { num: slipNumber.trim() }));
      return;
    }
    return check.run(warnings, save);
  };

  const save = async () => {
    if (!valid || !filledRounds) return;
    setSaving(true);
    try {
      const id = newSurveyId();
      const readings = gateCheck(quality);
      await insertPackhouseInward({
        inward_lot_id: id,
        harvest_id: harvestId,
        vehicle_number: vehicle,
        crate_count: crateCountNum,
        gross_weight_kg: grossNum,
        tare_weight_kg: tareNum,
        net_weight_kg: netWeight,
        deduction_pct: deductionNum,
        pulp_temp_celsius: parseNumeric(pulpTemp),
        sample_brix: parseNumeric(brix),
        assigned_holding_room: holdingGrids.length ? formatGrids(holdingGrids) : null,
        // Same value in both columns until it's confirmed they're one code.
        lot_number: lCode.trim(),
        ggn_code: survey.farmer_ggn_number || null,
        mh_code: mh || null,
        l_code: lCode.trim(),
        slip_number: slipNumber.trim(),
        watch_out: formatWatchOut(watchOut),
        watch_out_note: watchOut.includes('OTHER') && watchOutNote.trim() ? watchOutNote.trim() : null,
        truck_in_at: truckIn,
        sync_status: 'PENDING_SYNC',
        received_timestamp: workNow().toISOString(),
      }, filledRounds, readings && {
        packhouse_qc_id: newSurveyId(),
        inward_lot_id: id,
        berries_rejected_kg: null,
        bunch_rejected_kg: null,
        conveyor_belt: null,
        sticker_printed: false,
        notes: null,
        ...readings,
        checked_by: checkedBy.trim() || null,
        sync_status: 'PENDING_SYNC',
        created_at: new Date().toISOString(),
      });
      setChecked(!!readings);
      await draft.done();
      await sync.refreshPendingCount();
      setSaved(id);
      if (sync.isOnline) sync.syncNow();
    } finally {
      setSaving(false);
    }
  };

  if (saved) {
    return <SavedState message={t('preHarvest.savedLocally')} next={t(checked ? 'next.afterTruckPage' : 'next.afterWeightSlip')} nextDuty="belt" onDone={onDone} secondary={{ label: t('paper.slipPdf'), onPress: () => exportSlipPair(saved, false, t) }} />;
  }

  return (
    <FormScope draft={draft}>
    <Page surface>
      <PageTitle title={t('truckPage.title')} description={tripLabel} />
      {pass && (
        <Text style={[TYPE.body, { color: colors.text, marginBottom: SPACING.md }]}>
          {[
            t('gate.pass', { no: pass.pass_no }),
            pass.crates !== null ? `${t('gate.col.crates')}: ${formatAmount(pass.crates)}` : null,
            pass.lab_seal ? `${t('gate.col.lab_seal')}: ${pass.lab_seal}` : null,
          ]
            .filter(Boolean)
            .join('\n')}
        </Text>
      )}
      {lastEntry && !pass?.truck_no && (
        <PrimaryButton
          label={t('common.sameAsLastTime', { value: lastEntry.vehicle_number })}
          onPress={useLastEntry}
          variant="outline"
          style={{ marginBottom: SPACING.md }}
        />
      )}
      <TextInputField
        label={t('weightSlip.slipNumber')}
        hint={t('weightSlip.slipNumberHint')}
        value={slipNumber}
        onChangeText={setSlipNumber}
        error={slipError}
        maxLength={16}
        autoCapitalize="characters"
        required
      />
      <TextInputField label={t('weightSlip.vehicleNumber')} recent="vehicle" value={vehicle} onChangeText={setVehicle} maxLength={20} required />
      <DateTimeField label={t('truck.in')} value={new Date(truckIn)} onChange={(d) => setTruckIn(d.toISOString())} />
      <Text accessibilityRole="header" style={[TYPE.heading, { color: colors.text, marginTop: SPACING.md, marginBottom: SPACING.md }]}>{t('truckPage.quality')}</Text>
      <TextInputField label={t('weightSlip.sampleBrix')} value={brix} onChangeText={setBrix} keyboardType="decimal-pad" maxLength={5} />
      <TextInputField label={t('packhouseQc.berrySize')} value={size} onChangeText={setSize} keyboardType="decimal-pad" maxLength={5} />
      <ChipSelector
        label={t('packhouseQc.colour')}
        options={COLOR_RATING_OPTIONS.map((o) => ({ key: o.key, label: t(o.labelKey) }))}
        selected={colour ? [colour] : []}
        onChange={(keys) => setColour(keys[0] ?? '')}
      />
      <TextInputField label={t('weightSlip.pulpTemp')} value={pulpTemp} onChangeText={setPulpTemp} keyboardType="decimal-pad" error={tempError} />
      <ChipSelector
        label={t('weightSlip.watchOut')}
        hint={t('weightSlip.watchOutHint')}
        options={WATCH_OUT_OPTIONS.map((o) => ({ key: o.key, label: t(o.labelKey) }))}
        selected={watchOut}
        onChange={(keys) => {
          // ChipSelector gives the new list; work out which tick changed.
          const added = keys.find((k) => !watchOut.includes(k));
          const removed = watchOut.find((k) => !keys.includes(k));
          const key = added ?? removed;
          if (key) setWatchOut(toggleWatchOut(watchOut, key));
        }}
        multi
      />
      {watchOut.includes('OTHER') && (
        <TextInputField label={t('weightSlip.watchOutNote')} value={watchOutNote} onChangeText={setWatchOutNote} maxLength={256} />
      )}
      <TextInputField label={t('packhouseQc.checkedBy')} recent="people" value={checkedBy} onChangeText={setCheckedBy} maxLength={128} />
      <Text accessibilityRole="header" style={[TYPE.heading, { color: colors.text, marginTop: SPACING.md, marginBottom: SPACING.md }]}>{t('truckPage.weight')}</Text>
      <ChipSelector
        label={t('weightSlip.tareUnit')}
        options={[
          { key: 'g', label: 'g' },
          { key: 'kg', label: 'kg' },
        ]}
        selected={[tareUnit]}
        onChange={(keys) => keys[0] && switchTareUnit(keys[0] as TareUnit)}
        oneRow
      />
      <TextInputField
        label={t(tareUnit === 'g' ? 'weightSlip.tareWeightG' : 'weightSlip.tareWeight')}
        value={tare}
        onChangeText={setTare}
        keyboardType="decimal-pad"
        maxLength={8}
        required
        error={tareNotNumber ? t('weightSlip.tareNotNumber') : undefined}
      />
      {tareWarn && (
        // Possible but almost always the wrong unit: said, not blocked.
        <Text style={[TYPE.small, { color: colors.statusPendingText, marginTop: -SPACING.sm, marginBottom: SPACING.lg }]}>
          {t(tareWarn === 'lightG' ? 'weightSlip.tareLightG' : tareWarn === 'heavyG' ? 'weightSlip.tareHeavyG' : 'weightSlip.tareHeavyKg')}
        </Text>
      )}
      <TextInputField
        label={t('weightSlip.deduction')}
        hint={t('weightSlip.deductionHint')}
        value={deduction}
        onChangeText={setDeduction}
        keyboardType="decimal-pad"
        maxLength={5}
        error={deductionNum === null ? t('weightSlip.deductionBad') : undefined}
      />
      <Text style={[TYPE.label, { color: colors.text, marginBottom: SPACING.sm }]}>
        {t('weightSlip.rounds')}
        <Text style={{ color: colors.statusRejected }}> *</Text>
      </Text>
      <WeighRoundsField
        rounds={rounds}
        onChange={setRounds}
        tareKg={tareTyped === null ? null : tareNum}
        deductionPct={deductionNum}
        error={netError ?? (filledRounds === null ? t('weightSlip.roundHalfFilled') : undefined)}
      />
      <ChipSelector
        label={t('weightSlip.holdingRoom')}
        hint={t('weightSlip.holdingRoomHint')}
        options={HOLDING_GRIDS.map((g) => ({ key: g, label: g }))}
        selected={holdingGrids}
        onChange={setHoldingGrids}
        multi
        oneRow
      />
      <TextInputField
        label={t('weightSlip.lotCode')}
        hint={t('weightSlip.lotCodeHint')}
        value={lCode}
        onChangeText={(v) => {
          setLCode(v);
          setLCodeError(undefined);
        }}
        error={lCodeError}
        maxLength={64}
        autoCapitalize="characters"
        required
      />
      {/* Filled from the farmer's record and rarely changed: one line until "Change". */}
      <MoreDetails
        label={t('weightSlip.farmCodes')}
        summary={`MH ${mh || '—'}`}
        initiallyOpen={!mh}
      >
        <TextInputField label={t('weightSlip.mhCode')} value={mh} onChangeText={setMh} maxLength={32} autoCapitalize="characters" />
      </MoreDetails>
    </Page>
    <ActionBar missing={!valid}>
      <PrimaryButton label={t('nav.back')} onPress={() => draft.leaveGuard(onDone)} variant="outline" style={actionBarButton} />
      <PrimaryButton label={t('weightSlip.save')} onPress={trySave} loading={saving || check.checking} disabled={!valid} style={actionBarButton} />
    </ActionBar>
    {check.element}
    </FormScope>
  );
}
