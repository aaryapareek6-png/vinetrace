// The laboratory's three short forms: instructions for the lab, the sample
// taken, and the lab's result. Mostly taps (owner: people in the villages don't
// like typing). Nothing has to be filled to save.

import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import * as Location from 'expo-location';
import { useTheme } from '../../theme/ThemeContext';
import { useI18n } from '../../i18n/I18nContext';
import { useAuth } from '../../lib/AuthContext';
import { Page } from '../../components/Page';
import { PageTitle } from '../../components/PageTitle';
import { PrimaryButton } from '../../components/PrimaryButton';
import { ChipSelector } from '../../components/ChipSelector';
import { DateField } from '../../components/DateField';
import { TextInputField } from '../../components/TextInputField';
import { PhotoCapture } from '../../components/PhotoCapture';
import { StoredPhoto } from '../../components/StoredPhoto';
import { FieldError, FieldLabel } from '../../components/FieldLabel';
import { ActionBar, actionBarButton } from '../../components/ActionBar';
import { useSaveCheck } from '../../components/SaveCheck';
import { SPACING, TYPE } from '../../theme/tokens';
import { PCRA_STATUS_OPTIONS } from '../../data/options';
import { applyLabResult, applyRecordEdit, farmerCodeInUse, getAllFarmers, getFixedSamplingDate, saveLabSample } from '../../lib/db';
import { EDIT_SCHEMAS } from '../../lib/editing';
import { normCode } from '../../lib/access';
import { mhCodeOrNull } from '../../lib/farmer';
import { LAB_STEP_KEYS, stepsOf, USUAL_STEPS } from '../../lib/samplingSheet';
import { nextSeals, SEALS, sealRepeats, sealsOf } from '../../lib/labSample';
import { hasReport, MAX_REPORT_MB, pickReport, type PickedReport } from '../../lib/reportFile';
import { keepPhoto } from '../../lib/photo';
import { addDays } from '../../lib/visits';
import { comesBefore } from '../../lib/order';
import { localDay } from '../../lib/packing';
import { workNowIso } from '../../lib/clock';
import { farmTitle } from '../../lib/farm';
import { formatStoredDate, formatTimestamp } from '../../lib/format';
import { errorMessage } from '../../lib/errors';
import { parseNumeric, validateNonNegative } from '../../lib/validation';
import { FormScope, useDraft } from '../../lib/useDraft';
import type { FieldSurveyWithFarmer, LabSampleRecord, PcraStatus } from '../../lib/types';

interface FormProps {
  farm: FieldSurveyWithFarmer;
  /** The saved sample, or an empty one. */
  sample: LabSampleRecord;
  onBack: () => void;
  onSaved: () => Promise<void>;
}

const today = () => localDay(workNowIso());
const asDate = (day: string) => new Date(`${day}T00:00:00`);
const textOrNull = (s: string) => s.trim() || null;

/** Yes / No, with nothing picked until someone answers. */
function YesNo({ label, value, onChange }: { label: string; value: number | null; onChange: (v: number) => void }) {
  const { t } = useI18n();
  return (
    <ChipSelector
      label={label}
      options={[
        { key: '1', label: t('labs.yes') },
        { key: '0', label: t('labs.no') },
      ]}
      selected={value === null ? [] : [String(value)]}
      onChange={(k) => onChange(Number(k[0]))}
      oneRow
    />
  );
}

/** Runs a save once, showing what went wrong. */
function useSaving(onSaved: () => Promise<void>) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const run = async (job: () => Promise<void>) => {
    if (saving) return;
    setSaving(true);
    setError(undefined);
    try {
      await job();
      await onSaved();
    } catch (e) {
      setError(errorMessage(e));
      setSaving(false);
    }
  };
  return { saving, error, run };
}

