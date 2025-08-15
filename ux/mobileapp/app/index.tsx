import React from 'react';
import { StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import MobileAuthContainer from '../src/components/auth/MobileAuthContainer';

// Make this the default auth screen instead of redirecting
export default function Index() {
  const router = useRouter();

  const handleLoginSuccess = (result: any) => {
    console.log('Login successful:', result);
    router.replace('/(drawer)/discover');
  };

  return (
    <SafeAreaView style={styles.container}>
      <MobileAuthContainer onLoginSuccess={handleLoginSuccess} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fafafa',
  },
});
