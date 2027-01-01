import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { Text } from '@/components/Text';
import { deviceName } from '@/deviceName';
import { useAuth } from '../auth/AuthProvider';
import { AuthButton, AuthScreen, EmailField, ErrorMessage, styles } from '../auth/ui';

export default function EmailSignInScreen() {
  const { sendEmailLink } = useAuth();
  const [email, setEmail] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function send() {
    const address = email.trim();
    setBusy(true);
    setFailed(false);
    try {
      await sendEmailLink(address);
      setSentTo(address);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthScreen>
      <View style={styles.body}>
        {sentTo ? (
          <>
            <Text accessibilityRole="header" style={styles.heading}>
              Check your email
            </Text>
            <Text style={styles.text}>We sent a sign-in link to {sentTo}. Open it on this {deviceName()} to sign in.</Text>
          </>
        ) : (
          <>
            <Text accessibilityRole="header" style={styles.heading}>
              Sign in with email
            </Text>
            <Text style={styles.text}>We'll email you a link that signs you in. No password needed.</Text>
            <EmailField value={email} onChangeText={setEmail} onSubmitEditing={send} returnKeyType="send" />
            {failed && <ErrorMessage>We couldn't send the link. Check the address and your connection.</ErrorMessage>}
          </>
        )}
      </View>
      <View style={styles.actions}>
        {sentTo ? (
          <AuthButton label="Use a different email" onPress={() => setSentTo(null)} />
        ) : (
          <AuthButton label="Send sign-in link" variant="light" busy={busy} disabled={!email.trim()} onPress={send} />
        )}
        <AuthButton label="Back" onPress={() => router.back()} />
      </View>
    </AuthScreen>
  );
}
