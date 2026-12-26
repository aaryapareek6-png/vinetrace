// Nothing typed is lost. Every form keeps what you type in a draft on this
// phone (form_drafts table), written a moment after each change and again
// when the form closes. Coming back to the form brings it all back, with a
// strip on top saying so and a "Start fresh" button. Back on a form with
// unsaved typing asks first: keep it for later, throw it away, or stay.
// Unfinished forms are listed on Home under "To do now".
//
// How a form uses it:
//   const draft = useDraft(info, { vehicle, crates, ... }, (v) => { setVehicle(v.vehicle); ... });
//   <FormScope draft={draft}> ...form... </FormScope>
//   Back:  onPress={() => draft.leaveGuard(onDone)}
//   After a successful save:  await draft.done();
//
// "Typed something" means: the form's values differ from what they were
// just before the person first touched the form. Values the form fills in
// by itself (suggested lot number, last signer...) arrive before that, so a
// form opened and left untouched never leaves a draft behind.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { useI18n } from '../i18n/I18nContext';
import { PrimaryButton } from '../components/PrimaryButton';
import { FocusChainProvider } from '../components/FocusChain';
import { CONTENT_MAX_WIDTH, RADIUS, SPACING, TYPE } from '../theme/tokens';
import { deleteDraft, getDraft, saveDraft } from './db';
import { formatTimeOrTimestamp } from './format';
import { ColdChainStage } from './types';
import type { PipelineStageKey } from '../screens/review/stages';

/** Where Home's "To do now" line takes you to finish this form. */
export type DraftOpen =
  | { kind: 'stage'; stage: PipelineStageKey; surveyId: string; target?: { id: string; label: string } }
  // finishId: the pre-cooling round to finish (stage 4).
  | { kind: 'cold'; palletId: string; label: string; stage: ColdChainStage; finishId?: string }
  | { kind: 'survey' }
  | { kind: 'newPallet' }
  | { kind: 'newContainer' }
  | { kind: 'newOrder' }
  | { kind: 'dayRejects'; date?: string }
  | { kind: 'lab'; surveyId: string }
  | { kind: 'harvest'; surveyId: string };

export interface DraftInfo {
  /** Same key as the form's to-do line where there is one (e.g. "slip:<harvest id>"). */
  key: string;
  /** The job, e.g. 'todo.weightSlip'. */
  titleKey: string;
  /** Who or what it is for, e.g. "Trip 2, Ramesh Pawar". */
  detail: string;
  open: DraftOpen;
}

export interface DraftHandle {
  /** When the values shown were brought back from a draft (null if not). */
  restoredAt: string | null;
  onTouch: () => void;
  /** Throw the draft away and empty the form again. */
  discard: () => void;
  /** Call after the record is saved: the draft is no longer needed. */
  done: () => Promise<void>;
  /** For a form that starts over after saving (field survey): watch for typing again. */
  restart: () => void;
  /** Run leave() now, or first ask if there is unsaved typing. */
  leaveGuard: (leave: () => void) => void;
  asking: boolean;
  keepAndLeave: () => void;
  throwAwayAndLeave: () => void;
  stay: () => void;
}

// Dates survive the trip through JSON.
function replacer(this: Record<string, unknown>, k: string, v: unknown) {
  const raw = this[k];
  return raw instanceof Date ? { __date: raw.toISOString() } : v;
}
function reviver(_k: string, v: unknown) {
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    const o = v as Record<string, unknown>;
    if (typeof o.__date === 'string' && Object.keys(o).length === 1) return new Date(o.__date);
  }
  return v;
}

const WRITE_DELAY_MS = 400;

