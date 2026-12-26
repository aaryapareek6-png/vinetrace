// Packing material stock (owner, Dec 2026): boxes, punnets, pouches, liners...
// The list shows what is in stock, red when at or under its warning level.
// A material's page: delivery came, issued / used, counted the stock, and
// every move. See lib/materials.ts for how stock is worked out.

import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { useI18n } from '../../i18n/I18nContext';
import { useAuth } from '../../lib/AuthContext';
import { useEditing } from '../../lib/EditContext';
import { Page } from '../../components/Page';
import { PageTitle } from '../../components/PageTitle';
import { PrimaryButton } from '../../components/PrimaryButton';
import { TextInputField } from '../../components/TextInputField';
import { DateTimeField } from '../../components/DateTimeField';
import { ChipSelector } from '../../components/ChipSelector';
import { FieldError } from '../../components/FieldLabel';
import { ListGroup, ListRow, ListSectionHeading } from '../../components/ListRow';
import { ActionBar, actionBarButton } from '../../components/ActionBar';
import { SPACING, TABULAR, TYPE } from '../../theme/tokens';
import { getMaterialMoves, getMaterials, insertMaterial, insertMaterialMove, updateMaterial } from '../../lib/db';
import { COMMON_MATERIALS, MATERIAL_UNITS, MATERIAL_USES, guessUse, qtyFromText, unitFits, usedPerDay, type MaterialUse, type MoveKind } from '../../lib/materials';
import { localDay } from '../../lib/packing';
import { newSurveyId } from '../../lib/id';
import { workNow, workNowIso } from '../../lib/clock';
import { formatTimestamp, formatTimestampDate } from '../../lib/format';
import { errorMessage } from '../../lib/errors';
import type { MaterialMoveRecord, MaterialRow } from '../../lib/types';

type View_ =
  | { kind: 'list' }
  | { kind: 'material'; id: string | null }
  | { kind: 'detail'; id: string }
  | { kind: 'move'; id: string; move: MoveKind };

const num = (v: number) => v.toLocaleString('en-IN', { maximumFractionDigits: 2 });

export function MaterialsScreen({ onBack }: { onBack: () => void }) {
  const [view, setView] = useState<View_>({ kind: 'list' });
  const [materials, setMaterials] = useState<MaterialRow[]>([]);
  const load = useCallback(() => getMaterials().then(setMaterials), []);
  const { version } = useEditing();
  useEffect(() => {
    load();
  }, [load, view, version]);

  const byId = (id: string | null) => materials.find((m) => m.material_id === id) ?? null;

  if (view.kind === 'material')
    return <MaterialForm material={byId(view.id)} taken={materials.map((m) => m.name)} onDone={(id) => setView(id ? { kind: 'detail', id } : { kind: 'list' })} />;
  if (view.kind === 'move') {
    const m = byId(view.id);
    if (m) return <MoveForm material={m} move={view.move} onDone={() => setView({ kind: 'detail', id: view.id })} />;
  }
  if (view.kind === 'detail') {
    const m = byId(view.id);
    if (m)
      return (
        <MaterialDetail
          material={m}
          onMove={(move) => setView({ kind: 'move', id: m.material_id, move })}
          onEdit={() => setView({ kind: 'material', id: m.material_id })}
          onBack={() => setView({ kind: 'list' })}
        />
      );
  }
  return <MaterialList materials={materials} onOpen={(id) => setView({ kind: 'detail', id })} onAdd={() => setView({ kind: 'material', id: null })} onBack={onBack} />;
}

function StockText({ m }: { m: MaterialRow }) {
  const { colors } = useTheme();
  const { t } = useI18n();
  return (
    <Text style={[TYPE.bodyStrong, TABULAR, { color: m.low || m.short ? colors.statusRejected : colors.text }]}>
      {num(m.stock)} {m.unit ?? ''}
    </Text>
  );
}

