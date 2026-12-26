// Full-width list row with a hairline under it. Used for the Home pipeline,
// grower search results, the survey list and search results — anything that
// is "a list of things you can tap". No card, no chevron.

import React from 'react';
import { Pressable, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { MIN_TAP_TARGET, RADIUS, SPACING, TYPE } from '../theme/tokens';

interface Props {
  title: string;
  subtitle?: string;
  /** Right-hand content: a count, a status, a date. */
  right?: React.ReactNode;
  onPress?: () => void;
  /** Extra content under the title line (actions, an inline form). */
  children?: React.ReactNode;
  accessibilityLabel?: string;
  /** Draw a top rule too (first row of a group). */
  first?: boolean;
  /** Regular-weight title (menu-style lists); default is semibold (record lists). */
  plain?: boolean;
  /** A button under the row that is not part of the row's own tap area
   *  (a button can't sit inside another button). */
  footer?: React.ReactNode;
}

export function ListRow({ title, subtitle, right, onPress, children, accessibilityLabel, first, plain, footer }: Props) {
  const { colors } = useTheme();

  const content = (
    <>
      <View style={styles.line}>
        <View style={styles.text}>
          <Text style={[plain ? TYPE.body : TYPE.bodyStrong, { color: colors.text }]}>{title}</Text>
          {subtitle ? <Text style={[TYPE.small, styles.subtitle, { color: colors.textMuted }]}>{subtitle}</Text> : null}
        </View>
        {right != null ? <View style={styles.right}>{right}</View> : null}
      </View>
      {children}
    </>
  );

  const rowStyle = [
    styles.row,
    { backgroundColor: colors.surface, borderBottomColor: colors.border },
    first && { borderTopWidth: 1, borderTopColor: colors.border },
  ];

  if (!onPress) return <View style={rowStyle}>{content}{footer}</View>;

  if (footer) {
    // The tap area stretches to the row's edges; the footer sits below it.
    return (
      <View style={rowStyle}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={accessibilityLabel}
          onPress={onPress}
          style={({ pressed }) => [styles.tapArea, pressed && { backgroundColor: colors.pressed }]}
        >
          {content}
        </Pressable>
        {footer}
      </View>
    );
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={({ pressed }) => [rowStyle, pressed && { backgroundColor: colors.pressed }]}
    >
      {content}
    </Pressable>
  );
}

/**
 * Card around a group of rows or detail lines, as on Home: inset from the
 * screen edge, hairline border, small radius. The rows keep their own
 * dividers; the card clips the outer ones so no line doubles up.
 * padded adds side padding for KeyValueRow lines.
 */
export function ListGroup({ children, padded, style }: { children: React.ReactNode; padded?: boolean; style?: ViewStyle }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.group, { backgroundColor: colors.surface, borderColor: colors.border }, style]}>
      <View style={[styles.groupInner, padded && styles.groupPadded]}>{children}</View>
    </View>
  );
}

/** Plain heading above a group of rows. Sentence case, not an all-caps label. */
export function ListSectionHeading({ title }: { title: string }) {
  const { colors } = useTheme();
  return (
    <Text accessibilityRole="header" style={[TYPE.label, styles.heading, { color: colors.textMuted }]}>
      {title}
    </Text>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: MIN_TAP_TARGET + 4,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm + 4,
    borderBottomWidth: 1,
    justifyContent: 'center',
  },
  line: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md },
  tapArea: {
    marginHorizontal: -SPACING.md,
    marginTop: -(SPACING.sm + 4),
    paddingHorizontal: SPACING.md,
    paddingTop: SPACING.sm + 4,
  },
  text: { flex: 1 },
  subtitle: { marginTop: 2 },
  right: { alignItems: 'flex-end' },
  heading: { paddingHorizontal: SPACING.md, paddingTop: SPACING.lg, paddingBottom: SPACING.sm },
  group: { marginHorizontal: SPACING.md, borderWidth: 1, borderRadius: RADIUS.md, overflow: 'hidden' },
  // -1 margins hide the first row's top rule and the last row's bottom rule.
  groupInner: { marginTop: -1, marginBottom: -1 },
  groupPadded: { paddingHorizontal: SPACING.md },
});
