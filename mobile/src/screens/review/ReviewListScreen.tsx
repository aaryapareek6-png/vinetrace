// Review & approve/reject gate (Trello "Stages" step 2) + entry point for
// every downstream stage (3-14). Each row's "next action" is resolved by
// walking the chain once (nextAction below) rather than one conditional
// JSX block per stage — that pattern was fine for 3 stages, not for 12.

import React, { useCallback, useEffect, useState } from 'react';
import { RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { useI18n } from '../../i18n/I18nContext';
import { PrimaryButton } from '../../components/PrimaryButton';
import { TextInputField } from '../../components/TextInputField';
import { SelectField } from '../../components/SelectField';
import { useEditing } from '../../lib/EditContext';
import { Page } from '../../components/Page';
import { PageTitle } from '../../components/PageTitle';
import { ListGroup, ListRow } from '../../components/ListRow';
import { residueNeedsAction, residueNote, ResidueWarning } from '../../components/ResidueWarning';
import { SPACING, TYPE } from '../../theme/tokens';
import { formatStoredDate, formatTimeOrTimestamp, formatTimestampDate, lotCode } from '../../lib/format';
import { applyReview, getAllSurveysWithFarmer, getFarmVisits, getHarvestTrips, insertFarmVisit } from '../../lib/db';
import { useBeltActions } from '../../lib/useBeltActions';
import { canPutOnBelt } from '../../lib/belt';
import { FieldSurveyWithFarmer, HarvestTripRow, PcraStatus, ReviewFilter, ReviewStatus } from '../../lib/types';
import { SyncEngineState } from '../../lib/useSyncEngine';
import { PipelineStageKey } from './stages';
import { skipPreHarvest } from '../preHarvest/skipPreHarvest';
import { nextAction } from '../home/todo';
import { awaitsDecision } from '../../lib/farmDecision';
import { useAuth } from '../../lib/AuthContext';
import { STAGE_DUTY } from '../../lib/access';
import { GgnWarning } from '../../components/GgnWarning';
import { currentSeason, SeasonField } from '../../components/SeasonField';
import { ShowMoreButton, useShowMore } from '../../components/ShowMore';
import { workNow } from '../../lib/clock';
import { nextDateFor, planOf, visitsRunning, type NextPick } from '../../lib/visits';
import { farmTitle, mayApprove, plotFinished } from '../../lib/farm';
import { newSurveyId } from '../../lib/id';
import { SurveyFacts } from '../../components/SurveyFacts';
import { StoredPhoto } from '../../components/StoredPhoto';
import { NextVisitField } from '../../components/NextVisitField';
import type { FarmVisitRecord } from '../../lib/types';

export interface StageTarget {
  id: string;
  label: string;
}

interface Props {
  sync: SyncEngineState;
  /** Kept by App so it survives opening a form; the tab bar resets it to ALL. */
  filter: ReviewFilter;
  onFilterChange: (filter: ReviewFilter) => void;
  onNewSurvey: () => void;
  /** Stage 6: open the Add a farmer form. */
  onAddFarmer?: () => void;
  /** Open this survey's approve panel on arrival (from Home's to-do list). */
  openReviewFor?: string | null;
  onReviewOpened?: () => void;
  /** Open this farm's repeat visits. */
  onVisits: (surveyId: string) => void;
  /** The farm's page in the laboratory. */
  onLab: (surveyId: string) => void;
  /** The farm's harvest date and gate passes. */
  onHarvest: (surveyId: string) => void;
  /** The simple worker view: just this farm's survey to approve, no list. */
  only?: string | null;
  onReviewed?: () => void;
  /** target: the harvest trip (weight slip) or lot (QC) the stage is for. */
  onStartStage: (stage: PipelineStageKey, survey: FieldSurveyWithFarmer, target?: StageTarget) => void;
}

function matchesFilter(s: FieldSurveyWithFarmer, filter: ReviewFilter): boolean {
  switch (filter) {
    case 'PENDING_REVIEW': return s.review_status === 'PENDING';
    case 'AWAITING_PURCHASE': return awaitsDecision(s);
    case 'PURCHASED': return !!s.has_sampling_purchase;
    case 'AWAITING_PRE_HARVEST': return s.purchase_decision === 'BOUGHT' && !s.has_pre_harvest && !s.plot_ended_date;
    case 'HARVEST_SCHEDULED': return !!s.has_pre_harvest;
    case 'AWAITING_HARVEST': return !!s.has_pre_harvest && !s.has_harvest && !s.plot_ended_date;
    case 'HARVEST_DUE':
      return !!s.has_pre_harvest && !s.has_harvest && !s.plot_ended_date && (s.scheduled_harvest_date ?? '').slice(0, 10) <= localToday();
    case 'RESIDUE_NOT_CLEARED':
      // Only reports that still need someone: failed, or awaited for a farm
      // meant for Europe. Non-EU answers are finished, not "not cleared".
      return s.purchase_decision === 'BOUGHT' && !plotFinished(s) && residueNeedsAction(s.pcra_status, s.sampling_status);
    case 'AWAITING_UNLOADING': return !!s.has_trip_awaiting_unloading;
    case 'IN_GRIDS': return !!s.has_lot_in_grids;
    case 'AT_PACKING': return !!s.has_lot_at_packing;
    case 'AWAITING_PACKHOUSE_QC': return !!s.has_lot_awaiting_qc;
    case 'AWAITING_PALLETIZATION': return !!s.has_lot_awaiting_pallet;
    case 'AWAITING_COLD_CHAIN': return !!s.has_pallet && !s.has_cold_storage;
    case 'AWAITING_DISPATCH': return !!s.has_cold_storage && !s.has_dispatch;
    case 'DISPATCHED': return !!s.has_dispatch;
    case 'REJECTED_OR_NOT_BOUGHT':
      return (
        s.review_status === 'REJECTED' ||
        (!!s.has_pre_sampling && s.pre_sampling_decision === 'REJECTED') ||
        (!!s.has_sampling_purchase && s.purchase_decision === 'NOT_BOUGHT')
      );
    case 'ALL': default: return true;
  }
}

function localToday(): string {
  const d = workNow();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}


/** Why a farm stopped (stage 6): what was typed when it was rejected, dropped or not bought. */
function stoppedReason(s: FieldSurveyWithFarmer, key: string | null): string | null {
  const text =
    key === 'review.status.REJECTED' ? s.review_notes
      : key === 'review.preSamplingRejected' ? s.pre_sampling_notes
      : key === 'review.notBought' ? s.purchase_reason
      : null;
  return text && text.trim() ? text.trim() : null;
}

function stoppedLabelKey(s: FieldSurveyWithFarmer): string | null {
  if (s.review_status === 'REJECTED') return 'review.status.REJECTED';
  if (s.has_pre_sampling && s.pre_sampling_decision === 'REJECTED') return 'review.preSamplingRejected';
  if (s.has_sampling_purchase && s.purchase_decision === 'NOT_BOUGHT') return 'review.notBought';
  // Nothing to say while a trip is still waiting for a weight slip or QC.
  if (s.has_trip_awaiting_unloading || s.has_lot_awaiting_qc || s.has_lot_in_grids) return null;
  if (s.has_lot_awaiting_pallet) return 'review.packOnPallet';
  if (s.has_dispatch && !s.has_lot_not_loaded) return 'review.dispatchDone';
  if (s.has_pallet) return 'review.onPallet';
  return null;
}

export function ReviewListScreen({ sync, filter, onFilterChange, onNewSurvey, onAddFarmer, onStartStage, onVisits, onLab, onHarvest, openReviewFor, onReviewOpened, only, onReviewed }: Props) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const { can, person, owner } = useAuth();
  // Nobody approves their own survey (the owner may, being the last word).
  const ownSurvey = (sv: FieldSurveyWithFarmer) =>
    !mayApprove(sv.surveyor_user_id, { name: person?.full_name, owner, duty: true });
  const [surveys, setSurveys] = useState<FieldSurveyWithFarmer[]>([]);
  const [trips, setTrips] = useState<HarvestTripRow[]>([]);
  const [visits, setVisits] = useState<FarmVisitRecord[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  // So "No farms" doesn't flash before the first load finishes.
  const [loaded, setLoaded] = useState(false);
  const [openRow, setOpenRow] = useState<string | null>(null);
  const [reviewerName, setReviewerName] = useState('');
  const [notes, setNotes] = useState('');
  // The owner: when a farm is approved, the next visit is chosen there and then.
  const [nextPick, setNextPick] = useState<NextPick>({ choice: null, picked: localToday() });
  const [nextError, setNextError] = useState(false);

  const filteredSurveys = surveys.filter((s) => (only ? s.survey_id === only : matchesFilter(s, filter)));
  // "All farms" is one season at a time; a status filter (open work) looks
  // across every season so nothing waiting from last season is hidden.
  const [season, setSeason] = useState<number | null>(currentSeason());
  const listSeason = filter === 'ALL' && !only ? season : null;
  const list = useShowMore(filteredSurveys, `${filter}:${listSeason}`);

  const load = useCallback(async () => {
    const [s, tr, vs] = await Promise.all([getAllSurveysWithFarmer(listSeason), getHarvestTrips(), getFarmVisits()]);
    setVisits(vs);
    setSurveys(s);
    setTrips(tr);
    setLoaded(true);
  }, [listSeason]);

  const { version } = useEditing();
  useEffect(() => {
    load();
  }, [load, version]);

  useEffect(() => {
    if (!openReviewFor) return;
    startReview(openReviewFor);
    onReviewOpened?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openReviewFor]);

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const startReview = async (surveyId: string) => {
    setOpenRow(surveyId);
    setNotes('');
    setNextPick({ choice: null, picked: localToday() });
    setNextError(false);
    // Never filled in by itself (the phone may be someone else's): recent
    // names show as one-tap buttons under the box.
    setReviewerName('');
  };

  const submitReview = async (surveyId: string, status: ReviewStatus) => {
    // Recorded as the person logged in: nobody can approve in someone else's name.
    const by = person?.full_name ?? reviewerName.trim();
    if (!by) return;
    if (status === 'APPROVED' && !nextPick.choice) {
      setNextError(true);
      return;
    }
    await applyReview(surveyId, status, notes || null, by);
    if (status === 'APPROVED' && nextPick.choice && nextPick.choice !== 'KEEP') {
      await insertFarmVisit({
        visit_id: newSurveyId(),
        survey_id: surveyId,
        kind: 'PLAN',
        visit_date: localToday(),
        pulp_brix: null,
        berry_diameter_mm: null,
        notes: null,
        next_date: nextDateFor(nextPick.choice, localToday(), nextPick.picked, null),
        recorded_by: by,
        sync_status: 'PENDING_SYNC',
        created_at: new Date().toISOString(),
      });
    }
    setOpenRow(null);
    await load();
    await sync.refreshPendingCount();
    if (sync.isOnline) sync.syncNow();
    onReviewed?.();
  };

  // The belt taps (Put on belt) replace the old "sent up for packing" mark;
  // the first time on a belt also counts as sent up.
  const belt = useBeltActions(() => {
    load();
    sync.refreshPendingCount();
    if (sync.isOnline) sync.syncNow();
  });

  return (
    <Page
      flush
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
    >
      <View style={styles.top}>
      <PageTitle title={t(only ? 'todo.approve' : 'review.listTitle')} />
      {!only && (<>
      {onAddFarmer && can('farmers') && (
        <PrimaryButton label={t('farmer.addTitle')} onPress={onAddFarmer} variant="outline" style={styles.addFarmer} />
      )}

      <SelectField
        label={t('review.filterLabel')}
        options={[
          { key: 'ALL', label: t('filter.all') },
          { key: 'PENDING_REVIEW', label: t('filter.pendingReview') },
          { key: 'AWAITING_PURCHASE', label: t('filter.awaitingPurchase') },
          { key: 'AWAITING_PRE_HARVEST', label: t('filter.awaitingPreHarvest') },
          { key: 'HARVEST_DUE', label: t('filter.harvestDue') },
          { key: 'AWAITING_HARVEST', label: t('filter.awaitingHarvest') },
          { key: 'AWAITING_UNLOADING', label: t('filter.awaitingUnloading') },
          { key: 'IN_GRIDS', label: t('filter.inGrids') },
          { key: 'AT_PACKING', label: t('filter.atPacking') },
          { key: 'AWAITING_PACKHOUSE_QC', label: t('filter.awaitingPackhouseQc') },
          { key: 'AWAITING_PALLETIZATION', label: t('filter.awaitingPalletization') },
          { key: 'RESIDUE_NOT_CLEARED', label: t('filter.residueNotCleared') },
          { key: 'REJECTED_OR_NOT_BOUGHT', label: t('filter.rejectedOrNotBought') },
        ]}
        value={filter}
        onChange={(key) => onFilterChange(key as ReviewFilter)}
      />
      {filter === 'ALL' && <SeasonField value={season} onChange={setSeason} />}
      {filter !== 'ALL' && filteredSurveys.length > 0 && filteredSurveys.length < surveys.length && (
        <PrimaryButton
          label={t('review.showAll', { n: surveys.length })}
          onPress={() => onFilterChange('ALL')}
          variant="text"
          style={styles.showAll}
        />
      )}
      </>)}
      </View>

      {loaded && filteredSurveys.length === 0 && (
        <View style={styles.emptyBox}>
          <Text style={[TYPE.body, { color: colors.textMuted }]}>
            {surveys.length === 0 ? t('review.emptyNone') : t('review.emptyFiltered')}
          </Text>
          {surveys.length === 0 ? (
            can('survey') && <PrimaryButton label={t('home.newSurvey')} onPress={onNewSurvey} style={styles.actionBtn} />
          ) : (
            <PrimaryButton
              label={t('review.showAll', { n: surveys.length })}
              onPress={() => onFilterChange('ALL')}
              variant="outline"
              style={styles.actionBtn}
            />
          )}
        </View>
      )}

      {list.shown.map((survey, i) => {
        const statusColor =
          survey.review_status === 'APPROVED' ? colors.statusPassed
            : survey.review_status === 'REJECTED' ? colors.statusRejected
            : colors.statusPendingText;
        const action = nextAction(survey);
        const stopped = stoppedLabelKey(survey);
        const visit = planOf(visits, survey.survey_id);
        const followed = visitsRunning(survey);
        // Warn while the farm is still in play (approved, not dropped) and
        // its lab result isn't cleared for the EU.
        const showResidue =
          survey.review_status === 'APPROVED' &&
          !(survey.has_pre_sampling && survey.pre_sampling_decision === 'REJECTED') &&
          !(survey.has_sampling_purchase && survey.purchase_decision === 'NOT_BOUGHT') &&
          !plotFinished(survey) &&
          !!residueNote(survey.pcra_status, survey.sampling_status);
        // A finished non-EU answer only needs a small "change" link, not a job button.
        const residueOpen = residueNeedsAction(survey.pcra_status, survey.sampling_status);

        return (
          <ListGroup key={survey.survey_id} style={styles.card}>
          <ListRow
            first
            title={farmTitle(survey)}
            subtitle={[survey.farmer_mh_code, formatStoredDate(survey.inspection_date)].filter(Boolean).join('\n')}
            right={
              <Text style={[TYPE.label, { color: statusColor }]}>{t(`review.status.${survey.review_status}`)}</Text>
            }
          >
            {survey.review_status === 'PENDING' && openRow !== survey.survey_id && can('approve') && (
              <PrimaryButton
                label={t('todo.approve')}
                onPress={() => startReview(survey.survey_id)}
                style={styles.actionBtn}
              />
            )}

            {survey.review_status === 'PENDING' && openRow === survey.survey_id && (
              <View style={styles.reviewPanel}>
                <SurveyFacts survey={survey} part="all" />
                <StoredPhoto photo={{ local: survey.photo_local_uri, url: survey.photo_compressed_url }} showLabel={t('photo.plot')} />
                <View style={styles.afterFacts} />
                <Text style={[TYPE.body, { color: colors.text, marginBottom: SPACING.md }]}>
                  {t('review.reviewedBy')}: {person?.full_name}
                </Text>
                <TextInputField label={t('review.notesPlaceholder')} value={notes} onChangeText={setNotes} />
                {ownSurvey(survey) ? (
                  <Text style={[TYPE.body, { color: colors.statusPendingText, marginBottom: SPACING.md }]}>
                    {t('review.notYourOwn')}
                  </Text>
                ) : (
                <>
                <NextVisitField
                  value={nextPick}
                  onChange={setNextPick}
                  from={localToday()}
                  keep={visit.next}
                  hint={t('visit.nextHintPlan')}
                  error={nextError && !nextPick.choice ? t('visit.nextError') : undefined}
                />
                <View style={[styles.decisionRow, styles.decide]}>
                  <PrimaryButton
                    label={t('review.reject')}
                    onPress={() => submitReview(survey.survey_id, 'REJECTED')}
                    variant="outline"
                    style={styles.decisionBtn}
                  />
                  <PrimaryButton
                    label={t('review.approve')}
                    onPress={() => submitReview(survey.survey_id, 'APPROVED')}
                    style={styles.decisionBtn}
                  />
                </View>
                </>
                )}
                <PrimaryButton label={t('review.cancel')} onPress={() => (only ? onReviewed?.() : setOpenRow(null))} variant="text" />
              </View>
            )}

            {showResidue && <ResidueWarning status={survey.pcra_status} samplingStatus={survey.sampling_status} compact />}
            {/* The GGN is added at the packhouse (owner, 22 Dec 2026), so not asked for before the farm is bought. */}
            {survey.purchase_decision === 'BOUGHT' && (
                <GgnWarning ggn={survey.farmer_ggn_number} samplingStatus={survey.sampling_status} />
              )}
            {showResidue && can('lab') && (
              <PrimaryButton
                label={residueOpen ? t('residue.recordResult') : t('residue.changeResult')}
                onPress={() => onLab(survey.survey_id)}
                variant={residueOpen ? 'outline' : 'text'}
                style={residueOpen ? styles.actionBtn : styles.changeLink}
              />
            )}

            {followed && visit.next && (
              <Text style={[TYPE.small, { color: visit.next <= localToday() ? colors.statusPendingText : colors.textMuted }]}>
                {t('visit.nextLine', { date: formatStoredDate(visit.next) })}
              </Text>
            )}
            {((followed && can('survey')) || visit.count > 0) && (
              <PrimaryButton
                label={visit.count > 0 ? t('visit.openCount', { n: visit.count }) : t('visit.title')}
                onPress={() => onVisits(survey.survey_id)}
                variant="text"
                style={styles.changeLink}
              />
            )}
            {survey.review_status === 'APPROVED' && !(showResidue && can('lab')) && (can('buying') || can('lab')) && (
              <PrimaryButton label={t('labs.title')} onPress={() => onLab(survey.survey_id)} variant="text" style={styles.changeLink} />
            )}
            {action && action.stage !== 'harvest' && can(STAGE_DUTY[action.stage]) && (
              <PrimaryButton label={t(action.labelKey)} onPress={() => onStartStage(action.stage, survey)} style={styles.actionBtn} />
            )}
            {action?.stage === 'preHarvest' && can('harvest') && (
              <PrimaryButton
                label={t('preHarvest.skip')}
                onPress={async () => {
                  const next = await skipPreHarvest(survey, sync);
                  if (next) onStartStage('harvest', next);
                }}
                variant="outline"
                style={styles.tripBtn}
              />
            )}

            {!!survey.plot_ended_date && (
              <Text style={[TYPE.bodyStrong, { color: colors.text }]}>{t('end.endedOn', { date: formatStoredDate(survey.plot_ended_date) })}</Text>
            )}
            {!!survey.has_pre_harvest && !survey.plot_ended_date && survey.purchase_decision === 'BOUGHT' && can('harvest') && (
              <PrimaryButton
                label={t('gate.title')}
                onPress={() => onHarvest(survey.survey_id)}
                variant={survey.has_harvest ? 'outline' : 'primary'}
                style={styles.actionBtn}
              />
            )}

            {!!survey.has_harvest &&
              trips
                .filter((tr) => tr.pre_harvest_id === survey.pre_harvest_id)
                .map((tr, n) => {
                  const tripLabel = t('review.tripLabel', {
                    n: n + 1,
                    date: formatTimestampDate(tr.departure_time ?? tr.created_at),
                  });
                  const status = !tr.inward_lot_id
                    ? t('review.tripAwaitingSlip')
                    : tr.qc_done && !tr.belt_event && tr.sent_to_packing_at && !tr.on_pallet
                      ? t('review.tripQcDone', { code: lotCode(tr) })
                      : tr.belt_event
                        ? [
                            t(
                              tr.belt_event === 'ON' ? 'review.tripOnBelt' : tr.belt_event === 'PAUSE' ? 'review.tripPaused' : 'review.tripFinished',
                              { code: lotCode(tr), n: tr.belts_on || (tr.belt_no ?? 1), time: formatTimeOrTimestamp(tr.belt_at) }
                            ),
                            tr.belt_event === 'PAUSE' ? tr.belt_reason : null,
                            tr.qc_done ? t('review.tripQcDoneShort') : null,
                          ]
                            .filter(Boolean)
                            .join(', ')
                      : tr.sent_to_packing_at
                        ? t('review.tripSentUp', { code: lotCode(tr), time: formatTimeOrTimestamp(tr.sent_to_packing_at) })
                        : tr.on_pallet
                          ? t('review.tripOnPallet', { code: lotCode(tr) })
                          : tr.assigned_holding_room
                            ? t('review.tripInHolding', { code: lotCode(tr), grid: tr.assigned_holding_room.split(',').join(', ') })
                            : t('review.tripWeighed', { code: lotCode(tr) });
                  return (
                    <View key={tr.harvest_id} style={[styles.trip, { borderTopColor: colors.border }]}>
                      <View style={styles.tripText}>
                        <Text style={[TYPE.bodyStrong, { color: colors.text }]}>{tripLabel}</Text>
                        <Text style={[TYPE.small, { color: colors.textMuted }]}>{status}</Text>
                      </View>
                      {!tr.inward_lot_id && can('weighing') && (
                        <PrimaryButton
                          label={t('review.startUnloading')}
                          onPress={() => onStartStage('unloading', survey, { id: tr.harvest_id, label: tripLabel })}
                          style={styles.tripBtn}
                        />
                      )}
                      {tr.inward_lot_id &&
                        can('belt') &&
                        // Lots sent up before the belt existed are past this step.
                        canPutOnBelt({ event: tr.belt_event, sentUp: !!tr.sent_to_packing_at, onPallet: !!tr.on_pallet }) && (
                          <PrimaryButton
                            label={t('packhouse.putOn')}
                            variant={tr.belt_event === 'FINISH' ? 'outline' : 'primary'}
                            onPress={() =>
                              belt.putOn({
                                inward_lot_id: tr.inward_lot_id as string,
                                label: [lotCode(tr), farmTitle(survey)].filter(Boolean).join(', '),
                              })
                            }
                            style={styles.tripBtn}
                          />
                        )}
                      {tr.inward_lot_id && !tr.qc_done && can('belt') && (
                        <PrimaryButton
                          variant={tr.sent_to_packing_at ? 'primary' : 'outline'}
                          label={t('review.startPackhouseQc')}
                          onPress={() =>
                            onStartStage('packhouseQc', survey, {
                              id: tr.inward_lot_id as string,
                              label: t('trace.lotTitle', { code: lotCode(tr) }),
                            })
                          }
                          style={styles.tripBtn}
                        />
                      )}
                      {!!tr.qc_done && !!tr.sent_to_packing_at && !tr.on_pallet && can('packing') && (
                        <PrimaryButton
                          label={t('review.putOnPallet')}
                          onPress={() =>
                            onStartStage('pallet', survey, {
                              id: tr.inward_lot_id as string,
                              label: t('trace.lotTitle', { code: lotCode(tr) }),
                            })
                          }
                          style={styles.tripBtn}
                        />
                      )}
                    </View>
                  );
                })}

            {!action && stopped && (
              <Text
                style={[
                  TYPE.label,
                  styles.stopped,
                  {
                    color:
                      stopped === 'review.dispatchDone' ? colors.statusPassed
                        : stopped === 'review.onPallet' || stopped === 'review.packOnPallet' ? colors.textMuted
                        : colors.statusRejected,
                  },
                ]}
              >
                {t(stopped)}
              </Text>
            )}
            {!action && stoppedReason(survey, stopped) && (
              <Text style={[TYPE.small, { color: colors.textMuted }]}>{stoppedReason(survey, stopped)}</Text>
            )}
          </ListRow>
          </ListGroup>
        );
      })}
      <ShowMoreButton more={list.more} onPress={list.showMore} />
      {belt.element}
    </Page>
  );
}

const styles = StyleSheet.create({
  afterFacts: { height: SPACING.md },
  top: { paddingHorizontal: SPACING.md, paddingTop: SPACING.sm },
  emptyBox: { paddingHorizontal: SPACING.md },
  showAll: { alignSelf: 'flex-start', marginTop: -SPACING.sm },
  card: { marginBottom: SPACING.sm },
  actionBtn: { marginTop: SPACING.md },
  trip: { marginTop: SPACING.md, paddingTop: SPACING.sm, borderTopWidth: 1 },
  tripText: { gap: 2 },
  tripBtn: { marginTop: SPACING.sm },
  reviewPanel: { marginTop: SPACING.md },
  decisionRow: { flexDirection: 'row', gap: SPACING.sm, marginBottom: SPACING.sm },
  decide: { marginTop: SPACING.md },
  decisionBtn: { flex: 1 },
  stopped: { marginTop: SPACING.sm },
  addFarmer: { marginBottom: SPACING.md },
  changeLink: { marginTop: SPACING.xs },
});
