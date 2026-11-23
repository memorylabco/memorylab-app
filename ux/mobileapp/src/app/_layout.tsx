import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Text } from 'react-native';

import { openAppDatabase } from '@/storage/database';

export default function RootLayout() {
  const [database, setDatabase] = useState<'opening' | 'ready' | Error>('opening');

  useEffect(() => {
    openAppDatabase().then(
      () => setDatabase('ready'),
      (error: Error) => setDatabase(error),
    );
  }, []);

  if (database === 'opening') return null;
  if (database instanceof Error) return <Text>Memory Lab could not open its database: {database.message}</Text>;

  return (
    <>
      <Stack screenOptions={{ headerShown: false }} />
      <StatusBar style="auto" />
    </>
  );
}