function MaterialList({ materials, onOpen, onAdd, onBack }: { materials: MaterialRow[]; onOpen: (id: string) => void; onAdd: () => void; onBack: () => void }) {
  const { t } = useI18n();
  return (
    <>
      <Page>
        <PageTitle title={t('mat.title')} description={t('mat.description')} />
        {materials.length > 0 && (
          <ListGroup>
            {materials.map((m, i) => (
              <ListRow
                key={m.material_id}
                first={i === 0}
                title={m.name}
                subtitle={
                  m.short
                    ? t('mat.short', { n: num(m.short) })
                    : m.low
                      ? t('mat.lowLine', { n: num(m.low_at ?? 0) })
                      : m.low_at != null
                        ? t('mat.warnAt', { n: num(m.low_at) })
                        : undefined
                }
                right={<StockText m={m} />}
                onPress={() => onOpen(m.material_id)}
              />
            ))}
          </ListGroup>
        )}
        <PrimaryButton label={t('mat.add')} onPress={onAdd} variant="outline" style={styles.gapTop} />
      </Page>
      <ActionBar>
        <PrimaryButton label={t('nav.back')} onPress={onBack} variant="outline" style={actionBarButton} />
      </ActionBar>
    </>
  );
}

const MOVE_KEY: Record<MoveKind, string> = { IN: 'mat.in', OUT: 'mat.out', COUNT: 'mat.count' };

function MaterialDetail({ material: m, onMove, onEdit, onBack }: { material: MaterialRow; onMove: (k: MoveKind) => void; onEdit: () => void; onBack: () => void }) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const [moves, setMoves] = useState<MaterialMoveRecord[]>([]);
  // m is read again whenever something changes.
  useEffect(() => {
    getMaterialMoves(m.material_id).then(setMoves);
  }, [m]);

  // Written moves, and one row per day for what pallets took off. Newest first.
  const rows = [
    ...moves.map((v) => ({
      key: v.move_id,
      at: v.moved_at,
      title: `${t(MOVE_KEY[v.kind])}, ${formatTimestamp(v.moved_at)}`,
      sub: [v.supplier, v.slip_number && t('mat.slipLine', { n: v.slip_number }), v.notes, v.recorded_by].filter(Boolean).join(', '),
      amount: `${v.kind === 'IN' ? '+' : v.kind === 'OUT' ? '−' : '='}${num(v.qty)}`,
    })),
    ...usedPerDay(m.used, localDay).map((u) => ({
      key: `day${u.moved_at}`,
      at: u.moved_at,
      title: `${t('mat.onPallets')}, ${formatTimestampDate(u.moved_at)}`,
      sub: t(u.pallets === 1 ? 'mat.onPalletsOne' : 'mat.onPalletsMany', { n: u.pallets }),
      amount: `−${num(u.qty)}`,
    })),
  ].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));

  return (
    <>
      <Page>
        <PageTitle title={m.name} />
        <Text style={[TYPE.small, { color: colors.textMuted }]}>{t('mat.inStock')}</Text>
        <Text style={[TYPE.title, TABULAR, { color: m.low || m.short ? colors.statusRejected : colors.text }]}>
          {num(m.stock)} {m.unit ?? ''}
        </Text>
        {m.short > 0 && <Text style={[TYPE.small, { color: colors.statusRejected }]}>{t('mat.short', { n: num(m.short) })}</Text>}
        {m.low && !m.short && <Text style={[TYPE.small, { color: colors.statusRejected }]}>{t('mat.lowLine', { n: num(m.low_at ?? 0) })}</Text>}
        {m.last_count_at && <Text style={[TYPE.small, { color: colors.textMuted }]}>{t('mat.lastCount', { at: formatTimestamp(m.last_count_at) })}</Text>}
        {m.used_for && m.auto_from ? (
          <Text style={[TYPE.small, { color: colors.textMuted }]}>{t('mat.autoOn', { at: formatTimestamp(m.auto_from) })}</Text>
        ) : guessUse(m.name) ? (
          <Text style={[TYPE.small, { color: colors.textMuted }]}>{t('mat.autoOff')}</Text>
        ) : null}
        {m.used_for && moves.length === 0 && <Text style={[TYPE.small, { color: colors.statusRejected }]}>{t('mat.autoNeedsCount')}</Text>}
        {m.unknown_boxes > 0 && <Text style={[TYPE.small, { color: colors.statusRejected }]}>{t('mat.unknownBoxes', { n: num(m.unknown_boxes) })}</Text>}

        <PrimaryButton label={t('mat.in')} onPress={() => onMove('IN')} style={styles.gapTop} />
        <View style={styles.row}>
          <PrimaryButton label={t('mat.out')} onPress={() => onMove('OUT')} variant="outline" style={styles.flex} />
          <PrimaryButton label={t('mat.count')} onPress={() => onMove('COUNT')} variant="outline" style={styles.flex} />
        </View>

        <ListSectionHeading title={t('mat.history')} />
        {rows.length === 0 ? (
          <Text style={[TYPE.body, { color: colors.textMuted }]}>{t('mat.noMoves')}</Text>
        ) : (
          <ListGroup>
            {rows.map((r, i) => (
              <ListRow
                key={r.key}
                first={i === 0}
                plain
                title={r.title}
                subtitle={r.sub || undefined}
                right={<Text style={[TYPE.bodyStrong, TABULAR, { color: colors.text }]}>{r.amount}</Text>}
              />
            ))}
          </ListGroup>
        )}
        <PrimaryButton label={t('mat.edit')} onPress={onEdit} variant="outline" style={styles.gapTop} />
      </Page>
      <ActionBar>
        <PrimaryButton label={t('nav.back')} onPress={onBack} variant="outline" style={actionBarButton} />
      </ActionBar>
    </>
  );
}

