// The harvest trip, written at gate level: team leader, times, seal number and
// crates. The owner (23 Dec 2026): no location and no quality notes here, and "watch
// out for" is asked at weighing. Older trips keep what they had.

import React, { useState } from 'react';
import { View } from 'react-native';
import { useI18n } from '../../i18n/I18nContext';
import { Page } from '../../components/Page';
import { PageTitle } from '../../components/PageTitle';
import { SavedState } from '../../components/SavedState';
import { ActionBar, actionBarButton } from '../../components/ActionBar';
import { TextInputField } from '../../components/TextInputField';
import { DateTimeField } from '../../components/DateTimeField';
import { FieldLabel } from '../../components/FieldLabel';
import { PrimaryButton } from '../../components/PrimaryButton';
import { ResidueWarning } from '../../components/ResidueWarning';
import { SPACING } from '../../theme/tokens';
import { insertHarvestLog } from '../../lib/db';
import { formatAmount, unusualAmount } from '../../lib/checks';
import { parseNumeric } from '../../lib/validation';
import { useSaveCheck } from '../../components/SaveCheck';
import { newSurveyId } from '../../lib/id';
import { FieldSurveyWithFarmer, GatePassRow } from '../../lib/types';
import { farmTitle } from '../../lib/farm';
import { SyncEngineState } from '../../lib/useSyncEngine';
import { DraftInfo, FormScope, useDraft } from '../../lib/useDraft';
import { workNow } from '../../lib/clock';
import { comesBefore } from '../../lib/order';
import { formatStoredDate } from '../../lib/format';

interface Props {
  survey: FieldSurveyWithFarmer;
  sync: SyncEngineState;
  onDone: () => void;
  /** Keeps what is typed if the form is left unsaved. */
  draftInfo?: DraftInfo;
  /** The gate pass this trip is for: the trip takes its id (lib/gatePass.ts). */
  pass?: GatePassRow;
  /** Who looks after this harvest, offered as the team leader. */
  leader?: string;
}

export function HarvestScreen({ survey, sync, onDone, draftInfo, pass, leader }: Props) {
  const { t } = useI18n();
  const [teamLeader, setTeamLeader] = useState(leader ?? '');
  const [instructions, setInstructions] = useState('');
  // Empty until someone taps that the truck is leaving. It used to start at the
  // moment the form opened, and that wrong time was saved (worker, 25 Dec 2026).
  // When the truck reached the packhouse is written by Gate weighing (truck_in_at).
  const [leftAt, setLeftAt] = useState<Date | null>(null);
  // "It left earlier": where the picker starts. Not a time to save until one is chosen.
  const [pickFrom, setPickFrom] = useState<Date | null>(null);
  const [seal, setSeal] = useState('');
  const [crates, setCrates] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const draft = useDraft(
    draftInfo,
    { teamLeader, instructions, leftAt, seal, crates },
    (v) => {
      setTeamLeader(v.teamLeader);
      setInstructions(v.instructions);
      // Drafts from before 25 Dec 2026 hold the opening time under another name: asked again.
      setLeftAt(v.leftAt ?? null);
      setSeal(v.seal);
      setCrates(v.crates);
    },
  );

  const check = useSaveCheck();

  const warnings = async (): Promise<string[]> => {
    const n = parseNumeric(crates);
    const usual = await unusualAmount('harvestCrates', n);
    const w: string[] = [];
    if (leftAt && comesBefore(leftAt.toISOString(), survey.inspection_date))
      w.push(t('check.orderHarvest', { date: formatStoredDate(survey.inspection_date) }));
    if (usual !== null && n !== null)
      w.push(t('check.unusual', { what: t('harvest.cratesHarvested'), value: formatAmount(n), usual: formatAmount(usual) }));
    return w;
  };

  const ready = !!teamLeader.trim() && !!leftAt;

  const trySave = () => {
    if (!survey.pre_harvest_id || !ready) return;
    if (saving) return;
    return check.run(warnings, save);
  };

  const save = async () => {
    if (!survey.pre_harvest_id || !teamLeader.trim() || !leftAt) return;
    setSaving(true);
    try {
      await insertHarvestLog({
        harvest_id: pass?.pass_id ?? newSurveyId(),
        pre_harvest_id: survey.pre_harvest_id,
        team_leader_name: teamLeader,
        instructions: instructions || null,
        departure_time: leftAt.toISOString(),
        arrival_time: null,
        gps_lat: null,
        gps_lng: null,
        seal_number: seal || null,
        crates_harvested: parseNumeric(crates),
        qc_notes: null,
        watch_out: null,
        watch_out_note: null,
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
    return <SavedState message={t('preHarvest.savedLocally')} next={t('next.afterHarvest')} nextDuty="weighing" onDone={onDone} />;
  }

  return (
    <FormScope draft={draft}>
    <Page surface>
      <PageTitle title={t('harvest.title')} description={[farmTitle(survey), pass && t('gate.pass', { no: pass.pass_no }), pass?.truck_no].filter(Boolean).join(', ')} />
      <ResidueWarning status={survey.pcra_status} samplingStatus={survey.sampling_status} />
      <TextInputField label={t('harvest.teamLeader')} recent="teamLeader" value={teamLeader} onChangeText={setTeamLeader} maxLength={128} required />
      {!pass && <TextInputField label={t('harvest.instructions')} value={instructions} onChangeText={setInstructions} />}
      <TextInputField label={t('harvest.sealNumber')} value={seal} onChangeText={setSeal} maxLength={64} />
      <TextInputField label={t('harvest.cratesHarvested')} value={crates} onChangeText={setCrates} keyboardType="number-pad" />
      {pass?.crates != null && !crates && (
        <PrimaryButton label={t('gate.sameCrates', { n: formatAmount(pass.crates) })} onPress={() => setCrates(String(pass.crates))} variant="outline" style={{ marginBottom: SPACING.lg }} />
      )}
      {leftAt || pickFrom ? (
        <>
          <DateTimeField label={t('harvest.departureTime')} value={(leftAt ?? pickFrom) as Date} onChange={setLeftAt} required error={leftAt ? undefined : t('harvest.chooseTime')} />
          <PrimaryButton label={t('harvest.clearTime')} onPress={() => { setLeftAt(null); setPickFrom(null); }} variant="text" />
        </>
      ) : (
        <View style={{ gap: SPACING.sm }}>
          <FieldLabel label={t('harvest.departureTime')} hint={t('harvest.leavingHint')} required />
          <PrimaryButton label={t('harvest.leavingNow')} onPress={() => setLeftAt(workNow())} />
          <PrimaryButton label={t('harvest.otherTime')} onPress={() => setPickFrom(workNow())} variant="outline" />
        </View>
      )}
    </Page>
    <ActionBar missing={!ready}>
      <PrimaryButton label={t('nav.back')} onPress={() => draft.leaveGuard(onDone)} variant="outline" style={actionBarButton} />
      <PrimaryButton label={t('harvest.save')} onPress={trySave} loading={saving || check.checking} disabled={!ready} style={actionBarButton} />
    </ActionBar>
      {check.element}
    </FormScope>
  );
}
