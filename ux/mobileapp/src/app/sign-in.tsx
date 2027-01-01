import { Link, router } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { Text } from '@/components/Text';
import { useAuth } from '../auth/AuthProvider';
import { failureMessages, signInFailure, type SignInFailure } from '../auth/failure';
import { AppleIcon, GoogleIcon, Logo, MailIcon } from '../auth/icons';
import { appleAvailable } from '../auth/native';
import { AuthButton, AuthScreen, ErrorMessage, styles } from '../auth/ui';

type Provider = 'apple' | 'google';

export default function SignInScreen() {
  const auth = useAuth();
  const [showApple, setShowApple] = useState(false);
  const [busy, setBusy] = useState<Provider | null>(null);
  const [failure, setFailure] = useState<SignInFailure | null>(null);

  useEffect(() => {
    appleAvailable().then(setShowApple, () => setShowApple(false));
  }, []);

  async function signIn(provider: Provider) {
    setBusy(provider);
    setFailure(null);
    try {
      await (provider === 'apple' ? auth.signInWithApple() : auth.signInWithGoogle());
    } catch (error) {
      setFailure(signInFailure(error));
    } finally {
      setBusy(null);
    }
  }

  return (
    <AuthScreen>
      <View style={styles.body}>
        <Logo />
        <View style={{ gap: 12 }}>
          <Text accessibilityRole="header" style={styles.title}>
            {'Capture it once.\nRemember it for good.'}
          </Text>
          <Text style={styles.text}>Write down what you learn. Memory Lab connects it, and brings it back before you forget it.</Text>
        </View>
      </View>
      <View style={styles.actions}>
        {failure && <ErrorMessage>{failureMessages[failure]}</ErrorMessage>}
        {showApple && (
          <AuthButton
            label="Continue with Apple"
            variant="light"
            icon={<AppleIcon />}
            busy={busy === 'apple'}
            disabled={busy !== null}
            onPress={() => signIn('apple')}
          />
        )}
        <AuthButton
          label="Continue with Google"
          variant="filled"
          icon={<GoogleIcon />}
          busy={busy === 'google'}
          disabled={busy !== null}
          onPress={() => signIn('google')}
        />
        <AuthButton label="Continue with email" icon={<MailIcon />} disabled={busy !== null} onPress={() => router.push('/email-sign-in')} />
        <Text style={styles.small}>
          By continuing you agree to the{' '}
          <Link href="https://www.memorylab.co/terms-of-use" style={styles.link}>
            Terms
          </Link>{' '}
          and{' '}
          <Link href="https://www.memorylab.co/privacy-policy" style={styles.link}>
            Privacy Policy
          </Link>
          .
        </Text>
      </View>
    </AuthScreen>
  );
}
