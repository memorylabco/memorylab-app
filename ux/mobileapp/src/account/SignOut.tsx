import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { documentsToPush, type Database } from '@memorylab/storage';
import { Text } from '@/components/Text';
import { useContent } from '@/storage/useContent';
import { fonts, useColors } from '@/theme';

import { useAccount } from './useAccount';

export const unsyncedCount = (db: Database, userId: string) => documentsToPush(db, userId).length;

export type SignOut = ReturnType<typeof useSignOut>;

/** Signs out at once when every change has reached the server, and otherwise warns first. */
export function useSignOut() {
  const { signOut } = useAccount();
  const unsynced = useContent(unsyncedCount);
  const [asked, setAsked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function run() {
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

  return {
    unsynced,
    warning: asked && unsynced > 0,
    busy,
    failed,
    ask() {
      if (unsynced > 0) setAsked(true);
      else void run();
    },
    signOutAnyway: run,
    stay: () => setAsked(false),
  };
}

export function SignOutWarning({ signOut: { unsynced, busy, signOutAnyway, stay } }: { signOut: SignOut }) {
  const colors = useColors();
  return (
    <View style={styles.warning}>
      <Text accessibilityRole="alert" style={[styles.warningText, { color: colors.ink }]}>
        {unsynced === 1 ? "1 change on this phone hasn't" : `${unsynced} changes on this phone haven't`} been uploaded
        yet. Signing out deletes {unsynced === 1 ? 'it' : 'them'}.
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Sign out anyway"
        accessibilityState={{ disabled: busy }}
        disabled={busy}
        onPress={signOutAnyway}
        style={[styles.button, { backgroundColor: colors.dangerFill }]}
      >
        <Text style={[styles.buttonLabel, { color: colors.onDangerFill }]}>Sign out anyway</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Stay signed in"
        onPress={stay}
        style={[styles.button, { borderColor: colors.border, borderWidth: 1.5 }]}
      >
        <Text style={[styles.buttonLabel, { color: colors.ink }]}>Stay signed in</Text>
      </Pressable>
    </View>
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
  button: { minHeight: 48, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  buttonLabel: { fontFamily: fonts.bodyBold, fontSize: 15, textAlign: 'center' },
  error: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20, paddingHorizontal: 4 },
});
