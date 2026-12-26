// Survey step: the plants and the expected crop (owner, 23 Dec 2026). Nothing
// here has to be filled; the number of plants is worked out where it can be.

import React, { useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { useI18n } from '../../i18n/I18nContext';
import { Page } from '../../components/Page';
import { StepProgress } from '../../components/StepProgress';
import { TextInputField } from '../../components/TextInputField';
import { ChipSelector } from '../../components/ChipSelector';
import { DateField } from '../../components/DateField';
import { PrimaryButton } from '../../components/PrimaryButton';
import { SPACING, TYPE } from '../../theme/tokens';
import { plantsFor, SPACINGS, totalBunches } from '../../lib/plants';
import { addDays } from '../../lib/visits';
import { localDay } from '../../lib/packing';
import { formatAmount } from '../../lib/checks';
import { formatStoredDate } from '../../lib/format';
import { plantNumbers, PLANT_LIMITS, SurveyDraft } from './types';

interface Props {
  draft: SurveyDraft;
  update: (patch: Partial<SurveyDraft>) => void;
  stepIndex: number;
  totalSteps: number;
}

const WEEKS = [4, 6, 8, 12];

export function PlantsStep({ draft, update, stepIndex, totalSteps }: Props) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const [ownSpacing, setOwnSpacing] = useState(!!draft.spacing && !SPACINGS.includes(draft.spacing));
  const n = plantNumbers(draft);
  const from = localDay(draft.inspectionDate.toISOString());
  const byWeeks = WEEKS.map((w) => ({ w, day: addDays(from, w * 7) }));
  const [ownDate, setOwnDate] = useState(!!draft.harvestDate && !byWeeks.some((x) => x.day === draft.harvestDate));
  const acres = draft.farmer?.total_acreage ?? null;
  const suggested = plantsFor(acres, draft.spacing);
  const total = totalBunches(n.plantCount, n.bunches);
  const field = (key: keyof typeof PLANT_LIMITS, label: string, whole = false, hint?: string) => (
    <TextInputField
      label={label}
      hint={hint}
      value={draft[key]}
      onChangeText={(v) => update({ [key]: v })}
      keyboardType={whole ? 'number-pad' : 'decimal-pad'}
      maxLength={9}
      error={Number.isNaN(n[key]) ? t('edit.tooBig', { max: formatAmount(PLANT_LIMITS[key]) }) : undefined}
    />
  );
  return (
    <Page surface>
      <StepProgress current={stepIndex} total={totalSteps} title={t('step.plants.title')} />
      <ChipSelector
        label={t('plants.spacing')}
        hint={t('plants.spacingHint')}
        options={[...SPACINGS.map((s) => ({ key: s, label: s })), { key: 'OWN', label: t('plants.other') }]}
        selected={ownSpacing ? ['OWN'] : draft.spacing ? [draft.spacing] : []}
        onChange={(k) => {
          setOwnSpacing(k[0] === 'OWN');
          update({ spacing: k[0] === 'OWN' ? '' : k[0] });
        }}
      />
      {ownSpacing && (
        <TextInputField label={t('plants.spacingOwn')} hint="9 x 5" recent="spacing" value={draft.spacing} onChangeText={(spacing) => update({ spacing })} maxLength={16} />
      )}
      {field('plantCount', t('plants.count'), true)}
      {suggested !== null && draft.plantCount !== String(suggested) && (
        <PrimaryButton
          label={t('plants.fill', { n: formatAmount(suggested), acres: formatAmount(acres as number) })}
          onPress={() => update({ plantCount: String(suggested) })}
          variant="outline"
          style={styles.fill}
        />
      )}
      {field('plantsPerVine', t('plants.perVine'))}
      {field('bunches', t('review.bunchesPerVine'))}
      {total !== null && <Text style={[TYPE.bodyStrong, styles.total, { color: colors.text }]}>{`${t('plants.totalBunches')}: ${formatAmount(total)}`}</Text>}
      {field('tons', t('review.yield'))}
      <ChipSelector
        label={t('review.harvestDate')}
        options={[...byWeeks.map(({ w }) => ({ key: String(w), label: t('plants.inWeeks', { n: w }) })), { key: 'DATE', label: t('visit.otherDate') }]}
        selected={ownDate ? ['DATE'] : byWeeks.filter((x) => x.day === draft.harvestDate).map((x) => String(x.w))}
        onChange={(k) => {
          setOwnDate(k[0] === 'DATE');
          update({ harvestDate: k[0] === 'DATE' ? draft.harvestDate || byWeeks[1].day : addDays(from, Number(k[0]) * 7) });
        }}
      />
      {ownDate && !!draft.harvestDate && (
        <DateField label={t('review.harvestDate')} value={new Date(`${draft.harvestDate}T00:00:00`)} onChange={(d) => update({ harvestDate: localDay(d.toISOString()) })} />
      )}
      {!ownDate && !!draft.harvestDate && <Text style={[TYPE.bodyStrong, { color: colors.text }]}>{formatStoredDate(draft.harvestDate)}</Text>}
    </Page>
  );
}

const styles = StyleSheet.create({
  fill: { marginTop: -SPACING.sm, marginBottom: SPACING.lg },
  total: { marginTop: -SPACING.sm, marginBottom: SPACING.lg },
});
