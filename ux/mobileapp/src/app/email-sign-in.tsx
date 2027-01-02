import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { Text } from '@/components/Text';
import { deviceName } from '@/deviceName';
import { useAuth } from '../auth/AuthProvider';
import { passwordFailure, passwordFailureMessages } from '../auth/failure';
import { usesPassword, useUsesPassword } from '../auth/storeReviewer';
import { AuthButton, AuthScreen, EmailField, ErrorMessage, PasswordField, styles } from '../auth/ui';

const linkNotSent = "We couldn't send the link. Check the address and your connection.";

export default function EmailSignInScreen() {
  const { sendEmailLink, signInWithPassword } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const address = email.trim();
  const asksPassword = useUsesPassword(address);

  async function attempt(work: () => Promise<void>, messageFor: (error: unknown) => string) {
    setBusy(true);
    setFailure(null);
    try {
      await work();
    } catch (error) {
      setFailure(messageFor(error));
    } finally {
      setBusy(false);
    }
  }

  const send = () =>
    attempt(
      async () => {
        // The keyboard can send before the password field has shown.
        if (await usesPassword(address)) return;
        await sendEmailLink(address);
        setSentTo(address);
      },
      () => linkNotSent,
    );

  const signIn = () =>
    attempt(
      () => signInWithPassword(address, password),
      (error) => passwordFailureMessages[passwordFailure(error)],
    );

  function changeEmail(typed: string) {
    setEmail(typed);
    setPassword('');
    if (asksPassword) setFailure(null);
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
            <Text style={styles.text}>
              {asksPassword ? 'This account signs in with a password.' : "We'll email you a link that signs you in. No password needed."}
            </Text>
            <EmailField
              value={email}
              onChangeText={changeEmail}
              onSubmitEditing={asksPassword ? undefined : send}
              returnKeyType={asksPassword ? 'done' : 'send'}
            />
            {asksPassword && <PasswordField value={password} onChangeText={setPassword} onSubmitEditing={signIn} returnKeyType="go" />}
            {failure && <ErrorMessage>{failure}</ErrorMessage>}
          </>
        )}
      </View>
      <View style={styles.actions}>
        {sentTo ? (
          <AuthButton label="Use a different email" onPress={() => setSentTo(null)} />
        ) : asksPassword ? (
          <AuthButton label="Sign in" variant="light" busy={busy} disabled={!password} onPress={signIn} />
        ) : (
          <AuthButton label="Send sign-in link" variant="light" busy={busy} disabled={!address} onPress={send} />
        )}
        <AuthButton label="Back" onPress={() => router.back()} />
      </View>
    </AuthScreen>
  );
}
