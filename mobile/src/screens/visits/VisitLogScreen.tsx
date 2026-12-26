// Farm visits by person (the owner's report): pick who and which days, see every
// farm they went to by date, and take it as a PDF or an Excel file. Admins
// see everyone; others see their own visits. See lib/visitLog.ts.

import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { useI18n } from '../../i18n/I18nContext';
import { useAuth } from '../../lib/AuthContext';
import { useEditing } from '../../lib/EditContext';
import { Page } from '../../components/Page';
import { PageTitle } from '../../components/PageTitle';
import { PrimaryButton } from '../../components/PrimaryButton';
import { SelectField } from '../../components/SelectField';
import { ChipSelector } from '../../components/ChipSelector';
import { DateField } from '../../components/DateField';
import { FieldError } from '../../components/FieldLabel';
import { ListGroup, ListRow, ListSectionHeading } from '../../components/ListRow';
import { ActionBar, actionBarButton } from '../../components/ActionBar';
import { SPACING, TYPE } from '../../theme/tokens';
import { getVisitLog } from '../../lib/db';
import { byPerson, countVisits, inPeriod, periodDays, personKey, type LogPick, type Period, type VisitEntry } from '../../lib/visitLog';
import { exportVisitLog, type DocKind } from '../../lib/documentsExport';
import { farmTitle } from '../../lib/farm';
import { localDay } from '../../lib/packing';
import { workNowIso } from '../../lib/clock';
import { seenText } from '../../lib/seen';
import { formatStoredDate } from '../../lib/format';
import { errorMessage } from '../../lib/errors';

const PERIODS: Period[] = ['WEEK', 'MONTH', 'SEASON', 'DATES'];
/** Visits listed at first; the rest open with a tap. */
const FIRST = 60;

export function firstPick(): LogPick {
  const today = localDay(workNowIso());
  return { person: '', period: 'MONTH', from: today, to: today };
}

interface Props {
  /** Kept by the screen around it, so it is still picked after looking at a farm. */
  pick: LogPick;
  onPick: (p: LogPick) => void;
  onOpenFarm?: (surveyId: string) => void;
  onBack: () => void;
}