export function InstructionsForm({ farm, sample, onBack, onSaved }: FormProps) {
  const { t } = useI18n();
  const { person } = useAuth();
  const [willing, setWilling] = useState(sample.willing);
  const [day, setDay] = useState(sample.planned_date ?? addDays(today(), 1));
  const [pickDate, setPickDate] = useState(!!sample.planned_date);
  const [lab, setLab] = useState(sample.lab_name ?? farm.lab_name ?? '');
  const [steps, setSteps] = useState<string[]>(stepsOf(sample.instructions));
  const [note, setNote] = useState(sample.instructions_note ?? '');
  const { saving, error, run } = useSaving(onSaved);
  // The day fixed on the sample visit, if there was one.
  useEffect(() => {
    if (sample.planned_date) return;
    getFixedSamplingDate(farm.survey_id).then((d) => {
      if (!d) return;
      setDay(d);
      setPickDate(true);
    });
  }, [farm.survey_id, sample.planned_date]);

  const quick = [0, 1, 2].map((n) => addDays(today(), n));
  const save = () =>
    run(() => {
      const picked = LAB_STEP_KEYS.filter((k) => steps.includes(k)).join(',');
      return saveLabSample({
        ...sample,
        willing,
        planned_date: willing ? day : null,
        lab_name: textOrNull(lab),
        // The usual ones are kept as "nothing chosen".
        instructions: picked === USUAL_STEPS.join(',') ? null : picked,
        instructions_note: textOrNull(note),
        recorded_by: person?.full_name ?? sample.recorded_by,
      });
    });

  return (
    <>
      <Page>
        <PageTitle title={t('labs.instructions')} description={farmTitle(farm)} />
        <YesNo label={t('labs.willing')} value={willing} onChange={setWilling} />
        {!!willing && (
          <>
            <ChipSelector
              label={t('sheet.date')}
              options={[
                { key: quick[0], label: t('labs.today') },
                { key: quick[1], label: t('labs.tomorrow') },
                { key: quick[2], label: formatStoredDate(quick[2]) },
                { key: 'DATE', label: t('visit.otherDate') },
              ]}
              selected={[pickDate ? 'DATE' : day]}
              onChange={(k) => {
                setPickDate(k[0] === 'DATE');
                if (k[0] !== 'DATE') setDay(k[0]);
              }}
            />
            {pickDate && <DateField label={t('sheet.date')} value={asDate(day)} onChange={(d) => setDay(localDay(d.toISOString()))} />}
            <TextInputField label={t('lab.labName')} hint={t('lab.labNameHint')} recent="labName" value={lab} onChangeText={setLab} maxLength={128} />
            <ChipSelector
              label={t('labs.tellLab')}
              hint={t('labs.tellLabHint')}
              options={LAB_STEP_KEYS.map((k) => ({ key: k, label: t(`labs.step.${k}`) }))}
              selected={steps}
              onChange={setSteps}
              multi
            />
          </>
        )}
        <TextInputField label={t(willing ? 'labs.col.instructions_note' : 'labs.whyNot')} value={note} onChangeText={setNote} maxLength={256} />
        <FieldError error={error} />
      </Page>
      <ActionBar>
        <PrimaryButton label={t('nav.back')} onPress={onBack} variant="outline" style={actionBarButton} />
        <PrimaryButton label={t('mat.save')} onPress={save} loading={saving} style={actionBarButton} />
      </ActionBar>
    </>
  );
}

type SampleDraft = Omit<LabSampleRecord, 'payment_amount'> & { payment_amount: string };

