import { getNetworkStateAsync } from 'expo-network';
import { useRouter } from 'expo-router';

import { connectivityOf, useConnectivity, type Connectivity } from '@/capture/useConnectivity';

/** What + opens: Study AI, or the note form while the phone is offline, where Study AI can't answer. */
export function useNewNote() {
  const router = useRouter();
  const connectivity = useConnectivity();
  const open = (known: Connectivity) => router.push(known === 'offline' ? '/capture' : '/study-ai');
  return () => {
    if (connectivity !== 'unknown') open(connectivity);
    else getNetworkStateAsync().then(connectivityOf, () => 'unknown' as const).then(open);
  };
}
