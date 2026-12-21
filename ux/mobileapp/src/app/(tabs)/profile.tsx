import DateTimePicker from '@react-native-community/datetimepicker';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAccount } from '@/account/useAccount';
import { languageName, useDictationLanguage } from '@/capture/dictationLanguage';
import { ChevronIcon, ProfileIcon } from '@/components/icons';
import {
  defaultReminder,
  formatReminderTime,
  saveReminder,
  turnReminderOn,
  useDailyReminder,
  type DailyReminder,
} from '@/reminders/dailyReminder';
import { longestGapName, percent, revisionSettings } from '@/revise/revision';
import { aiModeNames } from '@/settings/aiModes';
import { aiMode, changeSettings, documentsToPush, type Database } from '@memorylab/storage';
import { useContent, useWrite } from '@/storage/useContent';
import { fonts, useColors, useIsTablet } from '@/theme';
import { themeNames, useThemeChoice } from '@/themeChoice';

const unsyncedCount = (db: Database, userId: string) => documentsToPush(db, userId).length;

export default function ProfileScreen() {
  const colors = useColors();
  const isTablet = useIsTablet();
  const router = useRouter();
  const { user, signOut } = useAccount();
  const unsynced = useContent(unsyncedCount);
  const { sessionLimit, targetRecall, longestGapDays, forgotButton } = useContent(revisionSettings);
  const mode = useContent(aiMode);
  const write = useWrite();
  const dictationLanguage = useDictationLanguage();
  const dictationLanguageShown =
    dictationLanguage === null ? 'Couldn’t read' : dictationLanguage && languageName(dictationLanguage);
  const theme = useThemeChoice();
  const themeShown = theme === null ? 'Couldn’t read' : theme && themeNames[theme];
  const [warning, setWarning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setFailed(false);
    try {
      await action();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  function askToSignOut() {
    if (unsynced > 0) setWarning(true);
    else void run(signOut);
  }

  const dividedRow = [styles.row, styles.divided, { borderTopColor: colors.divider }];

  return (
    <SafeAreaView
      edges={isTablet ? ['top', 'bottom', 'right'] : ['top']}
      style={[styles.screen, { backgroundColor: colors.background }]}
    >
      <ScrollView contentContainerStyle={[styles.content, !isTablet && styles.clearOfPlus]}>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}>
          Profile
        </Text>

        <View style={[styles.card, styles.who, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={[styles.avatar, { backgroundColor: colors.accentTint }]}>
            <ProfileIcon color={colors.onAccentTint} />
          </View>
          <View style={styles.whoText}>
            <Text style={[styles.name, { color: colors.ink }]}>{user?.name}</Text>
            {user?.email ? <Text style={[styles.email, { color: colors.secondary }]}>{user.email}</Text> : null}
          </View>
        </View>

        <Text accessibilityRole="header" style={[styles.section, { color: colors.secondary }]}>
          Revision
        </Text>
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <DailyReminderRows />
          <ValueRow label="Notes per session" value={String(sessionLimit)} onPress={() => router.push('/notes-per-session')} />
          <ValueRow label="Target recall" value={percent(targetRecall)} onPress={() => router.push('/target-recall')} />
          <ValueRow label="Longest gap" value={longestGapName(longestGapDays)} onPress={() => router.push('/longest-gap')} />
          <View style={[styles.row, styles.valueRow, styles.divided, { borderTopColor: colors.divider }]}>
            <Text style={[styles.rowLabel, styles.grow, { color: colors.ink }]}>Forgot button</Text>
            <Switch
              label="Forgot button"
              on={forgotButton}
              onPress={() => write((db, userId) => changeSettings(db, userId, { forgotButton: !forgotButton }))}
            />
          </View>
        </View>

        <Text accessibilityRole="header" style={[styles.section, { color: colors.secondary }]}>
          AI
        </Text>
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <ValueRow label="AI for new notes" value={aiModeNames[mode]} onPress={() => router.push('/ai-mode')} first />
        </View>

        <Text accessibilityRole="header" style={[styles.section, { color: colors.secondary }]}>
          App
        </Text>
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Dictation language${dictationLanguageShown ? `, ${dictationLanguageShown}` : ''}`}
            onPress={() => router.push('/dictation-language')}
            style={[styles.row, styles.valueRow]}
          >
            <Text style={[styles.rowLabel, styles.grow, { color: colors.ink }]}>Dictation language</Text>
            {dictationLanguageShown && (
              <Text style={[styles.value, { color: colors.secondary }]}>{dictationLanguageShown}</Text>
            )}
            <ChevronIcon color={colors.secondary} />
          </Pressable>
          <ValueRow label="Theme" value={themeShown} onPress={() => router.push('/theme')} />
        </View>

        <Text accessibilityRole="header" style={[styles.section, { color: colors.secondary }]}>
          Account
        </Text>
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          {warning && unsynced > 0 ? (
            <View style={styles.warning}>
              <Text accessibilityRole="alert" style={[styles.warningText, { color: colors.ink }]}>
                {unsynced === 1 ? "1 change on this phone hasn't" : `${unsynced} changes on this phone haven't`} been
                uploaded yet. Signing out deletes {unsynced === 1 ? 'it' : 'them'}.
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Sign out anyway"
                accessibilityState={{ disabled: busy }}
                disabled={busy}
                onPress={() => run(signOut)}
                style={[styles.warningButton, { backgroundColor: colors.dangerFill }]}
              >
                <Text style={[styles.buttonLabel, { color: colors.onDangerFill }]}>Sign out anyway</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Stay signed in"
                onPress={() => setWarning(false)}
                style={[styles.warningButton, { borderColor: colors.border, borderWidth: 1.5 }]}
              >
                <Text style={[styles.buttonLabel, { color: colors.ink }]}>Stay signed in</Text>
              </Pressable>
            </View>
          ) : (
            <>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Sign out"
                accessibilityState={{ disabled: busy }}
                disabled={busy}
                onPress={askToSignOut}
                style={styles.row}
              >
                <Text style={[styles.rowLabel, { color: colors.ink }]}>Sign out</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Delete account…"
                onPress={() => router.push('/delete-account')}
                style={dividedRow}
              >
                <Text style={[styles.rowLabel, styles.bold, { color: colors.danger }]}>Delete account…</Text>
              </Pressable>
            </>
          )}
        </View>
        {failed && (
          <Text accessibilityRole="alert" style={[styles.error, { color: colors.danger }]}>
            Memory Lab couldn't sign you out. Try again.
          </Text>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function ValueRow({
  label,
  value,
  onPress,
  first = false,
}: {
  label: string;
  value: string | undefined;
  onPress: () => void;
  first?: boolean;
}) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={value ? `${label}, ${value}` : label}
      onPress={onPress}
      style={[styles.row, styles.valueRow, !first && [styles.divided, { borderTopColor: colors.divider }]]}
    >
      <Text style={[styles.rowLabel, styles.grow, { color: colors.ink }]}>{label}</Text>
      {value && <Text style={[styles.value, { color: colors.secondary }]}>{value}</Text>}
      <ChevronIcon color={colors.secondary} />
    </Pressable>
  );
}

function DailyReminderRows() {
  const colors = useColors();
  const { reminder, allowed, failed: unscheduled } = useDailyReminder();
  const [refused, setRefused] = useState(false);
  const [failed, setFailed] = useState(false);
  // The time on iOS's wheel, which would jump back while the choice is written.
  const [picking, setPicking] = useState<Date | null>(null);
  const kept = reminder ?? defaultReminder;
  const on = reminder?.on === true && allowed === true && !unscheduled;
  const blocked = allowed === false && (refused || reminder?.on === true);
  const time = formatReminderTime(kept);

  async function keep(change: () => Promise<unknown>) {
    setFailed(false);
    try {
      await change();
    } catch {
      setFailed(true);
    }
  }

  const toggle = (value: boolean) =>
    keep(async () => {
      if (!value) return saveReminder({ ...kept, on: false });
      setRefused(false);
      setRefused(!(await turnReminderOn(kept)));
    });

  const pick = (date: Date) => {
    if (Platform.OS === 'android') setPicking(null);
    else setPicking(date);
    void keep(() => saveReminder({ ...kept, hour: date.getHours(), minute: date.getMinutes() }));
  };

  return (
    <>
      <View style={[styles.row, styles.valueRow]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Reminder time, ${time}`}
          accessibilityState={{ disabled: reminder === undefined }}
          disabled={reminder === undefined}
          onPress={() => setPicking(timeOf(kept))}
          style={[styles.grow, styles.labelled]}
        >
          <Text style={[styles.rowLabel, { color: colors.ink }]}>Daily reminder</Text>
          <Text style={[styles.meta, { color: colors.secondary }]}>{reminder === null ? 'Couldn’t read' : time}</Text>
        </Pressable>
        <Switch label="Daily reminder" on={on} disabled={reminder === undefined} onPress={() => void toggle(!on)} />
      </View>
      {picking && (
        <View style={Platform.OS === 'ios' && [styles.picker, { borderTopColor: colors.divider }]}>
          <DateTimePicker
            mode="time"
            value={picking}
            display={Platform.OS === 'ios' ? 'spinner' : 'default'}
            onValueChange={(_, date) => pick(date)}
            onDismiss={() => setPicking(null)}
          />
          {Platform.OS === 'ios' && (
            <Pressable accessibilityRole="button" onPress={() => setPicking(null)} style={styles.done}>
              <Text style={[styles.rowLabel, { color: colors.link }]}>Done</Text>
            </Pressable>
          )}
        </View>
      )}
      {blocked && (
        <View style={[styles.notice, { borderTopColor: colors.divider }]}>
          <Text style={[styles.noticeText, { color: colors.ink }]}>
            Memory Lab can’t send notifications. Allow them in Settings, then turn this on.
          </Text>
          <Pressable accessibilityRole="button" onPress={() => void Linking.openSettings()} style={styles.noticeLink}>
            <Text style={[styles.rowLabel, { color: colors.link }]}>Open Settings</Text>
          </Pressable>
        </View>
      )}
      {unscheduled && allowed !== false && (
        <Text accessibilityRole="alert" style={[styles.notice, styles.noticeText, { color: colors.danger, borderTopColor: colors.divider }]}>
          {reminder?.on
            ? 'Memory Lab couldn’t schedule the reminder on this phone. Turn it on to try again.'
            : 'Memory Lab couldn’t cancel this phone’s reminders yet. It will try again when you next open the app.'}
        </Text>
      )}
      {failed && (
        <Text accessibilityRole="alert" style={[styles.notice, styles.noticeText, { color: colors.danger, borderTopColor: colors.divider }]}>
          Memory Lab couldn’t keep this choice on the phone. Try again.
        </Text>
      )}
    </>
  );
}

function Switch({ label, on, disabled = false, onPress }: { label: string; on: boolean; disabled?: boolean; onPress: () => void }) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: on, disabled }}
      disabled={disabled}
      hitSlop={8}
      onPress={onPress}
      style={[styles.switch, { backgroundColor: on ? colors.ink : colors.strongBorder }, on && styles.switchOn]}
    >
      <View style={[styles.knob, { backgroundColor: on ? colors.accent : colors.onHero }]} />
    </Pressable>
  );
}

const timeOf = ({ hour, minute }: DailyReminder) => {
  const date = new Date();
  date.setHours(hour, minute, 0, 0);
  return date;
};

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingHorizontal: 20, paddingTop: 16, gap: 14, width: '100%', maxWidth: 560 },
  // The + button floats over the bottom of the scene.
  clearOfPlus: { paddingBottom: 96 },
  title: { fontFamily: fonts.display, fontSize: 30, lineHeight: 36, letterSpacing: -0.6 },
  card: { borderWidth: 1, borderRadius: 18, overflow: 'hidden' },
  who: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 20, paddingVertical: 12, paddingHorizontal: 14 },
  avatar: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  whoText: { flexShrink: 1, gap: 1 },
  name: { fontFamily: fonts.bodyBold, fontSize: 15 },
  email: { fontFamily: fonts.body, fontSize: 13 },
  section: {
    marginTop: 4,
    paddingHorizontal: 4,
    fontFamily: fonts.bodyBold,
    fontSize: 13,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  row: { minHeight: 52, justifyContent: 'center', paddingHorizontal: 14 },
  divided: { borderTopWidth: 1 },
  valueRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start', gap: 8 },
  grow: { flexGrow: 1, flexShrink: 1 },
  value: { fontFamily: fonts.body, fontSize: 15 },
  labelled: { paddingVertical: 8 },
  meta: { fontFamily: fonts.body, fontSize: 12 },
  switch: { width: 52, height: 32, borderRadius: 16, padding: 3, flexDirection: 'row' },
  switchOn: { justifyContent: 'flex-end' },
  knob: { width: 26, height: 26, borderRadius: 13 },
  picker: { borderTopWidth: 1, alignItems: 'center' },
  done: { alignSelf: 'flex-end', minHeight: 44, justifyContent: 'center', paddingHorizontal: 14 },
  notice: { borderTopWidth: 1, paddingHorizontal: 14, paddingVertical: 12, gap: 4 },
  noticeText: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20 },
  noticeLink: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  rowLabel: { fontFamily: fonts.bodySemiBold, fontSize: 15 },
  bold: { fontFamily: fonts.bodyBold },
  warning: { padding: 14, gap: 10 },
  warningText: { fontFamily: fonts.body, fontSize: 15, lineHeight: 22 },
  warningButton: { height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  buttonLabel: { fontFamily: fonts.bodyBold, fontSize: 15 },
  error: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20, paddingHorizontal: 4 },
});