export function SampleForm({ farm, sample, otherSeals, onBack, onSaved }: FormProps & { otherSeals: string[] }) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const { person } = useAuth();
  const [x, setX] = useState<SampleDraft>(() => ({
    ...sample,
    mh_code: sample.mh_code ?? farm.farmer_mh_code ?? '',
    payment_amount: sample.payment_amount === null ? '' : String(sample.payment_amount),
  }));
  // Collected: yes, no, or not answered yet.
  const [collected, setCollected] = useState<number | null>(sample.sample_date ? 1 : null);
  const [camera, setCamera] = useState(false);
  const [gpsBusy, setGpsBusy] = useState(false);
  const [gpsError, setGpsError] = useState<string | undefined>();
  const { saving, error, run } = useSaving(onSaved);
  const check = useSaveCheck();
  const set = (patch: Partial<SampleDraft>) => setX((p) => ({ ...p, ...patch }));
  const keep = useDraft(
    { key: `lab:${farm.survey_id}`, titleKey: 'todo.labSample', detail: farmTitle(farm), open: { kind: 'lab', surveyId: farm.survey_id } },
    x,
    // What was typed comes back; the rest stays as it is saved now.
    (v) => {
      if (v.sample_date) setCollected(1);
      setX((p) => ({ ...p, ...v, sample_id: p.sample_id, created_at: p.created_at, willing: p.willing, planned_date: p.planned_date, lab_name: p.lab_name, instructions: p.instructions, instructions_note: p.instructions_note }));
    }
  );

  const amount = x.payment_received && x.payment_amount.trim() !== '' ? parseNumeric(x.payment_amount) : null;
  const amountError = x.payment_received && x.payment_amount.trim() !== '' ? validateNonNegative(amount) : null;
  const following = nextSeals(x.seal_1 ?? '');
  const canFill = !!following && !x.seal_2 && !x.seal_3 && !x.seal_4;

  const captureGps = async () => {
    setGpsBusy(true);
    setGpsError(undefined);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        setGpsError(t('labs.gpsDenied'));
        return;
      }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      set({ gps_lat: pos.coords.latitude, gps_lng: pos.coords.longitude });
    } catch {
      setGpsError(t('labs.gpsFailed'));
    } finally {
      setGpsBusy(false);
    }
  };

  const save = () => {
    if (amountError) return;
    const mh = mhCodeOrNull(x.mh_code);
    let mhTaken = false;
    return check.run(
      async () => {
        const w: string[] = [];
        if (collected === null) w.push(t('labs.collectedNotSaid'));
        if (x.sample_date && comesBefore(x.sample_date, farm.inspection_date)) w.push(t('check.orderPlotVisit', { date: formatStoredDate(farm.inspection_date) }));
        const twice = sealRepeats(SEALS.map((k) => x[k] ?? ''), otherSeals);
        if (twice.length > 0) w.push(t('labs.sealTwice', { list: twice.join(', ') }));
        mhTaken = !!mh && (await farmerCodeInUse(mh, farm.farmer_id));
        if (mhTaken) w.push(t('labs.mhTaken', { code: mh as string }));
        const onFile = (await getAllFarmers()).find((f) => f.farmer_id === farm.farmer_id)?.mh_code;
        if (mh && onFile && normCode(onFile) !== normCode(mh)) w.push(t('labs.mhOther'));
        return w;
      },
      () =>
        run(async () => {
          const changed = x.seal_photo_local_uri !== sample.seal_photo_local_uri;
          const photo = !changed ? undefined : x.seal_photo_local_uri ? await keepPhoto(x.seal_photo_local_uri) : null;
          await saveLabSample({
            ...x,
            willing: 1,
            reg_4b: textOrNull(x.reg_4b ?? ''),
            mh_code: mh,
            slip_no: textOrNull(x.slip_no ?? ''),
            seal_1: textOrNull(x.seal_1 ?? ''),
            seal_2: textOrNull(x.seal_2 ?? ''),
            seal_3: textOrNull(x.seal_3 ?? ''),
            seal_4: textOrNull(x.seal_4 ?? ''),
            payment_method: x.payment_received ? x.payment_method : null,
            payment_ref: x.payment_received && x.payment_method !== 'CASH' ? textOrNull(x.payment_ref ?? '') : null,
            payment_amount: amount,
            notes: textOrNull(x.notes ?? ''),
            recorded_by: person?.full_name ?? x.recorded_by,
          }, photo);
          // The farmer's own MH code is given now, with the first sample.
          if (mh && !mhTaken && !(await getAllFarmers()).find((f) => f.farmer_id === farm.farmer_id)?.mh_code) {
            await applyRecordEdit(EDIT_SCHEMAS.farmer, farm.farmer_id, [{ col: 'mh_code', value: mh, oldText: null, newText: mh }], t('farmer.mhGivenNote'));
          }
          await keep.done();
        })
    );
  };

  // Written on the photo, so it says what it is once it is in WhatsApp.
  const photoStamp = () =>
    [
      [farmTitle(farm), farm.farmer_village].filter(Boolean).join(', '),
      [x.slip_no?.trim() ? `${t('labs.col.slip_no')}: ${x.slip_no.trim()}` : '', sealsOf(x).length ? `${t('labs.seals')}: ${sealsOf(x).join(', ')}` : ''].filter(Boolean).join(', '),
      formatTimestamp(new Date().toISOString()),
    ]
      .filter(Boolean)
      .join('\n');

  const field = (col: 'reg_4b' | 'mh_code' | 'slip_no', maxLength: number) => (
    <TextInputField label={t(`labs.col.${col}`)} value={x[col] ?? ''} onChangeText={(v) => set({ [col]: v })} autoCapitalize="characters" maxLength={maxLength} />
  );

  return (
    <FormScope draft={keep}>
      <View style={styles.wrap}>
        <Page>
          <PageTitle title={t('labs.sample')} description={farmTitle(farm)} />
          {field('slip_no', 32)}
          {field('reg_4b', 64)}
          {field('mh_code', 32)}

          <FieldLabel label={t('labs.sealsLabel')} />
          <View style={styles.seals}>
            {SEALS.map((k, i) => (
              <View key={k} style={styles.seal}>
                <TextInputField label={t(`labs.col.${k}`)} value={x[k] ?? ''} onChangeText={(v) => set({ [k]: v })} autoCapitalize="characters" maxLength={32} />
              </View>
            ))}
          </View>
          {canFill && following && (
            <PrimaryButton
              label={t('labs.fillSeals', { list: following.join(', ') })}
              onPress={() => set({ seal_2: following[0], seal_3: following[1], seal_4: following[2] })}
              variant="outline"
              style={styles.gap}
            />
          )}

          <FieldLabel label={t('labs.sealPhoto')} hint={t('labs.sealPhotoHint')} />
          {camera ? (
            <PhotoCapture
              stamp={photoStamp()}
              hint={t('labs.sealPhotoGrid')}
              skipLabel={t('labs.closeCamera')}
              onSkip={() => setCamera(false)}
              onPhoto={(uri) => {
                set({ seal_photo_local_uri: uri, seal_photo_url: null });
                setCamera(false);
              }}
            />
          ) : (
            <>
              <StoredPhoto photo={{ local: x.seal_photo_local_uri, url: x.seal_photo_url }} showLabel={t('labs.showSealPhoto')} />
              <PrimaryButton label={t(x.seal_photo_local_uri || x.seal_photo_url ? 'media.retake' : 'labs.takeSealPhoto')} onPress={() => setCamera(true)} variant="outline" />
            </>
          )}
          <View style={styles.gap} />

          <FieldLabel label={t('labs.gps')} />
          {x.gps_lat !== null && x.gps_lng !== null && (
            <Text style={[TYPE.bodyStrong, styles.line, { color: colors.text }]}>{`${x.gps_lat.toFixed(5)}, ${x.gps_lng.toFixed(5)}`}</Text>
          )}
          <PrimaryButton label={t(x.gps_lat === null ? 'labs.gpsTake' : 'labs.gpsAgain')} onPress={captureGps} loading={gpsBusy} variant="outline" />
          <View style={styles.gap}>
            <FieldError error={gpsError} />
          </View>

          <YesNo label={t('labs.col.spray_received')} value={x.spray_received} onChange={(v) => set({ spray_received: v })} />
          <YesNo label={t('labs.col.map_received')} value={x.map_received} onChange={(v) => set({ map_received: v })} />
          <YesNo
            label={t('labs.collected')}
            value={collected}
            onChange={(v) => {
              setCollected(v);
              set({ sample_date: v ? x.sample_date ?? today() : null });
            }}
          />
          {!!collected && !!x.sample_date && (
            <DateField label={t('labs.col.sample_date')} value={asDate(x.sample_date)} onChange={(d) => set({ sample_date: localDay(d.toISOString()) })} />
          )}
          <YesNo label={t('labs.col.payment_received')} value={x.payment_received} onChange={(v) => set({ payment_received: v })} />
          {!!x.payment_received && (
            <>
              <ChipSelector
                label={t('labs.col.payment_method')}
                options={(['CASH', 'CHEQUE', 'OTHER'] as const).map((k) => ({ key: k, label: t(`labs.pay.${k}`) }))}
                selected={x.payment_method ? [x.payment_method] : []}
                onChange={(k) => set({ payment_method: k[0] as LabSampleRecord['payment_method'] })}
                oneRow
              />
              {x.payment_method === 'CHEQUE' && (
                <TextInputField label={t('labs.chequeNo')} value={x.payment_ref ?? ''} onChangeText={(v) => set({ payment_ref: v })} keyboardType="number-pad" maxLength={64} />
              )}
              {x.payment_method === 'OTHER' && (
                <TextInputField label={t('labs.payOther')} value={x.payment_ref ?? ''} onChangeText={(v) => set({ payment_ref: v })} maxLength={64} />
              )}
              <TextInputField
                label={t('labs.col.payment_amount')}
                value={x.payment_amount}
                onChangeText={(v) => set({ payment_amount: v })}
                keyboardType="decimal-pad"
                maxLength={10}
                error={amountError ? t(amountError) : undefined}
              />
            </>
          )}
          <TextInputField label={t('labs.col.notes')} value={x.notes ?? ''} onChangeText={(v) => set({ notes: v })} maxLength={512} />
          <FieldError error={error} />
        </Page>
        <ActionBar missing={!!amountError}>
          <PrimaryButton label={t('nav.back')} onPress={() => keep.leaveGuard(onBack)} variant="outline" style={actionBarButton} />
          <PrimaryButton label={t('mat.save')} onPress={save} loading={saving} disabled={!!amountError} style={actionBarButton} />
        </ActionBar>
        {check.element}
      </View>
    </FormScope>
  );
}

