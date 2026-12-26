import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { SPACING, TYPE } from '../theme/tokens';

interface Props {
  title: string;
  /** One plain sentence under the title, when the screen needs context. */
  description?: string;
}

export function PageTitle({ title, description }: Props) {
  const { colors } = useTheme();
  return (
    <View style={styles.wrap}>
      <Text accessibilityRole="header" style={[TYPE.title, { color: colors.text }]}>
        {title}
      </Text>
      {description ? (
        <Text style={[TYPE.small, styles.description, { color: colors.textMuted }]}>{description}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: SPACING.lg },
  description: { marginTop: SPACING.xs },
});
