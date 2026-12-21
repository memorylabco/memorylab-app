import { useRouter } from 'expo-router';

import { useConnectivity } from '@/capture/useConnectivity';

/** What + opens: Study AI, or the note form while the phone is offline, where Study AI can't answer. */
export function useNewNote() {
  const router = useRouter();
  const offline = useConnectivity() === 'offline';
  return () => router.push(offline ? '/capture' : '/study-ai');
}