export function ResultForm({ farm, sample, onBack, onSaved }: FormProps) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const [status, setStatus] = useState<PcraStatus>(farm.pcra_status);
  const [lab, setLab] = useState(farm.lab_name ?? sample.lab_name ?? '');
  // The lab writes our slip number on its report.
  const [no, setNo] = useState(farm.lab_sample_id ?? sample.slip_no ?? '');
  const [report, setReport] = useState<PickedReport | null>(null);
  const [pdfError, setPdfError] = useState<string | undefined>();
  const { saving, error, run } = useSaving(onSaved);
  const pick = async () => {
    setPdfError(undefined);
    try {
      const r = await pickReport();
      if (r === 'tooBig') setPdfError(t('labs.pdfTooBig', { n: MAX_REPORT_MB }));
      else if (r) setReport(r);
    } catch (e) {
      setPdfError(errorMessage(e));
    }
  };
  const name = report?.name ?? (hasReport(farm) ? farm.pcra_pdf_name ?? t('labs.reportThere') : null);
  return (
    <>
      <Page>
        <PageTitle title={t('labs.result')} description={farmTitle(farm)} />
        <ChipSelector
          label={t('lab.status')}
          options={PCRA_STATUS_OPTIONS.map((o) => ({ key: o.key, label: t(o.labelKey) }))}
          selected={[status]}
          onChange={(k) => setStatus(k[0] as PcraStatus)}
        />
        <FieldLabel label={t('labs.report')} />
        {name && <Text style={[TYPE.bodyStrong, styles.line, { color: colors.text }]}>{name}</Text>}
        <PrimaryButton label={t(name ? 'labs.pdfChange' : 'labs.pdfAdd')} onPress={pick} variant="outline" />
        <View style={styles.gap}>
          <FieldError error={pdfError} />
        </View>
        <TextInputField label={t('lab.sampleId')} value={no} onChangeText={setNo} maxLength={32} />
        <TextInputField label={t('lab.labName')} recent="labName" value={lab} onChangeText={setLab} maxLength={128} />
        <FieldError error={error} />
      </Page>
      <ActionBar>
        <PrimaryButton label={t('nav.back')} onPress={onBack} variant="outline" style={actionBarButton} />
        <PrimaryButton label={t('residue.saveResult')} onPress={() => run(() => applyLabResult(farm.survey_id, status, textOrNull(lab), textOrNull(no), report ?? undefined))} loading={saving} style={actionBarButton} />
      </ActionBar>
    </>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  seals: { flexDirection: 'row', flexWrap: 'wrap', columnGap: SPACING.sm },
  seal: { width: '48%', flexGrow: 1 },
  line: { marginBottom: SPACING.sm },
  gap: { marginTop: SPACING.xs, marginBottom: SPACING.lg },
});
