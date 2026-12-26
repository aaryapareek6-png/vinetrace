// New packing order: what to pack for a container, set ahead by the owner.
// Buyer, country and at least one box are needed. Several boxes can be tapped at
// once (owner, 23 Dec 2026): each is saved as its own row, with its own size and
// targets, so what is packed is counted per box. The rest can be added later
// through Correct (the container number often comes last).

import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { useI18n } from '../../i18n/I18nContext';
import { Page } from '../../components/Page';
import { PageTitle } from '../../components/PageTitle';
import { TextInputField } from '../../components/TextInputField';
import { DateField } from '../../components/DateField';
import { ChipSelector } from '../../components/ChipSelector';
import { PrimaryButton } from '../../components/PrimaryButton';
import { FieldError } from '../../components/FieldLabel';
import { ActionBar, actionBarButton } from '../../components/ActionBar';
import { useSaveCheck } from '../../components/SaveCheck';
import { SPACING, TYPE } from '../../theme/tokens';
import { getPackingOrders, insertPackingOrders } from '../../lib/db';
import { CONTAINER_NO } from '../../lib/editing';
import { PACK_STYLES, PackStyle } from '../../lib/packing';
import { PACK_CHOICES, packLabel } from '../../lib/lotPlan';
import { packKind } from '../../lib/packs';
import { boxKgFromText } from '../../lib/stock';
import { formatDisplayDate } from '../../lib/format';
import { newSurveyId } from '../../lib/id';
import { parseNumeric } from '../../lib/validation';
import { FormScope, useDraft } from '../../lib/useDraft';
import { SyncEngineState } from '../../lib/useSyncEngine';
import { workNow } from '../../lib/clock';

interface Props {
  sync: SyncEngineState;
  onDone: () => void;
}

const OTHER = 'OTHER';
interface BoxDetail {
  size: string;
  pallets: string;
  boxes: string;
}
const EMPTY: BoxDetail = { size: '', pallets: '', boxes: '' };

