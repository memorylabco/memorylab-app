import DateTimePicker from '@react-native-community/datetimepicker';
import { useCallback, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import Svg from 'react-native-svg';

import { logoPaths } from '@/components/icons';
import { Text } from '@/components/Text';
import { Heading, Hint, PrimaryButton, SecondaryButton, Step } from '@/onboarding/ui';
import { defaultReminder, formatReminderTime, turnReminderOn, type ReminderTime } from '@/reminders/dailyReminder';
import { useMarkReminderOffered } from '@/reminders/reminderOffered';
import { fonts, useColors } from '@/theme';

const dateOf = ({ hour, minute }: ReminderTime) => {
  const date = new Date();
  date.setHours(hour, minute, 0, 0);
  return date;
};

const timeOf = (date: Date): ReminderTime => ({ hour: date.getHours(), minute: date.getMinutes() });

export const firstOffered: ReminderTime = { hour: defaultReminder.hour, minute: defaultReminder.minute };

type Props = {
  time: ReminderTime;
  onPickTime: (time: ReminderTime) => void;
  /** Its place in onboarding's step dots, or none where it shows on its own. */
  step?: number;
  of?: number;
  onBack?: () => void;
  onAnswer?: () => void;
};

/** Offers the daily reminder, at a time the person picks. Either answer marks the reminder as offered on this phone. */
export function ReminderStep({ time, onPickTime, step, of, onBack, onAnswer }: Props) {
  const colors = useColors();
  const markOffered = useMarkReminderOffered();
  // Android's time picker is a dialog, open while this is true.
  const [picking, setPicking] = useState(false);
  // Set by the first answer, so the other, and "Back", do nothing while the phone asks for notifications or saves the reminder.
  const answered = useRef(false);
  const shown = formatReminderTime(time);

  const answer = () => {
    // First, or completing onboarding would show this step again on its own.
    markOffered();
    onAnswer?.();
  };

  const remind = async () => {
    if (answered.current) return;
    answered.current = true;
    // Refused, or not kept by the phone, the reminder stays off, as Profile then shows.
    await turnReminderOn({ ...defaultReminder, ...time }).catch(() => {});
    answer();
  };

  const notNow = () => {
    if (answered.current) return;
    answered.current = true;
    answer();
  };

  const back = useCallback(() => {
    if (!answered.current) onBack?.();
  }, [onBack]);

  const pick = (date: Date) => {
    setPicking(false);
    onPickTime(timeOf(date));
  };

  return (
    <Step
      step={step}
      of={of}
      onBack={onBack && back}
      actions={
        <>
          <PrimaryButton label={`Remind me at ${shown}`} onPress={() => void remind()} />
          <SecondaryButton label="Not now" onPress={notNow} />
          <Hint>You can change it in Profile at any time.</Hint>
        </>
      }
    >
      <Heading title="Revise a little every day" text="On days when notes are due, Memory Lab reminds you at the time you choose." />
      {Platform.OS === 'ios' ? (
        <View style={[styles.card, { borderColor: colors.border, backgroundColor: colors.card }]}>
          <DateTimePicker mode="time" display="spinner" value={dateOf(time)} onValueChange={(_, date) => onPickTime(timeOf(date))} />
        </View>
      ) : (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Reminder time, ${shown}`}
            onPress={() => setPicking(true)}
            style={[styles.card, styles.row, { borderColor: colors.border, backgroundColor: colors.card }]}
          >
            <Text style={[styles.rowLabel, { color: colors.ink }]}>Reminder time</Text>
            <Text style={[styles.rowValue, { color: colors.secondary }]}>{shown}</Text>
          </Pressable>
          {picking && (
            <DateTimePicker
              mode="time"
              display="default"
              value={dateOf(time)}
              onValueChange={(_, date) => pick(date)}
              onDismiss={() => setPicking(false)}
            />
          )}
        </>
      )}
      <View style={[styles.notification, { backgroundColor: colors.chip }]}>
        <View style={styles.appIcon}>
          <Svg
            width={20}
            height={20}
            viewBox="0 0 100 100"
            fill="none"
            stroke="#1C1A17"
            strokeWidth={11}
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {logoPaths}
          </Svg>
        </View>
        <View style={styles.notificationText}>
          <View style={styles.notificationTop}>
            <Text style={[styles.appName, { color: colors.ink }]}>Memory Lab</Text>
            <Text style={[styles.notificationTime, { color: colors.secondary }]}>{shown}</Text>
          </View>
          <Text style={[styles.notificationBody, { color: colors.ink }]}>12 notes are due for revision.</Text>
        </View>
      </View>
    </Step>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 18, overflow: 'hidden' },
  row: { minHeight: 52, paddingHorizontal: 14, paddingVertical: 8, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', alignContent: 'center', justifyContent: 'space-between' },
  rowLabel: { fontFamily: fonts.bodySemiBold, fontSize: 15 },
  rowValue: { fontFamily: fonts.body, fontSize: 15 },
  notification: { flexDirection: 'row', gap: 10, padding: 12, borderRadius: 20 },
  // The app's icon, which is the same in light and dark.
  appIcon: { width: 36, height: 36, borderRadius: 9, backgroundColor: '#FBA73B', alignItems: 'center', justifyContent: 'center' },
  notificationText: { flex: 1 },
  notificationTop: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  appName: { fontFamily: fonts.bodyBold, fontSize: 14, lineHeight: 19 },
  notificationTime: { fontFamily: fonts.body, fontSize: 13, lineHeight: 19 },
  notificationBody: { fontFamily: fonts.body, fontSize: 14, lineHeight: 19 },
});
