import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';

import { HttpError } from '../auth/api';
import { useAuth } from '../auth/AuthProvider';
import { AuthButton, AuthScreen, colors, EmailField, ErrorMessage, styles } from '../auth/ui';

type State = 'signingIn' | 'needsEmail' | 'wrongEmail' | 'expired' | 'failed';

function failure(error: unknown): State {
  if (!(error instanceof HttpError) || error.status !== 400) return 'failed';
  return error.code?.startsWith('INVALID_EMAIL') ? 'wrongEmail' : 'expired';
}

export default function EmailLinkScreen() {
  const { oobCode } = useLocalSearchParams<{ oobCode: string }>();
  const { completeEmailLink } = useAuth();
  const [state, setState] = useState<State>('signingIn');
  const [email, setEmail] = useState('');

  async function complete(address?: string) {
    setState('signingIn');
    try {
      if ((await completeEmailLink(oobCode, address)) === 'needsEmail') setState('needsEmail');
    } catch (error) {
      setState(failure(error));
    }
  }

  useEffect(() => {
    void complete();
  }, [oobCode]);

  const asksForEmail = state === 'needsEmail' || state === 'wrongEmail';

  return (
    <AuthScreen>
      <View style={styles.body}>
        {state === 'signingIn' && <ActivityIndicator color={colors.text} accessibilityLabel="Signing you in" />}
        {asksForEmail && (
          <>
            <Text accessibilityRole="header" style={styles.heading}>
              Confirm your email
            </Text>
            <Text style={styles.text}>Enter the address the sign-in link was sent to.</Text>
            <EmailField value={email} onChangeText={setEmail} onSubmitEditing={() => complete(email.trim())} returnKeyType="go" />
            {state === 'wrongEmail' && <ErrorMessage>That address doesn't match the one the link was sent to.</ErrorMessage>}
          </>
        )}
        {state === 'expired' && <ErrorMessage>This sign-in link has expired or was already used. Ask for a new one.</ErrorMessage>}
        {state === 'failed' && <ErrorMessage>We couldn't sign you in. Check your connection and try again.</ErrorMessage>}
      </View>
      <View style={styles.actions}>
        {asksForEmail && (
          <AuthButton label="Sign in" variant="light" disabled={!email.trim()} onPress={() => complete(email.trim())} />
        )}
        {state === 'failed' && <AuthButton label="Try again" variant="light" onPress={() => complete(email.trim() || undefined)} />}
        {state !== 'signingIn' && <AuthButton label="Back to sign in" onPress={() => router.replace('/sign-in')} />}
      </View>
    </AuthScreen>
  );
}
