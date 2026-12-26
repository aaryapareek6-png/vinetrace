// "Importer QC" section on a container page: the importer's (or surveyor's)
// arrival reports, typed in from their PDF, and the comparison with our
// records as an Excel file. See lib/qcCompare.ts.

import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { useI18n } from '../i18n/I18nContext';
import { useEditing } from '../lib/EditContext';
import { PrimaryButton } from './PrimaryButton';
import { FieldError } from './FieldLabel';
import { ListGroup, ListRow, ListSectionHeading } from './ListRow';
import { TextInputField } from './TextInputField';
import { ChipSelector } from './ChipSelector';
import { DateField } from './DateField';
import { SPACING, TYPE } from '../theme/tokens';
import { addImporterQc, getImporterQc, getSetting } from '../lib/db';
import { exportQcComparison } from '../lib/qcExport';
import { parseScore, POOR_SCORE } from '../lib/qcCompare';
import { parseNumeric } from '../lib/validation';
import { storableTemp } from '../lib/precool';
import { formatStoredDate, lotCode } from '../lib/format';
import { errorMessage } from '../lib/errors';
import type { ImporterQcRecord, PalletLineRow } from '../lib/types';
import { workNow } from '../lib/clock';

const day = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const EMPTY = {
  ref: '', by: '', cartons: '', score: '', storage: '', issues: '', brix: '', berryMm: '', cartonKg: '', pulp: '',
  firm: '', berryDrop: '', cracking: '', shrivel: '', decay: '', remarks: '',
};