function MoveForm({ material: m, move, onDone }: { material: MaterialRow; move: MoveKind; onDone: () => void }) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const { person } = useAuth();
  const [qty, setQty] = useState('');
  const [at, setAt] = useState(() => workNow());
  const [supplier, setSupplier] = useState('');
  const [slip, setSlip] = useState('');
  const [notes, setNotes] = useState('');
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const n = qtyFromText(qty);
  const qtyError = n === null || (move !== 'COUNT' && n === 0) ? t('mat.qtyError') : undefined;
  const after = n === null ? null : move === 'IN' ? m.stock + n : move === 'OUT' ? m.stock - n : n;

  const save = async () => {
    if (qtyError) {
      setShowErrors(true);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await insertMaterialMove({
        move_id: newSurveyId(),
        material_id: m.material_id,
        kind: move,
        qty: n!,
        moved_at: at.toISOString(),
        supplier: move === 'IN' ? supplier.trim() || null : null,
        slip_number: move === 'IN' ? slip.trim() || null : null,
        notes: notes.trim() || null,
        recorded_by: person?.full_name ?? null,
        sync_status: 'PENDING_SYNC',
        created_at: workNowIso(),
      });
      onDone();
    } catch (e) {
      setError(errorMessage(e));
      setSaving(false);
    }
  };

  const qtyLabel = move === 'IN' ? t('mat.qtyIn') : move === 'OUT' ? t('mat.qtyOut') : t('mat.qtyCount');
  return (
    <>
      <Page>
        <PageTitle title={`${t(MOVE_KEY[move])}: ${m.name}`} description={t('mat.nowHave', { n: num(m.stock), unit: m.unit ?? '' })} />
        {move === 'OUT' && m.used_for && <Text style={[TYPE.body, styles.warn, { color: colors.text }]}>{t('mat.outAuto')}</Text>}
        <TextInputField
          label={`${qtyLabel}${m.unit ? ` (${m.unit})` : ''}`}
          value={qty}
          onChangeText={setQty}
          keyboardType="decimal-pad"
          required
          maxLength={12}
          error={showErrors ? qtyError : undefined}
          hint={after !== null && !qtyError ? t('mat.after', { n: num(Math.max(0, after)), unit: m.unit ?? '' }) : undefined}
        />
        {after !== null && after < 0 && <Text style={[TYPE.small, styles.warn, { color: colors.statusRejected }]}>{t('mat.moreThanStock')}</Text>}
        <DateTimeField label={t('mat.when')} value={at} onChange={setAt} required />
        {move === 'IN' && (
          <>
            <TextInputField label={t('mat.supplier')} recent="materialSupplier" value={supplier} onChangeText={setSupplier} maxLength={128} />
            <TextInputField label={t('mat.slip')} value={slip} onChangeText={setSlip} maxLength={32} />
          </>
        )}
        <TextInputField label={move === 'OUT' ? t('mat.outNotes') : t('mat.notes')} value={notes} onChangeText={setNotes} maxLength={256} />
        <FieldError error={error ?? undefined} />
      </Page>
      <ActionBar>
        <PrimaryButton label={t('nav.back')} onPress={onDone} variant="outline" style={actionBarButton} />
        <PrimaryButton label={t('mat.save')} onPress={save} loading={saving} style={actionBarButton} />
      </ActionBar>
    </>
  );
}