export function useDraft<T>(info: DraftInfo | null | undefined, values: T, restore: (v: T) => void): DraftHandle {
  const key = info?.key ?? null;
  const json = JSON.stringify(values, replacer);

  const infoRef = useRef(info);
  infoRef.current = info;
  const restoreRef = useRef(restore);
  restoreRef.current = restore;
  const latest = useRef(json);
  latest.current = json;

  const touched = useRef(false);
  const baseline = useRef(json);
  // Until first touched, the form's own changes (defaults loading) move the baseline.
  if (!touched.current) baseline.current = json;

  const stored = useRef<string | null>(null); // what form_drafts holds now
  const pending = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const finished = useRef(false);
  const leaveFn = useRef<(() => void) | null>(null);

  const [loaded, setLoaded] = useState(false);
  const [restoredAt, setRestoredAt] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);

  const isDirty = () => touched.current && latest.current !== baseline.current;

  const write = useCallback(
    (data: string) => {
      const i = infoRef.current;
      if (!key || !i || finished.current) return;
      stored.current = data;
      saveDraft({ draft_key: key, title_key: i.titleKey, detail: i.detail, open_json: JSON.stringify(i.open), data }).catch(
        // eslint-disable-next-line no-console
        (e) => console.warn('Draft not kept', e),
      );
    },
    [key],
  );

  const cancelTimer = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    pending.current = null;
  };

  // Bring back a draft on opening.
  useEffect(() => {
    if (!key) {
      setLoaded(true);
      return;
    }
    let alive = true;
    getDraft(key)
      .then((row) => {
        if (!alive) return;
        if (row) {
          touched.current = true;
          stored.current = row.data;
          restoreRef.current(JSON.parse(row.data, reviver) as T);
          setRestoredAt(row.updated_at);
        }
      })
      .catch(() => undefined)
      .finally(() => alive && setLoaded(true));
    return () => {
      alive = false;
    };
  }, [key]);

  // Keep it as you type.
  useEffect(() => {
    if (!key || !loaded || finished.current) return;
    cancelTimer();
    if (isDirty()) {
      if (json === stored.current) return;
      pending.current = json;
      timer.current = setTimeout(() => {
        pending.current = null;
        timer.current = null;
        write(json);
      }, WRITE_DELAY_MS);
    } else if (stored.current !== null) {
      // Typed, then emptied again: nothing left to keep.
      stored.current = null;
      deleteDraft(key).catch(() => undefined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [json, loaded, key]);

  // Closing the form (tab switch, Back, app closing): write what's waiting.
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
      if (pending.current !== null && !finished.current) write(pending.current);
    },
    [write],
  );

  const flush = () => {
    const waiting = pending.current;
    cancelTimer();
    if (isDirty() && !finished.current && (waiting !== null || latest.current !== stored.current)) write(latest.current);
  };

  const remove = async () => {
    cancelTimer();
    stored.current = null;
    if (key) await deleteDraft(key).catch(() => undefined);
  };

  return {
    restoredAt,
    onTouch: () => {
      if (!finished.current) touched.current = true;
    },
    discard: () => {
      remove();
      touched.current = false;
      setRestoredAt(null);
      restoreRef.current(JSON.parse(baseline.current, reviver) as T);
    },
    done: async () => {
      finished.current = true;
      touched.current = false;
      setRestoredAt(null);
      await remove();
    },
    restart: () => {
      finished.current = false;
      touched.current = false;
    },
    leaveGuard: (leave) => {
      if (!key || finished.current || !isDirty()) {
        leave();
        return;
      }
      leaveFn.current = leave;
      setAsking(true);
    },
    asking,
    keepAndLeave: () => {
      flush();
      setAsking(false);
      leaveFn.current?.();
    },
    throwAwayAndLeave: () => {
      finished.current = true;
      remove();
      setAsking(false);
      leaveFn.current?.();
    },
    stay: () => setAsking(false),
  };
}

/**
 * Wraps a form: notices the first touch, shows the "brought back" strip on
 * top and the leave question when asked, and lets the keyboard's Next key
 * move down the form's boxes (FocusChain).
 */
export function FormScope({ draft, children }: { draft: DraftHandle; children: React.ReactNode }) {
  const { colors } = useTheme();
  const { t } = useI18n();
  return (
    <View
      style={styles.flex}
      onStartShouldSetResponderCapture={() => {
        draft.onTouch();
        return false;
      }}
    >
      {draft.restoredAt && (
        <View style={[styles.banner, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
          <View style={styles.bannerRow}>
            <Text style={[TYPE.small, styles.bannerText, { color: colors.text }]}>
              {t('draft.restored', { time: formatTimeOrTimestamp(draft.restoredAt) })}
            </Text>
            <Pressable accessibilityRole="button" onPress={draft.discard} hitSlop={8} style={styles.bannerBtn}>
              <Text style={[TYPE.bodyStrong, { color: colors.primary }]}>{t('draft.startFresh')}</Text>
            </Pressable>
          </View>
        </View>
      )}
      <FocusChainProvider>{children}</FocusChainProvider>
      <Modal visible={draft.asking} transparent animationType="fade" onRequestClose={draft.stay}>
        <View style={styles.backdrop}>
          <View style={[styles.dialog, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Text accessibilityRole="header" style={[TYPE.heading, { color: colors.text }]}>
              {t('draft.leaveTitle')}
            </Text>
            <Text style={[TYPE.body, { color: colors.text }]}>{t('draft.leaveBody')}</Text>
            <PrimaryButton label={t('draft.keepAndLeave')} onPress={draft.keepAndLeave} />
            <PrimaryButton label={t('draft.throwAway')} onPress={draft.throwAwayAndLeave} variant="outline" />
            <PrimaryButton label={t('draft.stay')} onPress={draft.stay} variant="text" />
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  banner: { borderBottomWidth: 1, alignItems: 'center' },
  bannerRow: {
    width: '100%',
    maxWidth: CONTENT_MAX_WIDTH,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
  },
  bannerText: { flex: 1 },
  bannerBtn: { paddingVertical: SPACING.xs, paddingHorizontal: SPACING.xs },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center', padding: SPACING.lg },
  dialog: { width: '100%', maxWidth: 420, borderWidth: 1, borderRadius: RADIUS.md, padding: SPACING.lg, gap: SPACING.md },
});
