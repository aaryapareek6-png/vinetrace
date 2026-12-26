// Shipping: containers. A container is entered once (number, destination,
// loggers, seal, phyto, invoice...), then pallets are loaded into it one tap
// at a time — instead of retyping the whole container for every pallet.
// The pallet's position number (from its card) becomes its position in the
// container unless that slot is already taken.

import React, { useCallback, useEffect, useState } from 'react';
import { RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { useI18n } from '../../i18n/I18nContext';
import { Page } from '../../components/Page';
import { PageTitle } from '../../components/PageTitle';
import { ListGroup, ListRow, ListSectionHeading } from '../../components/ListRow';
import { OptionSheet, SelectField } from '../../components/SelectField';
import { TextInputField } from '../../components/TextInputField';
import { DateField } from '../../components/DateField';
import { PrimaryButton } from '../../components/PrimaryButton';
import { FieldError } from '../../components/FieldLabel';
import { ActionBar, actionBarButton } from '../../components/ActionBar';
import { SPACING, TABULAR, TYPE } from '../../theme/tokens';
import {
  addPalletToContainer,
  getContainerPallets,
  getContainers,
  getUnloadedPallets,
  insertContainerDispatch,
  removePalletFromContainer,
  containerNumberUsed,
  getContainer,
  getPalletLotChecks,
  getPackingOrders,
  linkOrderToContainer,
  approveContainer,
  ContainerApprovedError,
  ContainerAlreadyApprovedError,
  setMiniPallet,
  undoApproval,
  getShippedContainers,
} from '../../lib/db';
import { shareFile, XLSX_UTI } from '../../lib/share';
import { XLSX_MIME } from '../../lib/xlsx';
import { shippedWorkbook } from '../../lib/reports';
import { approvalWarnings, capacityOf, choosePosition, DEFAULT_CAPACITY, isApproved, positionCells } from '../../lib/loading';
import { PositionMap } from './PositionMap';
import { FormSheet } from '../../components/FormSheet';
import { DateTimeField } from '../../components/DateTimeField';
import { boxText, orderGroups, orderName } from '../../lib/packing';
import { formatAmount, isEuDestination, unusualTemp } from '../../lib/checks';
import { okForEurope } from '../../components/ResidueWarning';
import { useSaveCheck } from '../../components/SaveCheck';
import { newSurveyId } from '../../lib/id';
import { formatDisplayDate, formatStoredDate, formatTimestamp, formatTimestampDate } from '../../lib/format';
import { errorMessage } from '../../lib/errors';
import { ContainerRow, PackingOrderRow, PalletRow, TraceTarget } from '../../lib/types';
import { FormScope, useDraft } from '../../lib/useDraft';
import { parseNumeric } from '../../lib/validation';
import { storableTemp } from '../../lib/precool';
import { SyncEngineState } from '../../lib/useSyncEngine';
import { TraceView } from '../trace/TraceView';
import { currentSeason, SeasonField } from '../../components/SeasonField';
import { ShowMoreButton, useShowMore } from '../../components/ShowMore';
import { useEditing } from '../../lib/EditContext';
import { useAuth } from '../../lib/AuthContext';
import { mayTrace } from '../../lib/jobs';
import { workNow } from '../../lib/clock';
import { comesBefore } from '../../lib/order';

interface Props {
  sync: SyncEngineState;
  onBack: () => void;
  onTrace: (target: TraceTarget) => void;
  /** 'new': open straight on the new-container form (an unfinished one, from Home). */
  startAt?: 'new' | null;
}

type View_ = { name: 'list' } | { name: 'new' } | { name: 'detail'; dispatchId: string };

// ISO 6346: owner code (3 letters) + category letter + 6 digits + check digit.
const CONTAINER_NO = /^[A-Z]{4}\d{7}$/;


function toDateString(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function ContainersScreen({ sync, onBack, onTrace, startAt }: Props) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const [view, setView] = useState<View_>(startAt === 'new' ? { name: 'new' } : { name: 'list' });
  const [containers, setContainers] = useState<ContainerRow[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const [listError, setListError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [season, setSeason] = useState<number | null>(currentSeason());
  const load = useCallback(async () => setContainers(await getContainers(season)), [season]);
  const loadingNow = containers.filter((c) => !isApproved({ approved_at: c.approved_at ?? null }));
  const shipped = containers
    .filter((c) => isApproved({ approved_at: c.approved_at ?? null }))
    .sort((a, b) => (b.approved_at ?? '').localeCompare(a.approved_at ?? ''));
  const shippedList = useShowMore(shipped, season);

  /** One row per approved container, all of them (English, like the packing list). */
  const exportShipped = async () => {
    if (exporting) return;
    setExporting(true);
    setListError(null);
    try {
      const rows = (await getShippedContainers()).map((c) => ({
        container: c.container_number,
        country: c.destination_market ?? '',
        buyer: c.buyers ?? '',
        loadingDate: c.loading_date ?? '',
        approvedBy: c.approved_by ?? '',
        approvedAt: c.approved_at ?? '',
        pallets: c.pallet_count,
        boxes: c.box_count,
        farmers: c.farmers ?? '',
        lots: c.lots ?? '',
        seal: c.rfid_seal_number ?? '',
        phyto: c.phytosanitary_cert_number ?? '',
        invoice: c.invoice_number ?? '',
      }));
      const made = `Made ${formatTimestamp(new Date().toISOString())}`;
      await shareFile(`Shipped containers ${formatDisplayDate(new Date())}.xlsx`, shippedWorkbook(rows, made), XLSX_MIME, XLSX_UTI);
    } catch (e) {
      setListError(errorMessage(e));
    } finally {
      setExporting(false);
    }
  };
  const { version } = useEditing();
  useEffect(() => {
    if (view.name === 'list') load();
  }, [view, load, version]);

  if (view.name === 'new') {
    return (
      <NewContainer
        sync={sync}
        onCancel={() => (startAt ? onBack() : setView({ name: 'list' }))}
        onSaved={(id) => setView({ name: 'detail', dispatchId: id })}
      />
    );
  }

  if (view.name === 'detail') {
    return (
      <ContainerDetail
        dispatchId={view.dispatchId}
        sync={sync}
        onBack={() => setView({ name: 'list' })}
        onTrace={(target) =>
          target.kind === 'container' ? setView({ name: 'detail', dispatchId: target.id }) : onTrace(target)
        }
      />
    );
  }

  return (
    <>
      <Page
        flush
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true);
              await load();
              setRefreshing(false);
            }}
            tintColor={colors.primary}
          />
        }
      >
        <View style={styles.top}>
          <PageTitle title={t('container.listTitle')} />
          <PrimaryButton label={t('container.new')} onPress={() => setView({ name: 'new' })} />
        </View>
        <SeasonField value={season} onChange={setSeason} />
        {containers.length === 0 && (
          <Text style={[TYPE.body, styles.empty, { color: colors.textMuted }]}>{t('container.none')}</Text>
        )}
        {listError ? (
          <View style={styles.errorWrap}>
            <FieldError error={listError} />
          </View>
        ) : null}
        {loadingNow.length > 0 && shipped.length > 0 && <ListSectionHeading title={t('container.loadingNow')} />}
        {loadingNow.length > 0 && (<ListGroup>{loadingNow.map((c, i) => (
          <ListRow
            key={c.dispatch_id}
            first={i === 0}
            title={c.container_number}
            subtitle={[c.destination_market, formatStoredDate(c.loading_date)].filter(Boolean).join('\n')}
            right={
              <View style={styles.right}>
                <Text style={[TYPE.bodyStrong, TABULAR, { color: colors.text }]}>
                  {t('container.capacity', { count: c.pallet_count, max: capacityOf(c) })}
                </Text>
                <Text style={[TYPE.small, TABULAR, { color: colors.textMuted }]}>
                  {t('trace.boxes', { count: c.box_count })}
                </Text>
              </View>
            }
            onPress={() => setView({ name: 'detail', dispatchId: c.dispatch_id })}
          />
        ))}</ListGroup>)}
        {shipped.length > 0 && (
          <>
            <ListSectionHeading title={t('container.shipped')} />
            <View style={styles.sheetWrap}>
              <PrimaryButton label={t('container.shippedSheet')} onPress={exportShipped} loading={exporting} variant="outline" />
            </View>
            <ListGroup>
              {shippedList.shown.map((c, i) => (
                <ListRow
                  key={c.dispatch_id}
                  first={i === 0}
                  title={c.container_number}
                  subtitle={[c.destination_market, t('container.shippedLine', { date: formatTimestampDate(c.approved_at) })]
                    .filter(Boolean)
                    .join('\n')}
                  right={
                    <View style={styles.right}>
                      <Text style={[TYPE.bodyStrong, TABULAR, { color: colors.text }]}>
                        {t('container.palletCount', { count: c.pallet_count })}
                      </Text>
                      <Text style={[TYPE.small, TABULAR, { color: colors.textMuted }]}>
                        {t('trace.boxes', { count: c.box_count })}
                      </Text>
                    </View>
                  }
                  onPress={() => setView({ name: 'detail', dispatchId: c.dispatch_id })}
                />
              ))}
            </ListGroup>
            <ShowMoreButton more={shippedList.more} onPress={shippedList.showMore} />
          </>
        )}
      </Page>
      <ActionBar>
        <PrimaryButton label={t('nav.back')} onPress={onBack} variant="outline" style={actionBarButton} />
      </ActionBar>
    </>
  );
}

