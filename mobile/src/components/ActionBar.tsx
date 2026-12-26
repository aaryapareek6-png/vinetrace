// Fixed bar at the bottom of multi-step forms: Back on the left, the main
// action on the right. Flat, separated from the form by a hairline.

import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { useI18n } from '../i18n/I18nContext';
import { CONTENT_MAX_WIDTH, SPACING, TYPE } from '../theme/tokens';

interface Props {
  children: React.ReactNode;
  /**
   * The main button is pale because required boxes are empty. Says so, so
   * nobody is left tapping a button that does nothing.
   */
  missing?: boolean;
}

export function ActionBar({ children, missing }: Props) {
  const { colors } = useTheme();
  const { t } = useI18n();
  return (
    <View style={[styles.bar, { backgroundColor: colors.surface, borderTopColor: colors.border }]}>
      {missing ? (
        <Text accessibilityLiveRegion="polite" style={[TYPE.small, styles.hint, { color: colors.statusPendingText }]}>
          {t('nav.fillStarred')}
        </Text>
      ) : null}
      <View style={styles.row}>{children}</View>
    </View>
  );
}

/** Empty slot that keeps the main action on the right when there is no Back. */
export function ActionBarSpacer() {
  return <View style={styles.spacer} />;
}

const styles = StyleSheet.create({
  bar: { borderTopWidth: 1, alignItems: 'center' },
  row: {
    width: '100%',
    maxWidth: CONTENT_MAX_WIDTH,
    flexDirection: 'row',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm + 4,
  },
  spacer: { flex: 1 },
  hint: { width: '100%', maxWidth: CONTENT_MAX_WIDTH, paddingHorizontal: SPACING.md, paddingTop: SPACING.sm },
});

/** Style for each button inside ActionBar so they share the width. */
export const actionBarButton = { flex: 1 } as const;
