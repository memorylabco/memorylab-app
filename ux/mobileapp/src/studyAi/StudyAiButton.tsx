import { useRouter } from 'expo-router';
import { StyleSheet } from 'react-native';

import { PillButton } from '@/capture/parts';
import { useConnectivity } from '@/capture/useConnectivity';

type Props = {
  /** What it is on, which Study AI then reads. */
  over: { note: string } | { deck: string } | { page: string };
  /** Called before Study AI opens over the screen. */
  beforeOpen?(): void;
};

/** Opens Study AI over a note, a deck or a page, to ask about it. */
export function StudyAiButton({ over, beforeOpen }: Props) {
  const router = useRouter();
  const offline = useConnectivity() === 'offline';
  return (
    <PillButton
      label={offline ? 'Study AI needs a connection' : 'Study AI'}
      variant="outline"
      disabled={offline}
      onPress={() => {
        beforeOpen?.();
        router.push({ pathname: '/study-ai', params: over });
      }}
      style={styles.button}
    />
  );
}

const styles = StyleSheet.create({
  button: {
    alignSelf: 'flex-start',
  },
});
