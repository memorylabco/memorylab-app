import * as Updates from 'expo-updates';
import { useCallback, useEffect, useState } from 'react';
import { Platform, View } from 'react-native';

import { AuthButton, AuthScreen, styles } from '@/auth/ui';
import { Text } from '@/components/Text';
import { deviceName } from '@/deviceName';

type Update = 'looking' | 'ready' | 'none' | 'failed' | 'stuck';

const store = Platform.OS === 'ios' ? 'App Store' : 'Google Play';

const words: Record<Exclude<Update, 'looking'>, string> = {
  ready: 'The update is ready.',
  none: `There isn’t one for this ${deviceName()} yet. Try again in a few minutes, or look for a newer version in ${Platform.OS === 'ios' ? 'the ' : ''}${store}.`,
  failed: 'Memory Lab couldn’t get the update. Connect to the internet and try again.',
  stuck: 'The update is ready. Close Memory Lab fully, then open it again.',
};

async function download(): Promise<Update> {
  if (!Updates.isEnabled) return 'none';
  try {
    if (!(await Updates.checkForUpdateAsync()).isAvailable) return 'none';
    // The server can withdraw an update between the two.
    return (await Updates.fetchUpdateAsync()).isNew ? 'ready' : 'none';
  } catch {
    return 'failed';
  }
}

/** Shown in place of the app when a later version has changed the database, which this one mustn't open. */
export function NeedsUpdate() {
  const [update, setUpdate] = useState<Update>('looking');

  const look = useCallback(() => {
    setUpdate('looking');
    void download().then(setUpdate);
  }, []);
  useEffect(look, [look]);

  // Asked for, never done by itself: an update that is still too old would restart the app without end.
  const open = () => Updates.reloadAsync().catch(() => setUpdate('stuck'));

  return (
    <AuthScreen>
      <View style={styles.body}>
        <Text accessibilityRole="header" style={styles.heading}>
          Memory Lab needs an update
        </Text>
        <Text style={styles.text}>
          Your notes are safe on this {deviceName()}. A newer version of Memory Lab has changed how they’re kept, so this one can’t open them.
        </Text>
        <Text accessibilityLiveRegion="polite" style={styles.text}>
          {update === 'looking' ? 'Looking for the update…' : words[update]}
        </Text>
      </View>
      {update === 'ready' || update === 'stuck' ? (
        <AuthButton label="Open the update" variant="light" onPress={open} />
      ) : (
        <AuthButton label="Try again" variant="light" busy={update === 'looking'} onPress={look} />
      )}
    </AuthScreen>
  );
}