function toDateString(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function PackingOrderForm({ sync, onDone }: Props) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const [buyer, setBuyer] = useState('');
  const [country, setCountry] = useState('');
  /** '5 kg punnet'... (PACK_CHOICES), and 'OTHER' for one that is typed. */
  const [picked, setPicked] = useState<string[]>([]);
  const [details, setDetails] = useState<Record<string, BoxDetail>>({});
  const [boxLabel, setBoxLabel] = useState('');
  const [boxKg, setBoxKg] = useState('');
  const [style, setStyle] = useState<PackStyle | ''>('');
  const [hasDue, setHasDue] = useState(false);
  const [due, setDue] = useState(() => workNow());
  const [containerNumber, setContainerNumber] = useState('');
  const [notes, setNotes] = useState('');
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);

  const keep = useDraft(
    { key: 'packingOrder', titleKey: 'todo.packingOrder', detail: [buyer.trim(), country.trim()].filter(Boolean).join(', '), open: { kind: 'newOrder' } },
    { buyer, country, picked, details, boxLabel, boxKg, style, hasDue, due, containerNumber, notes },
    (v) => {
      setBuyer(v.buyer);
      setCountry(v.country);
      setPicked(v.picked ?? []);
      setDetails(v.details ?? {});
      setBoxLabel(v.boxLabel);
      setBoxKg(v.boxKg);
      setStyle(v.style);
      setHasDue(v.hasDue);
      setDue(new Date(v.due));
      setContainerNumber(v.containerNumber);
      setNotes(v.notes);
    },
  );

  const number = containerNumber.trim().toUpperCase().replace(/\s/g, '');
  const other = picked.includes(OTHER);
  const otherKg = parseNumeric(boxKg);
  // Always in the same order, however they were tapped.
  const chosen = [...PACK_CHOICES, OTHER].filter((p) => picked.includes(p));
  const detail = (p: string, patch: Partial<BoxDetail>) => setDetails((d) => ({ ...d, [p]: { ...EMPTY, ...d[p], ...patch } }));
  const errors = {
    buyer: buyer.trim() ? undefined : t('order.errorBuyer'),
    country: country.trim() ? undefined : t('order.errorCountry'),
    box: !picked.length || (other && !boxLabel.trim()) ? t('order.errorBox') : undefined,
    boxKg: other && boxKg.trim() && !(otherKg !== null && otherKg > 0) ? t('rejects.errorNumber') : undefined,
    container: number && !CONTAINER_NO.test(number) ? t('container.errorNumberFormat') : undefined,
  };
  const valid = Object.values(errors).every((e) => !e);

  const check = useSaveCheck();
  const warnings = async (): Promise<string[]> => {
    const w: string[] = [];
    if (hasDue && toDateString(due) < toDateString(workNow())) w.push(t('check.orderDuePast', { date: formatDisplayDate(due) }));
    if (number) {
      const open = await getPackingOrders(true);
      if (open.some((o) => o.container_number === number)) w.push(t('check.orderContainerUsed', { number }));
    }
    return w;
  };

  const trySave = () => {
    if (!valid) {
      setShowErrors(true);
      return;
    }
    if (saving) return;
    return check.run(warnings, save);
  };

  const save = async () => {
    setSaving(true);
    try {
      const whole = (s: string) => {
        const n = parseNumeric(s);
        return n !== null && n > 0 ? Math.round(n) : null;
      };
      const now = new Date().toISOString();
      await insertPackingOrders(chosen.map((p) => ({
        packing_order_id: newSurveyId(),
        buyer: buyer.trim(),
        country: country.trim(),
        box_kg: p === OTHER ? otherKg : boxKgFromText(p),
        box_label: p === OTHER ? boxLabel.trim() : null,
        pack_style: p === OTHER ? style || null : packKind(p),
        target_pallets: whole(details[p]?.pallets ?? ''),
        target_boxes: whole(details[p]?.boxes ?? ''),
        due_date: hasDue ? toDateString(due) : null,
        dispatch_id: null,
        container_number: number || null,
        notes: notes.trim() || null,
        size_code: details[p]?.size.trim().toUpperCase() || null,
        status: 'OPEN' as const,
        sync_status: 'PENDING_SYNC' as const,
        created_at: now,
      })));
      await keep.done();
      await sync.refreshPendingCount();
      if (sync.isOnline) sync.syncNow();
      onDone();
    } finally {
      setSaving(false);
    }
  };

  const err = (k: keyof typeof errors) => (showErrors ? errors[k] : undefined);

  return (
    <FormScope draft={keep}>
      <Page surface>
        <PageTitle title={t('order.newTitle')} description={t('order.newDescription')} />
        <TextInputField label={t('order.buyer')} recent="orderBuyer" value={buyer} onChangeText={setBuyer} maxLength={128} required error={err('buyer')} />
        <TextInputField label={t('order.country')} recent="destination" value={country} onChangeText={setCountry} maxLength={64} required error={err('country')} />
        <ChipSelector
          label={t('order.boxes')}
          hint={t('order.boxesHint')}
          options={[...PACK_CHOICES.map((p) => ({ key: p as string, label: packLabel(p, t) })), { key: OTHER, label: t('order.boxOther') }]}
          selected={picked}
          onChange={setPicked}
          multi
          required
          error={err('box')}
        />
        {chosen.map((p) => {
          const d = details[p] ?? EMPTY;
          return (
            <View key={p} style={[styles.box, { borderTopColor: colors.border }]}>
              <Text accessibilityRole="header" style={[TYPE.heading, styles.boxTitle, { color: colors.text }]}>
                {p === OTHER ? boxLabel.trim() || t('order.boxOtherTitle') : packLabel(p, t)}
              </Text>
              {p === OTHER && (
                <>
                  <TextInputField label={t('order.boxLabel')} hint={t('order.boxLabelHint')} recent="boxLabel" value={boxLabel} onChangeText={setBoxLabel} maxLength={64} required />
                  <TextInputField label={t('order.boxKg')} value={boxKg} onChangeText={setBoxKg} keyboardType="decimal-pad" maxLength={6} error={err('boxKg')} />
                  <ChipSelector
                    label={t('order.packStyle')}
                    options={PACK_STYLES.map((s) => ({ key: s, label: t(`order.style.${s}`) }))}
                    selected={style ? [style] : []}
                    onChange={(keys) => setStyle(keys[0] === style ? '' : ((keys[0] as PackStyle) ?? ''))}
                    oneRow
                  />
                </>
              )}
              <TextInputField label={t('order.size')} hint={t('order.sizeHint')} recent="size" value={d.size} onChangeText={(v) => detail(p, { size: v })} autoCapitalize="characters" maxLength={16} />
              <View style={styles.pair}>
                <View style={styles.flex}>
                  <TextInputField label={t('order.targetPallets')} value={d.pallets} onChangeText={(v) => detail(p, { pallets: v.replace(/\D/g, '') })} keyboardType="number-pad" maxLength={4} />
                </View>
                <View style={styles.flex}>
                  <TextInputField label={t('order.targetBoxes')} value={d.boxes} onChangeText={(v) => detail(p, { boxes: v.replace(/\D/g, '') })} keyboardType="number-pad" maxLength={6} />
                </View>
              </View>
            </View>
          );
        })}
        {chosen.length > 0 && <View style={[styles.box, { borderTopColor: colors.border }]} />}
        {hasDue ? (
          <>
            <DateField label={t('order.dueDate')} value={due} onChange={setDue} />
            <PrimaryButton label={t('order.removeDue')} onPress={() => setHasDue(false)} variant="text" style={styles.under} />
          </>
        ) : (
          <PrimaryButton label={t('order.addDue')} onPress={() => setHasDue(true)} variant="outline" style={styles.gap} />
        )}
        <TextInputField
          label={t('dispatch.containerNumber')}
          hint={t('container.numberHint')}
          value={containerNumber}
          onChangeText={setContainerNumber}
          autoCapitalize="characters"
          maxLength={13}
          error={err('container')}
        />
        <TextInputField label={t('order.notes')} value={notes} onChangeText={setNotes} maxLength={256} multiline />
        {showErrors && !valid && <FieldError error={t('pallet.fixErrors')} />}
      </Page>
      <ActionBar>
        <PrimaryButton label={t('nav.back')} onPress={() => keep.leaveGuard(onDone)} variant="outline" style={actionBarButton} />
        <PrimaryButton label={t('order.save')} onPress={trySave} loading={saving || check.checking} style={actionBarButton} />
      </ActionBar>
      {check.element}
    </FormScope>
  );
}

const styles = StyleSheet.create({
  box: { borderTopWidth: 1, paddingTop: SPACING.md },
  boxTitle: { marginBottom: SPACING.md },
  pair: { flexDirection: 'row', gap: SPACING.sm },
  flex: { flex: 1 },
  gap: { marginBottom: SPACING.lg },
  under: { marginTop: -SPACING.sm, marginBottom: SPACING.md, alignSelf: 'flex-start' },
});