function MaterialForm({ material, taken, onDone }: { material: MaterialRow | null; taken: string[]; onDone: (id: string | null) => void }) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const [name, setName] = useState(material?.name ?? '');
  const [unit, setUnit] = useState(material?.unit ?? 'pcs');
  const [lowAt, setLowAt] = useState(material?.low_at != null ? String(material.low_at) : '');
  const [notes, setNotes] = useState(material?.notes ?? '');
  // A new material follows its name until someone picks; an old one only changes by hand.
  const [picked, setPicked] = useState<MaterialUse | 'NO' | null>(material ? ((material.used_for as MaterialUse | null) ?? 'NO') : null);
  const use = picked ?? guessUse(name) ?? 'NO';
  const [autoFrom, setAutoFrom] = useState(() => (material?.auto_from ? new Date(material.auto_from) : workNow()));
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const clash = taken.some((x) => x.trim().toLowerCase() === name.trim().toLowerCase() && x !== material?.name);
  const nameError = !name.trim() ? t('mat.nameError') : clash ? t('mat.nameTaken') : undefined;
  const low = lowAt.trim() === '' ? null : qtyFromText(lowAt);
  const lowError = lowAt.trim() !== '' && low === null ? t('mat.qtyError') : undefined;

  const save = async () => {
    if (nameError || lowError) {
      setShowErrors(true);
      return;
    }
    setSaving(true);
    setError(null);
    const v = { name: name.trim(), unit: unit.trim() || null, low_at: low, notes: notes.trim() || null, used_for: use === 'NO' ? null : use, auto_from: use === 'NO' ? null : autoFrom.toISOString() };
    try {
      if (material) {
        await updateMaterial(material.material_id, v);
        onDone(material.material_id);
      } else {
        const id = newSurveyId();
        await insertMaterial({ material_id: id, ...v, sync_status: 'PENDING_SYNC', created_at: workNowIso() });
        onDone(id);
      }
    } catch (e) {
      setError(errorMessage(e));
      setSaving(false);
    }
  };

  const unused = COMMON_MATERIALS.filter((c) => !taken.some((x) => x.toLowerCase() === c.toLowerCase()));
  return (
    <>
      <Page>
        <PageTitle title={material ? t('mat.edit') : t('mat.add')} />
        {!material && unused.length > 0 && (
          <ChipSelector label={t('mat.common')} options={unused.map((c) => ({ key: c, label: c }))} selected={[name]} onChange={(k) => k[0] && setName(k[0])} />
        )}
        <TextInputField label={t('mat.name')} value={name} onChangeText={setName} maxLength={64} required error={showErrors ? nameError : undefined} />
        <ChipSelector label={t('mat.unit')} options={MATERIAL_UNITS.map((u) => ({ key: u, label: u }))} selected={[unit]} onChange={(k) => k[0] && setUnit(k[0])} />
        <TextInputField
          label={t('mat.lowAt')}
          hint={t('mat.lowAtHint')}
          value={lowAt}
          onChangeText={setLowAt}
          keyboardType="decimal-pad"
          maxLength={12}
          error={showErrors ? lowError : undefined}
        />
        <ChipSelector
          label={t('mat.auto')}
          hint={t('mat.autoHint')}
          options={['NO', ...MATERIAL_USES].map((u) => ({ key: u, label: t(`mat.use.${u}`) }))}
          selected={[use]}
          onChange={(k) => k[0] && setPicked(k[0] as MaterialUse | 'NO')}
        />
        {use !== 'NO' && !unitFits(use, unit) && <Text style={[TYPE.small, styles.warn, { color: colors.statusRejected }]}>{t('mat.unitWrong')}</Text>}
        {use !== 'NO' && <DateTimeField label={t('mat.autoFrom')} value={autoFrom} onChange={setAutoFrom} required />}
        <TextInputField label={t('mat.notes')} value={notes} onChangeText={setNotes} maxLength={256} />
        <FieldError error={error ?? undefined} />
      </Page>
      <ActionBar>
        <PrimaryButton label={t('nav.back')} onPress={() => onDone(material?.material_id ?? null)} variant="outline" style={actionBarButton} />
        <PrimaryButton label={t('mat.save')} onPress={save} loading={saving} style={actionBarButton} />
      </ActionBar>
    </>
  );
}

const styles = StyleSheet.create({
  gapTop: { marginTop: SPACING.md },
  row: { flexDirection: 'row', gap: SPACING.sm, marginTop: SPACING.sm },
  flex: { flex: 1 },
  warn: { marginBottom: SPACING.sm },
});
