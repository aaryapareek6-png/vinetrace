// Screen 2A — Farm & Grower Identification.

import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import * as Location from 'expo-location';
import { useTheme } from '../../theme/ThemeContext';
import { useI18n } from '../../i18n/I18nContext';
import { useAuth } from '../../lib/AuthContext';
import { Page } from '../../components/Page';
import { StepProgress } from '../../components/StepProgress';
import { TextInputField } from '../../components/TextInputField';
import { FieldLabel } from '../../components/FieldLabel';
import { DateField } from '../../components/DateField';
import { PrimaryButton } from '../../components/PrimaryButton';
import { ListRow } from '../../components/ListRow';
import { SPACING, TABULAR, TYPE } from '../../theme/tokens';
import { PlotField } from '../../components/PlotField';
import { getPlotsOf, searchFarmers } from '../../lib/db';
import { FarmerRecord } from '../../lib/types';
import { SurveyDraft } from './types';

interface Props {
  draft: SurveyDraft;
  update: (patch: Partial<SurveyDraft>) => void;
  stepIndex: number;
  totalSteps: number;
  error?: string;
  /** "Not in the list? Add a farmer" (stage 6). */
  onAddFarmer?: () => void;
}

export function GrowerStep({ draft, update, stepIndex, totalSteps, error, onAddFarmer }: Props) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const { owner } = useAuth();
  const [query, setQuery] = useState(draft.farmer ? draft.farmer.full_name : '');
  const [results, setResults] = useState<FarmerRecord[]>([]);
  const [gpsCapturing, setGpsCapturing] = useState(false);

  useEffect(() => {
    if (draft.farmer) return;
    let active = true;
    searchFarmers(query).then((rows) => {
      if (active) setResults(rows);
    });
    return () => {
      active = false;
    };
  }, [query, draft.farmer]);

  // The farmer's plots so far. A farmer's first plot is "Plot 1" without a tap.
  const farmerId = draft.farmer?.farmer_id;
  const [plots, setPlots] = useState<Array<{ plot_name: string; last: string }>>([]);
  useEffect(() => {
    if (!farmerId) return;
    let alive = true;
    getPlotsOf(farmerId).then((p) => {
      if (!alive) return;
      setPlots(p);
      if (p.length === 0 && !draft.plotName) update({ plotName: 'Plot 1' });
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [farmerId]);

  const selectFarmer = (farmer: FarmerRecord) => {
    update({ farmer, plotName: '' });
    setQuery(farmer.full_name);
    setResults([]);
  };

  const clearFarmer = () => {
    update({ farmer: null, plotName: '', gpsLat: null, gpsLng: null });
    setQuery('');
  };

  const captureGps = async () => {
    setGpsCapturing(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') return;
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      update({ gpsLat: pos.coords.latitude, gpsLng: pos.coords.longitude });
    } finally {
      setGpsCapturing(false);
    }
  };

  return (
    <Page surface>
      <StepProgress current={stepIndex} total={totalSteps} title={t('step.grower.title')} />

      {!draft.farmer ? (
        <>
          <TextInputField
            label={t('grower.searchLabel')}
            placeholder={t('grower.searchPlaceholder')}
            value={query}
            onChangeText={setQuery}
            required
            error={error}
          />
          {results.length === 0 && query.trim() !== '' && (
            <Text style={[TYPE.body, { color: colors.textMuted }]}>{t('grower.noResults')}</Text>
          )}
          {onAddFarmer && <PrimaryButton label={t('grower.addFarmer')} onPress={onAddFarmer} variant="text" />}
          {results.length > 0 && (
            <View style={styles.results}>
              {results.map((farmer, i) => (
                <ListRow
                  key={farmer.farmer_id}
                  first={i === 0}
                  title={farmer.full_name}
                  subtitle={`${farmer.village}, ${farmer.taluka}`}
                  onPress={() => selectFarmer(farmer)}
                />
              ))}
            </View>
          )}
        </>
      ) : (
        <>
          <View style={[styles.selected, { borderColor: colors.border }]}>
            <View style={styles.selectedHead}>
              <View style={{ flex: 1 }}>
                <Text style={[TYPE.heading, { color: colors.text }]}>{draft.farmer.full_name}</Text>
              </View>
              <PrimaryButton label={t('grower.change')} onPress={clearFarmer} variant="text" />
            </View>
            <View style={styles.factGrid}>
              <Fact label={t('grower.village')} value={`${draft.farmer.village}, ${draft.farmer.taluka}`} />
              <Fact label={t('grower.acreage')} value={String(draft.farmer.total_acreage)} />
              <Fact label={t('grower.variety')} value={draft.farmer.grape_variety} />
              <Fact label={t('grower.mobile')} value={draft.farmer.phone_number} />
            </View>
          </View>

          <PlotField value={draft.plotName} onChange={(plotName) => update({ plotName })} used={plots} sayUsed required />

          <FieldLabel label={t('grower.gps')} />
          <View style={styles.gpsRow}>
            <Text style={[TYPE.body, TABULAR, { color: colors.text, flex: 1 }]}>
              {draft.gpsLat != null && draft.gpsLng != null
                ? `${draft.gpsLat.toFixed(5)}, ${draft.gpsLng.toFixed(5)}`
                : t('grower.gpsNotCaptured')}
            </Text>
            <PrimaryButton
              label={gpsCapturing ? t('grower.gpsCapturing') : t('grower.gpsCapture')}
              onPress={captureGps}
              loading={gpsCapturing}
              variant="outline"
            />
          </View>

          {/* The owner: the surveyor doesn't see the date, it is today by itself. Admins can set another. */}
          {owner && (
            <DateField
              label={t('grower.surveyDate')}
              value={draft.inspectionDate}
              onChange={(d) => update({ inspectionDate: d })}
              required
            />
          )}

          <TextInputField
            label={t('grower.surveyor')}
            placeholder={t('grower.surveyorPlaceholder')}
            recent="people"
            value={draft.surveyorName}
            onChangeText={(v) => update({ surveyorName: v })}
            maxLength={32}
            required
          />
        </>
      )}
    </Page>
  );
}

/** Read-only fact copied from the farmer record. */
function Fact({ label, value }: { label: string; value: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.fact}>
      <Text style={[TYPE.small, { color: colors.textMuted }]}>{label}</Text>
      <Text style={[TYPE.body, TABULAR, { color: colors.text }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  // Search results run edge to edge inside the padded page.
  results: { marginHorizontal: -SPACING.md, marginBottom: SPACING.lg },
  selected: { borderBottomWidth: 1, paddingBottom: SPACING.md, marginBottom: SPACING.lg },
  selectedHead: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  factGrid: { flexDirection: 'row', flexWrap: 'wrap', marginTop: SPACING.md, rowGap: SPACING.md },
  fact: { width: '50%', paddingRight: SPACING.sm },
  gpsRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, marginBottom: SPACING.lg },
});
