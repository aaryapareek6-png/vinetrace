// Correct a saved record. Driven by the field list in lib/editing.ts, so
// every kind of record edits the same way: change the fields, optionally say
// why, save. Only changed fields are written; each change is logged with its
// old and new value (shown on the record's Trace page), nothing is deleted.

import React, { useEffect, useMemo, useState } from 'react';
import { Text } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { useI18n } from '../../i18n/I18nContext';
import { Page } from '../../components/Page';
import { PageTitle } from '../../components/PageTitle';
import { SavedState } from '../../components/SavedState';
import { ActionBar, actionBarButton } from '../../components/ActionBar';
import { TextInputField } from '../../components/TextInputField';
import { SelectField } from '../../components/SelectField';
import { ChipSelector } from '../../components/ChipSelector';
import { DateField } from '../../components/DateField';
import { DateTimeField } from '../../components/DateTimeField';
import { PrimaryButton } from '../../components/PrimaryButton';
import { DeleteRecord } from '../../components/DeleteRecord';
import { FieldError } from '../../components/FieldLabel';
import { SPACING, TYPE } from '../../theme/tokens';
import { GRADE_OPTIONS } from '../../data/options';
import {
  applyRecordEdit,
  getEditableRecord,
  getRecentLots,
  getPackingOrders,
  getWeighRounds,
  getLotsTogether,
  lotCodeInUse,
  farmerCodeInUse,
  farmerGgnInUse,
  replaceWeighRounds,
  slipNumberInUse,
} from '../../lib/db';
import {
  completeRounds,
  formatWatchOut,
  parseWatchOut,
  RoundText,
  sumRounds,
  toggleWatchOut,
  WATCH_OUT_OPTIONS,
  WeighRoundInput,
} from '../../lib/weighing';
import { WeighRoundsField } from '../weightSlip/WeighRoundsField';
import {
  CONTAINER_NO,
  EDIT_SCHEMAS,
  EditField,
  EditKind,
  FieldChange,
  HOLDING_GRIDS,
  belowMin,
  outOfTempRange, aboveMax,
} from '../../lib/editing';
import { formatStoredDate, formatTimestamp, lotCode } from '../../lib/format';
import { errorMessage } from '../../lib/errors';
import { LotRow, PackingOrderRow } from '../../lib/types';
import { boxText, orderName } from '../../lib/packing';
import { refusedPacking } from '../../lib/stock';
import { overPackedText } from '../../lib/overPacked';
import { SyncEngineState } from '../../lib/useSyncEngine';

interface Props {
  kind: EditKind;
  id: string;
  /** What is being edited, e.g. "Lot L-0002", shown under the title. */
  label?: string;
  sync: SyncEngineState;
  onDone: (saved: boolean) => void;
}

// Form state per field: text inputs hold strings, dates hold Date | null,
// grids hold the picked letters.
type FormValue = string | Date | null | string[];

const toDateString = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function fromStored(f: EditField, v: unknown): FormValue {
  switch (f.type) {
    case 'datetime':
      return v ? new Date(String(v)) : null;
    case 'date': {
      const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v ?? ''));
      return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
    }
    case 'grids':
      return String(v ?? '')
        .split(',')
        .map((g) => g.trim())
        .filter((g) => HOLDING_GRIDS.includes(g));
    case 'watchOut':
      return parseWatchOut(v === null || v === undefined ? null : String(v));
    case 'multi':
      return String(v ?? '').split(',').map((k) => k.trim()).filter(Boolean);
    default:
      return v === null || v === undefined ? '' : String(v);
  }
}

function toStored(f: EditField, v: FormValue): unknown {
  switch (f.type) {
    case 'datetime':
      return v instanceof Date ? v.toISOString() : null;
    case 'date':
      return v instanceof Date ? toDateString(v) : null;
    case 'grids':
      return Array.isArray(v) && v.length ? [...v].sort().join(',') : null;
    case 'watchOut':
      return Array.isArray(v) ? formatWatchOut(v) : null;
    case 'multi':
      return Array.isArray(v) && v.length ? v.join(',') : null;
    case 'int':
    case 'decimal': {
      const s = String(v ?? '').trim();
      return s === '' ? null : Number(s);
    }
    default: {
      const s = String(v ?? '').trim();
      if (s === '') return null;
      return f.upper || f.type === 'containerNo' ? s.toUpperCase() : s;
    }
  }
}

