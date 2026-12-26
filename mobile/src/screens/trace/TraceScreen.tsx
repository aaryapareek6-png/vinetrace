// Trace tab (replaces the old survey search). One box finds growers (name,
// MH code, GGN), lots (L-code), pallets (position no) and containers
// (container no, invoice no). Tapping a result opens its chain; every linked
// record in the chain is tappable, and Back walks back the way you came.
// Before anything is typed it lists the newest containers, pallets and lots,
// so the screen is never blank.

import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { useI18n } from '../../i18n/I18nContext';
import { TextInputField } from '../../components/TextInputField';
import { useEditing } from '../../lib/EditContext';
import { Page } from '../../components/Page';
import { PageTitle } from '../../components/PageTitle';
import { ListGroup, ListRow, ListSectionHeading } from '../../components/ListRow';
import { PrimaryButton } from '../../components/PrimaryButton';
import { ActionBar, actionBarButton } from '../../components/ActionBar';
import { SPACING, TABULAR, TYPE } from '../../theme/tokens';
import { getRecentTrace, searchTrace } from '../../lib/db';
import { formatStoredDate, formatTimestamp, formatTimestampDate, lotCode } from '../../lib/format';
import { TraceSearchResults, TraceTarget } from '../../lib/types';
import { TraceView } from './TraceView';

interface Props {
  /** Opened from another screen on a specific record. */
  initialTarget?: TraceTarget | null;
}

const NO_RESULTS: TraceSearchResults = { farmers: [], lots: [], pallets: [], containers: [] };

export function TraceScreen({ initialTarget }: Props) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<TraceSearchResults>(NO_RESULTS);
  const [stack, setStack] = useState<TraceTarget[]>(initialTarget ? [initialTarget] : []);

  useEffect(() => {
    if (initialTarget) setStack([initialTarget]);
  }, [initialTarget]);

  const { version } = useEditing();
  useEffect(() => {
    let alive = true;
    (query.trim() === '' ? getRecentTrace() : searchTrace(query)).then((r) => alive && setResults(r));
    return () => {
      alive = false;
    };
  }, [query, version]);

  const open = (target: TraceTarget) => setStack((s) => [...s, target]);
  const current = stack[stack.length - 1];

  if (current) {
    return (
      <>
        <Page flush>
          <TraceView target={current} onOpen={open} />
        </Page>
        <ActionBar>
          <PrimaryButton
            label={t('nav.back')}
            onPress={() => setStack((s) => s.slice(0, -1))}
            variant="outline"
            style={actionBarButton}
          />
          {stack.length > 1 && (
            <PrimaryButton label={t('trace.newSearch')} onPress={() => setStack([])} variant="text" style={actionBarButton} />
          )}
        </ActionBar>
      </>
    );
  }

  const { farmers, lots, pallets, containers } = results;
  const searched = query.trim() !== '';
  const nothing = farmers.length + lots.length + pallets.length + containers.length === 0;
  const count = (n: number) => (
    <Text style={[TYPE.bodyStrong, TABULAR, { color: colors.text }]}>{t('trace.boxes', { count: n })}</Text>
  );

  return (
    <Page flush>
      <View style={styles.top}>
        <PageTitle title={t('trace.title')} description={t('trace.description')} />
        <TextInputField
          label={t('trace.queryLabel')}
          placeholder={t('trace.queryPlaceholder')}
          value={query}
          onChangeText={setQuery}
          autoCapitalize="characters"
          autoCorrect={false}
        />
      </View>

      {searched && nothing && (
        <Text style={[TYPE.body, styles.empty, { color: colors.textMuted }]}>{t('search.noResults')}</Text>
      )}
      {!searched && !nothing && (
        <Text style={[TYPE.small, styles.recent, { color: colors.textMuted }]}>{t('trace.recentHint')}</Text>
      )}

      {containers.length > 0 && <ListSectionHeading title={searched ? t('trace.group.containers') : t('trace.recent.containers')} />}
      {containers.length > 0 && <ListGroup>{containers.map((c, i) => (
        <ListRow
          key={c.dispatch_id}
          first={i === 0}
          title={c.container_number}
          subtitle={[c.destination_market, formatStoredDate(c.loading_date)].filter(Boolean).join('\n')}
          right={count(c.box_count)}
          onPress={() => open({ kind: 'container', id: c.dispatch_id })}
        />
      ))}</ListGroup>}

      {pallets.length > 0 && <ListSectionHeading title={searched ? t('trace.group.pallets') : t('trace.recent.pallets')} />}
      {pallets.length > 0 && <ListGroup>{pallets.map((p, i) => (
        <ListRow
          key={p.pallet_id}
          first={i === 0}
          title={t('pallet.name', { number: p.pallet_number ?? '—', date: formatTimestampDate(p.packed_timestamp) })}
          subtitle={[p.lot_codes, p.container_number].filter(Boolean).join('\n')}
          right={count(p.line_boxes)}
          onPress={() => open({ kind: 'pallet', id: p.pallet_id })}
        />
      ))}</ListGroup>}

      {lots.length > 0 && <ListSectionHeading title={searched ? t('trace.group.lots') : t('trace.recent.lots')} />}
      {lots.length > 0 && <ListGroup>{lots.map((l, i) => (
        <ListRow
          key={l.inward_lot_id}
          first={i === 0}
          title={lotCode(l)}
          subtitle={[l.farmer_full_name, formatTimestamp(l.received_timestamp)].filter(Boolean).join('\n')}
          onPress={() => open({ kind: 'lot', id: l.inward_lot_id })}
        />
      ))}</ListGroup>}

      {farmers.length > 0 && <ListSectionHeading title={t('trace.group.farmers')} />}
      {farmers.length > 0 && <ListGroup>{farmers.map((f, i) => (
        <ListRow
          key={f.farmer_id}
          first={i === 0}
          title={f.full_name}
          subtitle={[f.mh_code, f.village].filter(Boolean).join('\n')}
          onPress={() => open({ kind: 'farmer', id: f.farmer_id })}
        />
      ))}</ListGroup>}
    </Page>
  );
}

const styles = StyleSheet.create({
  top: { paddingHorizontal: SPACING.md, paddingTop: SPACING.sm },
  empty: { paddingHorizontal: SPACING.md },
  recent: { paddingHorizontal: SPACING.md, marginTop: -SPACING.sm },
});