export function ImporterQcSection({ dispatchId, lines }: { dispatchId: string; lines: PalletLineRow[] }) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const { openEdit, version, canEdit } = useEditing();
  const [reports, setReports] = useState<ImporterQcRecord[]>([]);
  const [open, setOpen] = useState(false);
  const [f, setF] = useState(EMPTY);
  const [lotIds, setLotIds] = useState<string[]>([]);
  const [inspected, setInspected] = useState(() => workNow());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => getImporterQc(dispatchId).then(setReports), [dispatchId]);
  useEffect(() => {
    load();
  }, [load, version]);

  // The lots in this container, once each, in loading order.
  const lots: Array<{ id: string; code: string }> = [];
  for (const l of lines) if (!lots.some((x) => x.id === l.inward_lot_id)) lots.push({ id: l.inward_lot_id, code: lotCode(l) });
  const codeOf = (id: string) => lots.find((x) => x.id === id)?.code ?? '?';
  const set = (k: keyof typeof EMPTY) => (v: string) => setF((p) => ({ ...p, [k]: v }));

  const save = async () => {
    if (!lotIds.length) {
      setError(t('iqc.pickLot'));
      return;
    }
    if (!storableTemp(parseNumeric(f.pulp))) {
      setError(t('coldChain.tempRange'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const score = parseScore(f.score);
      const text = (v: string) => v.trim() || null;
      await addImporterQc({
        dispatch_id: dispatchId,
        lot_ids: lotIds.join(','),
        report_ref: text(f.ref),
        inspected_on: day(inspected),
        inspected_by: text(f.by),
        cartons: parseNumeric(f.cartons),
        score_low: score.low,
        score_high: score.high,
        storage: f.storage || null,
        issues: text(f.issues),
        brix_avg: parseNumeric(f.brix),
        berry_mm_avg: parseNumeric(f.berryMm),
        carton_kg_avg: parseNumeric(f.cartonKg),
        pulp_c: parseNumeric(f.pulp),
        firm_pct: parseNumeric(f.firm),
        berry_drop: text(f.berryDrop),
        cracking: text(f.cracking),
        shrivel: text(f.shrivel),
        decay: text(f.decay),
        remarks: text(f.remarks),
      });
      setF(EMPTY);
      setLotIds([]);
      setOpen(false);
      await load();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const exportIt = async () => {
    setBusy(true);
    setError(null);
    try {
      await exportQcComparison(dispatchId, await getSetting<string>('company', 'VineTrace'));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const scoreText = (r: ImporterQcRecord) =>
    r.score_low === null ? '' : r.score_low === r.score_high ? String(r.score_low) : `${r.score_low} / ${r.score_high}`;

  return (
    <>
      <ListSectionHeading title={t('iqc.title')} />
      {reports.length > 0 && (
        <ListGroup>
          {reports.map((r, i) => (
            <ListRow
              key={r.importer_qc_id}
              first={i === 0}
              title={r.lot_ids.split(',').map(codeOf).join(', ') + (r.issues ? `: ${r.issues}` : '')}
              subtitle={[r.report_ref, formatStoredDate(r.inspected_on), r.storage ? t(`iqc.storage.${r.storage}`) : ''].filter(Boolean).join(', ')}
              right={
                scoreText(r) ? (
                  <Text style={[TYPE.bodyStrong, { color: (r.score_high ?? 0) >= POOR_SCORE ? colors.statusRejected : colors.text }]}>
                    {t('iqc.scoreShort', { s: scoreText(r) })}
                  </Text>
                ) : null
              }
              onPress={canEdit ? () => openEdit({ kind: 'importerQc', id: r.importer_qc_id, label: r.report_ref ?? t('iqc.title') }) : undefined}
            />
          ))}
        </ListGroup>
      )}
      <View style={styles.wrap}>
        <Text style={[TYPE.small, styles.hint, { color: colors.textMuted }]}>
          {reports.length ? t('iqc.hintSome') : t('iqc.hintNone')}
        </Text>
        {open ? (
          <View>
            <ChipSelector
              label={t('iqc.lots')}
              hint={t('iqc.lotsHint')}
              options={lots.map((l) => ({ key: l.id, label: l.code }))}
              selected={lotIds}
              onChange={setLotIds}
              multi
              required
            />
            <TextInputField label={t('iqc.reportRef')} value={f.ref} onChangeText={set('ref')} maxLength={64} />
            <DateField label={t('iqc.inspectedOn')} value={inspected} onChange={setInspected} />
            <TextInputField label={t('iqc.inspectedBy')} recent="inspector" value={f.by} onChangeText={set('by')} maxLength={128} />
            <TextInputField label={t('iqc.score')} hint={t('iqc.scoreHint')} value={f.score} onChangeText={set('score')} maxLength={12} />
            <ChipSelector
              label={t('iqc.storage')}
              options={['SHORT', 'NORMAL', 'LONG'].map((k) => ({ key: k, label: t(`iqc.storage.${k}`) }))}
              selected={f.storage ? [f.storage] : []}
              onChange={(k) => set('storage')(k[0] ?? '')}
              oneRow
            />
            <TextInputField label={t('iqc.issues')} value={f.issues} onChangeText={set('issues')} maxLength={256} />
            <TextInputField label={t('iqc.brix')} value={f.brix} onChangeText={set('brix')} keyboardType="decimal-pad" />
            <TextInputField label={t('iqc.berryMm')} value={f.berryMm} onChangeText={set('berryMm')} keyboardType="decimal-pad" />
            <TextInputField label={t('iqc.cartonKg')} value={f.cartonKg} onChangeText={set('cartonKg')} keyboardType="decimal-pad" />
            <TextInputField label={t('iqc.pulp')} value={f.pulp} onChangeText={set('pulp')} signed error={storableTemp(parseNumeric(f.pulp)) ? undefined : t('coldChain.tempRange')} />
            <TextInputField label={t('iqc.firm')} value={f.firm} onChangeText={set('firm')} keyboardType="decimal-pad" />
            <TextInputField label={t('iqc.berryDrop')} value={f.berryDrop} onChangeText={set('berryDrop')} maxLength={64} />
            <TextInputField label={t('iqc.cracking')} value={f.cracking} onChangeText={set('cracking')} maxLength={64} />
            <TextInputField label={t('iqc.shrivel')} value={f.shrivel} onChangeText={set('shrivel')} maxLength={64} />
            <TextInputField label={t('iqc.decay')} value={f.decay} onChangeText={set('decay')} maxLength={64} />
            <TextInputField label={t('iqc.cartons')} value={f.cartons} onChangeText={set('cartons')} keyboardType="number-pad" />
            <TextInputField label={t('iqc.remarks')} value={f.remarks} onChangeText={set('remarks')} multiline maxLength={1024} />
            <View style={styles.row}>
              <PrimaryButton label={t('belt.cancel')} onPress={() => setOpen(false)} variant="outline" style={styles.button} />
              <PrimaryButton label={t('iqc.save')} onPress={save} loading={busy} style={styles.button} />
            </View>
          </View>
        ) : (
          <View style={styles.row}>
            <PrimaryButton label={t('iqc.add')} onPress={() => setOpen(true)} disabled={!lots.length} variant="outline" style={styles.button} />
            <PrimaryButton label={t('iqc.compare')} onPress={exportIt} loading={busy} disabled={!reports.length} variant="outline" style={styles.button} />
          </View>
        )}
        {error ? <FieldError error={error} /> : null}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: SPACING.md, paddingBottom: SPACING.sm },
  hint: { marginVertical: SPACING.sm },
  row: { flexDirection: 'row', gap: SPACING.sm },
  button: { flex: 1 },
});
