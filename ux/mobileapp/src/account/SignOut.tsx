import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { documentsToPush, type Database } from '@memorylab/storage';
import { useConnectivity } from '@/capture/useConnectivity';
import { Text } from '@/components/Text';
import { deviceName } from '@/deviceName';
import { appDatabase } from '@/storage/appDatabase';
import { onContentChanged, useContent } from '@/storage/useContent';
import { useSyncState } from '@/sync/syncState';
import { syncNow } from '@/sync/useContentSync';
import { fonts, useColors } from '@/theme';

import { useAccount } from './useAccount';

export const unsyncedCount = (db: Database, userId: string) => documentsToPush(db, userId).length;

export type SignOut = ReturnType<typeof useSignOut>;

/**
 * Signs out at once when every change has reached the server, and otherwise warns first, offering to send them and then
 * sign out. Leaving the screen stops that, so nobody is signed out as they write somewhere else.
 */
export function useSignOut() {
  const { user, signOut } = useAccount();
  const userId = user?.id;
  const unsynced = useContent(unsyncedCount);
  const [step, setStep] = useState<'asked' | 'waiting'>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function run() {
    setStep(undefined);
    setBusy(true);
    setFailed(false);
    try {
      await signOut();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (step !== 'waiting' || !userId) return;
    let leaving = false;
    const signOutOnceSent = () => {
      if (leaving || unsyncedCount(appDatabase(), userId) > 0) return;
      leaving = true;
      void run();
    };
    signOutOnceSent();
    // Told as the last change is sent, not once drawn: the sync can go on to finish the first one, which closes this screen.
    return onContentChanged(signOutOnceSent);
  }, [step, userId]);

  useFocusEffect(useCallback(() => () => setStep((current) => (current === 'waiting' ? undefined : current)), []));

  return {
    unsynced,
    warning: step !== undefined && unsynced > 0,
    waiting: step === 'waiting',
    busy,
    failed,
    ask() {
      if (unsynced > 0) setStep('asked');
      else void run();
    },
    sendThenSignOut() {
      setStep('waiting');
      syncNow();
    },
    signOutAnyway: run,
    stay: () => setStep(undefined),
  };
}

const changes = (count: number) => `${count} ${count === 1 ? 'change' : 'changes'}`;

export function SignOutWarning({ signOut }: { signOut: SignOut }) {
  const offline = useConnectivity() === 'offline';
  return signOut.waiting ? <Sending signOut={signOut} offline={offline} /> : <Asked signOut={signOut} offline={offline} />;
}

type StepProps = { signOut: SignOut; offline: boolean };

function Asked({ signOut: { unsynced, busy, sendThenSignOut, signOutAnyway, stay }, offline }: StepProps) {
  const colors = useColors();
  const one = unsynced === 1;
  const send = offline ? 'Wait for a connection' : `Send ${one ? 'it' : 'them'}, then sign out`;
  return (
    <View style={styles.warning}>
      <Text accessibilityRole="alert" style={[styles.warningText, { color: colors.ink }]}>
        {`${changes(unsynced)} on this ${deviceName()} ${one ? 'hasn’t' : 'haven’t'} been uploaded yet${offline ? ', and can’t be while you’re offline' : ''}. Signing out deletes ${one ? 'it' : 'them'}.`}
      </Text>
      <WarningButton label={send} disabled={busy} onPress={sendThenSignOut} fill={colors.accent} text={colors.onAccent} />
      <WarningButton label="Sign out anyway" disabled={busy} onPress={signOutAnyway} fill={colors.dangerFill} text={colors.onDangerFill} />
      <WarningButton label="Stay signed in" onPress={stay} />
    </View>
  );
}

function Sending({ signOut: { unsynced, stay }, offline }: StepProps) {
  const colors = useColors();
  const { failing } = useSyncState();
  const one = unsynced === 1;
  const once = `You’ll be signed out once ${one ? 'it’s' : 'they’ve'} been sent.`;
  const detail = offline
    ? `You’ll be signed out once you’re back online and ${changes(unsynced)} ${one ? 'has' : 'have'} been sent.`
    : failing
      ? `Memory Lab can’t send ${one ? 'it' : 'them'} right now, and keeps trying. ${once}`
      : once;
  return (
    <View style={styles.warning}>
      <View accessibilityLiveRegion="polite" style={styles.sending}>
        <Text style={[styles.sendingTitle, { color: colors.ink }]}>
          {offline ? 'Waiting for a connection…' : `Sending ${changes(unsynced)}…`}
        </Text>
        <Text style={[styles.warningText, { color: colors.ink }]}>{detail}</Text>
      </View>
      <WarningButton label="Stay signed in" onPress={stay} />
    </View>
  );
}

type ButtonProps = { label: string; onPress(): void; disabled?: boolean; fill?: string; text?: string };

/** Outlined, unless given a colour to fill it with. */
function WarningButton({ label, onPress, disabled = false, fill, text }: ButtonProps) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.button, fill ? { backgroundColor: fill } : { borderColor: colors.border, borderWidth: 1.5 }]}
    >
      <Text style={[styles.buttonLabel, { color: text ?? colors.ink }]}>{label}</Text>
    </Pressable>
  );
}

export function SignOutFailed() {
  const colors = useColors();
  return (
    <Text accessibilityRole="alert" style={[styles.error, { color: colors.danger }]}>
      Memory Lab couldn't sign you out. Try again.
    </Text>
  );
}

const styles = StyleSheet.create({
  warning: { padding: 14, gap: 10 },
  warningText: { fontFamily: fonts.body, fontSize: 15, lineHeight: 22 },
  sending: { gap: 4 },
  sendingTitle: { fontFamily: fonts.bodyBold, fontSize: 15, lineHeight: 22 },
  button: { minHeight: 48, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  buttonLabel: { fontFamily: fonts.bodyBold, fontSize: 15, textAlign: 'center' },
  error: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20, paddingHorizontal: 4 },
});
