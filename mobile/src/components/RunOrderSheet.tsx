// Which lot goes first, second, third (owner, 25 Dec 2026): tap the lots in the
// order they go. Tapping one again takes it out. Lots not tapped follow after.

import React, { useState } from 'react';
import { useI18n } from '../i18n/I18nContext';
import { FormSheet } from './FormSheet';
import { ListGroup, ListRow } from './ListRow';
import { ScrollView, StyleSheet, Text } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { TABULAR, TYPE } from '../theme/tokens';

interface Props {
  lots: Array<{ id: string; label: string; turn: number | null }>;
  onCancel: () => void;
  onSave: (ordered: string[]) => Promise<void>;
}

export function RunOrderSheet({ lots, onCancel, onSave }: Props) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const [order, setOrder] = useState(() => lots.filter((l) => l.turn !== null).map((l) => l.id));
  const [saving, setSaving] = useState(false);
  const save = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await onSave(order);
    } finally {
      setSaving(false);
    }
  };
  return (
    <FormSheet
      visible
      title={t('runOrder.title')}
      description={t('runOrder.hint')}
      saveLabel={t('runOrder.save')}
      saving={saving}
      onCancel={onCancel}
      onSave={save}
      // Always there: if it came and went, the list would move under the finger.
      extra={{ label: t('runOrder.clear'), onPress: () => setOrder([]) }}
    >
      <ScrollView style={styles.list}>
      <ListGroup>
        {lots.map((l, i) => {
          const n = order.indexOf(l.id) + 1;
          return (
            <ListRow
              key={l.id}
              first={i === 0}
              title={l.label}
              accessibilityLabel={n ? `${n}. ${l.label}` : l.label}
              plain
              right={<Text style={[TYPE.heading, TABULAR, { color: colors.text }]}>{n || ''}</Text>}
              onPress={() => setOrder((o) => (o.includes(l.id) ? o.filter((x) => x !== l.id) : [...o, l.id]))}
            />
          );
        })}
      </ListGroup>
      </ScrollView>
    </FormSheet>
  );
}

const styles = StyleSheet.create({ list: { maxHeight: 360, flexGrow: 0 } });
