// Stages 8-9: sticker printing + packhouse QC. Supervisors can't weigh
// rejects lot by lot (they mark a level on the Packhouse tab, and the day's
// rejects are weighed at night), so the two reject-kg boxes are gone; old
// checks keep their values. The belt comes from the lot's belt taps.

import React, { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../i18n/I18nContext';
import { Page } from '../../components/Page';
import { PageTitle } from '../../components/PageTitle';
import { SavedState } from '../../components/SavedState';
import { ActionBar, actionBarButton } from '../../components/ActionBar';
import { TextInputField } from '../../components/TextInputField';
import { ChipSelector } from '../../components/ChipSelector';
import { PrimaryButton } from '../../components/PrimaryButton';
import { getBeltEvents, getLotPlan, insertPackhouseQc } from '../../lib/db';
import { lotBelts } from '../../lib/belt';
import { useSaveCheck } from '../../components/SaveCheck';
import { WatchOutCard } from '../../components/WatchOutCard';
import { newSurveyId } from '../../lib/id';
import { SyncEngineState } from '../../lib/useSyncEngine';
import { DraftInfo, FormScope, useDraft } from '../../lib/useDraft';
import { COLOR_RATING_OPTIONS, DEFECT_OPTIONS } from '../../data/options';
import { parseNumeric, validateBerryDiameter, validateBrix } from '../../lib/validation';

interface Props {
  /** The lot being checked (one per harvest trip). */
  inwardLotId: string;
  /** e.g. "Lot L-0002", shown under the title. */
  lotLabel?: string;
  sync: SyncEngineState;
  onDone: () => void;
  /** Keeps what is typed if the form is left unsaved. */
  draftInfo?: DraftInfo;
}

export function PackhouseQcScreen({ inwardLotId, lotLabel, sync, onDone, draftInfo }: Props) {
  const { t } = useI18n();
  const [conveyor, setConveyor] = useState('');
  const [sticker, setSticker] = useState(false);
  const [notes, setNotes] = useState('');
  // Readings the supervisor records (owner, 21 Dec 2026).
  const [brix, setBrix] = useState('');
  const [size, setSize] = useState('');
  const [colour, setColour] = useState('');
  const [temp, setTemp] = useState('');
  const [defects, setDefects] = useState<string[]>([]);
  const [checkedBy, setCheckedBy] = useState('');
  const toggleDefects = (keys: string[]) => {
    // "None" and real defects don't go together: the last tap wins.
    const added = keys.find((k) => !defects.includes(k));
    if (added === 'NONE') setDefects(['NONE']);
    else setDefects(keys.filter((k) => k !== 'NONE'));
  };
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const restored = useRef(false);
  const draft = useDraft(draftInfo, { conveyor, sticker, notes, brix, size, colour, temp, defects, checkedBy }, (v) => {
    // Older drafts also hold berries/bunch kg; those boxes are gone.
    restored.current = true;
    if (v.conveyor) setConveyor(v.conveyor);
    setSticker(v.sticker);
    setNotes(v.notes);
    setBrix(v.brix ?? '');
    setSize(v.size ?? '');
    setColour(v.colour ?? '');
    setTemp(v.temp ?? '');
    setDefects(v.defects ?? []);
    if (v.checkedBy) setCheckedBy(v.checkedBy);
  });

  // The belt the lot is (or was last) on; a restored draft keeps its own.
  useEffect(() => {
    getBeltEvents(inwardLotId).then((evs) => {
      const b = lotBelts(evs);
      if (b) setConveyor((c) => c || b.on.map((e) => e.belt_no).join(', ') || String(b.tap.belt_no));
    });
    getLotPlan(inwardLotId).then((p) => {
      if (!restored.current && (p?.sticker === 'WITH' || p?.sticker === 'BOTH')) setSticker(true);
    });
  }, [inwardLotId]);

  const check = useSaveCheck();
  // Missing or odd readings are asked about, never refused.
  const warnings = async (): Promise<string[]> => {
    const w: string[] = [];
    const missing = [
      !brix.trim() && t('packhouseQc.brix'),
      !size.trim() && t('packhouseQc.berrySize'),
      !colour && t('packhouseQc.colour'),
      !temp.trim() && t('packhouseQc.pulpTemp'),
      defects.length === 0 && t('packhouseQc.defects'),
      !checkedBy.trim() && t('packhouseQc.checkedBy'),
    ].filter(Boolean);
    if (missing.length > 0) w.push(t('check.qcMissing', { what: missing.join(', ') }));
    const b = parseNumeric(brix);
    if (b !== null && validateBrix(b)) w.push(t('check.qcOddBrix', { value: brix.trim() }));
    const d = parseNumeric(size);
    if (d !== null && validateBerryDiameter(d)) w.push(t('check.qcOddSize', { value: size.trim() }));
    return w;
  };

  const trySave = () => {
    if (saving) return;
    return check.run(warnings, save);
  };

  const save = async () => {
    setSaving(true);
    try {
      await insertPackhouseQc({
        packhouse_qc_id: newSurveyId(),
        inward_lot_id: inwardLotId,
        berries_rejected_kg: null,
        bunch_rejected_kg: null,
        conveyor_belt: conveyor || null,
        sticker_printed: sticker,
        notes: notes || null,
        brix: parseNumeric(brix),
        berry_size_mm: parseNumeric(size),
        colour: colour || null,
        pulp_temp_c: parseNumeric(temp),
        defects: defects.length ? defects.join(',') : null,
        checked_by: checkedBy.trim() || null,
        sync_status: 'PENDING_SYNC',
        created_at: new Date().toISOString(),
      });
      await draft.done();
      await sync.refreshPendingCount();
      setSaved(true);
      if (sync.isOnline) sync.syncNow();
    } finally {
      setSaving(false);
    }
  };

  if (saved) {
    return <SavedState message={t('preHarvest.savedLocally')} next={t('next.afterQc')} nextDuty="packing" onDone={onDone} />;
  }

  return (
    <FormScope draft={draft}>
    <Page surface>
      <PageTitle title={t('packhouseQc.title')} description={lotLabel} />
      <WatchOutCard lotId={inwardLotId} />
      <TextInputField label={t('packhouseQc.conveyorBelt')} recent="conveyor" value={conveyor} onChangeText={setConveyor} maxLength={16} />
      <ChipSelector
        label={t('packhouseQc.stickerPrinted')}
        options={[{ key: 'YES', label: t('review.confirm') }]}
        selected={sticker ? ['YES'] : []}
        onChange={(keys) => setSticker(keys.includes('YES'))}
        multi
      />
      <TextInputField label={t('packhouseQc.brix')} hint={t('inspection.brixHint')} value={brix} onChangeText={setBrix} keyboardType="decimal-pad" />
      <TextInputField label={t('packhouseQc.berrySize')} value={size} onChangeText={setSize} keyboardType="decimal-pad" />
      <ChipSelector
        label={t('packhouseQc.colour')}
        options={COLOR_RATING_OPTIONS.map((o) => ({ key: o.key, label: t(o.labelKey) }))}
        selected={colour ? [colour] : []}
        onChange={(keys) => setColour(keys[0] ?? '')}
      />
      <TextInputField label={t('packhouseQc.pulpTemp')} value={temp} onChangeText={setTemp} signed maxLength={6} />
      <ChipSelector
        label={t('packhouseQc.defects')}
        options={DEFECT_OPTIONS.map((o) => ({ key: o.key, label: t(o.labelKey) }))}
        selected={defects}
        onChange={toggleDefects}
        multi
      />
      <TextInputField label={t('packhouseQc.checkedBy')} recent="people" value={checkedBy} onChangeText={setCheckedBy} maxLength={128} />
      <TextInputField label={t('packhouseQc.notes')} value={notes} onChangeText={setNotes} />
    </Page>
    <ActionBar>
      <PrimaryButton label={t('nav.back')} onPress={() => draft.leaveGuard(onDone)} variant="outline" style={actionBarButton} />
      <PrimaryButton label={t('packhouseQc.save')} onPress={trySave} loading={saving || check.checking} style={actionBarButton} />
    </ActionBar>
      {check.element}
    </FormScope>
  );
}
