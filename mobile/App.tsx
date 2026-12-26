import React, { useEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { ThemeProvider, useTheme } from './src/theme/ThemeContext';
import { I18nProvider, useI18n } from './src/i18n/I18nContext';
import { AppHeader } from './src/components/AppHeader';
import { syncProblem } from './src/lib/syncPull';
import { TabBar, type TabDef } from './src/components/TabBar';
import { HomeScreen } from './src/screens/home/HomeScreen';
import { MyWorkScreen } from './src/screens/home/MyWorkScreen';
import { WorkBar } from './src/components/WorkBar';
import { WorkProvider } from './src/lib/WorkContext';
import { jobsOf, mayTrace, simpleView, type Tool } from './src/lib/jobs';
import { TodoOpen, todoDuty } from './src/screens/home/todo';
import { LoginScreen } from './src/screens/login/LoginScreen';
import { PeopleScreen } from './src/screens/people/PeopleScreen';
import { LabScreen } from './src/screens/lab/LabScreen';
import { HarvestWorkScreen } from './src/screens/harvest/HarvestWorkScreen';
import { PlotsScreen } from './src/screens/plotEnd/PlotsScreen';
import { SlipCheckScreen } from './src/screens/check/SlipCheckScreen';
import { DocumentsScreen } from './src/screens/documents/DocumentsScreen';
import { VisitsScreen } from './src/screens/visits/VisitsScreen';
import { MaterialsScreen } from './src/screens/materials/MaterialsScreen';
import { AuthProvider } from './src/lib/AuthContext';
import { personAtStart, logOut, needsOwnerSetup, touchSession } from './src/lib/auth';
import { can, dutiesOf, tabsFor, type Duty, type Person, isAdmin } from './src/lib/access';
import { DraftInfo } from './src/lib/useDraft';
import { FieldSurveyScreen } from './src/screens/fieldSurvey/FieldSurveyScreen';
import { ReviewListScreen, StageTarget } from './src/screens/review/ReviewListScreen';
import { TraceScreen } from './src/screens/trace/TraceScreen';
import { PackhouseStart, PackhouseTodayScreen } from './src/screens/packhouse/PackhouseTodayScreen';
import { getSurveyForLot } from './src/lib/db';
import { PalletsScreen } from './src/screens/pallets/PalletsScreen';
import { PalletCardScreen } from './src/screens/pallets/PalletCardScreen';
import { ContainersScreen } from './src/screens/containers/ContainersScreen';
import { PipelineStageKey } from './src/screens/review/stages';
import { PreSamplingScreen } from './src/screens/preSampling/PreSamplingScreen';
import { SamplingPurchaseScreen } from './src/screens/samplingPurchase/SamplingPurchaseScreen';
import { PreHarvestScreen } from './src/screens/preHarvest/PreHarvestScreen';
import { skipPreHarvest } from './src/screens/preHarvest/skipPreHarvest';
import { ErrorDialog } from './src/components/ErrorDialog';
import { HarvestScreen } from './src/screens/harvest/HarvestScreen';
import { WeightSlipScreen } from './src/screens/weightSlip/WeightSlipScreen';
import { PackhouseQcScreen } from './src/screens/packhouseQc/PackhouseQcScreen';
import { useSyncEngine } from './src/lib/useSyncEngine';
import { EditProvider, EditRequest } from './src/lib/EditContext';
import { EditRecordScreen } from './src/screens/edit/EditRecordScreen';
import { LotRejectsSheet } from './src/components/LotRejectsSheet';
import { TruckOutSheet } from './src/components/TruckOutSheet';
import { ColdChainStage, FieldSurveyWithFarmer, ReviewFilter, TraceTarget } from './src/lib/types';
import { BRAND_CHARCOAL, SPACING, font } from './src/theme/tokens';
import { useFonts } from 'expo-font';
import { Lexend_600SemiBold, Lexend_700Bold } from '@expo-google-fonts/lexend';
import { Jost_400Regular, Jost_500Medium, Jost_600SemiBold } from '@expo-google-fonts/jost';
import { OldRecordsBanner } from './src/components/OldRecordsBanner';
import { loadPastDay, stopOldRecords } from './src/lib/useOldRecords';
import { OpenProblemScreen } from './src/screens/OpenProblemScreen';
import { installCrashCatcher } from './src/lib/crashCatcher';

type Tab = 'home' | 'survey' | 'review' | 'packhouse' | 'search';

/** Login first: owner set-up on the first start, then whoever logs in. */
installCrashCatcher();

function Gate() {
  const { colors } = useTheme();
  // undefined while checking; null when nobody is logged in.
  const [person, setPerson] = useState<Person | null | undefined>(undefined);
  const sync = useSyncEngine(person?.person_id ?? null);
  const [restart, setRestart] = useState(0);
  const [firstStart, setFirstStart] = useState(false);

  useEffect(() => {
    if (!sync.dbReady) return;
    (async () => {
      const p = await personAtStart();
      setFirstStart(await needsOwnerSetup());
      // "Entering old records" carries on after a restart, never past a log-out.
      if (p) await loadPastDay();
      else await stopOldRecords();
      setPerson(p);
    })();
  }, [sync.dbReady]);

  // Idle log-out: any touch counts as use (written at most once a minute);
  // every minute, and when the app comes back to the front, check the time.
  const lastTouch = useRef(0);
  const touched = () => {
    if (!person || Date.now() - lastTouch.current < 60_000) return;
    lastTouch.current = Date.now();
    touchSession();
  };
  useEffect(() => {
    if (!person) return;
    const check = async () => {
      const now = await personAtStart();
      if (!now) return setPerson(null);
      // An Admin changed this person's duties on another phone: they apply at once.
      const same = (['full_name', 'username', 'duties', 'is_owner', 'is_admin'] as const).every((k) => (now[k] ?? 0) === (person[k] ?? 0));
      // Something was taken away: back to the start page, so no page stays open that is not theirs any more.
      if ((isAdmin(person) && !isAdmin(now)) || dutiesOf(person).some((d) => !can(now, d))) setRestart((n) => n + 1);
      if (!same || now.person_id !== person.person_id) setPerson(now);
    };
    check();
    const timer = setInterval(check, 60_000);
    const sub = AppState.addEventListener('change', (s) => s === 'active' && check());
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [person, sync.dataVersion]);

  if (!sync.dbReady || person === undefined) {
    return (
      <SafeAreaView style={[styles.flex, { backgroundColor: colors.background }]}>
        {!sync.dbReady && sync.openProblem && <OpenProblemScreen problem={sync.openProblem} />}
      </SafeAreaView>
    );
  }
  const out = async () => {
    await logOut();
    await stopOldRecords();
    setFirstStart(false);
    setPerson(null);
  };
  if (!person) {
    return (
      <SafeAreaView edges={['top', 'left', 'right', 'bottom']} style={[styles.flex, { backgroundColor: colors.headerBackground }]}>
        <AppHeader syncEnabled={false} isOnline={sync.isOnline} isSyncing={false} pendingCount={0} onSyncPress={() => {}} />
        <View style={[styles.flex, { backgroundColor: colors.background }]}>
          <LoginScreen key={String(firstStart)} firstStart={firstStart} onIn={setPerson} />
        </View>
      </SafeAreaView>
    );
  }
  return (
    // A new key on each login starts the app fresh for that person.
    <AuthProvider person={person} logOut={out}>
      <View style={styles.flex} onTouchStart={touched}>
        <Root key={`${person.person_id}:${restart}`} sync={sync} person={person} onLogOut={out} />
      </View>
    </AuthProvider>
  );
}

function Root({ sync, person, onLogOut }: { sync: ReturnType<typeof useSyncEngine>; person: Person; onLogOut: () => void }) {
  const { colors, themeName } = useTheme();
  const { t } = useI18n();
  const myTabs = tabsFor(person);
  const [tab, setTab] = useState<Tab>('home');
  // Farms tab "Add a farmer": the survey opens with the farmer form showing.
  const [addFarmerNext, setAddFarmerNext] = useState(false);
  const [stage, setStage] = useState<PipelineStageKey | null>(null);
  const [reviewTarget, setReviewTarget] = useState<FieldSurveyWithFarmer | null>(null);
  // The harvest trip (weight slip) or lot (QC) a stage screen is for.
  const [stageTarget, setStageTarget] = useState<StageTarget | null>(null);
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>('ALL');
  // Home opens the packhouse/shipping screens in place.
  const [homeView, setHomeView] = useState<'pallets' | 'containers' | 'people' | 'documents' | 'materials' | 'slips' | 'plots' | null>(null);
  // Set when another screen asks the Trace tab to open a record.
  const [traceTarget, setTraceTarget] = useState<TraceTarget | null>(null);
  // A record being corrected; the form covers the current screen, which
  // stays mounted underneath so Back returns to exactly where you were.
  const [editing, setEditing] = useState<EditRequest | null>(null);
  const [editVersion, setEditVersion] = useState(0);
  /** A small window opened from the to-do list. */
  const [sheet, setSheet] = useState<Extract<TodoOpen, { kind: 'lotRejects' | 'truckOut' }> | null>(null);
  // A form opened from Home's to-do list goes back to Home when done.
  const [stageFromHome, setStageFromHome] = useState(false);
  // A quality check opened from the Packhouse tab goes back there when done.
  const [stageFromPackhouse, setStageFromPackhouse] = useState(false);
  // Farms opens this survey's approve panel straight away (from the to-do list).
  const [openReviewFor, setOpenReviewFor] = useState<string | null>(null);
  // Pallets opens straight on this pallet's pre-cooling / cold store form.
  const [palletStart, setPalletStart] = useState<
    { palletId: string; label: string; stage: ColdChainStage; finishId?: string } | 'new' | null
  >(null);
  // Containers opens straight on the new-container form (an unfinished one, from Home).
  const [containerStart, setContainerStart] = useState<'new' | null>(null);
  // The Packhouse tab opens straight on a form (from Home); a new key starts it fresh.
  const [packhouseStart, setPackhouseStart] = useState<PackhouseStart>(null);
  const [packhouseKey, setPackhouseKey] = useState(0);

  // Repeat farm visits, opened from Home or from a farm; Back returns to that tab.
  const [visiting, setVisiting] = useState<{ surveyId?: string } | null>(null);
  // The laboratory, opened the same way.
  const [lab, setLab] = useState<{ surveyId?: string; step?: 'result' } | null>(null);
  // Harvest and gate passes, opened the same way.
  const [harvesting, setHarvesting] = useState<{ surveyId?: string } | null>(null);

  // Everyone but Admins: only their own jobs (lib/jobs.ts), without tabs.
  const simple = simpleView(person);
  const jobs = jobsOf(person);
  const [job, setJob] = useState<Duty | null>(null);
  const openJobKey = jobs.length === 1 ? jobs[0].job : job;
  const [plotStart, setPlotStart] = useState<string | null>(null);
  const [approveOnly, setApproveOnly] = useState<string | null>(null);

  const changeTab = (key: string) => {
    setPlotStart(null);
    setApproveOnly(null);
    setVisiting(null);
    setLab(null);
    setHarvesting(null);
    setEditing(null);
    setStage(null);
    setReviewTarget(null);
    setHomeView(null);
    setTraceTarget(null);
    setStageFromHome(false);
    setStageFromPackhouse(false);
    setOpenReviewFor(null);
    setPalletStart(null);
    setContainerStart(null);
    setPackhouseStart(null);
    setPackhouseKey((k) => k + 1);
    // The tab bar always opens the full farm list; only Home's rows open it filtered.
    setReviewFilter('ALL');
    // Only tabs this person's duties use.
    setTab(myTabs.includes(key as Tab) ? (key as Tab) : 'home');
  };

  const openTrace = (target: TraceTarget) => {
    if (!mayTrace(person)) return;
    setTraceTarget(target);
    setTab('search');
  };

  const backToList = () => {
    setStage(null);
    setReviewTarget(null);
    if (stageFromHome) {
      setStageFromHome(false);
      setTab('home');
    } else if (stageFromPackhouse) {
      setStageFromPackhouse(false);
      setTab('packhouse');
    }
  };

  // The Packhouse tab's quality check opens the same form (and draft) as Farms.
  const openQcFromPackhouse = async (inwardLotId: string, label: string) => {
    const survey = await getSurveyForLot(inwardLotId);
    if (!survey) return;
    setStageFromPackhouse(true);
    setReviewTarget(survey);
    setStageTarget({ id: inwardLotId, label });
    setStage('packhouseQc');
    setTab('review');
  };

  const closeSheet = (saved: boolean) => {
    setSheet(null);
    if (saved) setEditVersion((v) => v + 1);
  };

  const openTodo = (open: TodoOpen) => {
    if (!todoDuty(open).some((d) => can(person, d))) return;
    if (open.kind === 'visits') {
      setVisiting({ surveyId: open.surveyId });
    } else if (open.kind === 'lab') {
      setLab({ surveyId: open.surveyId, step: open.step });
    } else if (open.kind === 'harvest') {
      setHarvesting({ surveyId: open.surveyId });
    } else if (open.kind === 'approve') {
      setReviewFilter('PENDING_REVIEW');
      setOpenReviewFor(open.surveyId);
      if (simple) setApproveOnly(open.surveyId);
      setTab('review');
    } else if (open.kind === 'stage') {
      setStageFromHome(true);
      setReviewTarget(open.survey);
      setStageTarget(open.target ?? null);
      setStage(open.stage);
      setTab('review');
    } else if (open.kind === 'cold') {
      setPalletStart({ palletId: open.palletId, label: open.label, stage: open.stage, finishId: open.finishId });
      setHomeView('pallets');
    } else if (open.kind === 'survey') {
      changeTab('survey');
    } else if (open.kind === 'newPallet') {
      setPalletStart('new');
      setHomeView('pallets');
    } else if (open.kind === 'packhouse') {
      changeTab('packhouse');
    } else if (open.kind === 'newOrder') {
      changeTab('packhouse');
      setPackhouseStart({ view: 'newOrder' });
    } else if (open.kind === 'dayRejects') {
      changeTab('packhouse');
      setPackhouseStart({ view: 'newRejects', date: open.date });
    } else if (open.kind === 'lotRejects') {
      setSheet({ kind: 'lotRejects', lotId: open.lotId });
    } else if (open.kind === 'truckOut') {
      setSheet(open);
    } else if (open.kind === 'newContainer') {
      setContainerStart('new');
      setHomeView('containers');
    } else {
      setHomeView('containers');
    }
  };

  // What a job can open besides the work that is waiting.
  const openTool = (tool: Tool) => {
    switch (tool) {
      case 'newSurvey':
        return changeTab('survey');
      case 'addFarmer':
        changeTab('survey');
        return setAddFarmerNext(true);
      case 'visits':
        return setVisiting({});
      case 'lab':
        return setLab({});
      case 'harvest':
        return setHarvesting({});
      case 'slips':
      case 'plots':
      case 'pallets':
      case 'materials':
      case 'containers':
        return setHomeView(tool);
      case 'belts':
      case 'orders':
        return changeTab('packhouse');
      case 'reports':
        changeTab('packhouse');
        return setPackhouseStart({ view: 'reports' });
      case 'newPallet':
        return openTodo({ kind: 'newPallet' });
      case 'newContainer':
        return openTodo({ kind: 'newContainer' });
      case 'trace':
        return changeTab('search');
    }
  };
  const openJob = (next: Duty) => {
    changeTab('home');
    setJob(next);
  };
  // At the top of a worker's own list or boxes there is nothing to go back to.
  const atList = tab === 'home' && !homeView && !visiting && !lab && !harvesting;

  const goToReview = (filter: ReviewFilter) => {
    setReviewFilter(filter);
    setStage(null);
    setReviewTarget(null);
    setTab('review');
  };

  // Each farm/packhouse form keeps unsaved typing under the same key as its
  // to-do line on Home, so an unfinished form takes that line's place.
  const stageDraft = (s: PipelineStageKey, survey: FieldSurveyWithFarmer, target: StageTarget | null): DraftInfo => {
    const farmer = survey.farmer_full_name;
    const withFarmer = (label?: string) => (!label ? farmer : label.includes(farmer) ? label : `${label}, ${farmer}`);
    const open = { kind: 'stage' as const, stage: s, surveyId: survey.survey_id, target: target ?? undefined };
    if (s === 'unloading') return { key: `slip:${target?.id}`, titleKey: 'todo.weightSlip', detail: withFarmer(target?.label), open };
    if (s === 'packhouseQc') return { key: `qc:${target?.id}`, titleKey: 'todo.qc', detail: withFarmer(target?.label), open };
    return { key: `${s}:${survey.survey_id}`, titleKey: `todo.${s}`, detail: farmer, open };
  };

  const onStartStage = (s: PipelineStageKey, survey: FieldSurveyWithFarmer, target?: StageTarget) => {
    setReviewTarget(survey);
    setStageTarget(target ?? null);
    setStage(s);
  };

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={[styles.flex, { backgroundColor: colors.headerBackground }]}>
      <StatusBar style={themeName === 'white' ? 'dark' : 'light'} />
      <AppHeader personName={person.full_name} onLogOut={onLogOut} syncEnabled={sync.syncEnabled} isOnline={sync.isOnline} isSyncing={sync.isSyncing} pendingCount={sync.pendingCount} onSyncPress={sync.syncNow} />
      {sync.lastError && (
        <View style={[styles.errorBanner, { backgroundColor: colors.statusRejected }]}>
          <Text style={[styles.errorBannerText, font('strong')]} numberOfLines={2}>
            {syncProblem(sync.lastError) ? t(`connectivity.problem.${syncProblem(sync.lastError)}`) : t('connectivity.syncError', { message: sync.lastError })}
          </Text>
        </View>
      )}

      <OldRecordsBanner />
      <WorkProvider value={{ simple, job: openJobKey, openJob }}>
      {simple && !editing && !(atList && (jobs.length < 2 || !job)) && (
        <WorkBar
          label={atList || !openJobKey ? t('work.title') : t(`duty.${openJobKey}`)}
          onPress={() => (atList ? setJob(null) : changeTab('home'))}
        />
      )}
      <EditProvider value={{ openEdit: (r) => (isAdmin(person) || (r.kind === 'shipping' && can(person, 'containers'))) && setEditing(r), version: editVersion + sync.dataVersion, canEdit: isAdmin(person), changed: () => setEditVersion((v) => v + 1) }}>
      <View style={[styles.flex, { backgroundColor: colors.background }]}>
        {visiting && <VisitsScreen sync={sync} startAt={visiting.surveyId} onBack={() => setVisiting(null)} />}
        {lab && <LabScreen sync={sync} startAt={lab.surveyId} startStep={lab.step} onBack={() => setLab(null)} />}
        {harvesting && <HarvestWorkScreen sync={sync} startAt={harvesting.surveyId} onBack={() => setHarvesting(null)} />}
        {atList && simple && (
          <MyWorkScreen
            job={job}
            onJob={setJob}
            onTodo={openTodo}
            onTool={openTool}
            onPlot={(id) => {
              setPlotStart(id);
              setHomeView('plots');
            }}
          />
        )}
        {atList && !simple && (
          <HomeScreen onNewSurvey={() => changeTab('survey')} onViewFilter={goToReview} onOpen={setHomeView} onTodo={openTodo} syncedToServer={sync.syncEnabled && sync.pendingCount === 0} />
        )}
        {tab === 'home' && homeView === 'pallets' && (
          <PalletsScreen
            sync={sync}
            startAt={palletStart}
            onLoad={() => {
              setPalletStart(null);
              setHomeView('containers');
            }}
            onBack={() => {
              setHomeView(null);
              setPalletStart(null);
            }}
            onTrace={openTrace}
          />
        )}
        {tab === 'home' && homeView === 'people' && isAdmin(person) ? <PeopleScreen onBack={() => setHomeView(null)} /> : null}
        {tab === 'home' && homeView === 'documents' && isAdmin(person) ? <DocumentsScreen onBack={() => setHomeView(null)} /> : null}
        {tab === 'home' && homeView === 'slips' ? <SlipCheckScreen onBack={() => setHomeView(null)} /> : null}
        {tab === 'home' && homeView === 'plots' ? <PlotsScreen sync={sync} startAt={plotStart} onBack={() => { setHomeView(null); setPlotStart(null); }} /> : null}
        {tab === 'home' && homeView === 'materials' ? <MaterialsScreen onBack={() => setHomeView(null)} /> : null}
        {tab === 'home' && homeView === 'containers' && (
          <ContainersScreen
            sync={sync}
            startAt={containerStart}
            onBack={() => {
              setHomeView(null);
              setContainerStart(null);
            }}
            onTrace={openTrace}
          />
        )}
        {tab === 'survey' && (
          <FieldSurveyScreen
            sync={sync}
            onOpenFarms={() => changeTab(simple ? 'home' : 'review')}
            startAddingFarmer={addFarmerNext}
            onAddingFarmerShown={() => setAddFarmerNext(false)}
          />
        )}
        {tab === 'packhouse' && (
          <PackhouseTodayScreen
            key={`${packhouseKey}:${packhouseStart?.view ?? ''}`}
            sync={sync}
            start={packhouseStart}
            // A form opened from Home is done: coming back later must not open it again.
            onStartUsed={() => (simple && packhouseStart ? changeTab('home') : setPackhouseStart(null))}
            onOpenQc={openQcFromPackhouse}
            onTrace={openTrace}
          />
        )}
        {tab === 'search' && <TraceScreen initialTarget={traceTarget} />}

        {tab === 'review' && !stage && !visiting && !lab && !harvesting && (
          <ReviewListScreen
            sync={sync}
            filter={reviewFilter}
            onFilterChange={setReviewFilter}
            onNewSurvey={() => changeTab('survey')}
            onAddFarmer={() => {
              setAddFarmerNext(true);
              changeTab('survey');
            }}
            onStartStage={onStartStage}
            onVisits={(surveyId) => setVisiting({ surveyId })}
            onLab={(surveyId) => setLab({ surveyId })}
            onHarvest={(surveyId) => setHarvesting({ surveyId })}
            openReviewFor={openReviewFor}
            only={approveOnly}
            onReviewed={() => simple && changeTab('home')}
            onReviewOpened={() => setOpenReviewFor(null)}
          />
        )}
        {tab === 'review' && stage && reviewTarget && (
          <>
            {stage === 'preSampling' && <PreSamplingScreen survey={reviewTarget} sync={sync} onDone={backToList} draftInfo={stageDraft(stage, reviewTarget, null)} />}
            {stage === 'purchase' && <SamplingPurchaseScreen survey={reviewTarget} sync={sync} onDone={backToList} draftInfo={stageDraft(stage, reviewTarget, null)} />}
            {stage === 'preHarvest' && (
              <PreHarvestScreen
                survey={reviewTarget}
                sync={sync}
                onDone={backToList}
                draftInfo={stageDraft(stage, reviewTarget, null)}
                onSkip={async () => {
                  const next = await skipPreHarvest(reviewTarget, sync);
                  if (next) onStartStage('harvest', next);
                }}
              />
            )}
            {stage === 'harvest' && <HarvestScreen survey={reviewTarget} sync={sync} onDone={backToList} draftInfo={stageDraft(stage, reviewTarget, null)} />}
            {stage === 'unloading' && stageTarget && (
              <WeightSlipScreen
                survey={reviewTarget}
                harvestId={stageTarget.id}
                tripLabel={stageTarget.label}
                sync={sync}
                onDone={backToList}
                draftInfo={stageDraft(stage, reviewTarget, stageTarget)}
              />
            )}
            {stage === 'pallet' && stageTarget && (
              <PalletCardScreen sync={sync} initialLotId={stageTarget.id} onDone={backToList} />
            )}
            {stage === 'packhouseQc' && stageTarget && (
              <PackhouseQcScreen
                inwardLotId={stageTarget.id}
                lotLabel={stageTarget.label}
                sync={sync}
                onDone={backToList}
                draftInfo={stageDraft(stage, reviewTarget, stageTarget)}
              />
            )}
          </>
        )}
        {sheet?.kind === 'lotRejects' && <LotRejectsSheet lotId={sheet.lotId} sync={sync} onDone={closeSheet} />}
        {sheet?.kind === 'truckOut' && <TruckOutSheet {...sheet} sync={sync} onDone={closeSheet} />}
        {editing && (
          <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.background }]}>
            <EditRecordScreen
              key={`${editing.kind}:${editing.id}`}
              kind={editing.kind}
              id={editing.id}
              label={editing.label}
              sync={sync}
              onDone={(saved) => {
                setEditing(null);
                if (saved) setEditVersion((v) => v + 1);
              }}
            />
          </View>
        )}
      </View>
      </EditProvider>
      </WorkProvider>

      {!simple && <TabBar
        tabs={([
          { key: 'home', label: t('tab.home'), icon: 'home-outline', activeIcon: 'home' },
          { key: 'survey', label: t('tab.newSurvey'), icon: 'clipboard-plus-outline', activeIcon: 'clipboard-plus' },
          { key: 'review', label: t('tab.review'), icon: 'clipboard-list-outline', activeIcon: 'clipboard-list' },
          { key: 'packhouse', label: t('tab.packhouse'), icon: 'factory', activeIcon: 'factory' },
          { key: 'search', label: t('tab.trace'), icon: 'magnify', activeIcon: 'magnify' },
        ] as TabDef[]).filter((tb) => myTabs.includes(tb.key as Tab))}
        active={tab}
        onChange={changeTab}
      />}
      {simple && <SafeAreaView edges={['bottom']} style={{ backgroundColor: colors.surface }} />}
    </SafeAreaView>
  );
}

export default function App() {
  // The website's fonts. Until they load (a moment, from the app bundle) show
  // an empty charcoal screen rather than flashing the system font.
  const [fontsLoaded, fontError] = useFonts({
    Lexend_600SemiBold,
    Lexend_700Bold,
    Jost_400Regular,
    Jost_500Medium,
    Jost_600SemiBold,
  });
  if (!fontsLoaded && !fontError) {
    return <View style={[styles.flex, { backgroundColor: BRAND_CHARCOAL }]} />;
  }

  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <I18nProvider>
          <Gate />
          <ErrorDialog />
        </I18nProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  errorBanner: { paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm },
  errorBannerText: { color: '#FFFFFF', fontSize: 13 },
});
