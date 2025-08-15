import React from 'react';
import { useRouter } from 'expo-router';
import MobileDiscoverContainer from '../../src/components/discover/MobileDiscoverContainer';

export default function DiscoverScreen() {
  const router = useRouter();

  const handleNavigate = (screen: string) => {
    if (screen === 'notes') {
      router.push('/(drawer)/notes');
    } else if (screen === 'revision') {
      router.push('/(drawer)/revision');
    }
  };

  return <MobileDiscoverContainer onNavigate={handleNavigate} />;
}