export function EditRecordScreen({ kind, id, label, sync, onDone }: Props) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const schema = EDIT_SCHEMAS[kind];
  const [original, setOriginal] = useState<Record<string, unknown> | null>(null);
  const [values, setValues] = useState<Record<string, FormValue>>({});
  const [lots, setLots] = useState<LotRow[]>([]);
  const [orders, setOrders] = useState<PackingOrderRow[]>([]);
  const [note, setNote] = useState('');
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<number | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  // A weight slip weighed in rounds is corrected round by round; the totals
  // follow. Lots saved before rounds keep their two total boxes.
  const [origRounds, setOrigRounds] = useState<WeighRoundInput[]>([]);
  const [rounds, setRounds] = useState<RoundText[] | null>(null);

  useEffect(() => {
    getEditableRecord(schema, id).then((row) => {
      if (!row) {
        setMissing(true);
        return;
      }
      setOriginal(row);
      const v: Record<string, FormValue> = {};
      for (const f of schema.fields) v[f.col] = fromStored(f, row[f.col]);
      setValues(v);
    });
    if (schema.fields.some((f) => f.type === 'lot')) getRecentLots(500).then(setLots);
    if (schema.fields.some((f) => f.type === 'packingOrder')) getPackingOrders(false).then(setOrders);
    if (schema.table === 'packhouse_inward') {
      getWeighRounds(id).then((rs) => {
        if (rs.length === 0) return;
        setOrigRounds(rs.map((r) => ({ crates: r.crates, grossKg: r.gross_kg })));
        setRounds(rs.map((r) => ({ crates: String(r.crates), kg: String(r.gross_kg) })));
      });
    }
  }, [schema, id]);

  const set = (col: string, v: FormValue) => setValues((prev) => ({ ...prev, [col]: v }));

  const display = (f: EditField, stored: unknown): string | null => {
    if (stored === null || stored === undefined || stored === '') return null;
    switch (f.type) {
      case 'datetime':
        return formatTimestamp(String(stored));
      case 'date':
        return formatStoredDate(String(stored));
      case 'grids':
        return String(stored).split(',').join(', ');
      case 'lot': {
        const lot = lots.find((l) => l.inward_lot_id === stored);
        return lot ? lotCode(lot) : String(stored);
      }
      case 'grade': {
        const g = GRADE_OPTIONS.find((o) => o.key === stored);
        return g ? t(g.labelKey) : String(stored);
      }
      case 'choice': {
        const o = f.options?.find((x) => x.key === stored);
        return o ? t(o.labelKey) : String(stored);
      }
      case 'packingOrder': {
        const o = orders.find((x) => x.packing_order_id === stored);
        return o ? orderName(o) : String(stored);
      }
      case 'multi':
        return String(stored)
          .split(',')
          .map((k) => {
            const o = f.options?.find((x) => x.key === k);
            return o ? t(o.labelKey) : k;
          })
          .join(', ');
      case 'watchOut':
        return parseWatchOut(String(stored))
          .map((k) => {
            const o = WATCH_OUT_OPTIONS.find((x) => x.key === k);
            return o ? t(o.labelKey) : k;
          })
          .join(', ');
      default:
        return String(stored);
    }
  };

  // Lot codes and slip numbers must stay unique: checked against the other
  // lots as you type. Results are kept per column and value.
  const [taken, setTaken] = useState<Record<string, boolean>>({});
  const uniqueFields = schema.fields.filter((f) => f.uniqueLotCode || f.uniqueSlipNumber || f.uniqueFarmerCode || f.uniqueGgn);
  const uniqueChecks = uniqueFields
    .map((f) => ({ f, value: toStored(f, values[f.col] ?? null) }))
    .filter((u): u is { f: EditField; value: string } => typeof u.value === 'string' && !!u.value && u.value !== original?.[u.f.col]);
  const uniqueKey = uniqueChecks.map((u) => `${u.f.col}=${u.value}`).join('|');
  useEffect(() => {
    let alive = true;
    for (const { f, value } of uniqueChecks) {
      const key = `${f.col}=${value}`;
      const check = f.uniqueSlipNumber
        ? slipNumberInUse(value, id)
        : f.uniqueFarmerCode
          ? farmerCodeInUse(value, id)
          : f.uniqueGgn
            ? farmerGgnInUse(value, id)
            : lotCodeInUse(value, id);
      check.then((used) => alive && setTaken((prev) => ({ ...prev, [key]: used })));
    }
    return () => {
      alive = false;
    };
    // uniqueKey stands for uniqueChecks.
  }, [uniqueKey, id]);
  const takenCols = uniqueChecks.filter((u) => taken[`${u.f.col}=${u.value}`] === true);
  const codeChecking = uniqueChecks.some((u) => taken[`${u.f.col}=${u.value}`] === undefined);

  // Rounds: what changed, and the totals they give.
  const filledRounds = rounds ? completeRounds(rounds) : null;
  const roundsChanged =
    !!rounds &&
    (filledRounds === null ||
      filledRounds.length !== origRounds.length ||
      filledRounds.some((r, i) => r.crates !== origRounds[i].crates || Math.abs(r.grossKg - origRounds[i].grossKg) > 0.005));
  const tareKg = Number(toStored({ col: 'tare_weight_kg', labelKey: '', type: 'decimal' }, values.tare_weight_kg ?? null));
  // Old slips have no deduction (0); a half-typed one shows no net yet.
  const dedRaw = values.deduction_pct ?? '';
  const deductionPct = dedRaw === '' ? 0 : Number.isFinite(Number(dedRaw)) ? Number(dedRaw) : null;
  const roundTotals = sumRounds(filledRounds ?? []);
  const roundsNetError =
    rounds && filledRounds && roundTotals.grossKg > 0 && roundTotals.grossKg - roundTotals.crates * tareKg <= 0
      ? t('check.netZero')
      : undefined;
  const roundsError = !rounds
    ? undefined
    : filledRounds === null
      ? t('weightSlip.roundHalfFilled')
      : filledRounds.length === 0
        ? t('weightSlip.roundNone')
        : roundsNetError;

  const errors = useMemo(() => {
    const e: Record<string, string | undefined> = {};
    for (const u of takenCols) {
      e[u.f.col] = u.f.uniqueSlipNumber
        ? t('weightSlip.slipNumberUsed', { num: u.value })
        : u.f.uniqueFarmerCode || u.f.uniqueGgn
          ? t('farmer.used', { value: u.value })
          : t('check.lotCodeUsed', { code: u.value });
    }
    for (const f of schema.fields) {
      if (rounds && f.fromRounds) continue;
      const v = values[f.col];
      const stored = toStored(f, v ?? null);
      const had = original?.[f.col] !== null && original?.[f.col] !== undefined && original?.[f.col] !== '';
      if ((f.required || (f.keepOnceSet && had)) && (stored === null || stored === '')) {
        e[f.col] = t('edit.required');
        continue;
      }
      if ((f.type === 'int' || f.type === 'decimal') && stored !== null) {
        const n = stored as number;
        if (!Number.isFinite(n) || (f.type === 'int' && !Number.isInteger(n))) e[f.col] = t('edit.notNumber');
        else if ((f.col === 'boxes' && n <= 0) || belowMin(f, n)) e[f.col] = t('edit.mustBePositive');
        else if (outOfTempRange(f, n)) e[f.col] = t('coldChain.tempRange');
        else if (aboveMax(f, n)) e[f.col] = t('edit.tooBig', { max: f.max as number });
      }
      if (f.type === 'containerNo' && stored !== null && !CONTAINER_NO.test(String(stored))) {
        e[f.col] = t('container.errorNumberFormat');
      }
    }
    return e;
    // takenCols is derived from values and taken.
  }, [values, schema, t, taken, original, rounds]);

  const changes = useMemo((): FieldChange[] => {
    if (!original) return [];
    const out: FieldChange[] = [];
    for (const f of schema.fields) {
      const before = original[f.col] ?? null;
      const after = toStored(f, values[f.col] ?? null);
      const same =
        f.type === 'int' || f.type === 'decimal'
          ? (before === null ? null : Number(before)) === after
          : (before === '' ? null : before) === after;
      if (!same) out.push({ col: f.col, value: after, oldText: display(f, before), newText: display(f, after) });
    }
    return out;
    // display depends on lots and t, both covered by re-render.
  }, [original, values, schema, lots, orders, t]);

  const hasErrors = Object.values(errors).some(Boolean) || codeChecking || !!roundsError;
  const changeCount = changes.length + (roundsChanged ? 1 : 0);

  const save = async () => {
    if (hasErrors) {
      setShowErrors(true);
      return;
    }
    if (changeCount === 0) return;
    setSaving(true);
    setSaveError(null);
    try {
      // Nothing can be packed more than arrived (owner): what the row takes from
      // its lots after this change, less what it already took from them.
      if (schema.table === 'pallet_lines' && original) {
        const now = (col: string) => {
          const c = changes.find((x) => x.col === col);
          return c ? c.value : original[col];
        };
        const kg = (boxes: unknown, box: unknown) => (Number(boxes) || 0) * (Number(box) || 0);
        const group = await getLotsTogether(String(now('inward_lot_id')));
        const before = group.some((l) => l.inward_lot_id === original.inward_lot_id) ? kg(original.boxes, original.box_kg) : 0;
        const no = refusedPacking(group, Math.round((kg(now('boxes'), now('box_kg')) - before) * 100) / 100);
        if (no) {
          // Room for this row: what is left plus what it holds already.
          setSaveError(overPackedText(group, { ...no, roomKg: Math.round((no.roomKg + before) * 100) / 100 }, t));
          return;
        }
      }
      // Rounds first: they reset the totals and net weight; the other fields
      // (a new empty crate weight, say) then work out net from those totals.
      if (roundsChanged && filledRounds) await replaceWeighRounds(id, filledRounds, note.trim() || null);
      await applyRecordEdit(schema, id, changes, note.trim() || null);
      await sync.refreshPendingCount();
      setSaved(changeCount);
      if (sync.isOnline) sync.syncNow();
    } catch (e) {
      setSaveError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  if (saved !== null) {
    return <SavedState message={t('edit.saved', { n: saved })} onDone={() => onDone(true)} doneLabel={t('edit.done')} />;
  }

  if (missing) {
    return (
      <>
        <Page surface>
          <PageTitle title={t(schema.titleKey)} description={label} />
          <Text style={[TYPE.body, { color: colors.textMuted }]}>{t('trace.missing')}</Text>
        </Page>
        <ActionBar>
          <PrimaryButton label={t('nav.back')} onPress={() => onDone(false)} variant="outline" style={actionBarButton} />
        </ActionBar>
      </>
    );
  }

  if (!original) return null;

  // A lot code already in use is shown at once; other problems after Save.
  const err = (col: string) =>
    showErrors || takenCols.some((u) => u.f.col === col) ? errors[col] : undefined;

  return (
    <>
      <Page surface>
        <PageTitle title={t(schema.titleKey)} description={label} />
        {schema.fields.map((f) => {
          if (f.onlyIfSet) {
            const had = original[f.col];
            if (had === null || had === undefined || had === '') return null;
          }
          if (rounds && f.fromRounds) {
            // Shown once, where the first total box would have been.
            if (f.col !== schema.fields.find((x) => x.fromRounds)?.col) return null;
            return (
              <React.Fragment key="rounds">
                <Text style={[TYPE.label, { color: colors.text, marginBottom: SPACING.sm }]}>{t('weightSlip.rounds')}</Text>
                <WeighRoundsField
                  rounds={rounds}
                  onChange={setRounds}
                  tareKg={Number.isFinite(tareKg) ? tareKg : null}
                  deductionPct={deductionPct}
                  error={showErrors || roundsNetError ? roundsError : undefined}
                />
              </React.Fragment>
            );
          }
          const v = values[f.col];
          const common = { label: t(f.labelKey), required: f.required };
          switch (f.type) {
            case 'datetime':
              if (f.startsEmpty && !(v instanceof Date)) {
                return (
                  <PrimaryButton
                    key={f.col}
                    label={t('edit.addDate', { what: t(f.labelKey) })}
                    onPress={() => set(f.col, new Date())}
                    variant="outline"
                    style={{ marginBottom: SPACING.md }}
                  />
                );
              }
              return (
                <DateTimeField
                  key={f.col}
                  {...common}
                  value={v instanceof Date ? v : new Date()}
                  onChange={(d) => set(f.col, d)}
                  error={err(f.col)}
                />
              );
            case 'date':
              // Not known yet: nothing is shown as if it were a date.
              if (f.startsEmpty && !(v instanceof Date)) {
                return (
                  <PrimaryButton
                    key={f.col}
                    label={t('edit.addDate', { what: t(f.labelKey) })}
                    onPress={() => set(f.col, new Date())}
                    variant="outline"
                    style={{ marginBottom: SPACING.md }}
                  />
                );
              }
              return (
                <DateField key={f.col}
                  {...common} value={v instanceof Date ? v : new Date()} onChange={(d) => set(f.col, d)} error={err(f.col)} />
              );
            case 'grids':
              return (
                <ChipSelector
                  key={f.col}
                  {...common}
                  options={HOLDING_GRIDS.map((g) => ({ key: g, label: g }))}
                  selected={Array.isArray(v) ? v : []}
                  onChange={(keys) => set(f.col, keys)}
                  multi
                  oneRow
                />
              );
            case 'lot':
              return (
                <SelectField
                  key={f.col}
                  {...common}
                  options={lots.map((l) => ({
                    key: l.inward_lot_id,
                    label: [lotCode(l), l.farmer_full_name].filter(Boolean).join(', '),
                  }))}
                  value={String(v ?? '')}
                  onChange={(key) => set(f.col, key)}
                  error={err(f.col)}
                />
              );
            case 'watchOut': {
              const picked = Array.isArray(v) ? v : [];
              return (
                <ChipSelector
                  key={f.col}
                  {...common}
                  options={WATCH_OUT_OPTIONS.map((o) => ({ key: o.key, label: t(o.labelKey) }))}
                  selected={picked}
                  onChange={(keys) => {
                    const key = keys.find((k) => !picked.includes(k)) ?? picked.find((k) => !keys.includes(k));
                    if (key) set(f.col, toggleWatchOut(picked, key));
                  }}
                  multi
                />
              );
            }
            case 'multi': {
              const picked = Array.isArray(v) ? v : [];
              return (
                <ChipSelector
                  key={f.col}
                  {...common}
                  options={(f.options ?? []).map((o) => ({ key: o.key, label: t(o.labelKey) }))}
                  selected={picked}
                  onChange={(keys) => {
                    // "None" and real choices don't go together: the last tap wins.
                    const added = keys.find((k) => !picked.includes(k));
                    set(f.col, added === 'NONE' ? ['NONE'] : keys.filter((k) => k !== 'NONE'));
                  }}
                  multi
                />
              );
            }
            case 'packingOrder':
              return (
                <SelectField
                  key={f.col}
                  {...common}
                  options={[
                    { key: '', label: t('order.none') },
                    ...orders.map((o) => ({
                      key: o.packing_order_id,
                      label: [orderName(o), boxText(o, (s) => t(`order.style.${s}`).toLowerCase())].filter(Boolean).join(', '),
                    })),
                  ]}
                  value={String(v ?? '')}
                  onChange={(key) => set(f.col, key)}
                  error={err(f.col)}
                />
              );
            case 'choice':
              return (
                <SelectField
                  key={f.col}
                  {...common}
                  options={(f.options ?? []).map((o) => ({ key: o.key, label: t(o.labelKey) }))}
                  value={String(v ?? '')}
                  onChange={(key) => set(f.col, key)}
                  error={err(f.col)}
                />
              );
            case 'grade':
              return (
                <SelectField
                  key={f.col}
                  {...common}
                  options={GRADE_OPTIONS.map((o) => ({ key: o.key, label: t(o.labelKey) }))}
                  value={String(v ?? '')}
                  onChange={(key) => set(f.col, key)}
                  placeholder={t('edit.notSet')}
                  error={err(f.col)}
                />
              );
            default:
              return (
                <TextInputField
                  key={f.col}
                  {...common}
                  recent={f.recent}
                  value={String(v ?? '')}
                  onChangeText={(s) => set(f.col, s)}
                  maxLength={f.type === 'containerNo' ? 11 : f.maxLength}
                  keyboardType={f.type === 'int' ? 'number-pad' : f.type === 'decimal' ? 'decimal-pad' : 'default'}
                  autoCapitalize={f.upper || f.type === 'containerNo' ? 'characters' : 'sentences'}
                  error={err(f.col)}
                />
              );
          }
        })}
        <TextInputField label={t('edit.reason')} hint={t('edit.reasonHint')} value={note} onChangeText={setNote} maxLength={200} />
        {saveError ? <FieldError error={saveError} /> : null}
        {kind !== 'shipping' && <DeleteRecord table={schema.table} id={id} onDeleted={() => onDone(true)} />}
      </Page>
      <ActionBar>
        <PrimaryButton label={t('nav.back')} onPress={() => onDone(false)} variant="outline" style={actionBarButton} />
        <PrimaryButton
          label={changeCount ? t('edit.save', { n: changeCount }) : t('edit.noChanges')}
          onPress={save}
          loading={saving}
          disabled={changeCount === 0}
          style={actionBarButton}
        />
      </ActionBar>
    </>
  );
}
