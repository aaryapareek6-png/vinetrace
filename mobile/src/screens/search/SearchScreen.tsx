// Screen 8 — Record Lookup & Search (Section 5): "show me this one specific
// past record." Search by farmer name/MH code, optional date range, tap a
// result to open a read-only detail view. Intentionally basic per spec.

import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { useI18n } from '../../i18n/I18nContext';
import { TextInputField } from '../../components/TextInputField';
import { DateField } from '../../components/DateField';
import { PrimaryButton } from '../../components/PrimaryButton';
import { Page } from '../../components/Page';
import { PageTitle } from '../../components/PageTitle';
import { ListRow } from '../../components/ListRow';
import { SPACING, TYPE } from '../../theme/tokens';
import { farmTitle } from '../../lib/farm';
import { formatStoredDate } from '../../lib/format';
import { searchSurveys } from '../../lib/db';
import { FieldSurveyWithFarmer } from '../../lib/types';
import { RecordDetailScreen } from './RecordDetailScreen';

function toDateString(d: Date): string {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function SearchScreen() {
  const { colors } = useTheme();
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const [dateFrom, setDateFrom] = useState<Date | null>(null);
  const [dateTo, setDateTo] = useState<Date | null>(null);
  const [results, setResults] = useState<FieldSurveyWithFarmer[]>([]);
  const [selected, setSelected] = useState<FieldSurveyWithFarmer | null>(null);

  useEffect(() => {
    searchSurveys(query, dateFrom ? toDateString(dateFrom) : null, dateTo ? toDateString(dateTo) : null).then(
      setResults
    );
  }, [query, dateFrom, dateTo]);

  if (selected) {
    return <RecordDetailScreen survey={selected} onBack={() => setSelected(null)} />;
  }

  return (
    <Page flush>
      <View style={styles.top}>
      <PageTitle title={t('search.title')} />

      <TextInputField
        label={t('search.queryLabel')}
        placeholder={t('search.queryPlaceholder')}
        value={query}
        onChangeText={setQuery}
      />

      <View style={styles.dateRow}>
        <View style={styles.dateCol}>
          <DateField label={t('search.dateFrom')} value={dateFrom ?? new Date()} onChange={setDateFrom} />
        </View>
        <View style={styles.dateCol}>
          <DateField label={t('search.dateTo')} value={dateTo ?? new Date()} onChange={setDateTo} />
        </View>
      </View>
      {(dateFrom || dateTo) && (
        <PrimaryButton
          label={t('search.clearDates')}
          onPress={() => {
            setDateFrom(null);
            setDateTo(null);
          }}
          variant="text"
          style={styles.clear}
        />
      )}
      </View>

      {results.length === 0 && (
        <Text style={[TYPE.body, styles.empty, { color: colors.textMuted }]}>{t('search.noResults')}</Text>
      )}

      {results.map((survey, i) => (
        <ListRow
          key={survey.survey_id}
          first={i === 0}
          title={farmTitle(survey)}
          subtitle={survey.farmer_mh_code ?? undefined}
          right={<Text style={[TYPE.small, { color: colors.textMuted }]}>{formatStoredDate(survey.inspection_date)}</Text>}
          onPress={() => setSelected(survey)}
        />
      ))}
    </Page>
  );
}

const styles = StyleSheet.create({
  top: { paddingHorizontal: SPACING.md, paddingTop: SPACING.sm },
  dateRow: { flexDirection: 'row', gap: SPACING.sm },
  dateCol: { flex: 1 },
  clear: { marginTop: -SPACING.sm, marginBottom: SPACING.md },
  empty: { paddingHorizontal: SPACING.md },
});
