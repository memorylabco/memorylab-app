import { getNetworkStateAsync } from 'expo-network';
import { useRouter } from 'expo-router';
import { useRef } from 'react';

import { useAiConnectivity } from '@/ai/useAi';
import { connectivityOf } from '@/capture/useConnectivity';

/** What + opens: Study AI, or the note form while the phone is offline or AI is off, where Study AI can't answer. */
export function useNewNote() {
  const router = useRouter();
  const connectivity = useAiConnectivity();
  // Taps while the phone is asked open one screen.
  const asking = useRef(false);
  const open = (known: typeof connectivity) => router.push(known === 'offline' || known === 'off' ? '/capture' : '/study-ai');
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