function ContainerDetail({
  dispatchId,
  sync,
  onBack,
  onTrace,
}: {
  dispatchId: string;
  sync: SyncEngineState;
  onBack: () => void;
  onTrace: (target: TraceTarget) => void;
}) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const [reloadKey, setReloadKey] = useState(0);
  const [picking, setPicking] = useState(false);
  const { version: editVersion } = useEditing();
  const [available, setAvailable] = useState<PalletRow[]>([]);
  const [unloading, setUnloading] = useState(false);
  const [loaded, setLoaded] = useState<PalletRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [container, setContainer] = useState<ContainerRow | null>(null);
  // Mini pallet: choosing the pallet, then its note.
  const [choosingMini, setChoosingMini] = useState(false);
  const [miniFor, setMiniFor] = useState<PalletRow | null>(null);
  const [miniNote, setMiniNote] = useState('');
  // Approval sheet.
  const [approving, setApproving] = useState(false);
  const [approver, setApprover] = useState('');
  const [approverError, setApproverError] = useState<string | undefined>();
  const [approvedAt, setApprovedAt] = useState<Date>(() => workNow());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getContainerPallets(dispatchId).then(setLoaded);
    getContainer(dispatchId).then(setContainer);
    // editVersion: a correction (positions, seal...) shows at once.
  }, [dispatchId, reloadKey, editVersion]);

  const approved = !!container && isApproved({ approved_at: container.approved_at ?? null });
  // Positions in this container: 21 unless it was set otherwise.
  const CONTAINER_CAPACITY = capacityOf(container ?? {});
  // The empty position tapped, when loading from the position map.
  const [spot, setSpot] = useState<number | null>(null);
  const name = (p: PalletRow) =>
    t('pallet.name', { number: p.pallet_number ?? '—', date: formatTimestampDate(p.packed_timestamp) });

  /** After any change here: reload, count what waits to sync, send it if online. */
  const changed = async () => {
    await sync.refreshPendingCount();
    setReloadKey((k) => k + 1);
    if (sync.isOnline) sync.syncNow();
  };

  const saveMini = async (mini: boolean) => {
    if (!miniFor || busy) return;
    setBusy(true);
    setError(null);
    try {
      await setMiniPallet(dispatchId, miniFor.pallet_id, mini, miniNote);
      setMiniFor(null);
      await changed();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const { person } = useAuth();
  const approveCheck = useSaveCheck();
  const approvingNow = React.useRef(false);
  const tryApprove = async () => {
    if (busy) return;
    if (!approver.trim()) {
      setApproverError(t('edit.required'));
      return;
    }
    const notCold = loaded.filter((p) => !p.has_cold_storage).length;
    const warn = approvalWarnings(
      { rfid_seal_number: container?.rfid_seal_number ?? null, pallet_count: loaded.length },
      CONTAINER_CAPACITY,
      notCold
    ).map((k) =>
      k === 'noSeal'
        ? t('check.noSeal')
        : k === 'noPallets'
          ? t('check.noPallets')
          : k === 'overCapacity'
            ? t('check.overCapacity', { n: loaded.length, max: CONTAINER_CAPACITY })
            : t('check.notColdStoredCount', { n: notCold })
    );
    // Europe rules once more over everything inside, before it is locked.
    if (isEuDestination(container?.destination_market)) {
      for (const p of loaded) {
        for (const lot of await getPalletLotChecks(p.pallet_id)) {
          if (lot.pcra_status === 'FAILED') warn.push(t('check.lotFailed', { lot: lot.code }));
          else if (!okForEurope(lot.pcra_status)) warn.push(t('check.lotNotForEuContainer', { lot: lot.code }));
          if (!lot.ggn) warn.push(t('check.lotNoGgn', { lot: lot.code }));
        }
      }
    }
    // The form stays open behind the warnings, so "Go back and check" returns to it.
    await approveCheck.run(
      async () => Array.from(new Set(warn)),
      async () => {
        if (approvingNow.current) return; // a double tap: one approval only
        approvingNow.current = true;
        setApproving(false);
        setBusy(true);
        setError(null);
        try {
          await approveContainer(dispatchId, approver.trim(), approvedAt.toISOString());
          await changed();
        } catch (e) {
          setError(e instanceof ContainerAlreadyApprovedError ? t('container.alreadyApproved') : errorMessage(e));
          await changed(); // a stale page: show the approval that is there
        } finally {
          approvingNow.current = false;
          setBusy(false);
        }
      }
    );
  };

  const undoCheck = useSaveCheck();
  const undoing = React.useRef(false);
  const tryUndo = () =>
    undoCheck.run(
      async () => [t('container.undoAsk')],
      async () => {
        if (undoing.current) return; // a double tap on "save anyway"
        undoing.current = true;
        setError(null);
        try {
          await undoApproval(dispatchId);
          await changed();
        } catch (e) {
          setError(errorMessage(e));
        } finally {
          undoing.current = false;
        }
      }
    );

  const takeOut = async (palletId: string) => {
    setUnloading(false);
    setError(null);
    try {
      await removePalletFromContainer(dispatchId, palletId);
      await sync.refreshPendingCount();
      setReloadKey((k) => k + 1);
      if (sync.isOnline) sync.syncNow();
    } catch (e) {
      setError(e instanceof ContainerApprovedError ? t('container.approvedError') : errorMessage(e));
    }
  };

  const openPicker = async (at: number | null = null) => {
    setError(null);
    setSpot(at);
    setAvailable(await getUnloadedPallets());
    setPicking(true);
  };

  const loadCheck = useSaveCheck();

  // Possible but usually a mistake: asked about before the pallet goes in.
  const loadWarnings = async (pallet: PalletRow): Promise<string[]> => {
    const w: string[] = [];
    const name = t('pallet.name', { number: pallet.pallet_number ?? '—', date: formatTimestampDate(pallet.packed_timestamp) });
    if (!pallet.has_cold_storage) w.push(t('check.notColdStored', { pallet: name }));
    const container = await getContainer(dispatchId);
    if (comesBefore(container?.loading_date, pallet.packed_timestamp))
      w.push(t('check.orderLoading', { pallet: name, date: formatStoredDate(container?.loading_date) }));
    const toEurope = isEuDestination(container?.destination_market);
    for (const lot of await getPalletLotChecks(pallet.pallet_id)) {
      if (lot.pcra_status === 'FAILED') w.push(t('check.lotFailed', { lot: lot.code }));
      else if (toEurope && !okForEurope(lot.pcra_status)) w.push(t('check.lotNotForEuContainer', { lot: lot.code }));
      if (toEurope && !lot.ggn) w.push(t('check.lotNoGgn', { lot: lot.code }));
    }
    return w;
  };

  const load = async (palletId: string) => {
    setPicking(false);
    const pallet = available.find((p) => p.pallet_id === palletId);
    if (!pallet) return;
    setError(null);
    await loadCheck.run(() => loadWarnings(pallet), () => loadNow(pallet));
  };

  const loadNow = async (pallet: PalletRow) => {
    const palletId = pallet.pallet_id;
    try {
      const loaded = await getContainerPallets(dispatchId);
      const position = choosePosition(loaded, pallet.pallet_number ?? null, spot);
      setSpot(null);
      await addPalletToContainer({
        dispatch_id: dispatchId,
        pallet_id: palletId,
        pallet_position: position,
        sync_status: 'PENDING_SYNC',
        created_at: new Date().toISOString(),
      });
      await sync.refreshPendingCount();
      setReloadKey((k) => k + 1);
      if (sync.isOnline) sync.syncNow();
    } catch (e) {
      setError(e instanceof ContainerApprovedError ? t('container.approvedError') : errorMessage(e));
    }
  };

  return (
    <>
      <Page flush>
        <View style={[styles.capacity, { borderBottomColor: colors.border }]}>
          <Text style={[TYPE.heading, TABULAR, { color: colors.text }]}>
            {t('container.capacityLoaded', { count: loaded.length, max: CONTAINER_CAPACITY })}
          </Text>
          <Text
            style={[
              TYPE.small,
              { color: loaded.length > CONTAINER_CAPACITY ? colors.statusRejected : colors.textMuted },
            ]}
          >
            {approved
              ? t('container.closed')
              : loaded.length > CONTAINER_CAPACITY
              ? t('container.overCapacity', { max: CONTAINER_CAPACITY })
              : loaded.length === CONTAINER_CAPACITY
                ? t('container.full')
                : t('container.spaceLeft', { n: CONTAINER_CAPACITY - loaded.length })}
          </Text>
        </View>
        {approved && container && (
          <View style={[styles.capacity, { borderBottomColor: colors.border }]}>
            <Text style={[TYPE.bodyStrong, { color: colors.statusPassed }]}>
              {t('container.approvedLine', { name: container.approved_by ?? '—', time: formatTimestamp(container.approved_at) })}
            </Text>
          </View>
        )}
        <PositionMap
          cells={positionCells(CONTAINER_CAPACITY, loaded)}
          approved={approved}
          onPallet={mayTrace(person) ? (p) => onTrace({ kind: 'pallet', id: p.pallet_id }) : undefined}
          onEmpty={(n) => openPicker(n).catch((e) => setError(errorMessage(e)))}
        />
        <TraceView target={{ kind: 'container', id: dispatchId }} onOpen={onTrace} reloadKey={reloadKey} />
        {loaded.length > 0 && (
          <View style={styles.takeOutWrap}>
            {/* No pallet in or out once approved (the database refuses it too). */}
            {!approved && <PrimaryButton label={t('container.takeOut')} onPress={() => setUnloading(true)} variant="outline" />}
            <PrimaryButton
              label={t('container.miniPallet')}
              onPress={() => setChoosingMini(true)}
              variant="outline"
              style={styles.gapTop}
            />
            {approved ? (
              <PrimaryButton label={t('container.undoApproval')} onPress={tryUndo} variant="outline" style={styles.gapTop} />
            ) : (
              <PrimaryButton
                label={t('container.approve')}
                onPress={() => {
                  setApproverError(undefined);
                  // Approved in the name of whoever is logged in.
                  setApprover(person?.full_name ?? '');
                  setApprovedAt(workNow());
                  setApproving(true);
                }}
                variant="outline"
                style={styles.gapTop}
              />
            )}
          </View>
        )}
        {error ? (
          <View style={styles.errorWrap}>
            <FieldError error={error} />
          </View>
        ) : null}
      </Page>
      <ActionBar>
        <PrimaryButton label={t('nav.back')} onPress={onBack} variant="outline" style={actionBarButton} />
        {!approved && <PrimaryButton label={t('container.loadPallet')} onPress={() => openPicker(null)} style={actionBarButton} />}
      </ActionBar>
      <OptionSheet
        visible={choosingMini}
        title={t('container.chooseMini')}
        options={loaded.map((p) => ({ key: p.pallet_id, label: name(p) }))}
        value={loaded.find((p) => p.is_mini_pallet)?.pallet_id ?? ''}
        onChange={(id) => {
          setChoosingMini(false);
          const p = loaded.find((x) => x.pallet_id === id) ?? null;
          setMiniNote(p?.device_note ?? '');
          setMiniFor(p);
        }}
        onClose={() => setChoosingMini(false)}
      />
      <FormSheet
        visible={!!miniFor}
        title={t('container.miniPallet')}
        description={miniFor ? name(miniFor) : undefined}
        saveLabel={t('container.markMini')}
        onSave={() => saveMini(true)}
        onCancel={() => setMiniFor(null)}
        saving={busy}
        extra={miniFor?.is_mini_pallet ? { label: t('container.unmarkMini'), onPress: () => saveMini(false) } : undefined}
      >
        <TextInputField label={t('container.miniNote')} value={miniNote} onChangeText={setMiniNote} maxLength={128} />
      </FormSheet>
      <FormSheet
        visible={approving}
        title={t('container.approve')}
        description={t('container.approveHint')}
        saveLabel={t('container.approveSave')}
        onSave={tryApprove}
        onCancel={() => setApproving(false)}
        saving={busy}
      >
        <Text style={[TYPE.body, { color: colors.text, marginBottom: SPACING.md }]}>
          {t('container.approvedBy')}: {approver}
        </Text>
        <DateTimeField label={t('container.approvedAt')} value={approvedAt} onChange={setApprovedAt} />
      </FormSheet>
      {approveCheck.element}
      {undoCheck.element}
      <OptionSheet
        visible={picking}
        title={
          !available.length
            ? t('container.noPalletsToLoad')
            : spot
              ? t('container.choosePalletFor', { n: spot })
              : loaded.length >= CONTAINER_CAPACITY
                ? t('container.choosePalletFull', { count: loaded.length, max: CONTAINER_CAPACITY })
                : t('container.choosePallet')
        }
        options={available.map((p) => ({
          key: p.pallet_id,
          label: t('container.palletOption', {
            name: t('pallet.name', { number: p.pallet_number ?? '—', date: formatTimestampDate(p.packed_timestamp) }),
            boxes: p.line_boxes,
            lots: p.lot_codes ?? '—',
          }),
        }))}
        value=""
        onChange={(id) => {
          load(id).catch((e) => setError(errorMessage(e)));
        }}
        onClose={() => {
          setPicking(false);
          setSpot(null);
        }}
      />
      <OptionSheet
        visible={unloading}
        title={t('container.chooseTakeOut')}
        options={loaded.map((p) => ({
          key: p.pallet_id,
          label: t('container.takeOutOption', {
            position: String(p.pallet_position ?? '').padStart(2, '0'),
            name: t('pallet.name', { number: p.pallet_number ?? '—', date: formatTimestampDate(p.packed_timestamp) }),
          }),
        }))}
        value=""
        onChange={takeOut}
        onClose={() => setUnloading(false)}
      />
      {loadCheck.element}
    </>
  );
}

function NewContainer({
  sync,
  onCancel,
  onSaved,
}: {
  sync: SyncEngineState;
  onCancel: () => void;
  onSaved: (dispatchId: string) => void;
}) {
  const { t } = useI18n();
  const [loadingDate, setLoadingDate] = useState(() => workNow());
  const [loadingNumber, setLoadingNumber] = useState('');
  const [destination, setDestination] = useState('');
  const [containerNumber, setContainerNumber] = useState('');
  const [boxType, setBoxType] = useState('');
  const [reeferTemp, setReeferTemp] = useState('0.0');
  const [freshAir, setFreshAir] = useState('15');
  const [logger1, setLogger1] = useState('');
  const [logger2, setLogger2] = useState('');
  const [rfidSeal, setRfidSeal] = useState('');
  const [phytoCert, setPhytoCert] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [billOfLading, setBillOfLading] = useState('');
  const [vesselVoyage, setVesselVoyage] = useState('');
  const [capacity, setCapacity] = useState(String(DEFAULT_CAPACITY));
  const [supervisor, setSupervisor] = useState('');
  const [orderId, setOrderId] = useState('');
  const [orders, setOrders] = useState<PackingOrderRow[]>([]);
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    getPackingOrders(true).then(setOrders);
  }, []);
  const styleLabel = (s: string) => t(`order.style.${s}`).toLowerCase();
  const order = orders.find((o) => o.packing_order_id === orderId);
  // An order with several boxes is one line here: the container takes them all.
  const groups = orderGroups(orders);
  const boxesOf = (o: PackingOrderRow) =>
    [...new Set((groups.find((g) => g.includes(o)) ?? [o]).map((x) => boxText(x, styleLabel)))].filter(Boolean).join(', ');

  // Starting from an order fills what the order already says; all of it stays editable.
  const pickOrder = (key: string) => {
    setOrderId(key);
    const o = orders.find((x) => x.packing_order_id === key);
    if (!o) return;
    setDestination(o.country);
    const box = boxesOf(o);
    if (box) setBoxType(box);
    if (o.container_number) setContainerNumber(o.container_number);
  };

  const keep = useDraft(
    { key: 'container', titleKey: 'todo.newContainer', detail: containerNumber.trim().toUpperCase(), open: { kind: 'newContainer' } },
    { loadingDate, loadingNumber, destination, containerNumber, boxType, reeferTemp, freshAir, logger1, logger2, rfidSeal, phytoCert, invoiceNumber, billOfLading, vesselVoyage, supervisor, orderId, capacity },
    (v) => {
      setLoadingDate(v.loadingDate);
      setLoadingNumber(v.loadingNumber);
      setDestination(v.destination);
      setContainerNumber(v.containerNumber);
      setBoxType(v.boxType);
      setReeferTemp(v.reeferTemp);
      setFreshAir(v.freshAir);
      setLogger1(v.logger1);
      setLogger2(v.logger2);
      setRfidSeal(v.rfidSeal);
      setPhytoCert(v.phytoCert);
      setInvoiceNumber(v.invoiceNumber);
      setBillOfLading(v.billOfLading ?? '');
      setVesselVoyage(v.vesselVoyage ?? '');
      setSupervisor(v.supervisor);
      setOrderId(v.orderId ?? '');
      setCapacity(v.capacity ?? String(DEFAULT_CAPACITY));
    },
  );

  const number = containerNumber.trim().toUpperCase().replace(/\s/g, '');
  const numberError = !number
    ? t('container.errorNumberRequired')
    : CONTAINER_NO.test(number)
      ? undefined
      : t('container.errorNumberFormat');
  const destinationError = destination.trim() ? undefined : t('container.errorDestination');
  const capacityNum = /^\d+$/.test(capacity.trim()) ? parseInt(capacity.trim(), 10) : NaN;
  const capacityError = capacityNum >= 1 && capacityNum <= 99 ? undefined : t('container.palletCapacityBad');

  const tempError = storableTemp(parseNumeric(reeferTemp)) ? undefined : t('coldChain.tempRange');

  const check = useSaveCheck();

  // Containers are reused, so an old number can be right: asked, not blocked.
  const warnings = async (): Promise<string[]> => {
    const w: string[] = [];
    // One order, one container, usually: asked, not blocked.
    if (order?.dispatch_id) w.push(t('check.orderLinked', { number: order.container_number ?? '' }));
    const used = await containerNumberUsed(number);
    if (used !== null) w.push(t('check.containerUsed', { number, date: used ? formatStoredDate(used) : '' }));
    const temp = parseNumeric(reeferTemp);
    const usual = await unusualTemp('reeferTemp', temp);
    if (usual !== null && temp !== null) {
      w.push(t('check.unusualTemp', { what: t('dispatch.reeferTemp'), value: formatAmount(temp), usual: formatAmount(usual) }));
    }
    return w;
  };

  const trySave = () => {
    if (numberError || destinationError || capacityError || tempError) {
      setShowErrors(true);
      return;
    }
    if (saving) return;
    return check.run(warnings, save);
  };

  const save = async () => {
    setSaving(true);
    try {
      const id = newSurveyId();
      await insertContainerDispatch({
        dispatch_id: id,
        loading_date: toDateString(loadingDate),
        loading_number: loadingNumber || null,
        destination_market: destination.trim(),
        container_number: number,
        box_type: boxType || null,
        reefer_set_temp_celsius: parseNumeric(reeferTemp),
        fresh_air_vent_cmh: parseNumeric(freshAir),
        logger_1_id: logger1 || null,
        logger_2_id: logger2 || null,
        rfid_seal_number: rfidSeal || null,
        phytosanitary_cert_number: phytoCert || null,
        invoice_number: invoiceNumber || null,
        bill_of_lading: billOfLading.trim() || null,
        vessel_voyage: vesselVoyage.trim() || null,
        pallet_capacity: capacityNum,
        supervisor_name: supervisor || null,
        sync_status: 'PENDING_SYNC',
        dispatch_timestamp: workNow().toISOString(),
      });
      if (orderId) await linkOrderToContainer(orderId, id, number);
      await keep.done();
      await sync.refreshPendingCount();
      if (sync.isOnline) sync.syncNow();
      onSaved(id);
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormScope draft={keep}>
      <Page surface>
        <PageTitle title={t('container.newTitle')} description={t('container.newDescription')} />
        {orders.length > 0 && (
          <SelectField
            label={t('container.fromOrder')}
            hint={t('container.fromOrderHint')}
            placeholder={t('order.none')}
            options={[
              { key: '', label: t('order.none') },
              ...groups.map(([o]) => ({
                key: o.packing_order_id,
                label: [orderName(o), boxesOf(o)].filter(Boolean).join(', '),
              })),
            ]}
            value={orderId}
            onChange={pickOrder}
          />
        )}
        <TextInputField
          label={t('dispatch.containerNumber')}
          hint={t('container.numberHint')}
          value={containerNumber}
          onChangeText={setContainerNumber}
          autoCapitalize="characters"
          maxLength={13}
          required
          error={showErrors ? numberError : undefined}
        />
        <TextInputField
          label={t('dispatch.destinationMarket')}
          recent="destination"
          value={destination}
          onChangeText={setDestination}
          maxLength={64}
          required
          error={showErrors ? destinationError : undefined}
        />
        <DateField label={t('dispatch.loadingDate')} value={loadingDate} onChange={setLoadingDate} />
        <TextInputField label={t('dispatch.loadingNumber')} value={loadingNumber} onChangeText={setLoadingNumber} maxLength={64} />
        <TextInputField label={t('dispatch.boxType')} recent="boxType" value={boxType} onChangeText={setBoxType} maxLength={64} />
        <TextInputField
          label={t('container.palletCapacity')}
          hint={t('container.palletCapacityHint')}
          value={capacity}
          onChangeText={setCapacity}
          keyboardType="number-pad"
          maxLength={2}
          required
          error={showErrors ? capacityError : undefined}
        />
        <TextInputField label={t('dispatch.reeferTemp')} value={reeferTemp} onChangeText={setReeferTemp} signed error={tempError} />
        <TextInputField label={t('dispatch.freshAirVent')} value={freshAir} onChangeText={setFreshAir} keyboardType="number-pad" />
        <TextInputField label={t('dispatch.logger1')} value={logger1} onChangeText={setLogger1} maxLength={32} />
        <TextInputField label={t('dispatch.logger2')} value={logger2} onChangeText={setLogger2} maxLength={32} />
        <TextInputField label={t('dispatch.rfidSeal')} value={rfidSeal} onChangeText={setRfidSeal} maxLength={32} />
        <TextInputField label={t('dispatch.invoiceNumber')} value={invoiceNumber} onChangeText={setInvoiceNumber} maxLength={64} />
        <TextInputField label={t('dispatch.supervisorName')} recent="people" autoFillMe={false} value={supervisor} onChangeText={setSupervisor} maxLength={128} />
      </Page>
      <ActionBar>
        <PrimaryButton label={t('nav.back')} onPress={() => keep.leaveGuard(onCancel)} variant="outline" style={actionBarButton} />
        <PrimaryButton label={t('container.save')} onPress={trySave} loading={saving || check.checking} style={actionBarButton} />
      </ActionBar>
      {check.element}
    </FormScope>
  );
}

const styles = StyleSheet.create({
  top: { paddingHorizontal: SPACING.md, paddingTop: SPACING.sm, paddingBottom: SPACING.lg },
  empty: { paddingHorizontal: SPACING.md },
  right: { alignItems: 'flex-end', gap: 2 },
  errorWrap: { paddingHorizontal: SPACING.md, paddingTop: SPACING.md },
  takeOutWrap: { paddingHorizontal: SPACING.md, paddingTop: SPACING.lg },
  capacity: { paddingHorizontal: SPACING.md, paddingVertical: SPACING.md, borderBottomWidth: 1, gap: 2 },
  gapTop: { marginTop: SPACING.sm },
  sheetWrap: { paddingHorizontal: SPACING.md, paddingBottom: SPACING.sm },
});