export function VisitLogScreen({ pick, onPick, onOpenFarm, onBack }: Props) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const { person, owner } = useAuth();
  const { version } = useEditing();
  const [log, setLog] = useState<VisitEntry[] | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [busy, setBusy] = useState<DocKind | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    getVisitLog().then(setLog);
  }, [version]);

  const today = localDay(workNowIso());
  const days = periodDays(pick, today);
  const who = owner ? pick.person : personKey(person?.full_name);
  const mine = useMemo(() => (log ?? []).filter((e) => owner || personKey(e.who) === who), [log, owner, who]);
  if (!log) return null;

  const nameOf = (name: string) => name || t('visitLog.noName');
  // Everyone who ever made a visit can be picked; "none" stands for visits with no name.
  const people = byPerson(mine).sort((a, b) => a.name.localeCompare(b.name));
  const inDays = inPeriod(mine, days);
  const list = who ? inDays.filter((e) => (personKey(e.who) || 'none') === who) : inDays;
  const total = countVisits(list);
  const shown = showAll ? list : list.slice(0, FIRST);
  const dates = [...new Set(shown.map((e) => e.date))];
  const whoName = !owner ? person?.full_name ?? '' : who ? nameOf(people.find((p) => (p.key || 'none') === who)?.name ?? '') : null;

  const save = async (kind: DocKind) => {
    if (busy) return;
    setBusy(kind);
    setError(null);
    try {
      await exportVisitLog(list, whoName, days, kind);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  const set = (p: Partial<LogPick>) => {
    setShowAll(false);
    onPick({ ...pick, ...p });
  };
  const asDate = (day: string) => new Date(`${day}T12:00:00`);

  return (
    <>
      <Page>
        <PageTitle title={t('visitLog.title')} description={t(owner ? 'visitLog.description' : 'visitLog.ownDescription')} />
        {owner && (
          <SelectField
            label={t('visitLog.person')}
            options={[{ key: '', label: t('visitLog.everyone') }, ...people.map((p) => ({ key: p.key || 'none', label: nameOf(p.name) }))]}
            value={pick.person}
            onChange={(key) => set({ person: key })}
          />
        )}
        <ChipSelector
          label={t('visitLog.period')}
          options={PERIODS.map((k) => ({ key: k, label: t(`visitLog.period.${k}`) }))}
          selected={[pick.period]}
          onChange={(k) => k[0] && set({ period: k[0] as Period })}
        />
        {pick.period === 'DATES' && (
          <View style={styles.row}>
            <View style={styles.half}>
              <DateField label={t('visitLog.from')} value={asDate(pick.from)} onChange={(d) => set({ from: localDay(d.toISOString()) })} />
            </View>
            <View style={styles.half}>
              <DateField label={t('visitLog.to')} value={asDate(pick.to)} onChange={(d) => set({ to: localDay(d.toISOString()) })} />
            </View>
          </View>
        )}
        <Text style={[TYPE.heading, { color: colors.text }]}>{t('visitLog.total', { visits: total.visits, farms: total.farms, days: total.days })}</Text>
        {list.length === 0 ? (
          <Text style={[TYPE.body, { color: colors.textMuted }]}>{t('visitLog.none')}</Text>
        ) : (
          <View style={[styles.row, styles.gap]}>
            {(['pdf', 'xlsx'] as const).map((kind) => (
              <PrimaryButton
                key={kind}
                label={t(kind === 'pdf' ? 'packingList.pdf' : 'packingList.excel')}
                onPress={() => save(kind)}
                loading={busy === kind}
                disabled={busy !== null}
                variant="outline"
                style={styles.half}
              />
            ))}
          </View>
        )}
        <FieldError error={error ?? undefined} />
        {!who && list.length > 0 && (
          <>
            <ListSectionHeading title={t('visitLog.each')} />
            <ListGroup>
              {byPerson(list).map((p, i) => (
                <ListRow
                  key={p.key}
                  first={i === 0}
                  title={nameOf(p.name)}
                  subtitle={t('visitLog.farmsDays', { farms: p.farms, days: p.days })}
                  right={<Text style={[TYPE.bodyStrong, { color: colors.text }]}>{p.visits}</Text>}
                  onPress={() => set({ person: p.key || 'none' })}
                />
              ))}
            </ListGroup>
          </>
        )}
        {dates.map((date) => (
          <React.Fragment key={date}>
            <ListSectionHeading title={formatStoredDate(date)} />
            <ListGroup>
              {shown.filter((e) => e.date === date).map((e, i) => (
                <ListRow
                  key={e.id}
                  first={i === 0}
                  title={farmTitle(e.farm)}
                  subtitle={[
                    [e.kinds.map((k) => t(`visitLog.kind.${k}`)).join(', '), e.farm.farmer_village].filter(Boolean).join(', '),
                    // A first survey keeps 0 where nothing was measured.
                    [e.brix ? t('visit.brixLine', { n: e.brix }) : null, e.berry ? t('visit.berryLine', { n: e.berry }) : null].filter(Boolean).join(', '),
                    seenText(e, t),
                    who ? null : t('visit.byLine', { name: nameOf(e.who) }),
                  ].filter(Boolean).join('\n')}
                  onPress={onOpenFarm ? () => onOpenFarm(e.farm.survey_id) : undefined}
                />
              ))}
            </ListGroup>
          </React.Fragment>
        ))}
        {shown.length < list.length && (
          <PrimaryButton label={t('visitLog.showAll', { n: list.length })} onPress={() => setShowAll(true)} variant="outline" style={styles.gap} />
        )}
      </Page>
      <ActionBar>
        <PrimaryButton label={t('nav.back')} onPress={onBack} variant="outline" style={actionBarButton} />
      </ActionBar>
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: SPACING.sm },
  half: { flex: 1 },
  gap: { marginTop: SPACING.sm },
});
