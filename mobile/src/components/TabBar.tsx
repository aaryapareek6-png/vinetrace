// Bottom tab bar (thumb reach on Android). Outline icon + label; the active
// tab gets a filled icon in the accent colour. Same colour as the header, so
// the app is framed in charcoal like the website's dark sections.

import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeContext';
import { MIN_TAP_TARGET, SPACING, font } from '../theme/tokens';

type IconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];

export interface TabDef {
  key: string;
  label: string;
  icon: IconName;
  activeIcon: IconName;
}

interface Props {
  tabs: TabDef[];
  active: string;
  onChange: (key: string) => void;
}

export function TabBar({ tabs, active, onChange }: Props) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <View
      accessibilityRole="tablist"
      style={[
        styles.wrap,
        {
          backgroundColor: colors.headerBackground,
          borderTopColor: colors.headerBorder,
          paddingBottom: insets.bottom,
        },
      ]}
    >
      {tabs.map((tab) => {
        const isActive = tab.key === active;
        const color = isActive ? colors.headerAccent : colors.headerTextMuted;
        return (
          <Pressable
            key={tab.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: isActive }}
            accessibilityLabel={tab.label}
            onPress={() => onChange(tab.key)}
            style={({ pressed }) => [styles.tab, pressed && { backgroundColor: 'rgba(127,127,127,0.18)' }]}
          >
            <MaterialCommunityIcons name={isActive ? tab.activeIcon : tab.icon} size={24} color={color} />
            <Text style={[styles.label, font(isActive ? 'strong' : 'regular'), { color }]} numberOfLines={1}>
              {tab.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', borderTopWidth: 1 },
  tab: {
    flex: 1,
    minHeight: MIN_TAP_TARGET + 8,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: SPACING.xs + 2,
    gap: 2,
  },
  label: { fontSize: 12 },
});
