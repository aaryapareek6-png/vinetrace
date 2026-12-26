// Stage 4: finishing a pre-cooling round, whenever the representative
// decides. Time out, temperature reached and moisture; Moderate or High
// moisture means the pallet goes in for another round.

import React, { useState } from 'react';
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
import { SPACING, TYPE } from '../../theme/tokens';
import { finishPreCooling } from '../../lib/db';
import { formatAmount, unusualTemp } from '../../lib/checks';
import { formatTimestamp } from '../../lib/format';
import { elapsedParts, finishWarnings, Moisture, MOISTURE_LEVELS, needsAgain, storableTemp } from '../../lib/precool';
import { useSaveCheck } from '../../components/SaveCheck';
import { ColdChainLogRecord } from '../../lib/types';
import { parseNumeric } from '../../lib/validation';
import { SyncEngineState } from '../../lib/useSyncEngine';
import { DraftInfo, FormScope, useDraft } from '../../lib/useDraft';
import { workNow } from '../../lib/clock';

interface Props {
  palletLabel: string;
  round: ColdChainLogRecord;
  sync: SyncEngineState;
  onDone: () => void;
  draftInfo?: DraftInfo;
}

export function PreCoolFinishScreen({ palletLabel, round, sync, onDone, draftInfo }: Props) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const [exitTime, setExitTime] = useState<Date>(() => workNow());
  const [exitTemp, setExitTemp] = useState('');
  const [moisture, setMoisture] = useState<Moisture | ''>('');
  const [error, setError] = useState<string | undefined>();
  const [saving, setSaving] = useState(false);
  // null until saved; false when the round had already been finished.
  const [saved, setSaved] = useState<boolean | null>(null);

  const draft = useDraft(draftInfo, { exitTime, exitTemp, moisture }, (v) => {
    setExitTime(v.exitTime);
    setExitTemp(v.exitTemp ?? '');
    setMoisture(v.moisture ?? '');
  });

  const check = useSaveCheck();
  const level = (m: Moisture) => t(`coldChain.moisture.${m}`).toLowerCase();

  const warnings = async (): Promise<string[]> => {
    const n = parseNumeric(exitTemp);
    const w = finishWarnings({
      entryIso: round.entry_time,
      exitIso: exitTime.toISOString(),
      exitTemp: n,
      targetTemp: round.target_temp_celsius,
    }).map((k) =>
      k === 'outBeforeIn'
        ? t('check.outBeforeIn')
        : k === 'tooShort'
        ? t('check.preCoolTooShort')
        : t('check.aboveTarget', { temp: formatAmount(n!), target: formatAmount(round.target_temp_celsius!) })
    );
    const usual = await unusualTemp('preCoolTemp', n);
    if (usual !== null && n !== null) {
      w.push(t('check.unusualTemp', { what: t('coldChain.exitTemp'), value: formatAmount(n), usual: formatAmount(usual) }));
    }
    return w;
  };

  const trySave = () => {
    if (saving) return;
    if (!moisture) {
      setError(t('coldChain.moistureRequired'));
      return;
    }
    if (!storableTemp(parseNumeric(exitTemp))) return;
    return check.run(warnings, save);
  };

  const save = async () => {
    if (!moisture) return;
    setSaving(true);
    try {
      const ok = await finishPreCooling(round.cold_chain_id, {
        exit_time: exitTime.toISOString(),
        exit_temp_celsius: parseNumeric(exitTemp),
        moisture_level: moisture,
      });
      await draft.done();
      await sync.refreshPendingCount();
      setSaved(ok);
      if (ok && sync.isOnline) sync.syncNow();
    } finally {
      setSaving(false);
    }
  };

  // Opened on a round that is already finished (an old draft, or another
  // phone finished it): say so before anything is typed again.
  if (saved === null && round.exit_time) {
    return (
      <SavedState
        message={t('coldChain.alreadyFinished')}
        onDone={async () => {
          await draft.done();
          onDone();
        }}
      />
    );
  }

  if (saved !== null) {
    if (!saved) return <SavedState message={t('coldChain.alreadyFinished')} onDone={onDone} />;
    return (
      <SavedState
        message={t('preHarvest.savedLocally')}
        next={moisture && needsAgain(moisture) ? t('next.preCoolAgain', { level: level(moisture) }) : t('next.afterPreCooling')}
        onDone={onDone}
      />
    );
  }

  const since = round.entry_time ? elapsedParts(round.entry_time, new Date().toISOString()) : null;
  return (
    <FormScope draft={draft}>
      <Page surface>
        <PageTitle
          title={t('coldChain.finishTitle')}
          description={[
            palletLabel,
            t('coldChain.round', { n: round.round_no ?? 1 }),
            round.grid_position ? t('trace.grid', { grid: round.grid_position }) : null,
          ]
            .filter(Boolean)
            .join(', ')}
        />
        {round.entry_time && since && (
          <Text style={[TYPE.body, { color: colors.textMuted, marginBottom: SPACING.md }]}>
            {t('coldChain.inSince', {
              time: formatTimestamp(round.entry_time),
              elapsed: t('coldChain.elapsed', { h: since.h, m: since.m }),
            })}
          </Text>
        )}
        <DateTimeField label={t('coldChain.exitTime')} value={exitTime} onChange={setExitTime} />
        <TextInputField
          label={t('coldChain.exitTemp')}
          value={exitTemp}
          onChangeText={setExitTemp}
          signed
          error={storableTemp(parseNumeric(exitTemp)) ? undefined : t('coldChain.tempRange')}
        />
        <ChipSelector
          label={t('coldChain.moisture')}
          required
          options={MOISTURE_LEVELS.map((m) => ({ key: m, label: t(`coldChain.moisture.${m}`) }))}
          selected={moisture ? [moisture] : []}
          onChange={(keys) => {
            setMoisture((keys[0] as Moisture) ?? '');
            setError(undefined);
          }}
          error={error}
        />
      </Page>
      <ActionBar missing={!moisture}>
        <PrimaryButton label={t('nav.back')} onPress={() => draft.leaveGuard(onDone)} variant="outline" style={actionBarButton} />
        <PrimaryButton label={t('coldChain.save')} onPress={trySave} loading={saving || check.checking} style={actionBarButton} />
      </ActionBar>
      {check.element}
    </FormScope>
  );
}
