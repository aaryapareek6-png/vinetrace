// Scrollable page body. Replaces the old SectionCard: content sits directly
// on the page, not inside a raised card. On a wide screen (laptop browser)
// the content column is capped at CONTENT_MAX_WIDTH and centred so forms
// don't stretch edge to edge.
//
// Phone keyboard: newer Android draws the app under the keyboard instead of
// shrinking it, so while the keyboard is up the page adds that much room at
// the bottom (everything can be scrolled to) and scrolls the box being typed
// in to just above the keyboard. Text boxes ask for that through PageContext.

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, Platform, ScrollView, StyleSheet, TextInput, View, ViewStyle, type ScrollViewInstance } from 'react-native';
import { scrollToReveal } from '../lib/keyboardRoom';
import { useTheme } from '../theme/ThemeContext';
import { CONTENT_MAX_WIDTH, RADIUS, SPACING } from '../theme/tokens';

interface Props {
  children: React.ReactNode;
  /** Forms: the content sits in one white card on the grey page (2026-12-16 restyle, same as Home). */
  surface?: boolean;
  /** No horizontal padding: for full-bleed lists that draw their own rows. */
  flush?: boolean;
  refreshControl?: React.ComponentProps<typeof ScrollView>['refreshControl'];
  style?: ViewStyle;
}

type Measurable = { measureInWindow: (cb: (x: number, y: number, w: number, h: number) => void) => void };

/** Lets a text box ask its page to keep it above the keyboard. */
const PageContext = createContext<{ reveal: (box: Measurable | null) => void } | null>(null);
export const usePage = () => useContext(PageContext);

export function Page({ children, surface, flush, refreshControl, style }: Props) {
  const { colors } = useTheme();
  const scrollRef = useRef<ScrollViewInstance>(null);
  const offset = useRef(0);
  const keyboardTop = useRef(0);
  const [keyboardRoom, setKeyboardRoom] = useState(0);

  const reveal = useCallback((box: Measurable | null) => {
    if (!box || keyboardTop.current <= 0) return;
    box.measureInWindow((_x, y, _w, h) => {
      const to = scrollToReveal(y + h, keyboardTop.current, offset.current);
      if (to !== null) scrollRef.current?.scrollTo({ y: to, animated: true });
    });
  }, []);

  useEffect(() => {
    if (Platform.OS === 'web') return undefined;
    const shown = Keyboard.addListener('keyboardDidShow', (e) => {
      keyboardTop.current = e.endCoordinates.screenY;
      setKeyboardRoom(e.endCoordinates.height);
      // Wait for the extra room to be laid out, then bring the tapped box into view.
      setTimeout(() => reveal(TextInput.State.currentlyFocusedInput() as unknown as Measurable | null), 50);
    });
    const hidden = Keyboard.addListener('keyboardDidHide', () => {
      keyboardTop.current = 0;
      setKeyboardRoom(0);
    });
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, [reveal]);

  const context = useMemo(() => ({ reveal }), [reveal]);

  return (
    <PageContext.Provider value={context}>
    <ScrollView
      ref={scrollRef}
      style={[styles.scroll, { backgroundColor: colors.background }]}
      contentContainerStyle={[styles.content, keyboardRoom ? { paddingBottom: keyboardRoom } : null]}
      keyboardShouldPersistTaps="handled"
      refreshControl={refreshControl}
      onScroll={(e) => {
        offset.current = e.nativeEvent.contentOffset.y;
      }}
      scrollEventThrottle={32}
    >
      <View style={[styles.column, flush ? styles.flush : styles.padded, style]}>
        {surface ? (
          <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>{children}</View>
        ) : (
          children
        )}
      </View>
    </ScrollView>
    </PageContext.Provider>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  content: { flexGrow: 1, alignItems: 'center' },
  column: { width: '100%', maxWidth: CONTENT_MAX_WIDTH, paddingBottom: SPACING.xl },
  padded: { paddingHorizontal: SPACING.md, paddingTop: SPACING.md },
  flush: { paddingTop: SPACING.sm },
  card: { borderWidth: 1, borderRadius: RADIUS.md, padding: SPACING.md, paddingBottom: 0 },
});
