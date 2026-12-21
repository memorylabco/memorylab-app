import { getNetworkStateAsync } from 'expo-network';
import { useRouter } from 'expo-router';
import { useRef } from 'react';

import { connectivityOf, useConnectivity, type Connectivity } from '@/capture/useConnectivity';

/** What + opens: Study AI, or the note form while the phone is offline, where Study AI can't answer. */
export function useNewNote() {
  const router = useRouter();
  const connectivity = useConnectivity();
  // Taps while the phone is asked open one screen.
  const asking = useRef(false);
  const open = (known: Connectivity) => router.push(known === 'offline' ? '/capture' : '/study-ai');
  return () => {
    if (asking.current) return;
    if (connectivity !== 'unknown') return open(connectivity);
    asking.current = true;
    getNetworkStateAsync()
      .then(connectivityOf, () => 'unknown' as const)
      .then(open)
      .finally(() => {
        asking.current = false;
      });
  };
}
